import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import handler from "../api/chat/auth.js";

const names=["CF_CHAT_IDENTITY_SOURCE_URL","CHAT_WORKER_PROXY_SECRET","CF_CHAT_WORKER_URL","CHAT_DESTINATION_PROXY_SECRET","CHAT_IDENTITY_TOKEN_SECRET"];
const old=Object.fromEntries(names.map(k=>[k,process.env[k]]));
const envValues={CF_CHAT_IDENTITY_SOURCE_URL:"https://origin.example",CHAT_WORKER_PROXY_SECRET:"source-secret",CF_CHAT_WORKER_URL:"https://destination.example",CHAT_DESTINATION_PROXY_SECRET:"destination-secret",CHAT_IDENTITY_TOKEN_SECRET:"identity-secret"};
const makeRes=()=>({statusCode:200,headers:{},body:"",setHeader(k,v){this.headers[k.toLowerCase()]=v;},status(n){this.statusCode=n;return this;},send(v){this.body=v;return this;},json(v){this.body=v;return this;}});
test("identity bridge validates on origin, signs short lease and sends only chat cookie to destination",async()=>{
 const original=globalThis.fetch,calls=[];Object.assign(process.env,envValues);
 try{
  globalThis.fetch=async(url,options)=>{calls.push({url,options});if(url.includes("/identity"))return new Response(JSON.stringify({success:true,user:{id:"user-1",username:"SME",displayName:"SME",role:"operator",unitCode:"SME",unitName:"SME",mustChangePassword:false}}),{status:200});return new Response(JSON.stringify({success:true,user:{id:"user-1"}}),{status:200,headers:{"set-cookie":"__Host-termo_chat_service_unit=new-session; Path=/; HttpOnly"}});};
  const req={method:"GET",headers:{"x-app-front":"units",cookie:"__Host-termo_session=primary; __Host-termo_chat_service_unit=chat-old; __Host-termo_chat_service_admin=admin-old"}},res=makeRes();
  await handler(req,res);
  assert.equal(res.statusCode,200);assert.equal(calls.length,2);
  assert.equal(calls[0].url,"https://origin.example/api/chat/identity");
  assert.equal(calls[0].options.headers.cookie,"__Host-termo_session=primary");
  assert.equal(calls[1].url,"https://destination.example/api/chat/session");
  assert.equal(calls[1].options.headers.cookie,"__Host-termo_chat_service_unit=chat-old");
  assert.equal(calls[1].options.headers["x-chat-proxy-secret"],"destination-secret");
  const token=calls[1].options.headers["x-chat-identity-token"],[payload,signature]=token.split(".");
  assert.equal(signature,crypto.createHmac("sha256","identity-secret").update(payload).digest("base64url"));
  const claims=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
  assert.equal(claims.purpose,"chat-identity");assert.equal(claims.front,"units");assert.equal(claims.userId,"user-1");assert.equal(claims.unitCode,"SME");assert.equal(claims.expiresAt-claims.issuedAt,300);
  assert.match(res.headers["set-cookie"],/__Host-termo_chat_service_unit=new-session/);
 }finally{globalThis.fetch=original;for(const k of names){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});
test("identity bridge preserves unauthenticated state without contacting destination",async()=>{
 const original=globalThis.fetch,calls=[];Object.assign(process.env,envValues);
 try{
  globalThis.fetch=async(url)=>{calls.push(url);return new Response(JSON.stringify({success:false,code:"APP_SESSION_NOT_FOUND",error:"Sessão ausente"}),{status:401});};
  const res=makeRes();await handler({method:"GET",headers:{"x-app-front":"chat_admin",cookie:"__Host-termo_chat_admin_session=admin-main; __Host-termo_chat_service_admin=chat-old"}},res);
  assert.equal(res.statusCode,200);assert.equal(res.body.authenticated,false);assert.equal(calls.length,1);
 }finally{globalThis.fetch=original;for(const k of names){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});
