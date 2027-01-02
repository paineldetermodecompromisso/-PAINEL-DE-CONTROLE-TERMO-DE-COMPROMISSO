import assert from "node:assert/strict";
import { test } from "node:test";
import handler from "../api/compat/[method].js";

const originalFetch = globalThis.fetch;
const originalWorkerUrl = process.env.CF_WORKER_URL;
const originalProxySecret = process.env.WORKER_PROXY_SECRET;

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    send(value) { this.body = value; return this; },
    json(value) { this.body = value; return this; }
  };
}

function configureEnvironment() {
  process.env.CF_WORKER_URL = "https://main-worker.example/";
  process.env.WORKER_PROXY_SECRET = "proxy-test-secret";
}

function restoreEnvironment() {
  globalThis.fetch = originalFetch;
  if (originalWorkerUrl === undefined) delete process.env.CF_WORKER_URL;
  else process.env.CF_WORKER_URL = originalWorkerUrl;
  if (originalProxySecret === undefined) delete process.env.WORKER_PROXY_SECRET;
  else process.env.WORKER_PROXY_SECRET = originalProxySecret;
}

test("logout administrativo usa a rota direta e recupera a área pelo corpo", async () => {
  configureEnvironment();
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ success:true }), {
      status:200,
      headers:{
        "content-type":"application/json",
        "set-cookie":"__Host-termo_session=; Path=/; Max-Age=0; Secure; HttpOnly"
      }
    });
  };

  try {
    const req = {
      method:"POST",
      query:{ method:"logoutSession" },
      headers:{
        cookie:"__Host-termo_session=admin-session-token",
        "content-type":"application/json"
      },
      body:{ front:"admin", args:[] }
    };
    const res=makeResponse();
    await handler(req,res);

    assert.equal(res.statusCode,200);
    assert.equal(calls.length,1);
    assert.equal(calls[0].url,"https://main-worker.example/api/auth/logout");
    assert.equal(calls[0].options.headers["x-app-front"],"admin");
    assert.equal(calls[0].options.headers.cookie,req.headers.cookie);
    assert.equal(calls[0].options.headers["x-vercel-proxy-secret"],"proxy-test-secret");
    assert.equal(res.headers["set-cookie"],"__Host-termo_session=; Path=/; Max-Age=0; Secure; HttpOnly");
    assert.deepEqual(JSON.parse(res.body),{success:true});
  } finally {
    restoreEnvironment();
  }
});

test("logout da central preserva a identificação chat_admin e o cookie próprio", async () => {
  configureEnvironment();
  const calls=[];
  globalThis.fetch=async (url,options)=>{
    calls.push({url,options});
    return new Response(JSON.stringify({success:true}),{status:200});
  };

  try {
    const req={
      method:"POST",
      query:{method:"logoutSession"},
      headers:{cookie:"__Host-termo_chat_admin_session=legacy-chat-token"},
      body:{front:"chat_admin",args:[]}
    };
    const res=makeResponse();
    await handler(req,res);

    assert.equal(res.statusCode,200);
    assert.equal(calls[0].options.headers["x-app-front"],"chat_admin");
    assert.equal(calls[0].options.headers.cookie,req.headers.cookie);
    assert.equal(calls[0].url,"https://main-worker.example/api/auth/logout");
  } finally {
    restoreEnvironment();
  }
});

test("logout Master por unidade encaminha apenas o cookie isolado", async () => {
  configureEnvironment();const calls=[];
  globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({success:true}),{status:200});};
  try{
    const masterCookie="__Host-termo_master_unit_session=master-unit-token";
    const req={method:"POST",query:{method:"logoutSession"},headers:{cookie:masterCookie+"; __Host-termo_session=admin-token"},body:{front:"master_unit",args:[]}};
    const res=makeResponse();await handler(req,res);
    assert.equal(res.statusCode,200);assert.equal(calls.length,1);
    assert.equal(calls[0].options.headers["x-app-front"],"master_unit");assert.equal(calls[0].options.headers.cookie,masterCookie);
  }finally{restoreEnvironment();}
});

test("proxy repassa múltiplos Set-Cookie como valores separados", async () => {
  configureEnvironment();
  globalThis.fetch=async()=>({status:200,headers:{get:n=>n==="content-type"?"application/json":null,getSetCookie:()=>[
    "__Host-termo_session=unit; Path=/; Secure; HttpOnly","__Host-termo_master_unit_session=; Path=/; Max-Age=0; Secure; HttpOnly"
  ]},text:async()=>JSON.stringify({success:true})});
  try{
    const res=makeResponse();
    await handler({method:"POST",query:{method:"validarLogin"},headers:{},body:{front:"units",args:["Unit","password"]}},res);
    assert.deepEqual(res.headers["set-cookie"],["__Host-termo_session=unit; Path=/; Secure; HttpOnly","__Host-termo_master_unit_session=; Path=/; Max-Age=0; Secure; HttpOnly"]);
  }finally{restoreEnvironment();}
});

test("logout rejeita áreas inválidas sem chamar o Worker", async () => {
  configureEnvironment();
  let called=false;
  globalThis.fetch=async()=>{called=true;throw new Error("não deveria chamar");};

  try {
    const res=makeResponse();
    await handler({
      method:"POST",
      query:{method:"logoutSession"},
      headers:{},
      body:{front:"root",args:[]}
    },res);
    assert.equal(res.statusCode,400);
    assert.equal(res.body.error,"Área de sessão inválida.");
    assert.equal(called,false);
  } finally {
    restoreEnvironment();
  }
});

test("outras operações continuam usando a rota de compatibilidade", async () => {
  configureEnvironment();
  const calls=[];
  globalThis.fetch=async(url,options)=>{
    calls.push({url,options});
    return new Response(JSON.stringify({success:true}),{status:200});
  };

  try {
    const payload={front:"admin",args:[]};
    const res=makeResponse();
    await handler({
      method:"POST",
      query:{method:"authMe"},
      headers:{"x-app-front":"admin"},
      body:payload
    },res);
    assert.equal(res.statusCode,200);
    assert.equal(calls[0].url,"https://main-worker.example/api/compat/authMe");
    assert.equal(calls[0].options.headers["x-app-front"],"admin");
    assert.deepEqual(JSON.parse(calls[0].options.body),payload);
  } finally {
    restoreEnvironment();
  }
});
