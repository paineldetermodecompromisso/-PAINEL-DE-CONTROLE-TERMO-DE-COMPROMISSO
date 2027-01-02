import { DurableObject } from "cloudflare:workers";
const APP_SESSION_COOKIE = "__Host-termo_session";
const APP_ADMIN_CHAT_COOKIE = "__Host-termo_chat_admin_session";
const CHAT_UNIT_COOKIE = "__Host-termo_chat_service_unit";
const CHAT_ADMIN_COOKIE = "__Host-termo_chat_service_admin";
const CHAT_ADMIN_NAME = "Yuri Cruz";
const CHAT_RETENTION_DAYS = 30;
const CHAT_SESSION_HOURS = 8;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const AUDIO_MAX_BYTES = 12 * 1024 * 1024;
const UPLOAD_TICKET_TTL_SECONDS = 120;
const UPLOAD_FINALIZE_TTL_SECONDS = 30 * 60;
const MEDIA_TICKET_TTL_SECONDS = 10 * 60;
const UNIT_ROLES = new Set(["unit", "operator"]);
const CHAT_FRONTS = new Set(["units", "chat_admin"]);
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const ALLOWED_AUDIO_TYPES = new Set(["audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/aac", "audio/3gpp"]);

class ChatError extends Error {
  constructor(status, code, message, phase) {
    super(message);
    this.status = status;
    this.code = code;
    this.phase = phase;
  }
}

function nowIso() { return new Date().toISOString(); }

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function decodeBase64Url(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
async function chatRealtimeHmacKey(env) {
  const secret = String(env.CHAT_WORKER_PROXY_SECRET || "");
  if (secret.length < 32) throw new Error("Chat proxy secret is unavailable.");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function createAdminRealtimeTicket(env, user) {
  const payload = {
    purpose: "admin-chat-realtime",
    userId: String(user.id),
    sessionId: String(user.chat_session_id),
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    nonce: crypto.randomUUID()
  };
  const encoded = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await chatRealtimeHmacKey(env), new TextEncoder().encode(encoded));
  return encoded + "." + encodeBase64Url(new Uint8Array(signature));
}
async function createUnitRealtimeTicket(env, user) {
  if (!UNIT_ROLES.has(user.role) || !user.unit_code || user.chat_front !== "units") {
    throw new ChatError(403, "CHAT_REALTIME_UNIT_ONLY", "A conexão em tempo real exige uma conta vinculada a uma unidade.", "authorization");
  }
  const payload = {
    purpose: "unit-chat-realtime",
    front: "units",
    userId: String(user.id),
    sessionId: String(user.chat_session_id),
    role: String(user.role),
    unitCode: String(user.unit_code),
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    nonce: crypto.randomUUID()
  };
  const encoded = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await chatRealtimeHmacKey(env), new TextEncoder().encode(encoded));
  return encoded + "." + encodeBase64Url(new Uint8Array(signature));
}
function publishChatRealtimeEvent(env, ctx, targetFront, targetUserId, event) {
  if (!env.CHAT_NOTIFICATIONS || !ctx || typeof ctx.waitUntil !== "function") return;
  if (!["chat_admin", "units"].includes(targetFront)) return;
  if (targetFront === "units" && (!targetUserId || String(targetUserId).length > 128)) return;
  const objectName = targetFront === "units" ? "unit:" + String(targetUserId) : "admin";
  const payload = {
    type: event.type,
    targetFront,
    targetUserId: targetFront === "units" ? String(targetUserId) : null,
    conversationId: String(event.conversationId || ""),
    messageId: event.messageId ? String(event.messageId) : null,
    createdAt: String(event.createdAt || nowIso())
  };
  const notification = env.CHAT_NOTIFICATIONS.getByName(objectName).fetch("https://chat-notifications.internal/broadcast", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  }).catch(error => {
    console.warn("Chat realtime notification failed:", error instanceof Error ? error.message : "unknown error");
  });
  ctx.waitUntil(notification);
}

function isoAfter(seconds) { return new Date(Date.now() + seconds * 1000).toISOString(); }
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}
function randomHex(length = 32) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}
async function sha256(value) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
    .map((value) => value.toString(16).padStart(2, "0")).join("");
}

const CHAT_PUSH_VAPID_PUBLIC_KEY = "BNrxeLy6rgHPiM-WMuXoIVBYXaeFV4I1ot4JdHOdK1oIAnM_ldv9cbCteOmshLQ5bwEVXU7xaQ47c30s7irECJw";
const CHAT_PUSH_VAPID_SUBJECT = "https://paineltermocompromisso.vercel.app/";
const CHAT_PUSH_MAX_SUBSCRIPTIONS = 5;
function concatChatPushBytes(...parts) {
  const output = new Uint8Array(parts.reduce((n,p)=>n+p.length,0)); let offset=0;
  for(const part of parts){output.set(part,offset);offset+=part.length;} return output;
}
async function chatPushHkdfExtract(salt,ikm){
  const key=await crypto.subtle.importKey("raw",salt,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC",key,ikm));
}
async function chatPushHkdfExpand(prk,info,length){
  const key=await crypto.subtle.importKey("raw",prk,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  let previous=new Uint8Array(0),blocks=[],total=0;
  for(let counter=1;total<length;counter++){
    if(counter>255)throw new Error("Web Push HKDF output is too large.");
    previous=new Uint8Array(await crypto.subtle.sign("HMAC",key,concatChatPushBytes(previous,info,Uint8Array.of(counter))));
    blocks.push(previous);total+=previous.length;
  }
  return concatChatPushBytes(...blocks).slice(0,length);
}
function allowedChatPushEndpoint(value){
  try{
    const endpoint=new URL(value),host=endpoint.hostname.toLowerCase();
    return endpoint.protocol==="https:"&&(!endpoint.port||endpoint.port==="443")&&!endpoint.username&&!endpoint.password&&
      (host==="fcm.googleapis.com"||host==="updates.push.services.mozilla.com"||host.endsWith(".push.services.mozilla.com")||
       host==="web.push.apple.com"||host==="notify.windows.com"||host.endsWith(".notify.windows.com"));
  }catch(_){return false;}
}
async function createChatPushVapidToken(audience,env){
  const privateKeyValue=String(env.CHAT_PUSH_VAPID_PRIVATE_KEY||"");
  if(!privateKeyValue)throw new Error("Chat Push VAPID private key is not configured.");
  const publicKey=String(env.CHAT_PUSH_VAPID_PUBLIC_KEY||CHAT_PUSH_VAPID_PUBLIC_KEY);
  const header=encodeBase64Url(new TextEncoder().encode(JSON.stringify({typ:"JWT",alg:"ES256"})));
  const claims=encodeBase64Url(new TextEncoder().encode(JSON.stringify({aud:audience,exp:Math.floor(Date.now()/1000)+43200,sub:CHAT_PUSH_VAPID_SUBJECT})));
  const signingInput=header+"."+claims;
  const key=await crypto.subtle.importKey("pkcs8",decodeBase64Url(privateKeyValue),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(signingInput));
  return {token:signingInput+"."+encodeBase64Url(new Uint8Array(signature)),publicKey};
}
async function sendChatWebPush(subscription,payload,env){
  const endpoint=new URL(subscription.endpoint);
  if(!allowedChatPushEndpoint(endpoint.href))throw new Error("Web Push endpoint is not allowed.");
  const userPublicKey=decodeBase64Url(subscription.keys.p256dh),authSecret=decodeBase64Url(subscription.keys.auth);
  if(userPublicKey.length!==65||authSecret.length!==16)throw new Error("Web Push subscription keys are invalid.");
  const serverKeyPair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const serverPublicKey=new Uint8Array(await crypto.subtle.exportKey("raw",serverKeyPair.publicKey));
  const importedUserKey=await crypto.subtle.importKey("raw",userPublicKey,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const sharedSecret=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:importedUserKey},serverKeyPair.privateKey,256));
  const authPrk=await chatPushHkdfExtract(authSecret,sharedSecret);
  const info=concatChatPushBytes(new TextEncoder().encode("WebPush: info\0"),userPublicKey,serverPublicKey);
  const inputKeyMaterial=await chatPushHkdfExpand(authPrk,info,32);
  const salt=crypto.getRandomValues(new Uint8Array(16)),contentPrk=await chatPushHkdfExtract(salt,inputKeyMaterial);
  const contentKey=await chatPushHkdfExpand(contentPrk,new TextEncoder().encode("Content-Encoding: aes128gcm\0"),16);
  const nonce=await chatPushHkdfExpand(contentPrk,new TextEncoder().encode("Content-Encoding: nonce\0"),12);
  const aesKey=await crypto.subtle.importKey("raw",contentKey,{name:"AES-GCM"},false,["encrypt"]);
  const plaintext=concatChatPushBytes(new TextEncoder().encode(JSON.stringify(payload)),Uint8Array.of(2));
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,tagLength:128},aesKey,plaintext));
  const body=concatChatPushBytes(salt,Uint8Array.of(0,0,16,0,serverPublicKey.length),serverPublicKey,ciphertext);
  const vapid=await createChatPushVapidToken(endpoint.origin,env);
  return fetch(endpoint.href,{method:"POST",headers:{
    Authorization:"vapid t="+vapid.token+", k="+vapid.publicKey,
    "Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream",TTL:"86400",Urgency:"high"
  },body});
}
async function sendChatPushNotifications(hub,payload){
  const env=hub.env||{};if(!env.CHAT_PUSH_VAPID_PRIVATE_KEY)return {sent:0,skipped:true};
  const subscriptions=await hub.ctx.storage.list({prefix:"push:"});let sent=0;
  await Promise.all([...subscriptions.entries()].map(async([key,subscription])=>{
    try{
      const response=await sendChatWebPush(subscription,payload,env);
      if(response.status===404||response.status===410){await hub.ctx.storage.delete(key);return;}
      if(response.ok)sent++;else console.warn("Chat Web Push provider rejected a notification:",response.status);
    }catch(error){console.warn("Chat Web Push delivery failed:",error instanceof Error?error.message:"unknown error");}
  }));
  return {sent,skipped:false};
}

function parseCookies(request) {
  const raw = request.headers.get("cookie") || "";
  const parsed = {};
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    try { parsed[name] = decodeURIComponent(part.slice(index + 1).trim()); }
    catch { parsed[name] = ""; }
  }
  return parsed;
}
function cookieHeader(name, value, maxAge) {
  return name + "=" + encodeURIComponent(value) + "; Path=/; Max-Age=" + maxAge + "; Secure; HttpOnly; SameSite=Lax";
}
function expectedChatCookie(front) {
  return front === "chat_admin" ? CHAT_ADMIN_COOKIE : CHAT_UNIT_COOKIE;
}
function expectedAppCookie(front) {
  return front === "chat_admin" ? APP_ADMIN_CHAT_COOKIE : APP_SESSION_COOKIE;
}
function safeFilename(value) {
  const name = String(value || "arquivo").replace(/[\\/\u0000-\u001f\u007f-\u009f]/g, "_").trim().slice(0, 180);
  return name || "arquivo";
}
function diagnostic(request, details = {}) {
  const url = new URL(request.url);
  const safePath = url.pathname
    .replace(new RegExp("^/api/chat/upload/[a-f0-9]{64}$", "i"), "/api/chat/upload/[ticket]")
    .replace(new RegExp("^/api/chat/media/[a-f0-9]{64}$", "i"), "/api/chat/media/[ticket]");
  const appFront = request.headers.get("x-app-front") || null;
  const chatFront = request.headers.get("x-chat-front") || url.searchParams.get("front") || null;
  const record = {
    event: "chat_diagnostic",
    endpoint: safePath,
    method: request.method,
    appFront,
    chatFront,
    profile: details.profile || null,
    expectedCookie: details.expectedCookie || null,
    cookiePresent: details.cookiePresent === true,
    sessionFound: details.sessionFound === true,
    step: details.step || "request",
    status: details.status || 0,
    code: details.code || null,
    rayId: request.headers.get("cf-ray") || null,
    requestId: details.requestId || request.headers.get("cf-ray") || null,
    r2Outcome: details.r2Outcome || null,
    d1Outcome: details.d1Outcome || null,
    cleanupOutcome: details.cleanupOutcome || null,
    errorName: details.errorName || null,
    errorMessage: details.errorMessage || null,
    d1ErrorName: details.d1ErrorName || null,
    d1ErrorMessage: details.d1ErrorMessage || null,
    cleanupErrorName: details.cleanupErrorName || null,
    cleanupErrorMessage: details.cleanupErrorMessage || null,
    bytesReceived: Number.isFinite(details.bytesReceived) ? details.bytesReceived : null,
    expectedBytes: Number.isFinite(details.expectedBytes) ? details.expectedBytes : null,
  };
  const line = JSON.stringify(record);
  if (details.level === "error") console.error(line);
  else if (details.level === "info") console.info(line);
  else console.warn(line);
}

const CHAT_MAINTENANCE_STORAGE_KEY = "chat_d1_quota_maintenance";

function detectD1QuotaType(error) {
  const messages=[];
  let current=error,depth=0;
  while(current&&depth<4){
    messages.push(String(current.message||current));
    current=current.cause;
    depth++;
  }
  const message=messages.join(" ");
  if(/Your account has exceeded D1's free tier daily row read limit/i.test(message))return "rows_read";
  if(/Your account has exceeded D1's free tier daily row write limit/i.test(message))return "rows_written";
  return null;
}
function nextD1DailyReset(now=new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString();
}
let chatMaintenanceCache={state:null,checkedAt:0};
async function readChatMaintenance(env,force=false) {
  const now=Date.now();
  if(chatMaintenanceCache.state&&chatMaintenanceCache.state.resetAt&&now>=Date.parse(chatMaintenanceCache.state.resetAt))chatMaintenanceCache={state:null,checkedAt:0};
  if(!force&&now-chatMaintenanceCache.checkedAt<5000){
    return chatMaintenanceCache.state&&chatMaintenanceCache.state.active?chatMaintenanceCache.state:null;
  }
  if(!env.CHAT_NOTIFICATIONS)return null;
  try{
    const response=await env.CHAT_NOTIFICATIONS.getByName("maintenance").fetch("https://chat-notifications.internal/maintenance/status");
    if(!response.ok)return null;
    const data=await response.json().catch(()=>({}));
    const state=data.maintenance&&data.maintenance.active?data.maintenance:null;
    chatMaintenanceCache={state,checkedAt:now};
    return state;
  }catch(_){return null;}
}
async function activateChatMaintenance(env,error) {
  const quotaType=detectD1QuotaType(error);
  if(!quotaType)return null;
  const now=new Date();
  const fallback={active:true,quotaTypes:[quotaType],detectedAt:now.toISOString(),resetAt:nextD1DailyReset(now)};
  if(!env.CHAT_NOTIFICATIONS){
    chatMaintenanceCache={state:fallback,checkedAt:now.getTime()};
    return fallback;
  }
  try{
    const response=await env.CHAT_NOTIFICATIONS.getByName("maintenance").fetch("https://chat-notifications.internal/maintenance/activate",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({quotaType,detectedAt:fallback.detectedAt,resetAt:fallback.resetAt})
    });
    const data=await response.json().catch(()=>({}));
    const state=response.ok&&data.maintenance?data.maintenance:fallback;
    chatMaintenanceCache={state,checkedAt:now.getTime()};
    return state;
  }catch(_){
    chatMaintenanceCache={state:fallback,checkedAt:now.getTime()};
    return fallback;
  }
}
function chatMaintenanceResponse(maintenance,headers={},includeDetails=false) {
  const state=maintenance||{active:true,quotaTypes:[],resetAt:null};
  const visibleState=includeDetails?state:{active:true,resetAt:state.resetAt||null};
  return json({
    success:false,
    error:"O atendimento está temporariamente indisponível.",
    code:"CHAT_MAINTENANCE",
    maintenance:visibleState
  },503,headers);
}

function safeUploadError(error, ticket = null) {
  const errorName = String(error && error.name || "Error").slice(0, 120);
  let errorMessage = String(error && error.message || error || "Erro desconhecido");
  if (ticket && ticket.object_key) errorMessage = errorMessage.split(ticket.object_key).join("[object_key]");
  errorMessage = errorMessage
    .replace(/[a-f0-9]{64}/gi, "[redacted]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 500);
  return { errorName, errorMessage };
}

async function markUploadTicketFailed(env, tokenHash) {
  try {
    const result = await env.DB.prepare(`
      UPDATE chat_upload_tickets SET failed_at=COALESCE(failed_at,?)
      WHERE ticket_hash=? AND consumed_at IS NOT NULL AND uploaded_at IS NULL AND failed_at IS NULL
    `).bind(nowIso(), tokenHash).run();
    const changes = Number(result.meta?.changes || 0);
    return { outcome: changes === 1 ? "marked_failed" : "no_row_changed", changes };
  } catch (error) {
    return { outcome: "update_failed", ...safeUploadError(error) };
  }
}

async function cleanupTicketObject(env, ticket, tokenHash) {
  try {
    const object = await env.CHAT_MEDIA.head(ticket.object_key);
    if (!object) return { outcome: "not_present" };
    const metadata = object.customMetadata || {};
    const belongsToTicket = metadata.uploadTicketHash === tokenHash &&
      metadata.conversationId === ticket.conversation_id &&
      metadata.uploaderId === ticket.user_id;
    if (!belongsToTicket) return { outcome: "ownership_not_confirmed" };
    await env.CHAT_MEDIA.delete(ticket.object_key);
    return { outcome: "deleted" };
  } catch (error) {
    return { outcome: "cleanup_failed", ...safeUploadError(error, ticket) };
  }
}
function fail(status, code, message, phase, request, details = {}) {
  diagnostic(request, { ...details, step: phase, status, code });
  return json({ success: false, error: message, code, phase }, status);
}
async function proxyAuthorized(request, env) {
  const expected = String(env.CHAT_WORKER_PROXY_SECRET || "");
  const supplied = String(request.headers.get("x-chat-proxy-secret") || "");
  if (!expected || !supplied) return false;
  const [a, b] = await Promise.all([sha256(expected), sha256(supplied)]);
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}
function userPayload(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name || user.username,
    role: user.role,
    unitCode: user.unit_code || null,
    unitName: user.unit_name || null,
    mustChangePassword: !!user.must_change_password,
  };
}

async function getApplicationSession(request, env, front) {
  const cookieName = expectedAppCookie(front);
  const token = parseCookies(request)[cookieName] || "";
  if (!token) {
    diagnostic(request, { expectedCookie: cookieName, cookiePresent: false, sessionFound: false, step: "app_session_cookie", status: 401, code: "APP_SESSION_COOKIE_MISSING" });
    throw new ChatError(401, "APP_SESSION_COOKIE_MISSING", "A sessão principal não foi encontrada. Entre novamente no sistema.", "app_session");
  }
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`
    SELECT s.user_id AS session_user_id, s.expires_at, u.id, u.username, u.display_name, u.role,
           u.unit_code, u.active, u.must_change_password, units.name AS unit_name
    FROM web_sessions s
    JOIN users u ON u.id=s.user_id
    LEFT JOIN units ON units.code=u.unit_code
    WHERE s.token_hash=? AND s.expires_at>? AND u.active=1
  `).bind(tokenHash, nowIso()).first();
  if (!row) {
    diagnostic(request, { expectedCookie: cookieName, cookiePresent: true, sessionFound: false, step: "app_session_lookup", status: 401, code: "APP_SESSION_NOT_FOUND" });
    throw new ChatError(401, "APP_SESSION_NOT_FOUND", "A sessão principal expirou ou foi encerrada. Entre novamente no sistema.", "app_session");
  }
  if (row.must_change_password) {
    diagnostic(request, { expectedCookie: cookieName, cookiePresent: true, sessionFound: true, profile: row.role, step: "app_password_change_required", status: 428, code: "PASSWORD_CHANGE_REQUIRED" });
    throw new ChatError(428, "PASSWORD_CHANGE_REQUIRED", "Atualize sua senha antes de usar o chat.", "app_session");
  }
  if (front === "chat_admin" && row.role !== "super_admin") {
    throw new ChatError(403, "CHAT_ADMIN_ROLE_REQUIRED", "A Central do Chat é exclusiva da conta superadministradora.", "authorization");
  }
  if (front === "units" && (!UNIT_ROLES.has(row.role) || !row.unit_code)) {
    throw new ChatError(403, "CHAT_UNIT_ROLE_REQUIRED", "O chat operacional é exclusivo das contas vinculadas a uma unidade.", "authorization");
  }
  diagnostic(request, { expectedCookie: cookieName, cookiePresent: true, sessionFound: true, profile: row.role, step: "app_session_validated", status: 200 });
  return row;
}

async function getSignedChatIdentity(request, env, front, persist=true) {
  const parts=String(request.headers.get("x-chat-identity-token")||"").split(".");
  if(parts.length!==2)throw new ChatError(401,"CHAT_IDENTITY_TOKEN_MISSING","Renove a identidade principal.","identity");
  let c;
  try {
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.CHAT_IDENTITY_TOKEN_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("HMAC",key,decodeBase64Url(parts[1]),new TextEncoder().encode(parts[0])))throw 0;
    c=JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
  } catch (_) { throw new ChatError(401,"CHAT_IDENTITY_TOKEN_INVALID","Identidade principal inválida.","identity"); }
  const now=Math.floor(Date.now()/1000);
  if(c.purpose!=="chat-identity"||c.front!==front||!c.userId||!c.username||!c.role||!Number.isFinite(c.issuedAt)||!Number.isFinite(c.expiresAt)||c.issuedAt>now+30||c.expiresAt<=now||c.expiresAt-c.issuedAt>300||c.mustChangePassword)throw new ChatError(401,"CHAT_IDENTITY_TOKEN_EXPIRED","Renove a identidade principal.","identity");
  if((front==="chat_admin"&&c.role!=="super_admin")||(front==="units"&&(!UNIT_ROLES.has(c.role)||!c.unitCode||!c.unitName)))throw new ChatError(403,"CHAT_IDENTITY_ROLE_INVALID","Perfil sem acesso a esta área.","authorization");
  const u={id:String(c.userId),username:String(c.username),display_name:String(c.displayName||c.username),role:String(c.role),unit_code:c.unitCode?String(c.unitCode):null,unit_name:c.unitName?String(c.unitName):null,active:1,must_change_password:0,identity_expires_at:new Date(c.expiresAt*1000).toISOString()};
  if(persist){
    if(u.unit_code)await env.DB.prepare("INSERT INTO units(code,name,active) VALUES(?,?,1) ON CONFLICT(code) DO UPDATE SET name=excluded.name,active=1 WHERE units.name IS NOT excluded.name OR units.active<>1").bind(u.unit_code,u.unit_name||u.unit_code).run();
    await env.DB.prepare("INSERT INTO users(id,username,display_name,role,unit_code,active,must_change_password) VALUES(?,?,?,?,?,1,0) ON CONFLICT(id) DO UPDATE SET username=excluded.username,display_name=excluded.display_name,role=excluded.role,unit_code=excluded.unit_code,active=1,must_change_password=0 WHERE users.username IS NOT excluded.username OR users.display_name IS NOT excluded.display_name OR users.role IS NOT excluded.role OR users.unit_code IS NOT excluded.unit_code OR users.active<>1 OR users.must_change_password<>0").bind(u.id,u.username,u.display_name,u.role,u.unit_code).run();
  }
  return u;
}
async function bootstrapChatSession(request, env) {
  const front=request.headers.get("x-app-front")||"";
  if(!CHAT_FRONTS.has(front))throw new ChatError(400,"CHAT_FRONT_INVALID","Área de autenticação do chat inválida.","front");
  const identityMode=!!env.CHAT_IDENTITY_TOKEN_SECRET;
  const appUser=identityMode?await getSignedChatIdentity(request,env,front):await getApplicationSession(request,env,front);
  const serviceCookie=expectedChatCookie(front),existingToken=parseCookies(request)[serviceCookie]||"";
  if(existingToken){
    const hash=await sha256(existingToken),col=identityMode?"cs.identity_expires_at,":"";
    const row=await env.DB.prepare("SELECT cs.user_id,cs.front,cs.user_role AS session_role,cs.unit_code AS session_unit,cs.expires_at,"+col+"u.id,u.username,u.display_name,u.role,u.unit_code,units.name AS unit_name FROM chat_sessions cs JOIN users u ON u.id=cs.user_id LEFT JOIN units ON units.code=u.unit_code WHERE cs.token_hash=? AND cs.expires_at>? AND u.active=1").bind(hash,nowIso()).first();
    if(row&&row.user_id===appUser.id&&row.front===front&&row.role===appUser.role&&row.session_role===appUser.role&&(row.unit_code||"")===(appUser.unit_code||"")&&(row.session_unit||"")===(appUser.unit_code||"")&&(!identityMode||Date.parse(row.identity_expires_at||"")>Date.now())){
      if(identityMode)await env.DB.prepare("UPDATE chat_sessions SET identity_expires_at=?,last_seen_at=? WHERE token_hash=?").bind(appUser.identity_expires_at,nowIso(),hash).run();
      return json({success:true,user:userPayload(row),session:"reused"});
    }
  }
  const token=randomHex(32),created=nowIso(),hash=await sha256(token);
  if(identityMode)await env.DB.prepare("INSERT INTO chat_sessions(id,user_id,token_hash,front,user_role,unit_code,expires_at,identity_expires_at,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),appUser.id,hash,front,appUser.role,appUser.unit_code||null,isoAfter(CHAT_SESSION_HOURS*3600),appUser.identity_expires_at,created,created).run();
  else await env.DB.prepare("INSERT INTO chat_sessions(id,user_id,token_hash,front,user_role,unit_code,expires_at,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),appUser.id,hash,front,appUser.role,appUser.unit_code||null,isoAfter(CHAT_SESSION_HOURS*3600),created,created).run();
  diagnostic(request,{expectedCookie:serviceCookie,cookiePresent:false,sessionFound:true,profile:appUser.role,step:"chat_session_created",status:200});
  return json({success:true,user:userPayload(appUser),session:"created"},200,{"set-cookie":cookieHeader(serviceCookie,token,CHAT_SESSION_HOURS*3600)});
}
async function getChatSession(request, env) {
  const url = new URL(request.url);
  const front = request.headers.get("x-chat-front") || url.searchParams.get("front") || "";
  if (!CHAT_FRONTS.has(front)) throw new ChatError(400, "CHAT_FRONT_REQUIRED", "Informe a área do chat.", "front");
  const cookieName = expectedChatCookie(front);
  const token = parseCookies(request)[cookieName] || "";
  if (!token) {
    diagnostic(request, { expectedCookie: cookieName, cookiePresent: false, sessionFound: false, step: "chat_session_cookie", status: 401, code: "CHAT_SESSION_COOKIE_MISSING" });
    throw new ChatError(401, "CHAT_SESSION_EXPIRED", "A sessão do chat expirou. O painel principal continuará conectado.", "chat_session");
  }
  const hash = await sha256(token);
  const identityMode=!!env.CHAT_IDENTITY_TOKEN_SECRET,identityCol=identityMode?"cs.identity_expires_at,":"",identityWhere=identityMode?" AND cs.identity_expires_at>?":"";
  const user=await env.DB.prepare("SELECT cs.id AS chat_session_id,cs.front,cs.user_role AS session_role,cs.unit_code AS session_unit,cs.expires_at,"+identityCol+"cs.last_seen_at,u.id,u.username,u.display_name,u.role,u.unit_code,u.active,u.must_change_password,units.name AS unit_name FROM chat_sessions cs JOIN users u ON u.id=cs.user_id LEFT JOIN units ON units.code=u.unit_code WHERE cs.token_hash=? AND cs.front=? AND cs.expires_at>? AND u.active=1"+identityWhere).bind(...(identityMode?[hash,front,nowIso(),nowIso()]:[hash,front,nowIso()])).first();
  if (user && user.must_change_password) {
    diagnostic(request, { expectedCookie: cookieName, cookiePresent: true, sessionFound: true, profile: user.role, step: "chat_password_change_required", status: 428, code: "PASSWORD_CHANGE_REQUIRED" });
    throw new ChatError(428, "PASSWORD_CHANGE_REQUIRED", "Atualize sua senha principal para continuar usando o chat.", "chat_session");
  }
  if (!user || user.role !== user.session_role || (user.unit_code || "") !== (user.session_unit || "") ||
      (front === "chat_admin" && user.role !== "super_admin") ||
      (front === "units" && (!UNIT_ROLES.has(user.role) || !user.unit_code))) {
    diagnostic(request, { expectedCookie: cookieName, cookiePresent: true, sessionFound: false, profile: user?.role, step: "chat_session_lookup", status: 401, code: "CHAT_SESSION_NOT_FOUND" });
    throw new ChatError(401, "CHAT_SESSION_EXPIRED", "A sessão do chat expirou ou não corresponde ao perfil atual. O painel principal continuará conectado.", "chat_session");
  }
  const lastSeen = Date.parse(user.last_seen_at || "");
  if (!Number.isFinite(lastSeen) || Date.now() - lastSeen >= 15 * 60 * 1000) {
    await env.DB.prepare("UPDATE chat_sessions SET last_seen_at=? WHERE id=?").bind(nowIso(), user.chat_session_id).run();
  }
  diagnostic(request, { expectedCookie: cookieName, cookiePresent: true, sessionFound: true, profile: user.role, step: "chat_session_validated", status: 200 });
  return { ...user, chat_front: front };
}

async function findExistingChatConversation(env, user) {
  if (user.role === "super_admin") return null;
  if (!UNIT_ROLES.has(user.role) || !user.unit_code) return null;
  const row = await env.DB.prepare("SELECT * FROM chat_conversations WHERE user_id=?").bind(user.id).first();
  if (row && (row.user_role !== user.role || row.unit_code !== user.unit_code)) {
    throw new ChatError(409, "CHAT_CONVERSATION_IDENTITY_MISMATCH", "O vínculo da conversa não corresponde à conta e à unidade autenticadas. O histórico foi preservado.", "conversation");
  }
  return row || null;
}

async function chatConversation(env, user) {
  if (user.role === "super_admin") return null;
  if (!UNIT_ROLES.has(user.role) || !user.unit_code) return null;
  let row = await findExistingChatConversation(env, user);
  if (row) return row;
  const id = crypto.randomUUID();
  const createdAt = nowIso();
  const name = user.unit_name || user.display_name || user.username;
  await env.DB.prepare("INSERT OR IGNORE INTO chat_conversations(id,user_id,user_role,user_name,unit_code,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .bind(id, user.id, user.role, name, user.unit_code, createdAt, createdAt).run();
  row = await findExistingChatConversation(env, user);
  if (!row) throw new ChatError(409, "CHAT_CONVERSATION_CREATE_FAILED", "Não foi possível iniciar a conversa desta unidade.", "conversation");
  return row;
}

async function requireConversation(env, user, conversationId) {
  if (!conversationId) return null;
  if (user.role === "super_admin") {
    return await env.DB.prepare(`
      SELECT * FROM chat_conversations
      WHERE id=? AND user_role IN ('unit','operator') AND unit_code IS NOT NULL
    `).bind(conversationId).first();
  }
  if (!UNIT_ROLES.has(user.role) || !user.unit_code) return null;
  return await env.DB.prepare(`
    SELECT * FROM chat_conversations
    WHERE id=? AND user_id=? AND user_role=? AND unit_code=?
  `).bind(conversationId, user.id, user.role, user.unit_code).first();
}

async function listMessages(env, conversationId, cursor = null) {
  let result;
  if (cursor?.createdAt) {
    result = await env.DB.prepare(`
      SELECT * FROM chat_messages
      WHERE conversation_id=?
        AND (created_at>? OR (created_at=? AND id>?))
      ORDER BY created_at,id LIMIT 200
    `).bind(conversationId, cursor.createdAt, cursor.createdAt, cursor.id || "").all();
  } else {
    result = await env.DB.prepare(`
      SELECT * FROM chat_messages
      WHERE conversation_id=?
      ORDER BY created_at DESC,id DESC LIMIT 200
    `).bind(conversationId).all();
  }
  const messages = cursor?.createdAt ? (result.results || []) : (result.results || []).reverse();
  if (!messages.length) return messages;
  const attachmentMessageIds = JSON.stringify(messages.map((message) => message.id));
  const attachments = await env.DB.prepare(
    "SELECT id,message_id,conversation_id,mime_type,filename,size_bytes FROM chat_attachments WHERE message_id IN (SELECT value FROM json_each(?1)) ORDER BY created_at,id"
  ).bind(attachmentMessageIds).all();
  const grouped = new Map();
  for (const attachment of attachments.results || []) {
    if (!grouped.has(attachment.message_id)) grouped.set(attachment.message_id, []);
    grouped.get(attachment.message_id).push(attachment);
  }
  for (const message of messages) message.attachments = grouped.get(message.id) || [];
  return messages;
}

// A confirmação de entrega/leitura só toca nas mensagens que chegaram nesta resposta.
// Polls sem mensagens novas não executam UPDATEs.
async function markMessagesDeliveredAndRead(env, user, conversation, messages, markRead) {
  const isAdmin = user.role === "super_admin";
  const incoming = messages.filter(message => isAdmin
    ? message.sender_role === "unit" || message.sender_role === "operator"
    : message.sender_role === "super_admin");
  if (!incoming.length) return false;
  const changed = incoming.some(message => !message.delivered_at || (markRead && !message.read_at));
  if (!changed) return false;
  const ids = incoming.map(message => message.id);
  const now = nowIso();
  const senderFilter = isAdmin
    ? "sender_role IN ('unit','operator')"
    : "sender_role='super_admin'";
  const updateResult = await env.DB.prepare(`
    UPDATE chat_messages
    SET delivered_at=COALESCE(delivered_at,?1),
        read_at=CASE WHEN ?2=1 THEN COALESCE(read_at,?1) ELSE read_at END
    WHERE conversation_id=?3 AND ${senderFilter}
      AND id IN (SELECT value FROM json_each(?4))
      AND (delivered_at IS NULL OR (?2=1 AND read_at IS NULL))
  `).bind(now, markRead ? 1 : 0, conversation.id, JSON.stringify(ids)).run();
  if (Number(updateResult.meta?.changes || 0) === 0) return false;
  for (const message of incoming) {
    message.delivered_at = message.delivered_at || now;
    if (markRead) message.read_at = message.read_at || now;
  }
  return true;
}

// Atualizações de ✓✓ são buscadas por cursor e índice, sem recarregar o histórico.
async function listMessageStatusUpdates(env, conversationId, senderRole, after, through) {
  const result = await env.DB.prepare(`
    SELECT id,delivered_at,read_at
    FROM chat_messages
    WHERE conversation_id=? AND sender_role=?
      AND (
        (delivered_at IS NOT NULL AND delivered_at>=? AND delivered_at<=?)
        OR (read_at IS NOT NULL AND read_at>=? AND read_at<=?)
      )
    ORDER BY COALESCE(read_at,delivered_at),id
    LIMIT 500
  `).bind(conversationId, senderRole, after, through, after, through).all();
  return result.results || [];
}

function uploadType(type, mimeType) {
  if (type === "image") return ALLOWED_IMAGE_TYPES.has(mimeType);
  if (type === "audio") return ALLOWED_AUDIO_TYPES.has(mimeType);
  return false;
}

async function createUploadTicket(request, env, user, url) {
  const body = await request.json().catch(() => ({}));
  const type = String(body.type || "");
  const mimeType = String(body.mimeType || "").split(";")[0].toLowerCase();
  const size = Number(body.size);
  const conversationId = String(body.conversationId || "");
  if (!["image", "audio"].includes(type) || !uploadType(type, mimeType)) {
    throw new ChatError(415, "CHAT_UPLOAD_TYPE_NOT_ALLOWED", "Formato de arquivo não permitido.", "upload_authorization");
  }
  const limit = type === "image" ? IMAGE_MAX_BYTES : AUDIO_MAX_BYTES;
  if (!Number.isSafeInteger(size) || size < 1 || size > limit) {
    throw new ChatError(413, "CHAT_UPLOAD_SIZE_LIMIT", "Arquivo excede o limite permitido para este tipo de mídia.", "upload_authorization");
  }
  const conversation = await requireConversation(env, user, conversationId);
  if (!conversation) throw new ChatError(403, "CHAT_UPLOAD_CONVERSATION_FORBIDDEN", "Você não tem acesso a esta conversa.", "upload_authorization");

  const token = randomHex(32);
  const objectKey = "chat/" + conversation.id + "/" + crypto.randomUUID();
  const createdAt = nowIso();
  await env.DB.prepare(`
    INSERT INTO chat_upload_tickets(
      ticket_hash,user_id,conversation_id,object_key,mime_type,filename,size_bytes,
      upload_expires_at,expires_at,created_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?)
  `).bind(
    await sha256(token), user.id, conversation.id, objectKey, mimeType,
    safeFilename(body.filename), size, isoAfter(UPLOAD_TICKET_TTL_SECONDS),
    isoAfter(UPLOAD_FINALIZE_TTL_SECONDS), createdAt
  ).run();

  return json({
    success: true,
    file: { key: objectKey, filename: safeFilename(body.filename), size, type: mimeType },
    uploadUrl: new URL("/api/chat/upload/" + token, url.origin).toString(),
    expiresIn: UPLOAD_TICKET_TTL_SECONDS,
  });
}

function allowedOrigin(origin) {
  if (!origin) return false;
  return origin === "https://paineltermocompromisso.vercel.app" ||
    /^https:\/\/paineltermocompromisso-[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
    origin === "https://painel-termo-compromisso.vercel.app" ||
    /^https:\/\/painel-termo-compromisso-[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
    origin === "https://www.supervisaodemonitoramento.com.br" ||
    origin === "https://supervisaodemonitoramento.com.br" ||
    origin === "http://localhost:3000";
}
function directCorsHeaders(origin) {
  if (!allowedOrigin(origin)) return { vary: "Origin" };
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, HEAD, PUT, OPTIONS",
    "access-control-allow-headers": "Content-Type, Range",
    "access-control-max-age": "600",
    "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges, X-Chat-Request-Id",
    "vary": "Origin",
  };
}
async function receiveDirectUpload(request, env, token) {
  const origin = request.headers.get("origin") || "";
  const cors = directCorsHeaders(origin);
  const requestId = request.headers.get("cf-ray") || crypto.randomUUID();
  const responseHeaders = { ...cors, "x-chat-request-id": requestId };
  const respond = (body, status) => json(body, status, responseHeaders);
  if (!allowedOrigin(origin)) return respond({ success: false, error: "Origem não autorizada.", code: "CHAT_UPLOAD_ORIGIN_FORBIDDEN" }, 403);

  const tokenHash = await sha256(token);
  const ticket = await env.DB.prepare(`
    SELECT * FROM chat_upload_tickets
    WHERE ticket_hash=? AND consumed_at IS NULL AND uploaded_at IS NULL AND upload_expires_at>?
  `).bind(tokenHash, nowIso()).first();
  if (!ticket) return respond({ success: false, error: "Autorização de upload inválida, expirada ou já utilizada.", code: "CHAT_UPLOAD_TICKET_INVALID" }, 410);
  const receivedType = String(request.headers.get("content-type") || "").split(";")[0].toLowerCase();
  if (receivedType !== ticket.mime_type) return respond({ success: false, error: "O tipo do arquivo não corresponde à autorização emitida.", code: "CHAT_UPLOAD_MIME_MISMATCH" }, 415);
  if (!request.body) return respond({ success: false, error: "O corpo do arquivo não foi recebido.", code: "CHAT_UPLOAD_BODY_MISSING" }, 400);
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength && declaredLength !== Number(ticket.size_bytes)) {
    return respond({ success: false, error: "O tamanho recebido não corresponde ao tamanho autorizado.", code: "CHAT_UPLOAD_SIZE_MISMATCH" }, 400);
  }

  let consumed;
  try {
    consumed = await env.DB.prepare(`
      UPDATE chat_upload_tickets SET consumed_at=?
      WHERE ticket_hash=? AND consumed_at IS NULL AND uploaded_at IS NULL AND upload_expires_at>?
    `).bind(nowIso(), tokenHash, nowIso()).run();
  } catch (error) {
    if(detectD1QuotaType(error))throw error;
    const info = safeUploadError(error, ticket);
    diagnostic(request, {
      requestId, step: "ticket_consume", status: 502, code: "CHAT_UPLOAD_TICKET_CONSUME_FAILED",
      r2Outcome: "not_started", d1Outcome: "consume_failed", errorName: info.errorName,
      errorMessage: info.errorMessage, level: "error",
    });
    return respond({ success: false, error: "Não foi possível reservar a autorização de envio. Gere uma nova autorização e tente novamente.", code: "CHAT_UPLOAD_TICKET_CONSUME_FAILED", phase: "ticket_consume" }, 502);
  }
  if (Number(consumed.meta?.changes || 0) !== 1) {
    return respond({ success: false, error: "Esta autorização de upload já foi utilizada.", code: "CHAT_UPLOAD_TICKET_REPLAY" }, 409);
  }

  let total = 0;
  const expectedSize = Number(ticket.size_bytes);
  let streamFailure = null;
  const counter = new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > expectedSize) {
        streamFailure = new ChatError(413, "CHAT_UPLOAD_SIZE_LIMIT", "Arquivo excede o tamanho autorizado.", "upload_stream");
        throw streamFailure;
      }
      controller.enqueue(chunk);
    },
    flush() {
      if (total !== expectedSize) {
        streamFailure = new ChatError(400, "CHAT_UPLOAD_SIZE_MISMATCH", "O arquivo recebido está incompleto.", "upload_stream");
        throw streamFailure;
      }
    },
  });

  let fixedLength = null;
  let sourceStream = null;
  let sourceReader = null;
  let fixedWriter = null;
  let putStarted = false;
  let putResult = null;
  let pipeResult = null;
  let primaryFailure = null;
  let streamsSettlement = null;
  let locksReleased = false;

  const rememberFailure = (kind, error) => {
    if (!primaryFailure) primaryFailure = { kind, error };
    return primaryFailure;
  };

  const releaseLocks = () => {
    if (locksReleased) return;
    locksReleased = true;
    try { sourceReader?.releaseLock(); } catch (_) {}
    try { fixedWriter?.releaseLock(); } catch (_) {}
  };

  const settleStreams = (error) => {
    if (streamsSettlement) return streamsSettlement;
    streamsSettlement = (async () => {
      // Quando R2 rejeita antes de adquirir um leitor, cancelar o readable libera o backpressure
      // do writer. Se R2 já o bloqueou, o próprio consumidor receberá o abort do writer.
      if (fixedLength?.readable && !fixedLength.readable.locked) {
        await Promise.resolve().then(() => fixedLength.readable.cancel(error)).catch(() => {});
      }
      const operations = [];
      if (sourceReader) {
        operations.push(Promise.resolve().then(() => sourceReader.cancel(error)));
      } else if (sourceStream && !sourceStream.locked) {
        operations.push(Promise.resolve().then(() => sourceStream.cancel(error)));
      } else if (!sourceStream && request.body && !request.body.locked) {
        operations.push(Promise.resolve().then(() => request.body.cancel(error)));
      }
      if (fixedWriter) {
        operations.push(Promise.resolve().then(() => fixedWriter.abort(error)));
      }
      await Promise.allSettled(operations);
    })();
    return streamsSettlement;
  };

  try {
    // A preparação ocorre integralmente antes de iniciar a operação de escrita no R2.
    fixedLength = new FixedLengthStream(expectedSize);
    if (!fixedLength?.readable?.getReader || !fixedLength?.writable?.getWriter) {
      throw new TypeError("FixedLengthStream não expôs readable/writable válidos.");
    }
    sourceStream = request.body.pipeThrough(counter);
    sourceReader = sourceStream.getReader();
    if (typeof sourceReader.read !== "function") throw new TypeError("Leitor do corpo inválido.");
    fixedWriter = fixedLength.writable.getWriter();
    if (typeof fixedWriter.write !== "function" || typeof fixedWriter.close !== "function") {
      throw new TypeError("Writer do FixedLengthStream inválido.");
    }

    // O runner e o cancelamento já estão preparados; nenhuma promessa externa foi iniciada.
    const transferRequestBody = async () => {
      try {
        while (true) {
          let next;
          try {
            next = await sourceReader.read();
          } catch (error) {
            const first = rememberFailure("pipe", streamFailure || error);
            throw first.error;
          }
          if (next.done) break;
          try {
            await fixedWriter.write(next.value);
          } catch (error) {
            const first = rememberFailure("pipe", error);
            throw first.error;
          }
        }
        try {
          await fixedWriter.close();
        } catch (error) {
          const first = rememberFailure("pipe", streamFailure || error);
          throw first.error;
        }
      } catch (error) {
        // Registra a falha original antes de qualquer abort/cancelamento que possa gerar erros secundários.
        const original = rememberFailure("pipe", streamFailure || error).error;
        await settleStreams(original);
        throw original;
      } finally {
        releaseLocks();
      }
    };

    putStarted = true;
    const putPromise = Promise.resolve()
      .then(() => env.CHAT_MEDIA.put(ticket.object_key, fixedLength.readable, {
        httpMetadata: { contentType: ticket.mime_type },
        customMetadata: {
          conversationId: ticket.conversation_id,
          uploaderId: ticket.user_id,
          uploadTicketHash: tokenHash,
        },
      }))
      .catch(async (error) => {
        // Só define a causa primária se a transferência ainda não registrou uma causa própria.
        const original = rememberFailure("r2_put", error).error;
        await settleStreams(original);
        throw original;
      });
    const pipePromise = transferRequestBody();
    [putResult, pipeResult] = await Promise.allSettled([putPromise, pipePromise]);

    if (primaryFailure) throw primaryFailure.error;
    if (pipeResult.status === "rejected") throw pipeResult.reason;
    if (putResult.status === "rejected") throw putResult.reason;
    if (!putResult.value || Number(putResult.value.size) !== expectedSize) {
      throw new Error("R2_PUT_SIZE_VERIFICATION_FAILED");
    }
  } catch (error) {
    const selectedFailure = primaryFailure || { kind: putStarted ? "r2_put" : "stream_setup", error: streamFailure || error };
    const actualError = streamFailure && selectedFailure.kind === "pipe" ? streamFailure : selectedFailure.error;
    // Também cobre falhas durante a preparação, quando R2 ainda não foi iniciado.
    await settleStreams(actualError);
    releaseLocks();

    const phase = actualError instanceof ChatError
      ? "stream_validation"
      : selectedFailure.kind === "pipe" ? "upload_stream"
        : selectedFailure.kind === "r2_put" ? "r2_put" : "stream_setup";
    const info = safeUploadError(actualError, ticket);
    const failed = await markUploadTicketFailed(env, tokenHash);
    if(detectD1QuotaType(failed.errorMessage))throw new Error(failed.errorMessage);
    let cleanup = { outcome: "skipped_ticket_state_unconfirmed" };
    if (failed.outcome === "marked_failed") cleanup = await cleanupTicketObject(env, ticket, tokenHash);
    const isChatError = actualError instanceof ChatError;
    const status = isChatError ? actualError.status : 502;
    const code = isChatError ? actualError.code :
      (phase === "upload_stream" || phase === "stream_setup" ? "CHAT_UPLOAD_STREAM_FAILED" : "CHAT_R2_PUT_FAILED");
    const message = isChatError ? actualError.message :
      (phase === "r2_put"
        ? "Não foi possível gravar a mídia no armazenamento. Gere uma nova autorização e tente novamente."
        : "A transferência da mídia foi interrompida. Gere uma nova autorização e tente novamente.");
    diagnostic(request, {
      profile: null, requestId, step: phase, status, code, level: "error",
      r2Outcome: putResult && putResult.status === "fulfilled" ? "write_succeeded" : (putStarted ? "write_failed" : "not_started"),
      d1Outcome: failed.outcome, cleanupOutcome: cleanup.outcome,
      errorName: info.errorName, errorMessage: info.errorMessage,
      d1ErrorName: failed.errorName || null, d1ErrorMessage: failed.errorMessage || null,
      cleanupErrorName: cleanup.errorName || null, cleanupErrorMessage: cleanup.errorMessage || null,
      bytesReceived: total, expectedBytes: expectedSize,
    });
    return respond({ success: false, error: message, code, phase }, status);
  }

  try {
    const finalized = await env.DB.prepare(`
      UPDATE chat_upload_tickets SET uploaded_at=?
      WHERE ticket_hash=? AND consumed_at IS NOT NULL AND uploaded_at IS NULL AND failed_at IS NULL
    `).bind(nowIso(), tokenHash).run();
    if (Number(finalized.meta?.changes || 0) !== 1) throw new Error("CHAT_UPLOAD_TICKET_FINALIZE_NO_ROW");
  } catch (error) {
    if(detectD1QuotaType(error))throw error;
    const info = safeUploadError(error, ticket);
    const failed = await markUploadTicketFailed(env, tokenHash);
    if(detectD1QuotaType(failed.errorMessage))throw new Error(failed.errorMessage);
    let cleanup = { outcome: "skipped_ticket_state_unconfirmed" };
    let d1Outcome = failed.outcome;
    let reconciliationError = null;
    if (failed.outcome === "marked_failed") {
      cleanup = await cleanupTicketObject(env, ticket, tokenHash);
    } else {
      try {
        const state = await env.DB.prepare("SELECT consumed_at,uploaded_at,failed_at FROM chat_upload_tickets WHERE ticket_hash=?")
          .bind(tokenHash).first();
        if (state && state.uploaded_at) {
          diagnostic(request, {
            requestId, step: "ticket_finalize_reconciled", status: 200, code: null, level: "info",
            r2Outcome: "write_succeeded", d1Outcome: "uploaded_at_confirmed", cleanupOutcome: "not_needed",
            errorName: info.errorName, errorMessage: info.errorMessage,
            d1ErrorName: failed.errorName || null, d1ErrorMessage: failed.errorMessage || null,
            bytesReceived: total, expectedBytes: expectedSize,
          });
          return respond({ success: true, uploaded: true, size: total }, 200);
        }
        if (state && state.consumed_at && state.uploaded_at === null) {
          d1Outcome = state.failed_at ? "already_marked_failed" : "confirmed_not_finalized";
          cleanup = await cleanupTicketObject(env, ticket, tokenHash);
        }
      } catch (reconcileFailure) {
        if(detectD1QuotaType(reconcileFailure))throw reconcileFailure;
        reconciliationError = safeUploadError(reconcileFailure, ticket);
      }
    }
    if(detectD1QuotaType(reconciliationError&&reconciliationError.errorMessage))throw new Error(reconciliationError.errorMessage);
    diagnostic(request, {
      requestId, step: "ticket_finalize", status: 502, code: "CHAT_UPLOAD_TICKET_FINALIZE_FAILED", level: "error",
      r2Outcome: "write_succeeded", d1Outcome, cleanupOutcome: cleanup.outcome,
      errorName: info.errorName, errorMessage: info.errorMessage,
      d1ErrorName: failed.errorName || (reconciliationError && reconciliationError.errorName) || null,
      d1ErrorMessage: failed.errorMessage || (reconciliationError && reconciliationError.errorMessage) || null,
      cleanupErrorName: cleanup.errorName || null, cleanupErrorMessage: cleanup.errorMessage || null,
      bytesReceived: total, expectedBytes: expectedSize,
    });
    return respond({
      success: false,
      error: "Não foi possível finalizar o registro da mídia. Gere uma nova autorização e tente novamente.",
      code: "CHAT_UPLOAD_TICKET_FINALIZE_FAILED",
      phase: "ticket_finalize",
    }, 502);
  }

  diagnostic(request, {
    requestId, step: "upload_complete", status: 200, code: null, level: "info",
    r2Outcome: "write_succeeded", d1Outcome: "ticket_finalized", cleanupOutcome: "not_needed",
    bytesReceived: total, expectedBytes: expectedSize,
  });
  return respond({ success: true, uploaded: true, size: total }, 200);
}
async function issueMediaUrl(request, env, user, url) {
  const attachmentId = url.searchParams.get("attachmentId") || "";
  if (!/^[a-f0-9-]{36}$/i.test(attachmentId)) throw new ChatError(400, "CHAT_MEDIA_ID_INVALID", "Identificador de mídia inválido.", "media_authorization");
  const attachment = await env.DB.prepare("SELECT * FROM chat_attachments WHERE id=?").bind(attachmentId).first();
  if (!attachment) throw new ChatError(404, "CHAT_MEDIA_NOT_FOUND", "Arquivo não encontrado.", "media_authorization");
  const conversation = await requireConversation(env, user, attachment.conversation_id);
  if (!conversation) throw new ChatError(403, "CHAT_MEDIA_FORBIDDEN", "Você não tem permissão para consultar este arquivo.", "media_authorization");
  const token = randomHex(32);
  await env.DB.prepare(`
    INSERT INTO chat_media_tickets(token_hash,attachment_id,user_id,expires_at,created_at)
    VALUES(?,?,?,?,?)
  `).bind(await sha256(token), attachment.id, user.id, isoAfter(MEDIA_TICKET_TTL_SECONDS), nowIso()).run();
  return json({
    success: true,
    url: new URL("/api/chat/media/" + token, url.origin).toString(),
    expiresIn: MEDIA_TICKET_TTL_SECONDS,
  });
}

async function serveDirectMedia(request, env, token) {
  const origin = request.headers.get("origin") || "";
  const cors = directCorsHeaders(origin);
  const ticket = await env.DB.prepare(`
    SELECT mt.expires_at,a.object_key,a.mime_type,a.filename,a.size_bytes
    FROM chat_media_tickets mt
    JOIN chat_attachments a ON a.id=mt.attachment_id
    WHERE mt.token_hash=? AND mt.expires_at>?
  `).bind(await sha256(token), nowIso()).first();
  if (!ticket) return json({ success: false, error: "Link de mídia inválido ou expirado.", code: "CHAT_MEDIA_TICKET_EXPIRED" }, 410, cors);
  const headers = new Headers({
    "content-type": ticket.mime_type,
    "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(ticket.filename),
    "cache-control": "private, max-age=120, no-transform",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
  });
  for (const [key, value] of Object.entries(cors)) headers.set(key, value);
  const objectInfo = await env.CHAT_MEDIA.head(ticket.object_key);
  if (!objectInfo) return json({ success: false, error: "O arquivo não está mais disponível.", code: "CHAT_MEDIA_OBJECT_MISSING" }, 404, cors);
  if (request.method === "HEAD") {
    headers.set("content-length", String(objectInfo.size));
    return new Response(null, { status: 200, headers });
  }
  let rangeOptions;
  let status = 200;
  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match || (!match[1] && !match[2])) {
      headers.set("content-range", "bytes */" + objectInfo.size);
      return new Response(null, { status: 416, headers });
    }
    let start = match[1] ? Number(match[1]) : Math.max(0, objectInfo.size - Number(match[2]));
    let end = match[2] ? Number(match[2]) : objectInfo.size - 1;
    if (!match[1]) end = objectInfo.size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= objectInfo.size) {
      headers.set("content-range", "bytes */" + objectInfo.size);
      return new Response(null, { status: 416, headers });
    }
    end = Math.min(end, objectInfo.size - 1);
    const length = end - start + 1;
    rangeOptions = { range: { offset: start, length } };
    headers.set("content-range", "bytes " + start + "-" + end + "/" + objectInfo.size);
    headers.set("content-length", String(length));
    status = 206;
  } else {
    headers.set("content-length", String(objectInfo.size));
  }
  const object = await env.CHAT_MEDIA.get(ticket.object_key, rangeOptions);
  if (!object) return json({ success: false, error: "O arquivo não está mais disponível.", code: "CHAT_MEDIA_OBJECT_MISSING" }, 404, cors);
  return new Response(object.body, { status, headers });
}

async function sendMessage(request, env, user, ctx) {
  const body = await request.json().catch(() => ({}));
  const requestedConversationId = String(body.conversationId || "");
  let conversation;
  if (user.role === "super_admin") {
    conversation = await requireConversation(env, user, requestedConversationId);
  } else {
    if (requestedConversationId) throw new ChatError(403, "CHAT_UNIT_CANNOT_SELECT_CONVERSATION", "A unidade só pode enviar mensagens para sua própria conversa.", "conversation_authorization");
    conversation = await chatConversation(env, user);
  }
  if (!conversation) throw new ChatError(404, "CHAT_CONVERSATION_NOT_FOUND", "Conversa não encontrada ou fora do seu acesso.", "conversation_authorization");

  const type = String(body.type || "text");
  const textBody = String(body.body || "").trim();
  const sticker = String(body.stickerId || "");
  const keys = Array.isArray(body.attachments) ? body.attachments : [];
  if (!["text", "sticker", "image", "audio"].includes(type)) throw new ChatError(400, "CHAT_MESSAGE_TYPE_INVALID", "Tipo de mensagem inválido.", "message_validation");
  if (type === "text" && (!textBody || textBody.length > 5000)) throw new ChatError(400, "CHAT_MESSAGE_TEXT_INVALID", "Mensagem vazia ou muito longa.", "message_validation");
  if (type === "sticker" && !/^[a-z0-9_-]{1,40}$/i.test(sticker)) throw new ChatError(400, "CHAT_STICKER_INVALID", "Figurinha inválida.", "message_validation");
  if ((type === "image" && (keys.length < 1 || keys.length > 3)) || (type === "audio" && keys.length !== 1)) {
    throw new ChatError(400, "CHAT_ATTACHMENT_COUNT_INVALID", "Quantidade de anexos inválida.", "attachment_validation");
  }
  if (type === "text" || type === "sticker") {
    if (keys.length) throw new ChatError(400, "CHAT_ATTACHMENT_NOT_EXPECTED", "Este tipo de mensagem não aceita anexos.", "attachment_validation");
  }
  if (keys.length && (new Set(keys.map((item) => item?.key)).size !== keys.length || keys.some((item) => !item || typeof item.key !== "string"))) {
    throw new ChatError(400, "CHAT_ATTACHMENT_DUPLICATE_OR_INVALID", "A lista de anexos é inválida.", "attachment_validation");
  }

  const validatedFiles = [];
  for (const item of keys) {
    if (!item.key.startsWith("chat/" + conversation.id + "/")) {
      throw new ChatError(403, "CHAT_ATTACHMENT_CONVERSATION_MISMATCH", "Um dos arquivos não pertence a esta conversa.", "attachment_validation");
    }
    const ticket = await env.DB.prepare(`
      SELECT * FROM chat_upload_tickets
      WHERE object_key=? AND user_id=? AND conversation_id=? AND uploaded_at IS NOT NULL
        AND attached_at IS NULL AND expires_at>?
    `).bind(item.key, user.id, conversation.id, nowIso()).first();
    if (!ticket) throw new ChatError(403, "CHAT_ATTACHMENT_TICKET_INVALID", "Um dos arquivos não possui autorização válida para esta conversa.", "attachment_validation");
    const stored = await env.CHAT_MEDIA.head(ticket.object_key);
    if (!stored || Number(stored.size) !== Number(ticket.size_bytes) ||
        (stored.httpMetadata?.contentType || "") !== ticket.mime_type ||
        (type === "image" && !ticket.mime_type.startsWith("image/")) ||
        (type === "audio" && !ticket.mime_type.startsWith("audio/"))) {
      throw new ChatError(400, "CHAT_ATTACHMENT_METADATA_MISMATCH", "Os metadados do arquivo não correspondem ao arquivo armazenado.", "attachment_validation");
    }
    validatedFiles.push(ticket);
  }

  const messageId = crypto.randomUUID();
  const createdAt = nowIso();
  const senderName = user.role === "super_admin" ? CHAT_ADMIN_NAME : conversation.user_name;
  const statements = [
    env.DB.prepare(`
      INSERT INTO chat_messages(id,conversation_id,sender_user_id,sender_role,sender_name,message_type,body,sticker_id,created_at,expires_at,attachment_mode)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)
    `).bind(messageId, conversation.id, user.id, user.role, senderName, type, textBody || null, sticker || null, createdAt, isoAfter(CHAT_RETENTION_DAYS * 86400), keys.length ? "ticketed" : "legacy"),
  ];
  // The AFTER INSERT D1 trigger consumes each upload ticket atomically. If a claim fails,
  // the trigger aborts this batch, rolling back the message, every attachment and all claims.
  for (const file of validatedFiles) {
    statements.push(env.DB.prepare(`
      INSERT INTO chat_attachments(id,message_id,conversation_id,object_key,mime_type,filename,size_bytes,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?)
    `).bind(
      crypto.randomUUID(), messageId, conversation.id, file.object_key, file.mime_type,
      file.filename, file.size_bytes, createdAt, isoAfter(CHAT_RETENTION_DAYS * 86400)
    ));
  }
  statements.push(env.DB.prepare(`
    UPDATE chat_conversations SET updated_at=?,last_message_at=?,last_message_sender_role=? WHERE id=?
  `).bind(createdAt, createdAt, user.role, conversation.id));
  if (user.role === "super_admin") statements.push(env.DB.prepare("UPDATE chat_admin_conversation_meta SET status_override=NULL,updated_at=?,updated_by=? WHERE conversation_id=?").bind(createdAt,user.id,conversation.id));

  await env.DB.batch(statements);
  publishChatRealtimeEvent(
    env, ctx,
    user.role === "super_admin" ? "units" : "chat_admin",
    user.role === "super_admin" ? conversation.user_id : null,
    { type: "new_message", conversationId: conversation.id, messageId, createdAt }
  );
  return json({ success: true, messageId });

}

async function handleChat(request, env, user, url, ctx) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (!env.CHAT_MEDIA) throw new ChatError(503, "CHAT_MEDIA_UNAVAILABLE", "O armazenamento de mídia do chat não está configurado.", "configuration");

  if (path === "/api/chat/realtime-ticket" && request.method === "POST") {
    const isAdmin = user.role === "super_admin" && user.chat_front === "chat_admin";
    const isUnit = UNIT_ROLES.has(user.role) && user.chat_front === "units" && !!user.unit_code;
    if (!isAdmin && !isUnit) {
      throw new ChatError(403, "CHAT_REALTIME_ROLE_REQUIRED", "A conta não tem permissão para usar o canal em tempo real.", "authorization");
    }
    if (!env.CHAT_NOTIFICATIONS) {
      throw new ChatError(503, "CHAT_REALTIME_UNAVAILABLE", "O canal em tempo real não está configurado.", "configuration");
    }
    const ticket = isAdmin ? await createAdminRealtimeTicket(env, user) : await createUnitRealtimeTicket(env, user);
    const realtimeUrl = "wss://" + url.host + "/api/chat/realtime?front=" + (isAdmin ? "chat_admin" : "units");
    return json({
      success: true,
      url: realtimeUrl + (isUnit ? "&userId=" + encodeURIComponent(user.id) : ""),
      ticket,
      expiresInSeconds: 60
    });
  }
  if (path === "/api/chat/push-subscription" && ["GET","POST","DELETE"].includes(request.method)) {
    const isAdmin=user.role==="super_admin"&&user.chat_front==="chat_admin";
    const isUnit=UNIT_ROLES.has(user.role)&&user.chat_front==="units"&&!!user.unit_code;
    if(!isAdmin&&!isUnit)throw new ChatError(403,"CHAT_PUSH_ROLE_REQUIRED","A conta não tem permissão para ativar notificações.","authorization");
    if(!env.CHAT_NOTIFICATIONS)throw new ChatError(503,"CHAT_PUSH_UNAVAILABLE","O serviço de notificações não está configurado.","configuration");
    const body=request.method==="POST"||request.method==="DELETE"?await request.json().catch(()=>({})):{};
    const endpoint=request.method==="GET"?String(url.searchParams.get("endpoint")||""):String(body.endpoint||body.subscription?.endpoint||"");
    if(!endpoint||endpoint.length>2048||!allowedChatPushEndpoint(endpoint))throw new ChatError(400,"CHAT_PUSH_ENDPOINT_INVALID","Inscrição de notificações inválida.","validation");
    const target=env.CHAT_NOTIFICATIONS.getByName(isAdmin?"admin":"unit:"+String(user.id));
    let targetPath="/push/status?endpoint="+encodeURIComponent(endpoint),payload=null;
    if(request.method==="POST"){targetPath="/push/subscribe";payload={subscription:body.subscription};}
    else if(request.method==="DELETE"){targetPath="/push/unsubscribe";payload={endpoint};}
    const response=await target.fetch("https://chat-notifications.internal"+targetPath,{
      method:request.method==="GET"?"GET":"POST",
      headers:payload?{"content-type":"application/json"}:{},
      body:payload?JSON.stringify(payload):undefined
    });
    return new Response(response.body,{status:response.status,headers:response.headers});
  }




  if (path === "/api/chat/logout" && request.method === "POST") {
    const cookieName = expectedChatCookie(user.chat_front);
    const token = parseCookies(request)[cookieName] || "";
    if (token) await env.DB.prepare("DELETE FROM chat_sessions WHERE token_hash=?").bind(await sha256(token)).run();
    return json({ success: true }, 200, { "set-cookie": cookieHeader(cookieName, "", 0) });
  }

  if (path === "/api/chat/unread" && request.method === "GET") {
    // Endpoint do contador é somente leitura. A entrega é marcada em
    // /api/chat/messages, quando a conversa realmente carrega as mensagens.
    let row;
    if (user.role === "super_admin") {
      row = await env.DB.prepare("SELECT COUNT(*) AS total FROM chat_messages WHERE sender_role<>'super_admin' AND read_at IS NULL").first();
    } else {
      row = await env.DB.prepare(`
        SELECT COUNT(*) AS total FROM chat_messages m
        JOIN chat_conversations c ON c.id=m.conversation_id
        WHERE c.user_id=? AND c.unit_code=? AND m.sender_role='super_admin' AND m.read_at IS NULL
      `).bind(user.id, user.unit_code).first();
    }
    return json({ success: true, unreadCount: Number(row?.total || 0) });
  }

  if (path === "/api/chat/conversation" && request.method === "GET") {
    if (user.role === "super_admin") throw new ChatError(403, "CHAT_ADMIN_HAS_NO_UNIT_CONVERSATION", "A conta superadministradora é o destinatário do atendimento e não possui conversa operacional própria.", "conversation_authorization");
    const conversation = await findExistingChatConversation(env, user);
    return json({ success: true, conversation });
  }

  if (path === "/api/chat/conversation" && request.method === "POST") {
    if (user.role === "super_admin") throw new ChatError(403, "CHAT_ADMIN_HAS_NO_UNIT_CONVERSATION", "A conta superadministradora é o destinatário do atendimento e não possui conversa operacional própria.", "conversation_authorization");
    const conversation = await chatConversation(env, user);
    if (!conversation) throw new ChatError(404, "CHAT_CONVERSATION_NOT_FOUND", "Não foi possível iniciar a conversa desta unidade.", "conversation_authorization");
    return json({ success: true, conversation });
  }

  if (path === "/api/chat/conversation" && request.method === "DELETE") {
    if (user.role === "super_admin") throw new ChatError(403, "CHAT_ADMIN_HAS_NO_UNIT_CONVERSATION", "A conta superadministradora não possui conversa operacional própria.", "conversation_authorization");
    const conversation = await findExistingChatConversation(env, user);
    if (!conversation) return json({ success: true, discarded: false });
    const tickets = await env.DB.prepare(`
      SELECT object_key FROM chat_upload_tickets
      WHERE conversation_id=? AND user_id=? AND attached_at IS NULL
    `).bind(conversation.id, user.id).all();
    const result = await env.DB.prepare(`
      DELETE FROM chat_conversations
      WHERE id=? AND user_id=?
        AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE conversation_id=?)
    `).bind(conversation.id, user.id, conversation.id).run();
    const discarded = Number(result?.meta?.changes || 0) > 0;
    if (discarded) {
      for (const ticket of tickets.results || []) {
        try {
          if (env.CHAT_MEDIA && typeof env.CHAT_MEDIA.delete === "function") await env.CHAT_MEDIA.delete(ticket.object_key);
        } catch (error) {
          const info = safeUploadError(error);
          diagnostic(request, {
            step: "empty_conversation_media_cleanup", status: 500,
            code: "CHAT_EMPTY_CONVERSATION_MEDIA_CLEANUP_FAILED",
            d1Outcome: "conversation_discarded_media_cleanup_failed",
            d1ErrorName: info.errorName, d1ErrorMessage: info.errorMessage, level: "error",
          });
        }
      }
    }
    return json({ success: true, discarded });
  }


  if (path === "/api/chat/admin/management") {
    if (user.role !== "super_admin" || user.chat_front !== "chat_admin") throw new ChatError(403, "CHAT_ADMIN_ROLE_REQUIRED", "Acesso exclusivo ao superadministrador.", "authorization");
    const kind = url.searchParams.get("kind") || "";
    let conversationId = String(url.searchParams.get("conversationId") || "");
    const getConversation = async () => {
      if (!conversationId || conversationId.length > 80) throw new ChatError(400, "CHAT_ADMIN_CONVERSATION_REQUIRED", "Selecione uma conversa válida.", "validation");
      const conversation = await requireConversation(env, user, conversationId);
      if (!conversation) throw new ChatError(404, "CHAT_CONVERSATION_NOT_FOUND", "Conversa não encontrada.", "conversation_authorization");
      return conversation;
    };
    if (request.method === "GET") {
      if (kind === "replies") {
        const rows = await env.DB.prepare("SELECT id,title,body,created_at,updated_at FROM chat_admin_quick_replies ORDER BY title COLLATE NOCASE,id").all();
        return json({success:true,replies:rows.results || []});
      }
      if (kind === "notes") {
        const conversation = await getConversation();
        const rows = await env.DB.prepare("SELECT id,author_name,body,created_at FROM chat_admin_notes WHERE conversation_id=? ORDER BY created_at DESC,id DESC LIMIT 100").bind(conversation.id).all();
        return json({success:true,notes:rows.results || []});
      }
      if (kind === "activity") {
        const conversation = await getConversation();
        const rows = await env.DB.prepare("SELECT id,event_type,actor_name,detail_json,created_at FROM chat_admin_activity WHERE conversation_id=? ORDER BY created_at DESC,id DESC LIMIT 100").bind(conversation.id).all();
        return json({success:true,activity:(rows.results || []).map(row=>({...row,detail:row.detail_json?JSON.parse(row.detail_json):null}))});
      }
      if (kind === "details") {
        const conversation = await getConversation();
        const row = await env.DB.prepare("SELECT c.id,c.user_id,c.user_role,c.user_name,c.unit_code,c.created_at,c.updated_at,u.username,u.display_name,u.active,units.name AS unit_name FROM chat_conversations c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN units ON units.code=c.unit_code WHERE c.id=?").bind(conversation.id).first();
        return json({success:true,details:row || null});
      }
      if (kind === "overview") {
        const row = await env.DB.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN COALESCE(meta.status_override,'')='pending' THEN 1 WHEN resolution.message_id=last.id THEN 0 WHEN last.sender_role<>'super_admin' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN COALESCE(meta.status_override,'')='pending' THEN 0 WHEN resolution.message_id=last.id OR last.sender_role='super_admin' THEN 1 ELSE 0 END) AS answered,SUM(CASE WHEN COALESCE(meta.priority,'normal') IN ('high','urgent') THEN 1 ELSE 0 END) AS priority,SUM(COALESCE(unread.count,0)) AS unread FROM chat_conversations c JOIN chat_messages last ON last.id=(SELECT id FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) LEFT JOIN chat_admin_conversation_meta meta ON meta.conversation_id=c.id LEFT JOIN chat_admin_conversation_resolutions resolution ON resolution.conversation_id=c.id LEFT JOIN (SELECT conversation_id,COUNT(*) AS count FROM chat_messages WHERE sender_role IN ('unit','operator') AND read_at IS NULL GROUP BY conversation_id) unread ON unread.conversation_id=c.id WHERE c.user_role IN ('unit','operator') AND c.unit_code IS NOT NULL").first();
        return json({success:true,overview:{total:Number(row?.total||0),pending:Number(row?.pending||0),answered:Number(row?.answered||0),priority:Number(row?.priority||0),unread:Number(row?.unread||0)}});
      }
      throw new ChatError(400, "CHAT_ADMIN_MANAGEMENT_KIND_INVALID", "Consulta administrativa inválida.", "validation");
    }
    if (request.method === "POST") {
      const body = await request.json().catch(()=>null);
      if (!body) throw new ChatError(400,"CHAT_ADMIN_MANAGEMENT_BODY_INVALID","Dados inválidos.","validation");
      if (body.conversationId) conversationId=String(body.conversationId);
      if (kind === "note") {
        const conversation = await getConversation();
        const note = String(body.body || "").trim();
        if (!note || note.length > 2000) throw new ChatError(400,"CHAT_ADMIN_NOTE_INVALID","A anotação deve ter entre 1 e 2.000 caracteres.","validation");
        const id=crypto.randomUUID(),createdAt=nowIso(),authorName=user.display_name||user.username||CHAT_ADMIN_NAME;
        await env.DB.batch([
          env.DB.prepare("INSERT INTO chat_admin_notes(id,conversation_id,author_id,author_name,body,created_at) VALUES(?,?,?,?,?,?)").bind(id,conversation.id,user.id,authorName,note,createdAt),
          env.DB.prepare("INSERT INTO chat_admin_activity(id,conversation_id,event_type,actor_id,actor_name,detail_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),conversation.id,"note_added",user.id,authorName,JSON.stringify({preview:note.slice(0,160)}),createdAt),
        ]);
        return json({success:true,note:{id,author_name:authorName,body:note,created_at:createdAt}});
      }
      if (kind === "reply") {
        const title=String(body.title||"").trim(),replyBody=String(body.body||"").trim();
        if(!title||title.length>80||!replyBody||replyBody.length>1000)throw new ChatError(400,"CHAT_ADMIN_REPLY_INVALID","Informe um título e uma resposta de até 1.000 caracteres.","validation");
        const id=crypto.randomUUID(),createdAt=nowIso();
        await env.DB.prepare("INSERT INTO chat_admin_quick_replies(id,title,body,created_at,updated_at) VALUES(?,?,?,?,?)").bind(id,title,replyBody,createdAt,createdAt).run();
        return json({success:true,reply:{id,title,body:replyBody,created_at:createdAt,updated_at:createdAt}});
      }
      throw new ChatError(400,"CHAT_ADMIN_MANAGEMENT_ACTION_INVALID","Ação administrativa inválida.","validation");
    }
    if (request.method === "PATCH") {
      const body=await request.json().catch(()=>null);
      if(!body)throw new ChatError(400,"CHAT_ADMIN_MANAGEMENT_BODY_INVALID","Dados inválidos.","validation");
      if (body.action === "reply") {
        const id=String(body.id||""),title=String(body.title||"").trim(),replyBody=String(body.body||"").trim();
        if(!id||id.length>80||!title||title.length>80||!replyBody||replyBody.length>1000)throw new ChatError(400,"CHAT_ADMIN_REPLY_INVALID","Dados da resposta rápida inválidos.","validation");
        const result=await env.DB.prepare("UPDATE chat_admin_quick_replies SET title=?,body=?,updated_at=? WHERE id=?").bind(title,replyBody,nowIso(),id).run();
        if(!Number(result.meta?.changes||0))throw new ChatError(404,"CHAT_ADMIN_REPLY_NOT_FOUND","Resposta rápida não encontrada.","not_found");
        return json({success:true});
      }
      if (body.conversationId) conversationId=String(body.conversationId);
      const conversation=await getConversation();
      const authorName=user.display_name||user.username||CHAT_ADMIN_NAME,at=nowIso();
      if(body.action==="priority"){
        const priority=String(body.priority||"");
        if(!["normal","high","urgent"].includes(priority))throw new ChatError(400,"CHAT_ADMIN_PRIORITY_INVALID","Prioridade inválida.","validation");
        await env.DB.batch([
          env.DB.prepare("INSERT INTO chat_admin_conversation_meta(conversation_id,priority,updated_at,updated_by) VALUES(?,?,?,?) ON CONFLICT(conversation_id) DO UPDATE SET priority=excluded.priority,updated_at=excluded.updated_at,updated_by=excluded.updated_by").bind(conversation.id,priority,at,user.id),
          env.DB.prepare("INSERT INTO chat_admin_activity(id,conversation_id,event_type,actor_id,actor_name,detail_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),conversation.id,"priority_changed",user.id,authorName,JSON.stringify({priority}),at),
        ]);
        return json({success:true,priority});
      }
      if(body.action==="mark_read"){
        const [last,resolution,meta]=await Promise.all([
          env.DB.prepare("SELECT id,sender_role,message_type FROM chat_messages WHERE conversation_id=? ORDER BY created_at DESC,id DESC LIMIT 1").bind(conversation.id).first(),
          env.DB.prepare("SELECT message_id FROM chat_admin_conversation_resolutions WHERE conversation_id=?").bind(conversation.id).first(),
          env.DB.prepare("SELECT status_override FROM chat_admin_conversation_meta WHERE conversation_id=?").bind(conversation.id).first()
        ]);
        if(!last)throw new ChatError(409,"CHAT_ADMIN_NO_MESSAGE_TO_MARK_READ","Esta conversa ainda não possui mensagem para marcar como lida.","state");
        if(resolution?.message_id===last.id&&meta?.status_override!=="pending")return json({success:true,status:"respondido",completion_type:"lida",resolvedMessageId:last.id});
        const pending=meta?.status_override==="pending"||(last.sender_role!=="super_admin"&&resolution?.message_id!==last.id);
        if(!pending)throw new ChatError(409,"CHAT_ADMIN_CONVERSATION_NOT_PENDING","Somente conversas pendentes podem ser marcadas como lidas.","state");
        await env.DB.batch([
          env.DB.prepare("INSERT INTO chat_admin_conversation_resolutions(conversation_id,message_id,resolved_by,resolved_at) VALUES(?,?,?,?) ON CONFLICT(conversation_id) DO UPDATE SET message_id=excluded.message_id,resolved_by=excluded.resolved_by,resolved_at=excluded.resolved_at").bind(conversation.id,last.id,user.id,at),
          env.DB.prepare("UPDATE chat_admin_conversation_meta SET status_override=NULL,updated_at=?,updated_by=? WHERE conversation_id=?").bind(at,user.id,conversation.id),
          env.DB.prepare("UPDATE chat_messages SET delivered_at=COALESCE(delivered_at,?),read_at=COALESCE(read_at,?) WHERE conversation_id=? AND sender_role IN ('unit','operator')").bind(at,at,conversation.id),
          env.DB.prepare("INSERT INTO chat_admin_activity(id,conversation_id,event_type,actor_id,actor_name,detail_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),conversation.id,"conversation_marked_read",user.id,authorName,JSON.stringify({messageId:last.id,messageType:last.message_type}),at)
        ]);
        publishChatRealtimeEvent(env,ctx,"units",conversation.user_id,{type:"message_status",conversationId:conversation.id,messageId:last.id,createdAt:at});
        return json({success:true,status:"respondido",completion_type:"lida",resolvedMessageId:last.id});
      }
      if(body.action==="reopen"){
        const [last,resolution]=await Promise.all([
          env.DB.prepare("SELECT id,sender_role FROM chat_messages WHERE conversation_id=? ORDER BY created_at DESC,id DESC LIMIT 1").bind(conversation.id).first(),
          env.DB.prepare("SELECT message_id FROM chat_admin_conversation_resolutions WHERE conversation_id=?").bind(conversation.id).first()
        ]);
        if(!last||(last.sender_role!=="super_admin"&&resolution?.message_id!==last.id))throw new ChatError(409,"CHAT_ADMIN_REOPEN_NOT_ANSWERED","Só é possível reabrir uma conversa respondida ou marcada como lida.","state");
        await env.DB.batch([
          env.DB.prepare("INSERT INTO chat_admin_conversation_meta(conversation_id,priority,status_override,updated_at,updated_by) VALUES(?, 'normal','pending',?,?) ON CONFLICT(conversation_id) DO UPDATE SET status_override='pending',updated_at=excluded.updated_at,updated_by=excluded.updated_by").bind(conversation.id,at,user.id),
          env.DB.prepare("INSERT INTO chat_admin_activity(id,conversation_id,event_type,actor_id,actor_name,detail_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),conversation.id,"conversation_reopened",user.id,authorName,null,at),
        ]);
        return json({success:true,status:"pendente"});
      }
      throw new ChatError(400,"CHAT_ADMIN_MANAGEMENT_ACTION_INVALID","Ação administrativa inválida.","validation");
    }
    if (request.method === "DELETE") {
      const body=await request.json().catch(()=>null);
      const id=String(body?.id||"");
      if(kind!=="reply"||!id||id.length>80)throw new ChatError(400,"CHAT_ADMIN_REPLY_INVALID","Resposta rápida inválida.","validation");
      await env.DB.prepare("DELETE FROM chat_admin_quick_replies WHERE id=?").bind(id).run();
      return json({success:true});
    }
    throw new ChatError(405,"CHAT_METHOD_NOT_ALLOWED","Método não permitido.","method");
  }

  if (path === "/api/chat/admin/completed-conversations" && request.method === "GET") {
    if (user.role !== "super_admin" || user.chat_front !== "chat_admin") throw new ChatError(403, "CHAT_ADMIN_ROLE_REQUIRED", "Acesso exclusivo ao superadministrador.", "authorization");
    const rows = await env.DB.prepare(`
      SELECT c.*,m.id AS last_message_id,m.body AS last_body,m.message_type AS last_type,m.sender_name AS last_sender,m.sender_role AS last_sender_role,COALESCE(meta.priority,'normal') AS priority,CASE WHEN resolution.message_id=m.id THEN 'lida' ELSE 'respondida' END AS completion_type,'respondido' AS status
      FROM chat_conversations c
      JOIN chat_messages m ON m.id=(SELECT id FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1)
      LEFT JOIN chat_admin_conversation_meta meta ON meta.conversation_id=c.id
      LEFT JOIN chat_admin_conversation_resolutions resolution ON resolution.conversation_id=c.id
      WHERE c.user_role IN ('unit','operator') AND c.unit_code IS NOT NULL AND COALESCE(meta.status_override,'')<>'pending' AND (m.sender_role='super_admin' OR resolution.message_id=m.id)
      ORDER BY COALESCE(c.last_message_at,c.updated_at,c.created_at) DESC,c.id
    `).all();
    return json({ success: true, conversations: rows.results || [] });
  }

  if (path === "/api/chat/admin/conversations" && request.method === "DELETE") {
    if (user.role !== "super_admin" || user.chat_front !== "chat_admin") throw new ChatError(403, "CHAT_ADMIN_ROLE_REQUIRED", "Acesso exclusivo ao superadministrador.", "authorization");
    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.conversationIds)) throw new ChatError(400, "CHAT_DELETE_IDS_REQUIRED", "Selecione ao menos uma conversa concluída.", "validation");
    const rawIds = body.conversationIds;
    if (!rawIds.length || rawIds.length > 500 || rawIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 80)) {
      throw new ChatError(400, "CHAT_DELETE_IDS_INVALID", "A seleção de conversas é inválida.", "validation");
    }
    const ids = [...new Set(rawIds.map((id) => id.trim()))];
    if (!ids.length || ids.length > 500) throw new ChatError(400, "CHAT_DELETE_IDS_INVALID", "A seleção de conversas é inválida.", "validation");
    const idsJson = JSON.stringify(ids);
    const selectedRows = await env.DB.prepare(`
      SELECT c.id,c.user_id,last.id AS last_message_id,last.sender_role AS last_sender_role,COALESCE(meta.status_override,'') AS status_override,resolution.message_id AS resolved_message_id
      FROM chat_conversations c
      JOIN chat_messages last ON last.id=(SELECT id FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1)
      LEFT JOIN chat_admin_conversation_meta meta ON meta.conversation_id=c.id
      LEFT JOIN chat_admin_conversation_resolutions resolution ON resolution.conversation_id=c.id
      WHERE c.id IN (SELECT value FROM json_each(?1)) AND c.user_role IN ('unit','operator') AND c.unit_code IS NOT NULL
    `).bind(idsJson).all();
    const foundRows = selectedRows.results || [];
    if (foundRows.length !== ids.length) throw new ChatError(404, "CHAT_DELETE_CONVERSATION_NOT_FOUND", "Uma ou mais conversas não foram encontradas. Atualize a lista e tente novamente.", "conversation_authorization");
    if (foundRows.some((row) => row.status_override === "pending" || (row.last_sender_role !== "super_admin" && row.resolved_message_id !== row.last_message_id))) throw new ChatError(409, "CHAT_DELETE_CONVERSATION_NOT_COMPLETED", "Somente conversas respondidas ou marcadas como lidas podem ser excluídas. Atualize a lista antes de tentar novamente.", "conversation_state");
    const eligibleCountSql = `
      SELECT COUNT(*) FROM chat_conversations c
      JOIN chat_messages last ON last.id=(SELECT id FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1)
      LEFT JOIN chat_admin_conversation_meta meta ON meta.conversation_id=c.id
      LEFT JOIN chat_admin_conversation_resolutions resolution ON resolution.conversation_id=c.id
      WHERE c.id IN (SELECT value FROM json_each(?1)) AND c.user_role IN ('unit','operator') AND c.unit_code IS NOT NULL
        AND COALESCE(meta.status_override,'')<>'pending' AND (last.sender_role='super_admin' OR resolution.message_id=last.id)
    `;
    const batch = await env.DB.batch([
      env.DB.prepare(`
        INSERT OR IGNORE INTO chat_media_cleanup_jobs(id,object_key,reason,created_at)
        SELECT lower(hex(randomblob(16))),assets.object_key,'admin_conversation_delete',?3
        FROM (SELECT object_key FROM chat_attachments WHERE conversation_id IN (SELECT value FROM json_each(?1))
          UNION SELECT object_key FROM chat_upload_tickets WHERE conversation_id IN (SELECT value FROM json_each(?1))) assets
        WHERE (${eligibleCountSql})=?2
      `).bind(idsJson, ids.length, nowIso()),
      env.DB.prepare(`
        DELETE FROM chat_conversations WHERE id IN (SELECT value FROM json_each(?1))
          AND user_role IN ('unit','operator') AND unit_code IS NOT NULL
          AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id=chat_conversations.id)
          AND (${eligibleCountSql})=?2
      `).bind(idsJson, ids.length),
    ]);
    const deletedCount = Number(batch?.[1]?.meta?.changes || 0);
    if (deletedCount !== ids.length) throw new ChatError(409, "CHAT_DELETE_CONVERSATION_CHANGED", "Uma conversa mudou de estado durante a exclusão. Nenhuma conversa foi removida; atualize a lista e tente novamente.", "conversation_state");
    for (const row of foundRows) {
      publishChatRealtimeEvent(env, ctx, "units", row.user_id, { type: "conversation_deleted", conversationId: row.id, deletedAt: nowIso() });
    }
    let mediaCleanup = { pending: null };
    try { mediaCleanup = await drainChatMediaCleanupQueue(env, request, Math.max(100, ids.length * 20)); }
    catch (error) {
      const info = safeUploadError(error);
      diagnostic(request,{step:"admin_conversation_media_cleanup",status:500,code:"CHAT_ADMIN_MEDIA_CLEANUP_QUEUE_FAILED",d1Outcome:"conversation_deleted_media_cleanup_queued",d1ErrorName:info.errorName,d1ErrorMessage:info.errorMessage,level:"error"});
    }
    return json({success:true,deletedCount,pendingMediaCleanup:mediaCleanup.pending});
  }

  if (path === "/api/chat/admin/conversations" && request.method === "GET") {
    if (user.role !== "super_admin") throw new ChatError(403, "CHAT_ADMIN_ROLE_REQUIRED", "Acesso exclusivo ao superadministrador.", "authorization");
    // Primeiro confirma que a leitura da lista terminou. Uma falha nesta consulta não marca nada como entregue.
    const searchTerm=String(url.searchParams.get("q")||"").trim().slice(0,100);
    const searchClause=searchTerm ? "AND (c.user_name LIKE ? OR c.unit_code LIKE ? OR u.username LIKE ? OR u.display_name LIKE ? OR units.name LIKE ? OR m.body LIKE ? OR EXISTS (SELECT 1 FROM chat_messages searched WHERE searched.conversation_id=c.id AND searched.body LIKE ?))" : "";
    const searchLike="%"+searchTerm+"%";
    const listQuery="SELECT c.*,m.id AS last_message_id,m.body AS last_body,m.message_type AS last_type,m.sender_name AS last_sender,m.sender_role AS last_sender_role,COALESCE(unread.unread_count,0) AS unread_count,COALESCE(meta.priority,'normal') AS priority,CASE WHEN COALESCE(meta.status_override,'')='pending' THEN 'pendente' WHEN resolution.message_id=m.id THEN 'respondido' WHEN m.sender_role='super_admin' THEN 'respondido' ELSE 'pendente' END AS status,u.username AS account_username,u.display_name AS account_display_name,units.name AS unit_name FROM chat_conversations c LEFT JOIN chat_messages m ON m.id=(SELECT id FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) LEFT JOIN (SELECT conversation_id,COUNT(*) AS unread_count FROM chat_messages WHERE sender_role IN ('unit','operator') AND read_at IS NULL GROUP BY conversation_id) unread ON unread.conversation_id=c.id LEFT JOIN chat_admin_conversation_meta meta ON meta.conversation_id=c.id LEFT JOIN chat_admin_conversation_resolutions resolution ON resolution.conversation_id=c.id LEFT JOIN users u ON u.id=c.user_id LEFT JOIN units ON units.code=c.unit_code WHERE c.user_role IN ('unit','operator') AND c.unit_code IS NOT NULL AND EXISTS (SELECT 1 FROM chat_messages existing_message WHERE existing_message.conversation_id=c.id) "+searchClause+" ORDER BY CASE WHEN COALESCE(meta.priority,'normal')='urgent' THEN 0 WHEN COALESCE(meta.priority,'normal')='high' THEN 1 ELSE 2 END,COALESCE(c.last_message_at,c.created_at) DESC LIMIT 500";
    const rows = searchTerm ? await env.DB.prepare(listQuery).bind(searchLike,searchLike,searchLike,searchLike,searchLike,searchLike,searchLike).all() : await env.DB.prepare(listQuery).all();
    const conversations = rows.results || [];
    const conversationIds = conversations
      .map((conversation) => conversation.id)
      .filter((id) => typeof id === "string" && id.length > 0);
    if (conversationIds.length) {
      try {
        await env.DB.prepare(`
          UPDATE chat_messages SET delivered_at=COALESCE(delivered_at,?1)
          WHERE delivered_at IS NULL AND sender_role IN ('unit','operator')
            AND conversation_id IN (SELECT value FROM json_each(?2))
        `).bind(nowIso(), JSON.stringify(conversationIds)).run();
      } catch (error) {
        if(detectD1QuotaType(error))throw error;
        // Delivery indicators are best-effort for the inbox list. Keep the already-read
        // conversation list available; a later list poll can retry this idempotent UPDATE.
        const info = safeUploadError(error);
        diagnostic(request, {
          step: "admin_delivery_update",
          status: 500,
          code: "CHAT_ADMIN_DELIVERY_UPDATE_FAILED",
          d1Outcome: "delivery_update_failed",
          d1ErrorName: info.errorName,
          d1ErrorMessage: info.errorMessage,
          level: "error",
        });
      }
    }
    const overview = await env.DB.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN COALESCE(meta.status_override,'')='pending' THEN 1 WHEN resolution.message_id=last.id THEN 0 WHEN last.sender_role<>'super_admin' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN COALESCE(meta.status_override,'')='pending' THEN 0 WHEN resolution.message_id=last.id OR last.sender_role='super_admin' THEN 1 ELSE 0 END) AS answered,SUM(CASE WHEN COALESCE(meta.priority,'normal') IN ('high','urgent') THEN 1 ELSE 0 END) AS priority,SUM(COALESCE(unread.unread_count,0)) AS unread FROM chat_conversations c JOIN chat_messages last ON last.id=(SELECT id FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) LEFT JOIN chat_admin_conversation_meta meta ON meta.conversation_id=c.id LEFT JOIN chat_admin_conversation_resolutions resolution ON resolution.conversation_id=c.id LEFT JOIN (SELECT conversation_id,COUNT(*) AS unread_count FROM chat_messages WHERE sender_role IN ('unit','operator') AND read_at IS NULL GROUP BY conversation_id) unread ON unread.conversation_id=c.id WHERE c.user_role IN ('unit','operator') AND c.unit_code IS NOT NULL").first();
    return json({ success: true, conversations, overview:{total:Number(overview?.total||0),pending:Number(overview?.pending||0),answered:Number(overview?.answered||0),priority:Number(overview?.priority||0),unread:Number(overview?.unread||0)} });

  }

  if (path === "/api/chat/messages" && request.method === "GET") {
    const id = url.searchParams.get("conversationId") || "";
    const conversation = id
      ? await requireConversation(env, user, id)
      : user.role === "super_admin" ? null : await findExistingChatConversation(env, user);
    if (!conversation) {
      if (!id && user.role !== "super_admin") {
        const emptyAt = nowIso();
        return json({ success: true, conversation: null, messages: [], statusUpdates: [],
          messageCursor: { createdAt: emptyAt, id: "" }, statusCursor: emptyAt });
      }
      throw new ChatError(404, "CHAT_CONVERSATION_NOT_FOUND", "Conversa não encontrada ou fora do seu acesso.", "conversation_authorization");
    }
    const markRead = url.searchParams.get("read") !== "0";
    const rawAfterAt = url.searchParams.get("afterAt") || "";
    const afterAt = rawAfterAt.length <= 40 && Number.isFinite(Date.parse(rawAfterAt)) ? rawAfterAt : "";
    const rawAfterId = url.searchParams.get("afterId") || "";
    const afterId = rawAfterId.length <= 80 ? rawAfterId : "";
    const incremental = !!afterAt;
    const scanStartedAt = nowIso();
    const messages = await listMessages(
      env,
      conversation.id,
      incremental ? { createdAt: afterAt, id: afterId } : null
    );
    let messageStatusChanged = false;
    if (messages.length) {
      messageStatusChanged = await markMessagesDeliveredAndRead(env, user, conversation, messages, markRead);
    }
    if (messageStatusChanged) {
      publishChatRealtimeEvent(
        env, ctx,
        user.role === "super_admin" ? "units" : "chat_admin",
        user.role === "super_admin" ? conversation.user_id : null,
        { type: "message_status", conversationId: conversation.id, messageId: messages[messages.length - 1].id, createdAt: nowIso() }
      );
    }

    const rawStatusAfter = url.searchParams.get("statusAfter") || "";
    const statusAfter = rawStatusAfter.length <= 40 && Number.isFinite(Date.parse(rawStatusAfter)) ? rawStatusAfter : "";
    const senderRole = user.role === "super_admin" ? "super_admin" : user.role;
    const statusUpdates = incremental && statusAfter
      ? await listMessageStatusUpdates(env, conversation.id, senderRole, statusAfter, scanStartedAt)
      : [];
    const lastMessage = messages[messages.length - 1];
    const messageCursor = incremental && messages.length === 200 && lastMessage
      ? { createdAt: lastMessage.created_at, id: lastMessage.id }
      : { createdAt: scanStartedAt, id: "" };

    return json({
      success: true,
      conversation,
      messages,
      statusUpdates,
      messageCursor,
      statusCursor: scanStartedAt,
    });
  }

  if (path === "/api/chat/messages" && request.method === "POST") {
    return await sendMessage(request, env, user, ctx);
  }

  if (path === "/api/chat/upload-ticket" && request.method === "POST") {
    return await createUploadTicket(request, env, user, url);
  }

  if (path === "/api/chat/media-url" && request.method === "GET") {
    return await issueMediaUrl(request, env, user, url);
  }

  throw new ChatError(404, "CHAT_ROUTE_NOT_FOUND", "Rota do chat não encontrada.", "routing");
}

async function drainChatMediaCleanupQueue(env, request = null, limit = 500) {
  const result = await env.DB.prepare(`
    SELECT id,object_key FROM chat_media_cleanup_jobs ORDER BY created_at,id LIMIT ?
  `).bind(limit).all();
  let deletedObjects=0,failedObjects=0;
  for(const job of result.results||[]){
    try{await env.CHAT_MEDIA.delete(job.object_key);await env.DB.prepare("DELETE FROM chat_media_cleanup_jobs WHERE id=?").bind(job.id).run();deletedObjects++;}
    catch(error){
      if(detectD1QuotaType(error))throw error;
      failedObjects++;const info=safeUploadError(error);
      try{await env.DB.prepare(`UPDATE chat_media_cleanup_jobs SET attempts=attempts+1,last_error=?,last_attempt_at=? WHERE id=?`).bind(info.errorMessage.slice(0,500),nowIso(),job.id).run();}catch(_){}
      if(request)diagnostic(request,{step:"admin_conversation_media_object_delete",status:500,code:"CHAT_ADMIN_MEDIA_OBJECT_DELETE_FAILED",d1Outcome:"media_cleanup_retry_scheduled",d1ErrorName:info.errorName,d1ErrorMessage:info.errorMessage,level:"error"});
      else console.error(JSON.stringify({event:"chat_media_cleanup_retry",code:"CHAT_ADMIN_MEDIA_OBJECT_DELETE_FAILED",errorName:info.errorName,errorMessage:info.errorMessage}));
    }
  }
  const pendingRow=await env.DB.prepare("SELECT COUNT(*) AS total FROM chat_media_cleanup_jobs").first();
  return {deletedObjects,failedObjects,pending:Number(pendingRow?.total||0)};
}


export class ChatNotificationHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
  }

  async sendPush(payload) {
    try { return await sendChatPushNotifications(this, payload); }
    catch (error) {
      console.warn("Chat Push notification fan-out failed:", error instanceof Error ? error.message : "unknown error");
      return { sent: 0, skipped: false };
    }
  }

  async alarm() {
    let next = null;
    for (const tag of ["admin", "units"]) {
      for (const socket of this.ctx.getWebSockets(tag)) {
        const attachment = socket.deserializeAttachment() || {};
        const expiry = Number(attachment.identityExpiresAt || 0);
        if (expiry && expiry <= Date.now()) {
          try { socket.close(1008, "Identidade expirada"); } catch (_) {}
        } else if (expiry && (!next || expiry < next)) next = expiry;
      }
    }
    if (next) await this.ctx.storage.setAlarm(next);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if(url.pathname==="/maintenance/status"&&request.method==="GET"){
      let maintenance=await this.ctx.storage.get(CHAT_MAINTENANCE_STORAGE_KEY);
      if(maintenance&&maintenance.resetAt&&Date.now()>=Date.parse(maintenance.resetAt)){
        await this.ctx.storage.delete(CHAT_MAINTENANCE_STORAGE_KEY);
        maintenance=null;
      }
      return json({success:true,maintenance:maintenance||{active:false,quotaTypes:[],resetAt:null}});
    }
    if(url.pathname==="/maintenance/activate"&&request.method==="POST"){
      const body=await request.json().catch(()=>({}));
      const quotaType=["rows_read","rows_written"].includes(body.quotaType)?body.quotaType:null;
      if(!quotaType)return json({success:false,error:"Cota D1 inválida."},400);
      let maintenance=await this.ctx.storage.get(CHAT_MAINTENANCE_STORAGE_KEY);
      if(maintenance&&maintenance.resetAt&&Date.now()>=Date.parse(maintenance.resetAt)){
        await this.ctx.storage.delete(CHAT_MAINTENANCE_STORAGE_KEY);
        maintenance=null;
      }
      const quotaTypes=new Set([...(maintenance&&maintenance.quotaTypes||[]),quotaType]);
      const next={
        active:true,
        quotaTypes:[...quotaTypes],
        detectedAt:maintenance&&maintenance.detectedAt||String(body.detectedAt||nowIso()),
        resetAt:String(maintenance&&maintenance.resetAt||body.resetAt||"")
      };
      await this.ctx.storage.put(CHAT_MAINTENANCE_STORAGE_KEY,next);
      return json({success:true,maintenance:next});
    }
    if (url.pathname === "/push/subscribe" && request.method === "POST") {
      const body=await request.json().catch(()=>({})),subscription=body.subscription||{};
      const endpoint=String(subscription.endpoint||""),keys=subscription.keys||{};
      const p256dh=String(keys.p256dh||""),auth=String(keys.auth||"");
      if(!allowedChatPushEndpoint(endpoint)||endpoint.length>2048||p256dh.length>256||auth.length>128)return json({success:false,error:"Inscrição de notificações inválida."},400);
      try{if(decodeBase64Url(p256dh).length!==65||decodeBase64Url(auth).length!==16)return json({success:false,error:"Chaves da inscrição inválidas."},400);}
      catch(_){return json({success:false,error:"Chaves da inscrição inválidas."},400);}
      const key="push:"+await sha256(endpoint),existing=await this.ctx.storage.get(key);
      if(!existing){const current=await this.ctx.storage.list({prefix:"push:"});if(current.size>=CHAT_PUSH_MAX_SUBSCRIPTIONS)return json({success:false,error:"Este usuário já possui o limite de dispositivos com notificações ativas."},429);}
      await this.ctx.storage.put(key,{endpoint,keys:{p256dh,auth},updatedAt:nowIso()});
      return json({success:true,active:true});
    }
    if(url.pathname==="/push/status"&&request.method==="GET"){
      const endpoint=String(url.searchParams.get("endpoint")||"");
      if(!allowedChatPushEndpoint(endpoint)||endpoint.length>2048)return json({success:false,error:"Inscrição de notificações inválida."},400);
      return json({success:true,active:!!(await this.ctx.storage.get("push:"+await sha256(endpoint)))});
    }
    if(url.pathname==="/push/unsubscribe"&&request.method==="POST"){
      const body=await request.json().catch(()=>({})),endpoint=String(body.endpoint||"");
      if(!allowedChatPushEndpoint(endpoint)||endpoint.length>2048)return json({success:false,error:"Inscrição de notificações inválida."},400);
      await this.ctx.storage.delete("push:"+await sha256(endpoint));return json({success:true,active:false});
    }
    if(url.pathname==="/push/clear"&&request.method==="POST"){
      const current=await this.ctx.storage.list({prefix:"push:"});
      if(current.size)await this.ctx.storage.delete([...current.keys()]);
      return json({success:true,removed:current.size});
    }
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const event = await request.json().catch(() => ({}));
      const targetFront = event.targetFront || "chat_admin";
      const targetUserId = event.targetUserId == null ? "" : String(event.targetUserId);
      if (!["chat_admin", "units"].includes(targetFront) ||
          !["new_message", "message_status"].includes(event.type) ||
          !event.conversationId || (event.type === "new_message" && !event.messageId) ||
          (targetFront === "units" && (!targetUserId || targetUserId.length > 128))) {
        return json({ success: false, error: "Evento do Chat inválido." }, 400);
      }
      const payload = JSON.stringify({
        type: event.type,
        conversationId: String(event.conversationId),
        messageId: event.messageId ? String(event.messageId) : null,
        createdAt: String(event.createdAt || nowIso())
      });
      const tag = targetFront === "units" ? "units" : "admin";
      let delivered = 0;
      for (const socket of this.ctx.getWebSockets(tag)) {
        if (socket.readyState !== WebSocket.OPEN) continue;
        const attachment = socket.deserializeAttachment() || {};
        if (attachment.authenticated !== true || attachment.front !== targetFront) continue;
        if (targetFront === "chat_admin" && attachment.role !== "super_admin") continue;
        if (targetFront === "units" && String(attachment.userId) !== targetUserId) continue;
        try {
          socket.send(payload);
          delivered++;
        } catch (_) {
          try { socket.close(1011, "Falha ao enviar aviso"); } catch (_) {}
        }
      }
      if(event.type==="new_message"){
        const pushTask=this.sendPush({
          type:"CHAT_NEW_MESSAGE",front:targetFront,conversationId:String(event.conversationId),
          messageId:String(event.messageId),title:"Nova mensagem no chat",
          body:"Você recebeu uma nova mensagem. Abra o chat para visualizar.",
          url:targetFront==="chat_admin"?"/chat/":"/unidades/"
        });
        if(typeof this.ctx.waitUntil==="function")this.ctx.waitUntil(pushTask);else await pushTask;
      }

      return json({ success: true, delivered });
    }
    if (!["/realtime", "/api/chat/realtime"].includes(url.pathname) || request.method !== "GET" ||
        request.headers.get("Upgrade") !== "websocket") {
      return json({ success: false, error: "Rota de notificações em tempo real inválida." }, 404);
    }
    const front = url.searchParams.get("front") || "chat_admin";
    const requestedUserId = String(url.searchParams.get("userId") || "");
    if (!["chat_admin", "units"].includes(front) ||
        (front === "units" && (!requestedUserId || requestedUserId.length > 128))) {
      return json({ success: false, error: "Destino do canal em tempo real inválido." }, 400);
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [front === "units" ? "units" : "admin"]);
    server.serializeAttachment({ authenticated: false, front, requestedUserId });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const attachment = socket.deserializeAttachment() || {};
    if (attachment.authenticated !== true) {
      let data;
      try { data = JSON.parse(typeof message === "string" ? message : ""); } catch (_) { data = null; }
      if (!data || data.type !== "authenticate" || typeof data.ticket !== "string" || data.ticket.length > 2048) {
        try { socket.close(1008, "Autenticação necessária"); } catch (_) {}
        return;
      }
      const parts = data.ticket.split(".");
      if (parts.length !== 2) {
        try { socket.close(1008, "Ticket inválido"); } catch (_) {}
        return;
      }
      let claims;
      try {
        const valid = await crypto.subtle.verify(
          "HMAC",
          await chatRealtimeHmacKey(this.env),
          decodeBase64Url(parts[1]),
          new TextEncoder().encode(parts[0])
        );
        if (!valid) throw new Error("Invalid signature");
        claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
      } catch (_) {
        try { socket.close(1008, "Ticket inválido"); } catch (_) {}
        return;
      }
      const unitMode = attachment.front === "units";
      const expectedFront = unitMode ? "units" : "chat_admin";
      const expectedPurpose = unitMode ? "unit-chat-realtime" : "admin-chat-realtime";
      const validIdentity = unitMode
        ? claims.purpose === expectedPurpose && claims.front === "units" &&
          UNIT_ROLES.has(claims.role) && !!claims.unitCode &&
          String(claims.userId || "") === String(attachment.requestedUserId || "")
        : claims.purpose === expectedPurpose && !!claims.userId && !!claims.sessionId;
      if (!validIdentity || !claims.userId || !claims.sessionId ||
          !Number.isFinite(claims.expiresAt) || claims.expiresAt < Math.floor(Date.now() / 1000)) {
        try { socket.close(1008, "Ticket expirado ou inválido"); } catch (_) {}
        return;
      }
      let session;
      try {
        const identityMode = !!this.env.CHAT_IDENTITY_TOKEN_SECRET;
        const identityCol = identityMode ? ",cs.identity_expires_at" : "";
        const identityWhere = identityMode ? " AND cs.identity_expires_at>?" : "";
        const expectedRole = unitMode ? String(claims.role) : "super_admin";
        const unitWhere = unitMode ? " AND cs.unit_code=? AND u.unit_code=?" : "";
        const sessionSql = "SELECT cs.id" + identityCol +
          " FROM chat_sessions cs JOIN users u ON u.id=cs.user_id" +
          " WHERE cs.id=? AND cs.user_id=? AND cs.front=? AND cs.expires_at>?" + identityWhere +
          " AND cs.user_role=? AND u.active=1 AND u.role=? AND u.must_change_password=0" + unitWhere;
        const bindValues = [
          String(claims.sessionId), String(claims.userId), expectedFront, nowIso(),
          ...(identityMode ? [nowIso()] : []),
          expectedRole, expectedRole,
          ...(unitMode ? [String(claims.unitCode), String(claims.unitCode)] : [])
        ];
        session = await this.env.DB.prepare(sessionSql).bind(...bindValues).first();
      } catch (error) {
        await activateChatMaintenance(this.env, error);
        try { socket.close(1011, "Falha ao validar sessão"); } catch (_) {}
        return;
      }
      if (!session) {
        try { socket.close(1008, "Sessão expirada ou não corresponde à unidade"); } catch (_) {}
        return;
      }
      if (!unitMode) {
        for (const other of this.ctx.getWebSockets("admin")) {
          if (other === socket) continue;
          const otherAttachment = other.deserializeAttachment() || {};
          if (otherAttachment.authenticated === true && String(otherAttachment.userId) === String(claims.userId)) {
            try { other.close(1000, "Conexão substituída por uma nova aba"); } catch (_) {}
          }
        }
      }
      const identityExpiresAt = session.identity_expires_at ? Date.parse(session.identity_expires_at) : null;
      if (identityExpiresAt && identityExpiresAt <= Date.now()) {
        try { socket.close(1008, "Identidade expirada"); } catch (_) {}
        return;
      }
      socket.serializeAttachment({
        authenticated: true,
        front: expectedFront,
        role: expectedRole,
        userId: String(claims.userId),
        sessionId: String(claims.sessionId),
        unitCode: unitMode ? String(claims.unitCode) : null,
        identityExpiresAt
      });
      if (identityExpiresAt) await this.ctx.storage.setAlarm(identityExpiresAt);
      try { socket.send(JSON.stringify({ type: "connected" })); } catch (_) {}
      return;
    }
    if (message === "ping" && socket.readyState === WebSocket.OPEN) {
      try { socket.send("pong"); } catch (_) {}
    }
  }

  async webSocketClose(socket, code, reason) {
    try {
      const safeCode = code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000;
      socket.close(safeCode, String(reason || "").slice(0, 100));
    } catch (_) {}
  }

  async webSocketError(socket) {
    try { socket.close(1011, "Erro no canal de notificações"); } catch (_) {}
  }
}

async function cleanupChat(env) {
  try { await drainChatMediaCleanupQueue(env, null, 500); }
  catch(error){
    if(detectD1QuotaType(error))throw error;
    const info=safeUploadError(error);
    console.error(JSON.stringify({event:"chat_media_cleanup_retry",code:"CHAT_MEDIA_CLEANUP_QUEUE_READ_FAILED",errorName:info.errorName,errorMessage:info.errorMessage}));
  }
  const expiredAttachments = await env.DB.prepare("SELECT object_key FROM chat_attachments WHERE expires_at<=? LIMIT 500").bind(nowIso()).all();
  for (const row of expiredAttachments.results || []) await env.CHAT_MEDIA.delete(row.object_key);
  await env.DB.prepare("DELETE FROM chat_messages WHERE expires_at<=?").bind(nowIso()).run();
  await env.DB.prepare("DELETE FROM chat_attachments WHERE expires_at<=?").bind(nowIso()).run();

  const unattached = await env.DB.prepare(`
    SELECT object_key FROM chat_upload_tickets
    WHERE expires_at<=? AND uploaded_at IS NOT NULL AND attached_at IS NULL LIMIT 500
  `).bind(nowIso()).all();
  for (const row of unattached.results || []) await env.CHAT_MEDIA.delete(row.object_key);

  // Tickets consumidos sem uploaded_at podem ter deixado um objeto se o D1 falhou após o R2.
  // Só removemos o objeto quando os metadados provam que ele pertence ao ticket; nunca apagamos
  // objetos legados ou arquivos de outras mensagens.
  const expiredConsumed = await env.DB.prepare(`
    SELECT ticket_hash,object_key,conversation_id,user_id
    FROM chat_upload_tickets
    WHERE expires_at<=? AND consumed_at IS NOT NULL AND uploaded_at IS NULL LIMIT 500
  `).bind(nowIso()).all();
  for (const ticket of expiredConsumed.results || []) {
    const cleanup = await cleanupTicketObject(env, ticket, ticket.ticket_hash);
    if (cleanup.outcome === "not_present" || cleanup.outcome === "deleted") {
      await env.DB.prepare(`
        DELETE FROM chat_upload_tickets
        WHERE ticket_hash=? AND expires_at<=? AND consumed_at IS NOT NULL AND uploaded_at IS NULL
      `).bind(ticket.ticket_hash, nowIso()).run();
    }
  }
  await env.DB.prepare(`
    DELETE FROM chat_upload_tickets
    WHERE expires_at<=? AND (consumed_at IS NULL OR uploaded_at IS NOT NULL)
  `).bind(nowIso()).run();
  await env.DB.prepare("DELETE FROM chat_media_tickets WHERE expires_at<=?").bind(nowIso()).run();
  await env.DB.prepare("DELETE FROM chat_sessions WHERE expires_at<=?").bind(nowIso()).run();

  await env.DB.prepare(`
    UPDATE chat_conversations
    SET last_message_at=(SELECT MAX(created_at) FROM chat_messages WHERE conversation_id=chat_conversations.id),
        last_message_sender_role=(SELECT sender_role FROM chat_messages WHERE conversation_id=chat_conversations.id ORDER BY created_at DESC,id DESC LIMIT 1)
    WHERE last_message_at IS NOT NULL AND last_message_at<?
  `).bind(new Date(Date.now() - CHAT_RETENTION_DAYS * 86400000).toISOString()).run();
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async()=>{
      try{await cleanupChat(env);}
      catch(error){
        const maintenance=await activateChatMaintenance(env,error);
        if(!maintenance)throw error;
      }
    })());
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const uploadMatch = url.pathname.match(/^\/api\/chat\/upload\/([a-f0-9]{64})$/i);
    const directMediaMatch = url.pathname.match(/^\/api\/chat\/media\/([a-f0-9]{64})$/i);

    if (uploadMatch && request.method === "OPTIONS") {
      const origin = request.headers.get("origin") || "";
      if (!allowedOrigin(origin)) return new Response(null, { status: 403, headers: directCorsHeaders(origin) });
      return new Response(null, { status: 204, headers: directCorsHeaders(origin) });
    }
    if (uploadMatch && request.method === "PUT") {
      const cors=directCorsHeaders(request.headers.get("origin")||"");
      const active=await readChatMaintenance(env);
      if(active)return chatMaintenanceResponse(active,cors,false);
      try{return await receiveDirectUpload(request,env,uploadMatch[1]);}
      catch(error){
        const maintenance=await activateChatMaintenance(env,error);
        if(maintenance)return chatMaintenanceResponse(maintenance,cors,false);
        throw error;
      }
    }
    if (directMediaMatch && ["GET", "HEAD"].includes(request.method)) {
      const cors=directCorsHeaders(request.headers.get("origin")||"");
      const active=await readChatMaintenance(env);
      if(active)return chatMaintenanceResponse(active,cors,false);
      try { return await serveDirectMedia(request, env, directMediaMatch[1]); }
      catch (error) {
        const maintenance=await activateChatMaintenance(env,error);
        if(maintenance)return chatMaintenanceResponse(maintenance,cors,false);
        diagnostic(request, { step: "direct_media", status: 500, code: "CHAT_MEDIA_STREAM_FAILED" });
        return json({ success: false, error: "Não foi possível carregar a mídia.", code: "CHAT_MEDIA_STREAM_FAILED" }, 502, cors);
      }
    }

    if (url.pathname === "/health" && request.method === "GET") return json({ success: true, service: "chat-api", database: !!env.DB, media: !!env.CHAT_MEDIA });

    if (url.pathname === "/api/chat/realtime") {
      const maintenance=await readChatMaintenance(env);
      if(maintenance)return chatMaintenanceResponse(maintenance,{},false);
      const origin = request.headers.get("origin") || "";
      if (!allowedOrigin(origin)) {
        return json({ success: false, error: "Origem não autorizada.", code: "CHAT_REALTIME_ORIGIN_FORBIDDEN" }, 403);
      }
      if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") {
        return json({ success: false, error: "A conexão exige WebSocket.", code: "CHAT_REALTIME_UPGRADE_REQUIRED" }, 426);
      }
      if (!env.CHAT_NOTIFICATIONS) {
        return json({ success: false, error: "O canal em tempo real não está configurado.", code: "CHAT_REALTIME_UNAVAILABLE" }, 503);
      }
      const front = url.searchParams.get("front") || "chat_admin";
      if (front === "units") {
        const userId = String(url.searchParams.get("userId") || "");
        if (!userId || userId.length > 128) {
          return json({ success: false, error: "Identidade da unidade inválida.", code: "CHAT_REALTIME_UNIT_REQUIRED" }, 400);
        }
        return env.CHAT_NOTIFICATIONS.getByName("unit:" + userId).fetch(request);
      }
      if (front !== "chat_admin") {
        return json({ success: false, error: "Destino do canal em tempo real inválido." }, 400);
      }
      return env.CHAT_NOTIFICATIONS.getByName("admin").fetch(request);
    }

    if (!(await proxyAuthorized(request, env))) return fail(403, "CHAT_PROXY_UNAUTHORIZED", "Proxy do chat não autorizado.", "proxy_auth", request);

    let authenticatedUser = null;
    try {
      if(url.pathname==="/api/chat/maintenance-status"&&request.method==="GET"){
        const front=request.headers.get("x-app-front")||"";
        if(!CHAT_FRONTS.has(front))throw new ChatError(400,"CHAT_FRONT_INVALID","Área de autenticação do chat inválida.","front");
        const identity=await getSignedChatIdentity(request,env,front,false);
        const maintenance=await readChatMaintenance(env,true);
        if(!maintenance)return json({success:true,maintenance:{active:false,quotaTypes:[],resetAt:null}});
        return chatMaintenanceResponse(maintenance,{},front==="chat_admin"&&identity.role==="super_admin");
      }
      const maintenance=await readChatMaintenance(env);
      if(maintenance)return chatMaintenanceResponse(maintenance);
      if(url.pathname==="/api/chat/identity"&&request.method==="POST"){const front=request.headers.get("x-app-front")||"";if(!CHAT_FRONTS.has(front))throw new ChatError(400,"CHAT_FRONT_INVALID","Área de autenticação do chat inválida.","front");const appUser=await getApplicationSession(request,env,front);return json({success:true,user:userPayload(appUser)});}
      if (url.pathname === "/api/chat/session" && request.method === "POST") return await bootstrapChatSession(request, env);
      if (url.pathname === "/api/chat/logout" && request.method === "POST") {
        const front = request.headers.get("x-chat-front") || "";
        if (!CHAT_FRONTS.has(front)) throw new ChatError(400, "CHAT_FRONT_REQUIRED", "Informe a área do chat.", "front");
        const cookieName = expectedChatCookie(front);
        const token = parseCookies(request)[cookieName] || "";
        if(token){
          const tokenHash=await sha256(token);
          const session=await env.DB.prepare("SELECT user_id FROM chat_sessions WHERE token_hash=? AND front=?").bind(tokenHash,front).first();
          await env.DB.prepare("DELETE FROM chat_sessions WHERE token_hash=? AND front=?").bind(tokenHash,front).run();
          if(session&&session.user_id&&env.CHAT_NOTIFICATIONS){
            try{
              const target=env.CHAT_NOTIFICATIONS.getByName(front==="chat_admin"?"admin":"unit:"+String(session.user_id));
              await target.fetch("https://chat-notifications.internal/push/clear",{method:"POST"});
            }catch(_){}
          }
        }
        return json({success:true},200,{"set-cookie":cookieHeader(cookieName,"",0)});
      }
      const user = await getChatSession(request, env);
      authenticatedUser = user;
      return await handleChat(request, env, user, url, ctx);
    } catch (error) {
      const maintenance=await activateChatMaintenance(env,error);
      if(maintenance)return chatMaintenanceResponse(maintenance);
      if (error instanceof ChatError) {
        return fail(error.status, error.code, error.message, error.phase, request, {
          profile: authenticatedUser?.role || null,
          expectedCookie: authenticatedUser ? expectedChatCookie(authenticatedUser.chat_front) : expectedChatCookie(request.headers.get("x-chat-front") || ""),
          cookiePresent: !!parseCookies(request)[authenticatedUser ? expectedChatCookie(authenticatedUser.chat_front) : expectedChatCookie(request.headers.get("x-chat-front") || "")],
          sessionFound: !!authenticatedUser,
        });
      }
      diagnostic(request, { profile: authenticatedUser?.role || null, expectedCookie: authenticatedUser ? expectedChatCookie(authenticatedUser.chat_front) : null, cookiePresent: !!parseCookies(request)[authenticatedUser ? expectedChatCookie(authenticatedUser.chat_front) : ""], sessionFound: !!authenticatedUser, step: "unhandled_exception", status: 500, code: "CHAT_INTERNAL_ERROR" });
      return json({ success: false, error: "Falha interna ao processar a operação do chat.", code: "CHAT_INTERNAL_ERROR", phase: "internal" }, 500);
    }
  },
};