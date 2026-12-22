import assert from "node:assert/strict";
import handler from "../api/chat/admin/management/index.js";
const oldFetch=globalThis.fetch,oldUrl=process.env.CF_CHAT_WORKER_URL,oldKey=process.env["CHAT_DESTINATION_PROXY_"+"SECRET"];
process.env.CF_CHAT_WORKER_URL="https://chat-worker.example/";
process.env["CHAT_DESTINATION_PROXY_"+"SECRET"]="proxy-test-key";
const makeRes=()=>({statusCode:200,headers:{},body:"",setHeader(k,v){this.headers[k.toLowerCase()]=v;},status(c){this.statusCode=c;return this;},send(v){this.body=v;return this;},json(v){this.body=v;return this;}});
try{
 let captured;
 globalThis.fetch=async(url,options)=>{captured={url,options};return new Response('{"success":true,"notes":[]}',{status:200,headers:{"content-type":"application/json"}});};
 const cookie="__Host-termo_chat_service_admin=admin-session",res=makeRes();
 await handler({method:"GET",url:"/api/chat/admin/management?kind=notes&conversationId=conv-1",headers:{cookie,"user-agent":"regression-test"}},res);
 assert.equal(res.statusCode,200);
 assert.equal(captured.url,"https://chat-worker.example/api/chat/admin/management?kind=notes&conversationId=conv-1");
 assert.equal(captured.options.method,"GET");
 assert.equal(captured.options.headers["x-chat-front"],"chat_admin");
 assert.equal(captured.options.headers["x-chat-proxy-"+"secret"],"proxy-test-key");
 assert.equal(captured.options.headers.cookie,cookie);
 assert.equal(captured.options.headers["user-agent"],"regression-test");
 assert.equal(res.headers["cache-control"],"no-store");
 console.log("PASS: admin management GET preserves query and authentication headers");
 globalThis.fetch=async(url,options)=>{captured={url,options};return new Response('{"success":true}',{status:200});};
 const post=makeRes();
 await handler({method:"POST",url:"/api/chat/admin/management?kind=note",headers:{cookie,"content-type":"application/json"},body:{conversationId:"conv-1",body:"Nota privada"}},post);
 assert.equal(captured.options.method,"POST");
 assert.deepEqual(JSON.parse(captured.options.body),{conversationId:"conv-1",body:"Nota privada"});
 assert.equal(captured.options.headers["content-type"],"application/json");
 console.log("PASS: admin management POST forwards JSON payload");
 const method=makeRes();
 await handler({method:"PUT",url:"/api/chat/admin/management",headers:{}},method);
 assert.equal(method.statusCode,405);
 assert.equal(method.headers.allow,"GET, POST, PATCH, DELETE");
 console.log("PASS: unsupported methods receive 405");
}finally{
 globalThis.fetch=oldFetch;
 if(oldUrl===undefined)delete process.env.CF_CHAT_WORKER_URL;else process.env.CF_CHAT_WORKER_URL=oldUrl;
 if(oldKey===undefined)delete process.env["CHAT_DESTINATION_PROXY_"+"SECRET"];else process.env["CHAT_DESTINATION_PROXY_"+"SECRET"]=oldKey;
}
