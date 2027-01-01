import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { test } from "node:test";

globalThis.crypto = webcrypto;
const workerText = await readFile(new URL("../cloudflare/chat-worker/worker.js", import.meta.url), "utf8");
const workerModuleText = workerText.replace('import { DurableObject } from "cloudflare:workers";', "class DurableObject {}");
const workerModule = await import("data:text/javascript;base64," + Buffer.from(workerModuleText).toString("base64"));
const { ChatNotificationHub } = workerModule;
const encoder = new TextEncoder();
const b64u = value => Buffer.from(value).toString("base64url");

class MemoryStorage {
  constructor(){ this.values = new Map(); }
  async get(key){ return this.values.get(key); }
  async put(key,value){ this.values.set(key,value); }
  async delete(keys){ for(const key of Array.isArray(keys)?keys:[keys]) this.values.delete(key); }
  async list({prefix=""}={}){ return new Map([...this.values.entries()].filter(([key])=>key.startsWith(prefix))); }
}
function makeHub(env={}){
  const tasks=[];
  const ctx={
    storage:new MemoryStorage(),getWebSockets:()=>[],acceptWebSocket:()=>{},
    waitUntil(promise){tasks.push(promise);}
  };
  return {hub:new ChatNotificationHub(ctx,env),ctx,tasks};
}
async function hkdfExtract(salt,ikm){
  const key=await crypto.subtle.importKey("raw",salt,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC",key,ikm));
}
async function hkdfExpand(prk,info,length){
  const key=await crypto.subtle.importKey("raw",prk,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  let previous=new Uint8Array(0),output=new Uint8Array(0);
  for(let counter=1;output.length<length;counter++){
    previous=new Uint8Array(await crypto.subtle.sign("HMAC",key,new Uint8Array([...previous,...info,counter])));
    output=new Uint8Array([...output,...previous]);
  }
  return output.slice(0,length);
}
async function decryptPushRecord(body,clientKeyPair,authSecret){
  const bytes=new Uint8Array(body),salt=bytes.slice(0,16),recordHeader=bytes.slice(16,21);
  assert.deepEqual([...recordHeader.slice(0,4)],[0,0,16,0]);
  const keyLength=recordHeader[4];assert.equal(keyLength,65);
  const serverPublic=bytes.slice(21,21+keyLength),ciphertext=bytes.slice(21+keyLength);
  const serverKey=await crypto.subtle.importKey("raw",serverPublic,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:serverKey},clientKeyPair.privateKey,256));
  const userPublic=new Uint8Array(await crypto.subtle.exportKey("raw",clientKeyPair.publicKey));
  const authPrk=await hkdfExtract(authSecret,shared);
  const info=new Uint8Array([...encoder.encode("WebPush: info\0"),...userPublic,...serverPublic]);
  const inputKeyMaterial=await hkdfExpand(authPrk,info,32);
  const contentPrk=await hkdfExtract(salt,inputKeyMaterial);
  const cek=await hkdfExpand(contentPrk,encoder.encode("Content-Encoding: aes128gcm\0"),16);
  const nonce=await hkdfExpand(contentPrk,encoder.encode("Content-Encoding: nonce\0"),12);
  const key=await crypto.subtle.importKey("raw",cek,{name:"AES-GCM"},false,["decrypt"]);
  const plaintext=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:nonce,tagLength:128},key,ciphertext));
  assert.equal(plaintext[plaintext.length-1],2);
  return JSON.parse(new TextDecoder().decode(plaintext.slice(0,-1)));
}
async function makeSubscription(endpoint){
  const keyPair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const auth=crypto.getRandomValues(new Uint8Array(16));
  const subscription={
    endpoint,
    keys:{
      p256dh:b64u(await crypto.subtle.exportKey("raw",keyPair.publicKey)),
      auth:b64u(auth)
    }
  };
  return {subscription,keyPair,auth};
}

test("Durable Object stores Push subscriptions outside D1 and sends an encrypted generic alert",async()=>{
  const vapid=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const privateKey=b64u(await crypto.subtle.exportKey("pkcs8",vapid.privateKey));
  const publicKey=b64u(await crypto.subtle.exportKey("raw",vapid.publicKey));
  const {subscription,keyPair,auth}=await makeSubscription("https://fcm.googleapis.com/fcm/send/test-device");
  const {hub,ctx,tasks}=makeHub({CHAT_PUSH_VAPID_PRIVATE_KEY:privateKey,CHAT_PUSH_VAPID_PUBLIC_KEY:publicKey});
  const subscribed=await hub.fetch(new Request("https://do.internal/push/subscribe",{method:"POST",body:JSON.stringify({subscription})}));
  assert.equal(subscribed.status,200);
  assert.equal((await subscribed.json()).active,true);
  assert.equal(ctx.storage.values.size,1);
  const status=await hub.fetch(new Request("https://do.internal/push/status?endpoint="+encodeURIComponent(subscription.endpoint)));
  assert.equal((await status.json()).active,true);

  const originalFetch=globalThis.fetch;let captured=null;
  globalThis.fetch=async(url,options)=>{captured={url:String(url),options};return new Response(null,{status:201});};
  try{
    const broadcast=await hub.fetch(new Request("https://do.internal/broadcast",{method:"POST",body:JSON.stringify({
      targetFront:"units",targetUserId:"unit-1",type:"new_message",conversationId:"conversation-1",messageId:"message-1"
    })}));
    assert.equal(broadcast.status,200);
    await Promise.all(tasks);
  }finally{globalThis.fetch=originalFetch;}
  assert.ok(captured);
  assert.equal(captured.options.headers["Content-Encoding"],"aes128gcm");
  const authHeader=captured.options.headers.Authorization;
  const tokenMatch=authHeader.match(/^vapid t=([^,]+), k=(.+)$/);assert.ok(tokenMatch);
  const [jwtHeader,jwtClaims,jwtSignature]=tokenMatch[1].split(".");
  assert.equal(JSON.parse(Buffer.from(jwtHeader,"base64url").toString()).alg,"ES256");
  assert.equal(JSON.parse(Buffer.from(jwtClaims,"base64url").toString()).aud,"https://fcm.googleapis.com");
  const verifyKey=await crypto.subtle.importKey("raw",await crypto.subtle.exportKey("raw",vapid.publicKey),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  assert.equal(await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},verifyKey,Buffer.from(jwtSignature,"base64url"),encoder.encode(jwtHeader+"."+jwtClaims)),true);
  const plaintext=await decryptPushRecord(captured.options.body,keyPair,auth);
  assert.equal(plaintext.type,"CHAT_NEW_MESSAGE");
  assert.equal(plaintext.front,"units");
  assert.equal(plaintext.messageId,"message-1");
  assert.equal(plaintext.url,"/unidades/");
  assert.equal("messageBody" in plaintext,false);
  assert.equal(ctx.storage.values.size,1);
  const removed=await hub.fetch(new Request("https://do.internal/push/unsubscribe",{method:"POST",body:JSON.stringify({endpoint:subscription.endpoint})}));
  assert.equal(removed.status,200);
  assert.equal((await removed.json()).active,false);
  const inactive=await hub.fetch(new Request("https://do.internal/push/status?endpoint="+encodeURIComponent(subscription.endpoint)));
  assert.equal((await inactive.json()).active,false);
  assert.equal(ctx.storage.values.size,0);
});

test("Push registrations are limited to five devices and invalid endpoints are rejected",async()=>{
  const {hub,ctx}=makeHub();
  const {subscription}=await makeSubscription("https://fcm.googleapis.com/fcm/send/device-0");
  for(let i=0;i<5;i++){
    const copy={...subscription,endpoint:"https://fcm.googleapis.com/fcm/send/device-"+i};
    const response=await hub.fetch(new Request("https://do.internal/push/subscribe",{method:"POST",body:JSON.stringify({subscription:copy})}));
    assert.equal(response.status,200);
  }
  const over=await hub.fetch(new Request("https://do.internal/push/subscribe",{method:"POST",body:JSON.stringify({subscription:{...subscription,endpoint:"https://fcm.googleapis.com/fcm/send/device-6"}})}));
  assert.equal(over.status,429);
  const invalid=await hub.fetch(new Request("https://do.internal/push/subscribe",{method:"POST",body:JSON.stringify({subscription:{...subscription,endpoint:"http://127.0.0.1/admin"}})}));
  assert.equal(invalid.status,400);
  assert.equal(ctx.storage.values.size,5);
});

test("Expired Push endpoints are removed after provider responses 404/410",async()=>{
  const vapid=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const {subscription}=await makeSubscription("https://fcm.googleapis.com/fcm/send/expired");
  const {hub,ctx,tasks}=makeHub({CHAT_PUSH_VAPID_PRIVATE_KEY:b64u(await crypto.subtle.exportKey("pkcs8",vapid.privateKey))});
  await hub.fetch(new Request("https://do.internal/push/subscribe",{method:"POST",body:JSON.stringify({subscription})}));
  const originalFetch=globalThis.fetch;globalThis.fetch=async()=>new Response(null,{status:410});
  try{
    await hub.fetch(new Request("https://do.internal/broadcast",{method:"POST",body:JSON.stringify({
      targetFront:"chat_admin",type:"new_message",conversationId:"conversation-1",messageId:"message-2"
    })}));
    await Promise.all(tasks);
  }finally{globalThis.fetch=originalFetch;}
  assert.equal(ctx.storage.values.size,0);
});

test("Push app base path follows the institutional subpath without broadening Service Worker scope",async()=>{
  const client=await readFile(new URL("../public/shared/chat-push.js",import.meta.url),"utf8");
  const helperStart=client.indexOf("  function resolveAppBasePath(");
  const helperEnd=client.indexOf("\n  const appBasePath=",helperStart);
  assert.ok(helperStart>=0&&helperEnd>helperStart,"The Push client must expose its app base-path resolver.");
  const helperSource=client.slice(helperStart,helperEnd);
  const resolveAppBasePath=new Function(helperSource+"; return resolveAppBasePath;")();
  assert.equal(resolveAppBasePath("/termo-compromisso/unidades/","/shared/chat-push.js"),"/termo-compromisso/");
  assert.equal(resolveAppBasePath("/termo-compromisso","/shared/chat-push.js"),"/termo-compromisso/");
  assert.equal(resolveAppBasePath("/unidades/","/shared/chat-push.js"),"/");
  assert.equal(resolveAppBasePath("/unidades/","/painel/shared/chat-push.js"),"/painel/");
});

test("Browser Push client and Service Worker are event-driven and do not add polling or D1 tables",async()=>{
  const client=await readFile(new URL("../public/shared/chat-push.js",import.meta.url),"utf8");
  const serviceWorker=await readFile(new URL("../public/chat-push-sw.js",import.meta.url),"utf8");
  const worker=await readFile(new URL("../cloudflare/chat-worker/worker.js",import.meta.url),"utf8");
  assert.ok(client.includes('navigator.serviceWorker.register(serviceWorkerUrl,{scope:serviceWorkerScope})'));
  assert.ok(client.includes('navigator.serviceWorker.getRegistration(serviceWorkerScope)'));
  assert.ok(client.includes('navigator.permissions.query({name:"notifications"})'));
  assert.ok(client.includes('window.addEventListener("focus",reconcileBrowserPermission)'));
  assert.equal(client.includes('getRegistration("/")'),false);
  assert.ok(client.includes('"/api/chat/push-subscription"'));
  assert.ok(serviceWorker.includes('self.addEventListener("push"'));
  assert.ok(serviceWorker.includes("showNotification"));
  assert.ok(serviceWorker.includes('new URL("unidades/",self.registration.scope).pathname'));
  assert.ok(serviceWorker.includes('new URL("chat/",self.registration.scope).pathname'));
  assert.equal(client.includes("setInterval("),false);
  assert.equal(serviceWorker.includes("setInterval("),false);
  assert.ok(worker.includes('this.ctx.storage.list({prefix:"push:"})'));
  assert.equal(worker.includes("CREATE TABLE chat_push_subscriptions"),false);
});
