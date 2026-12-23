import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { webcrypto } from "node:crypto";

globalThis.crypto ||= webcrypto;

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const workerPath=path.join(root,"cloudflare/chat-worker/worker.js");
const workerSource=(await readFile(workerPath,"utf8")).replace(
  'import { DurableObject } from "cloudflare:workers";',
  'class DurableObject { constructor(ctx, env) { this.ctx=ctx; this.env=env; } }'
);
const createWorkerRuntime=()=>{
  const executable=workerSource
    .replace("export class ChatNotificationHub","class ChatNotificationHub")
    .replace("export default {","const defaultWorker = {");
  const factory=new Function(executable+"\\nreturn {worker:defaultWorker,ChatNotificationHub};");
  return factory();
};

class MemoryStorage {
  constructor(){this.values=new Map();}
  async get(key){return this.values.get(key);}
  async put(key,value){this.values.set(key,value);}
  async delete(key){return this.values.delete(key);}
}
class MemoryDurableNamespace {
  constructor(DurableClass){this.DurableClass=DurableClass;this.objects=new Map();}
  getByName(name){
    if(!this.objects.has(name)){
      const ctx={storage:new MemoryStorage(),getWebSockets:()=>[],acceptWebSocket:()=>{}};
      this.objects.set(name,new this.DurableClass(ctx,{}));
    }
    const instance=this.objects.get(name);
    return {fetch:(request,init)=>instance.fetch(request instanceof Request?request:new Request(request,init))};
  }
}
async function signedIdentity(front="units",secret="identity-secret"){
  const now=Math.floor(Date.now()/1000);
  const admin=front==="chat_admin";
  const claims={
    purpose:"chat-identity",front,userId:admin?"admin-user-1":"unit-user-1",username:admin?"chat-admin":"unit-user",
    displayName:admin?"Administrador":"Unidade de teste",role:admin?"super_admin":"unit",
    unitCode:admin?null:"U-TEST",unitName:admin?null:"Unidade de teste",
    mustChangePassword:false,issuedAt:now,expiresAt:now+240
  };
  const encoded=Buffer.from(JSON.stringify(claims)).toString("base64url");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=Buffer.from(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(encoded))).toString("base64url");
  return encoded+"."+signature;
}
function makeQuotaDb(errorMessage,calls){
  return {
    prepare(){
      return {
        bind(){
          return {
            async run(){calls.count++;throw new Error(errorMessage);},
            async first(){calls.count++;return null;},
            async all(){calls.count++;throw new Error(errorMessage);}
          };
        }
      };
    }
  };
}
async function triggerD1Quota(message){
  const runtime=await createWorkerRuntime();
  const proxySecret="proxy-secret",identitySecret="identity-secret",calls={count:0};
  const namespace=new MemoryDurableNamespace(runtime.ChatNotificationHub);
  const env={
    CHAT_WORKER_PROXY_SECRET:proxySecret,
    CHAT_IDENTITY_TOKEN_SECRET:identitySecret,
    CHAT_NOTIFICATIONS:namespace,
    DB:makeQuotaDb(message,calls)
  };
  const identity=await signedIdentity("units",identitySecret);
  const request=new Request("https://chat.example/api/chat/session",{
    method:"POST",
    headers:{
      "content-type":"application/json",
      "x-chat-proxy-secret":proxySecret,
      "x-app-front":"units",
      "x-chat-identity-token":identity
    },
    body:"{}"
  });
  const response=await runtime.worker.fetch(request,env);
  return {worker:runtime.worker,response,payload:await response.json(),env,namespace,calls,proxySecret,identitySecret};
}
async function maintenanceStatus(result,front="chat_admin"){
  const identity=await signedIdentity(front,result.identitySecret);
  const response=await result.worker.fetch(new Request("https://chat.example/api/chat/maintenance-status",{
    headers:{
      "x-chat-proxy-secret":result.proxySecret,
      "x-app-front":front,
      "x-chat-identity-token":identity
    }
  }),result.env);
  return {response,payload:await response.json()};
}
async function durableStatus(result){
  const response=await result.namespace.getByName("maintenance").fetch("https://chat-notifications.internal/maintenance/status");
  return response.json();
}

test("limite diário de leitura ativa a manutenção e informa o motivo apenas ao superadministrador",async()=>{
  const result=await triggerD1Quota("D1_ERROR: Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC).");
  assert.equal(result.response.status,503);
  assert.equal(result.payload.code,"CHAT_MAINTENANCE");
  assert.equal(result.payload.maintenance.active,true);
  assert.equal(result.payload.maintenance.quotaTypes,undefined,"a resposta operacional padrão não deve expor o detalhe da cota");
  assert.ok(result.payload.maintenance.resetAt);

  const beforeStatus=result.calls.count;
  const adminStatus=await maintenanceStatus(result,"chat_admin");
  assert.equal(adminStatus.response.status,503);
  assert.deepEqual(adminStatus.payload.maintenance.quotaTypes,["rows_read"]);

  const unitStatus=await maintenanceStatus(result,"units");
  assert.equal(unitStatus.response.status,503);
  assert.equal(unitStatus.payload.maintenance.quotaTypes,undefined);
  assert.equal(unitStatus.payload.error,"O atendimento está temporariamente indisponível.");
  assert.equal(result.calls.count,beforeStatus,"a consulta do estado de manutenção não pode acessar o D1 esgotado");

  const before=result.calls.count;
  const blocked=await result.worker.fetch(new Request("https://chat.example/api/chat/unread",{
    headers:{"x-chat-proxy-secret":result.proxySecret,"x-chat-front":"units"}
  }),result.env);
  assert.equal(blocked.status,503);
  assert.equal((await blocked.json()).code,"CHAT_MAINTENANCE");
  assert.equal(result.calls.count,before,"o bloqueio deve impedir novas consultas ao D1");
});

test("limite diário de gravação ativa a manutenção com classificação própria",async()=>{
  const result=await triggerD1Quota("D1_ERROR: Your account has exceeded D1's free tier daily row write limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC).");
  assert.equal(result.response.status,503);
  assert.equal(result.payload.code,"CHAT_MAINTENANCE");
  const adminStatus=await maintenanceStatus(result,"chat_admin");
  assert.deepEqual(adminStatus.payload.maintenance.quotaTypes,["rows_written"]);
});

test("o upload direto entra em manutenção quando o D1 recusa a leitura do ticket",async()=>{
  const runtime=await createWorkerRuntime();
  const proxySecret="proxy-secret",calls={count:0};
  const namespace=new MemoryDurableNamespace(runtime.ChatNotificationHub);
  const env={
    CHAT_WORKER_PROXY_SECRET:proxySecret,
    CHAT_IDENTITY_TOKEN_SECRET:"identity-secret",
    CHAT_NOTIFICATIONS:namespace,
    DB:{prepare(){return{bind(){return{
      async first(){calls.count++;throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit.");},
      async run(){calls.count++;throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit.");},
      async all(){calls.count++;throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit.");}
    };}};}}
  };
  const response=await runtime.worker.fetch(new Request("https://chat.example/api/chat/upload/"+("a".repeat(64)),{
    method:"PUT",headers:{"content-length":"2","origin":"https://paineltermocompromisso.vercel.app"},body:"ab"
  }),env);
  const payload=await response.json();
  assert.equal(response.status,503);
  assert.equal(payload.code,"CHAT_MAINTENANCE");
  assert.equal(payload.maintenance.quotaTypes,undefined,"o upload direto também não expõe o detalhe técnico à unidade");
});

test("a manutenção expira automaticamente após o horário da renovação diária",async()=>{
  const result=await triggerD1Quota("D1_ERROR: Your account has exceeded D1's free tier daily row read limit.");
  const object=result.namespace.objects.get("maintenance");
  await object.ctx.storage.put("chat_d1_quota_maintenance",{
    active:true,quotaTypes:["rows_read"],detectedAt:"2026-12-22T20:30:00.000Z",
    resetAt:new Date(Date.now()-1000).toISOString()
  });
  const status=await durableStatus(result);
  assert.equal(status.maintenance.active,false);
  assert.deepEqual(status.maintenance.quotaTypes,[]);
});

test("a tela da unidade é genérica e a Central do Chat identifica a cota para o superadministrador",async()=>{
  const widget=await readFile(path.join(root,"public/shared/chat-widget.js"),"utf8");
  const admin=await readFile(path.join(root,"public/chat/index.html"),"utf8");
  const bridge=await readFile(path.join(root,"api/chat/auth.js"),"utf8");
  const worker=await readFile(workerPath,"utf8");
  assert.match(widget,/Atendimento temporariamente indisponível/);
  assert.match(widget,/checkChatMaintenanceStatus/);
  assert.match(widget,/fetch\(ticket\.uploadUrl/);
  assert.doesNotMatch(widget,/Limite diário de leituras D1 atingido/);
  assert.doesNotMatch(widget,/Limite diário de gravações D1 atingido/);
  assert.match(admin,/CENTRAL DO CHAT TEMPORARIAMENTE INTERDITADA/);
  assert.match(admin,/5\.000\.000 linhas/);
  assert.match(admin,/100\.000 linhas/);
  assert.match(admin,/checkChatMaintenance\(\)/);
  assert.match(bridge,/front==="chat_admin"&&u\.role==="super_admin"/);
  assert.match(bridge,/api\/chat\/maintenance-status/);
  assert.match(worker,/CHAT_MAINTENANCE_STORAGE_KEY/);
  assert.match(worker,/readChatMaintenance\(env,true\)/);
  assert.match(worker,/now-chatMaintenanceCache\.checkedAt<5000/);
  assert.match(worker,/catch \(error\) \{\s*await activateChatMaintenance\(this\.env,error\)/);
  assert.doesNotMatch(worker,/url\.pathname===\"\/api\/chat\/status\"/);
  assert.match(worker,/chatMaintenanceResponse\(active,cors,false\)/);
});
