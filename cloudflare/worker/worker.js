const SESSION_COOKIE = "__Host-termo_session";
const CHAT_ADMIN_SESSION_COOKIE = "__Host-termo_chat_admin_session";
const MASTER_UNIT_SESSION_COOKIE = "__Host-termo_master_unit_session";
const SESSION_HOURS = 8;
const ROLE_IDLE_TIMEOUT_MS = Object.freeze({
  sme: 10 * 60 * 1000,
  cme: 10 * 60 * 1000,
  supervisor: 10 * 60 * 1000,
  supervisor_cme: 10 * 60 * 1000,
  director: 5 * 60 * 1000,
  admin: 10 * 60 * 1000
});
// Cloudflare Workers Web Crypto currently rejects PBKDF2 iteration counts above 100,000.
const PBKDF2_ITERATIONS = 100000;
const ROLE_ADMIN = new Set(["super_admin", "admin"]);
const ROLE_SUPERVISION = new Set(["super_admin", "admin", "director", "supervisor", "supervisor_cme", "sme", "cme"]);
const SME_READ_ONLY_METHODS = new Set(["inserirRegistro","editarRegistro","excluirRegistro","limparRegistro","limparRegistroAdmin","transferirRegistro","salvarBaseCadastro","removerDaBaseCadastro","forcarProcessoAutomatico","executarProcessamento"]);
const READ_CACHE_EXPIRATION_SECONDS = 3600;
const READ_CACHE_LOCAL_TTL_SECONDS = 30;
const readCacheInflight = new Map();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function nowIso() { return new Date().toISOString(); }
function localDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"America/Fortaleza", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(date);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function localTimeString(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone:"America/Fortaleza", hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23" }).formatToParts(date);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${p.hour}:${p.minute}:${p.second}`;
}
function hex(bytes) { return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function fromHex(value) { return new Uint8Array((value.match(/.{1,2}/g) || []).map((v) => parseInt(v, 16))); }
function toBase64(bytes) { let s = ""; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s); }
function fromBase64(value) { return Uint8Array.from(atob(value), (c) => c.charCodeAt(0)); }
async function sha256(value) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))); }
async function constantTimeEqual(left, right) {
  const [a, b] = await Promise.all([sha256(String(left || "")), sha256(String(right || ""))]);
  const aa = fromHex(a), bb = fromHex(b);
  let difference = 0;
  for (let i = 0; i < aa.length; i++) difference |= aa[i] ^ bb[i];
  return difference === 0;
}
async function passwordHash(password, salt, iterations = PBKDF2_ITERATIONS) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations, hash: "SHA-256" }, material, 256);
  return hex(bits);
}
function randomHex(length = 32) { const b = new Uint8Array(length); crypto.getRandomValues(b); return hex(b); }
function decodeCookieValue(value) {
  try { return decodeURIComponent(value); }
  catch { return value; }
}
function parseCookies(request) {
  const raw = request.headers.get("cookie") || "";
  return Object.fromEntries(raw.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
    const i = part.indexOf("="); return [part.slice(0, i), decodeCookieValue(part.slice(i + 1))];
  }));
}
function sessionCookie(value, maxAge = SESSION_HOURS * 3600, front = "") {
  const name = front === "chat_admin" ? CHAT_ADMIN_SESSION_COOKIE
    : front === "master_unit" ? MASTER_UNIT_SESSION_COOKIE : SESSION_COOKIE;
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}
async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}
async function proxyAuthorized(request, env) {
  const supplied = request.headers.get("x-vercel-proxy-secret") || "";
  const expected = env.VERCEL_PROXY_SECRET || "";
  return expected.length > 0 && await constantTimeEqual(supplied, expected);
}
async function getSession(request, env, explicitCookieName = "") {
  const cookies = parseCookies(request);
  const front = request.headers.get("x-app-front") || "";
  const path = new URL(request.url).pathname;
  const names = explicitCookieName ? [explicitCookieName]
    : front === "chat_admin" ? [CHAT_ADMIN_SESSION_COOKIE]
    : front === "units" && cookies[MASTER_UNIT_SESSION_COOKIE] ? [MASTER_UNIT_SESSION_COOKIE]
    : front === "units" || front === "admin" ? [SESSION_COOKIE]
    : [SESSION_COOKIE];
  for (const name of names) {
    const token = cookies[name];
    if (!token) continue;
    const tokenHash = await sha256(token);
    const row = await env.DB.prepare(`
      SELECT s.id AS session_id, s.expires_at, s.last_seen_at, s.session_mode, s.unit_context_code,
             u.id, u.username, u.display_name, u.role, u.unit_code, u.active, u.must_change_password
      FROM web_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>? AND u.active=1
    `).bind(tokenHash, nowIso()).first();
    if (!row) continue;
    if (row.session_mode === "master_unit") {
      if (front !== "units" || !row.unit_context_code) continue;
      row.auth_role = row.role;
      row.role = "operator";
      row.unit_code = row.unit_context_code;
      row.must_change_password = 0;
      row.master_unit_session = true;
    }
    const lastSeenAt = Date.parse(row.last_seen_at || "");
    const idleTimeoutMs = ROLE_IDLE_TIMEOUT_MS[row.role] || 0;
    if (idleTimeoutMs > 0 && (!Number.isFinite(lastSeenAt) || Date.now() - lastSeenAt >= idleTimeoutMs)) {
      await env.DB.prepare("DELETE FROM web_sessions WHERE id=?").bind(row.session_id).run();
      continue;
    }
    // Perfis sem a nova política mantêm o comportamento anterior.
    // Para os perfis com limite, somente recordActivity renova last_seen_at.
    if (!idleTimeoutMs && (!Number.isFinite(lastSeenAt) || Date.now() - lastSeenAt >= 15 * 60 * 1000)) {
      await env.DB.prepare("UPDATE web_sessions SET last_seen_at=? WHERE id=?").bind(nowIso(), row.session_id).run();
    }
    return row;
  }
  return null;
}
async function canAccessUnit(env, user, unitCode) {
  if (!unitCode) return false;
  if (user.master_unit_session) return user.unit_code === unitCode;
  if (ROLE_ADMIN.has(user.role)) return true;
  if (user.role === "sme") {
    const activeUnit = await env.DB.prepare("SELECT 1 AS allowed FROM units WHERE code=? AND active=1")
      .bind(unitCode).first();
    return !!activeUnit;
  }
  if (user.unit_code && user.unit_code === unitCode) return true;
  if (!ROLE_SUPERVISION.has(user.role)) return false;
  const grant = await env.DB.prepare("SELECT 1 AS allowed FROM user_unit_access WHERE user_id=? AND unit_code=?")
    .bind(user.id, unitCode).first();
  return !!grant;
}
async function getAccessibleUnits(env, user) {
  if (user.master_unit_session) return user.unit_code ? [user.unit_code] : [];
  if (ROLE_ADMIN.has(user.role) || user.role === "sme") {
    const all = await env.DB.prepare("SELECT code FROM units WHERE active=1 ORDER BY name").all();
    return (all.results || []).map(row => row.code);
  }
  const rows = await env.DB.prepare("SELECT unit_code FROM user_unit_access WHERE user_id=? ORDER BY unit_code")
    .bind(user.id).all();
  const granted = (rows.results || []).map(row => row.unit_code);
  if (user.unit_code && !granted.includes(user.unit_code)) granted.push(user.unit_code);
  return granted;
}
async function findAccessibleTermForMatricula(env, user, matricula) {
  if (user.unit_code) {
    return await env.DB.prepare("SELECT row_id,unit_code FROM terms WHERE matricula=? AND unit_code=? AND active=1 ORDER BY row_id DESC LIMIT 1")
      .bind(matricula,user.unit_code).first();
  }
  const codes = await getAccessibleUnits(env,user);
  if (!codes.length) return null;
  return await env.DB.prepare(`SELECT row_id,unit_code FROM terms WHERE matricula=? AND active=1 AND unit_code IN (${codes.map(() => "?").join(",")}) ORDER BY row_id DESC LIMIT 1`)
    .bind(matricula,...codes).first();
}
async function audit(env, user, action, entityType, entityId = null, unitCode = null, metadata = {}) {
  const auditMetadata = user?.master_unit_session
    ? { ...metadata, session_mode:"master_unit", auth_role:user.auth_role || "super_admin" }
    : metadata;
  await env.DB.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,entity_type,entity_id,unit_code,metadata_json)
    VALUES(?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), user?.id || null, action, entityType, entityId, unitCode, JSON.stringify(auditMetadata)).run();
}
async function unitCodeFromName(env, name) {
  const row = await env.DB.prepare("SELECT code FROM units WHERE upper(name)=upper(?) AND active=1").bind(String(name || "").trim()).first();
  return row?.code || null;
}
async function unitNameFromCode(env, code) {
  const row = await env.DB.prepare("SELECT name FROM units WHERE code=?").bind(code).first();
  return row?.name || "";
}
function parseDate(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function addDays(dateString, days) {
  if (!dateString) return null;
  const [y,m,d] = dateString.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m-1, d)); dt.setUTCDate(dt.getUTCDate()+days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,"0")}-${String(dt.getUTCDate()).padStart(2,"0")}`;
}
function returnDateFor(situation, initialDate) {
  const normalized = String(situation || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (normalized === "FALTA DE CONTATO") return addDays(initialDate, 2);
  if (normalized === "FALTA DE EQUIPAMENTO") return addDays(initialDate, 15);
  if (normalized === "AUSENCIA DE SINAL") return addDays(initialDate, 30);
  return null;
}
function computeStatus(finalizationStatus, finalDate) {
  if (String(finalizationStatus || "").toUpperCase() === "FINALIZADO") return "CONCLUÍDO";
  if (!finalDate) return "";
  const today = localDateString();
  return today > finalDate ? "REQUER ATENÇÃO" : "AGUARDANDO";
}
function formatLegacyDeliveryValue(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number" && Number.isFinite(value)) {
    const wholeDays = Math.floor(value);
    const fraction = value - wholeDays;
    const date = new Date(Date.UTC(1899,11,30) + wholeDays * 86400000);
    if (Number.isNaN(date.getTime())) return String(value);
    const pad = n => String(n).padStart(2,"0");
    const base = pad(date.getUTCDate()) + "/" + pad(date.getUTCMonth()+1) + "/" + date.getUTCFullYear();
    if (fraction <= 0) return base;
    const minutes = Math.round(fraction * 1440);
    return base + " AS " + pad(Math.floor(minutes/60)) + "h" + pad(minutes%60) + "min";
  }
  return String(value);
}
function formatRecord(row) {
  const unitName = row.unit_name || row.unit_code || "";
  let legacyValues = [];
  if (row.legacy_source_sheet === "CONCLUIDOS" && row.legacy_values_json) {
    try { legacyValues = JSON.parse(row.legacy_values_json); } catch {}
  }
  const legacyDelivery = row.legacy_source_sheet === "CONCLUIDOS" ? formatLegacyDeliveryValue(legacyValues[11]) : "";
  return {
    rowNumber: row.row_id,
    archiveBucket: row.archive_bucket || (["CONCLUÍDO","CONCLUIDO"].includes(String(row.status || "").toUpperCase()) ? "CONCLUIDOS" : "GERAL"),
    colL_dataEnvio: legacyDelivery,
    colA_id: row.matricula || "",
    colB: row.person_name || "",
    colC_situacao: row.situation || "",
    colD_dataInicial: row.initial_date || "",
    colE_hora: row.initial_time ? String(row.initial_time).slice(0,5) : "",
    colF_dataFinal: row.final_date || "",
    colG_status: row.status || "",
    colH_finalizado: row.finalization_status || "",
    colI_local: unitName,
    colJ_servidor: row.server_name || "",
    colK_observacoes: row.observations || "",
    colL_registroPrimeiroTermo: row.legacy_source_sheet === "CONCLUIDOS" ? "" : (row.first_term_date || ""),
    colM_tipoTermo: row.term_type || "",
    colN_tipoMonitorado: row.monitored_type || "",
    colO_historicoTransferencia: row.transfer_history || "",
    colP_oficioEmitido: row.office_issued || "",
    recordUuid: row.record_uuid,
  };
}
async function verifyCurrentPassword(env, userId, password) {
  if (!password) return false;
  const u = await env.DB.prepare("SELECT password_hash,password_salt,password_iterations FROM users WHERE id=? AND active=1").bind(userId).first();
  if (!u) return false;
  const calculated = await passwordHash(password, u.password_salt, u.password_iterations);
  return constantTimeEqual(calculated, u.password_hash);
}
async function passwordMatchesStoredPassword(env, userId, password) {
  const u = await env.DB.prepare("SELECT password_hash,password_salt,password_iterations FROM users WHERE id=? AND active=1").bind(userId).first();
  if (!u) return false;
  const calculated = await passwordHash(String(password ?? ""), u.password_salt, u.password_iterations);
  return constantTimeEqual(calculated, u.password_hash);
}
async function recordLoginFailure(env, identifier) {
  const key = await sha256(identifier.toLowerCase());
  const row = await env.DB.prepare("SELECT attempts,window_started_at,locked_until FROM login_attempts WHERE identifier_hash=?").bind(key).first();
  const now = Date.now();
  if (row?.locked_until && Date.parse(row.locked_until) > now) return;
  const withinWindow = row && now - Date.parse(row.window_started_at) < 15 * 60 * 1000;
  const attempts = withinWindow ? Number(row.attempts) + 1 : 1;
  const lockUntil = attempts >= 8 ? new Date(now + 15 * 60 * 1000).toISOString() : null;
  await env.DB.prepare(`INSERT INTO login_attempts(identifier_hash,attempts,window_started_at,locked_until)
    VALUES(?,?,?,?) ON CONFLICT(identifier_hash) DO UPDATE SET attempts=excluded.attempts,window_started_at=excluded.window_started_at,locked_until=excluded.locked_until`)
    .bind(key, attempts, withinWindow ? row.window_started_at : nowIso(), lockUntil).run();
}
async function createLoginSession(env, request, user, sessionOptions = {}) {
  const token = randomHex(32);
  await env.DB.prepare("INSERT INTO web_sessions(id,user_id,token_hash,expires_at,ip_hash,user_agent_hash,session_mode,unit_context_code) VALUES(?,?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), user.id, await sha256(token), new Date(Date.now()+SESSION_HOURS*3600*1000).toISOString(),
      await sha256(request.headers.get("cf-connecting-ip") || ""), await sha256(request.headers.get("user-agent") || ""),
      sessionOptions.sessionMode || null, sessionOptions.unitContextCode || null).run();
  await env.DB.prepare("UPDATE users SET failed_attempts=0,locked_until=NULL,last_login_at=?,updated_at=? WHERE id=?")
    .bind(nowIso(), nowIso(), user.id).run();
  return token;
}
function profileRoleLabel(role) {
  return ({
    super_admin:"ADMINISTRADOR MASTER - YURI CRUZ",admin:"ADMINISTRADOR",
    sme:"SR. INÁCIO - SME",cme:"SR. RENATO - CME",
    supervisor:"SUPERVISÃO",supervisor_cme:"SUPERVISÃO - CME",director:"DIRETOR",operator:"OPERADOR MASTER",unit:"UNIDADE"
  })[role] || String(role || "").toLocaleUpperCase("pt-BR");
}
async function profileDisplayName(env,user) {
  const unitName=user.unit_code?String(await unitNameFromCode(env,user.unit_code)||"").toLocaleUpperCase("pt-BR"):"";
  if(user.role==="super_admin")return "ADMINISTRADOR MASTER - YURI CRUZ";
  if(user.role==="admin")return "ADMINISTRADOR";
  if(user.role==="sme")return "SR. INÁCIO - SME";
  if(user.role==="cme")return "SR. RENATO - CME";
  if(user.role==="supervisor")return "SUPERVISÃO";
  if(user.role==="supervisor_cme")return "SUPERVISÃO - CME";
  if(user.role==="director")return "DIRETOR"+(unitName?" - "+unitName:"");
  if(["unit","operator"].includes(user.role))return profileRoleLabel(user.role)+(unitName?" - "+unitName:"");
  return String(user.display_name||profileRoleLabel(user.role)).toLocaleUpperCase("pt-BR");
}
async function listAdminLoginOptions(env,front="admin") {
  const chatOnly=front==="chat_admin";
  const rows=await env.DB.prepare(`
    SELECT u.id,u.role,u.unit_code,un.name AS unit_name,
      (SELECT un2.name FROM user_unit_access ua JOIN units un2 ON un2.code=ua.unit_code
        WHERE ua.user_id=u.id ORDER BY un2.name COLLATE NOCASE LIMIT 1) AS first_authorized_unit,
      (SELECT COUNT(*) FROM user_unit_access ua WHERE ua.user_id=u.id) AS authorized_unit_count
    FROM users u LEFT JOIN units un ON un.code=u.unit_code
    WHERE u.active=1 AND u.role IN (${chatOnly?"'super_admin'":"'super_admin','admin','sme','cme','supervisor','supervisor_cme','director'"})
    ORDER BY CASE u.role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 WHEN 'sme' THEN 2
      WHEN 'cme' THEN 3 WHEN 'supervisor' THEN 4 WHEN 'supervisor_cme' THEN 5 WHEN 'director' THEN 6 ELSE 99 END,
      COALESCE(un.name,'') COLLATE NOCASE
  `).all();
  const options=(rows.results||[]).map(row=>{
    const scopedSupervisor=["supervisor","supervisor_cme"].includes(row.role);
    const authorizedUnitCount=Math.max(0,Number(row.authorized_unit_count)||0);
    const scope=scopedSupervisor
      ? " ("+authorizedUnitCount+" "+(authorizedUnitCount===1?"UNIDADE":"UNIDADES")+")"
      : "";
    return {
      key:row.id,
      userId:row.id,
      role:row.role,
      unitCode:row.unit_code||null,
      label:row.role==="super_admin"?"ADMINISTRADOR MASTER - YURI CRUZ":
        row.role==="director"?"DIRETOR - "+String(row.unit_name||"UNIDADE NÃO DEFINIDA").toLocaleUpperCase("pt-BR"):
        profileRoleLabel(row.role)+scope
    };
  });
  return json({success:true,options});
}

async function handleLogin(request,env,body) {
  const front=body.front==="chat_admin"?"chat_admin":body.front==="admin"?"admin":"units";
  const unitName=body.unit||"",password=String(body.password||body.senha||"");
  let unitCode=null,user=null,identity="",masterUnitSession=false;
  if(!password)return json({success:false,error:"Informe a senha."},400);
  if(front==="units"){
    unitCode=await unitCodeFromName(env,unitName);if(!unitCode)return json({success:false,error:"Unidade não reconhecida."},403);
    identity="unit:"+unitCode;
    user=await env.DB.prepare("SELECT * FROM users WHERE unit_code=? AND active=1 AND role IN ('unit','operator') ORDER BY CASE role WHEN 'unit' THEN 0 ELSE 1 END LIMIT 1").bind(unitCode).first();
    const unitKey=await sha256(identity.toLowerCase());
    const unitAttempts=await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE identifier_hash=?").bind(unitKey).first();
    const unitLocked=!!(unitAttempts?.locked_until&&Date.parse(unitAttempts.locked_until)>Date.now());
    let unitPasswordValid=false;
    if(!unitLocked&&user){
      unitPasswordValid=await constantTimeEqual(await passwordHash(password,user.password_salt,user.password_iterations||PBKDF2_ITERATIONS),user.password_hash);
      if(!unitPasswordValid&&user.role==="unit"){
        const operator=await env.DB.prepare("SELECT * FROM users WHERE unit_code=? AND active=1 AND role='operator' LIMIT 1").bind(unitCode).first();
        if(operator&&await constantTimeEqual(await passwordHash(password,operator.password_salt,operator.password_iterations||PBKDF2_ITERATIONS),operator.password_hash)){user=operator;unitPasswordValid=true;}
      }
    }
    if(!unitPasswordValid){
      const masterUser=await env.DB.prepare("SELECT * FROM users WHERE role='super_admin' AND active=1 ORDER BY id LIMIT 1").first();
      if(!masterUser){if(unitLocked)return json({success:false,error:"Acesso temporariamente bloqueado. Tente novamente mais tarde."},429);await recordLoginFailure(env,identity);return json({success:false,error:user?"Senha incorreta.":"Perfil não cadastrado ou sem permissão para esta área."},401);}
      const masterIdentity="admin:user:"+masterUser.id,masterKey=await sha256(masterIdentity.toLowerCase());
      const masterAttempts=await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE identifier_hash=?").bind(masterKey).first();
      if(masterAttempts?.locked_until&&Date.parse(masterAttempts.locked_until)>Date.now())return json({success:false,error:"Acesso temporariamente bloqueado. Tente novamente mais tarde."},429);
      const masterPasswordValid=await constantTimeEqual(await passwordHash(password,masterUser.password_salt,masterUser.password_iterations||PBKDF2_ITERATIONS),masterUser.password_hash);
      if(masterPasswordValid){user=masterUser;masterUnitSession=true;}
      else{if(!unitLocked)await recordLoginFailure(env,identity);await recordLoginFailure(env,masterIdentity);return json({success:false,error:unitLocked?"Acesso temporariamente bloqueado. Tente novamente mais tarde.":"Senha incorreta."},unitLocked?429:401);}
    }
  }else{
    const role=String(body.role||"").trim(),selectedUserId=String(body.userId||"").trim();
    const allowedLoginRoles=new Set(["super_admin","admin","sme","cme","supervisor","supervisor_cme","director"]);
    if(!allowedLoginRoles.has(role))return json({success:false,error:"Selecione um perfil válido."},400);
    if(selectedUserId){identity="admin:user:"+selectedUserId;user=await env.DB.prepare("SELECT * FROM users WHERE id=? AND role=? AND active=1").bind(selectedUserId,role).first();unitCode=user?.unit_code||null;if(user&&role==="director"&&!unitCode)return json({success:false,error:"Selecione uma unidade válida para o Diretor."},400);}
    else{unitCode=String(body.unitCode||"").trim()||null;const unitRequired=role==="director";if((unitRequired&&!unitCode)||(!unitRequired&&unitCode))return json({success:false,error:"Selecione um perfil e uma unidade válidos."},400);identity="admin:"+role+":"+(unitCode||"global");user=await env.DB.prepare("SELECT * FROM users WHERE role=? AND unit_code IS ? AND active=1 LIMIT 1").bind(role,unitCode).first();}
    if(front==="chat_admin"&&(role!=="super_admin"||unitCode))return json({success:false,error:"Acesso exclusivo ao superadministrador."},403);
    if(user&&(front==="chat_admin"?user.role!=="super_admin":!ROLE_SUPERVISION.has(user.role)))user=null;
    if(!user){await recordLoginFailure(env,identity);return json({success:false,error:"Perfil não cadastrado ou sem permissão para esta área."},401);}
    const key=await sha256(identity.toLowerCase()),attempts=await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE identifier_hash=?").bind(key).first();
    if(attempts?.locked_until&&Date.parse(attempts.locked_until)>Date.now())return json({success:false,error:"Acesso temporariamente bloqueado. Tente novamente mais tarde."},429);
    if(!await constantTimeEqual(await passwordHash(password,user.password_salt,user.password_iterations||PBKDF2_ITERATIONS),user.password_hash)){await recordLoginFailure(env,identity);return json({success:false,error:"Senha incorreta."},401);}
  }
  if(front==="units"&&!masterUnitSession&&user.unit_code!==unitCode&&!ROLE_ADMIN.has(user.role))return json({success:false,error:"Esta conta não está autorizada para a unidade selecionada."},403);
  if(front==="admin"&&!ROLE_SUPERVISION.has(user.role))return json({success:false,error:"Acesso não autorizado ao Controle Geral."},403);
  if(front==="chat_admin"&&user.role!=="super_admin")return json({success:false,error:"Acesso exclusivo ao superadministrador."},403);
  if(!masterUnitSession){
    try{
      const encryptedPassword=await encryptStoredPassword(env,password);
      await env.DB.prepare("UPDATE users SET password_ciphertext=?,password_nonce=?,password_changed_at=COALESCE(password_changed_at,?) WHERE id=?").bind(encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso(),user.id).run();
      if(user.unit_code&&["unit","operator"].includes(user.role)){
        const baseline=await env.DB.prepare("SELECT default_password_hash,default_password_salt,default_password_iterations FROM units WHERE code=?").bind(user.unit_code).first();
        if(baseline&&await constantTimeEqual(await passwordHash(password,baseline.default_password_salt,baseline.default_password_iterations||PBKDF2_ITERATIONS),baseline.default_password_hash))await env.DB.prepare("UPDATE units SET default_password_ciphertext=?,default_password_nonce=?,updated_at=? WHERE code=?").bind(encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso(),user.unit_code).run();
      }
    }catch(error){console.error("Password recovery encryption unavailable:",error instanceof Error?error.message:"encryption error");}
  }
  const sessionOptions=masterUnitSession?{sessionMode:"master_unit",unitContextCode:unitCode}:undefined;
  const token=await createLoginSession(env,request,user,sessionOptions);
  const sessionUser=masterUnitSession?{...user,auth_role:user.role,role:"operator",unit_code:unitCode,must_change_password:0,master_unit_session:true}:user;
  await audit(env,sessionUser,"LOGIN","session",null,masterUnitSession?unitCode:user.unit_code,{front,role:masterUnitSession?"super_admin":user.role,unitCode:masterUnitSession?unitCode:user.unit_code,...(masterUnitSession?{session_mode:"master_unit"}:{})});
  const effectiveUnitCode=masterUnitSession?unitCode:user.unit_code;
  const userInfo={id:user.id,username:user.username,displayName:masterUnitSession?"ADMINISTRADOR MASTER - YURI CRUZ":await profileDisplayName(env,user),role:masterUnitSession?"operator":user.role,unitCode:effectiveUnitCode,unitName:await unitNameFromCode(env,effectiveUnitCode),mustChangePassword:masterUnitSession?false:!!user.must_change_password,...(masterUnitSession?{masterUnitSession:true,authRole:"super_admin"}:{})};
  const response=json({success:true,user:userInfo},200,{"set-cookie":sessionCookie(token,SESSION_HOURS*3600,masterUnitSession?"master_unit":front)});
  if(front==="units"&&!masterUnitSession)response.headers.append("set-cookie",sessionCookie("",0,"master_unit"));
  return response;
}
async function logout(request, env, frontOverride = "") {
  const front = frontOverride || request.headers.get("x-app-front") || "";
  const cookieName = front === "chat_admin" ? CHAT_ADMIN_SESSION_COOKIE
    : front === "master_unit" ? MASTER_UNIT_SESSION_COOKIE : SESSION_COOKIE;
  const token = parseCookies(request)[cookieName];
  let sessionRevoked = true;
  if (token) {
    try {
      await env.DB.prepare("DELETE FROM web_sessions WHERE token_hash=?").bind(await sha256(token)).run();
    } catch (error) {
      sessionRevoked = false;
      console.error(JSON.stringify({
        message: "Session revocation failed during logout",
        front,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }
  // Even if D1 is temporarily unavailable, expire the browser cookie so the
  // user can leave the forced-password screen and return to the login page.
  return json({ success:true, sessionRevoked }, 200, { "set-cookie":sessionCookie("",0,front) });
}
async function getUnits(env) {
  const r = await env.DB.prepare("SELECT code,name FROM units WHERE active=1 ORDER BY name").all();
  return r.results || [];
}
async function fetchRecords(env, user, front, accessibleUnitsOverride = null) {
  let sql = `SELECT t.*,u.name AS unit_name FROM terms t JOIN units u ON u.code=t.unit_code WHERE t.active=1`;
  const params = [];
  if (front === "units") {
    if (!["unit","operator"].includes(user.role) || !user.unit_code) return [];
    sql += " AND t.unit_code=? AND t.archived_for_unit=0";
    params.push(user.unit_code);
  } else {
    if (!ROLE_SUPERVISION.has(user.role)) return [];
    const accessible = Array.isArray(accessibleUnitsOverride) ? accessibleUnitsOverride : await getAccessibleUnits(env, user);
    if (!accessible.length) return [];
    sql += ` AND t.unit_code IN (${accessible.map(() => "?").join(",")})`;
    params.push(...accessible);
  }
  sql += " ORDER BY t.initial_date DESC,t.row_id DESC";
  const r = await env.DB.prepare(sql).bind(...params).all();
  return (r.results || []).map(formatRecord);
}

async function getTermsRevision(env) {
  const row = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='terms_revision'").first();
  return String(row?.setting_value || "0");
}

async function bumpTermsRevision(env) {
  const revision = crypto.randomUUID();
  try {
    await env.DB.prepare(`INSERT INTO app_settings(setting_key,setting_value,updated_at)
      VALUES('terms_revision',?,?)
      ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at`)
      .bind(revision,nowIso()).run();
  } catch (error) {
    console.error(JSON.stringify({message:"D1 terms cache revision update failed",error:error instanceof Error ? error.message : String(error)}));
  }
}

async function cachedRead(env, cacheKey, revision, loader) {
  const cache = env.READ_CACHE;
  if (!cache) return loader();
  try {
    const cached = await cache.get(cacheKey,{type:"json",cacheTtl:READ_CACHE_LOCAL_TTL_SECONDS});
    if (cached && cached.revision === revision && Array.isArray(cached.records)) return cached.records;
  } catch {}
  const pendingExisting = readCacheInflight.get(cacheKey);
  if (pendingExisting) return pendingExisting;
  const pending = (async () => {
    const value = await loader();
    try {
      await cache.put(cacheKey,JSON.stringify({revision,records:value}),{expirationTtl:READ_CACHE_EXPIRATION_SECONDS});
    } catch {}
    return value;
  })();
  readCacheInflight.set(cacheKey,pending);
  try {
    return await pending;
  } finally {
    if (readCacheInflight.get(cacheKey) === pending) readCacheInflight.delete(cacheKey);
  }
}

async function fetchRecordsCached(env, user, front, requestUrl) {
  const accessibleUnits = front === "units" ? [user.unit_code].filter(Boolean) : await getAccessibleUnits(env,user);
  const scope = [...new Set(accessibleUnits.map(String))].sort();
  // Unit pages already use a unit-specific D1 index and stay on the primary source.
  // Shared KV caching is reserved for multi-unit administrative/supervision scopes.
  if (front === "units" || scope.length < 2 || !env.READ_CACHE) {
    return fetchRecords(env,user,front,accessibleUnits);
  }
  const revision = await getTermsRevision(env);
  const cacheIdentity = JSON.stringify({version:3,front,scope,revision});
  const digest = await sha256(cacheIdentity);
  const cacheKey = "terms:scope:v3:" + digest;
  return cachedRead(env,cacheKey,revision,() => fetchRecords(env,user,front,accessibleUnits));
}

function calculateStats(records) {
  const stats = { total:records.length, concluido:0, concluidos:0, requerAtencao:0, aguardando:0, pendentes:0, faltaContato:0, ausenciaSinal:0, faltaEquipamento:0, mariaDaPenha:0, mariaPenha:0, agendadosHoje:0, unidades:{} };
  const today = localDateString();
  for (const r of records) {
    const status = String(r.colG_status || "").toUpperCase();
    if (status === "CONCLUÍDO" || status === "CONCLUIDO") { stats.concluido++; stats.concluidos++; }
    else if (status === "REQUER ATENÇÃO" || status === "REQUER ATENCAO") stats.requerAtencao++;
    else if (status === "AGUARDANDO") stats.aguardando++;
    if (String(r.colH_finalizado || "").toUpperCase() === "PENDENTE") stats.pendentes++;
    const sit = String(r.colC_situacao || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    if (sit === "FALTA DE CONTATO") stats.faltaContato++;
    if (sit === "AUSENCIA DE SINAL") stats.ausenciaSinal++;
    if (sit === "FALTA DE EQUIPAMENTO") stats.faltaEquipamento++;
    const tipo = String(r.colN_tipoMonitorado || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    if (tipo.includes("MARIA DA PENHA") || tipo.includes("MEDIDA PROTETIVA")) { stats.mariaDaPenha++; stats.mariaPenha++; }
    if (r.colF_dataFinal === today) stats.agendadosHoje++;
    const unit = r.colI_local || ""; if (unit) stats.unidades[unit] = (stats.unidades[unit] || 0) + 1;
  }
  return stats;
}
async function ensureLegacyImportSchema(env) {
  const info = await env.DB.prepare("PRAGMA table_info(terms)").all();
  const columns = new Set((info.results || []).map(row => row.name));
  const additions = [
    ["archive_bucket", "ALTER TABLE terms ADD COLUMN archive_bucket TEXT NOT NULL DEFAULT 'GERAL'"],
    ["legacy_source_sheet", "ALTER TABLE terms ADD COLUMN legacy_source_sheet TEXT"],
    ["legacy_source_row", "ALTER TABLE terms ADD COLUMN legacy_source_row INTEGER"],
    ["legacy_source_key", "ALTER TABLE terms ADD COLUMN legacy_source_key TEXT"],
    ["legacy_values_json", "ALTER TABLE terms ADD COLUMN legacy_values_json TEXT"],
    ["legacy_status_locked", "ALTER TABLE terms ADD COLUMN legacy_status_locked INTEGER NOT NULL DEFAULT 0"]
  ];
  for (const [name, sql] of additions) {
    if (!columns.has(name)) await env.DB.prepare(sql).run();
  }
  await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_terms_legacy_source_key ON terms(legacy_source_key) WHERE legacy_source_key IS NOT NULL").run();
}

async function recalcAll(env, unitCode = null) {
  const rows = await env.DB.prepare(`SELECT row_id,status,finalization_status,final_date FROM terms WHERE active=1 AND legacy_status_locked=0 ${unitCode ? "AND unit_code=?" : ""}`).bind(...(unitCode ? [unitCode] : [])).all();
  const statements = [];
  for (const r of (rows.results || [])) {
    const nextStatus = computeStatus(r.finalization_status,r.final_date);
    const nextArchive = nextStatus === "CONCLUÍDO" ? "CONCLUIDOS" : "GERAL";
    const nextArchived = nextArchive === "CONCLUIDOS" ? 1 : 0;
    if (String(r.status || "") !== nextStatus) {
      statements.push(env.DB.prepare("UPDATE terms SET status=?,archive_bucket=?,archived_for_unit=?,updated_at=? WHERE row_id=?")
        .bind(nextStatus,nextArchive,nextArchived,nowIso(),r.row_id));
    }
  }
  if (statements.length) {
    await env.DB.batch(statements);
    await bumpTermsRevision(env);
  }
}

const COMPLETED_ARCHIVE_START_DATE = "2027-01-01";
const COMPLETED_ARCHIVE_BATCH_SIZE = 40;
const COMPLETED_ARCHIVE_MAX_BATCHES = 5;

async function getCompletedArchiveSettings(env) {
  const result = await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings WHERE setting_key LIKE 'completed_archive_%'").all();
  const settings = {};
  for (const row of (result.results || [])) settings[row.setting_key] = row.setting_value;
  const retention = Number(settings.completed_archive_retention_days || 90);
  return {
    raw: settings,
    retentionDays: retention === 120 ? 120 : 90,
    activatedAt: settings.completed_archive_activated_at || null,
    initialStartedAt: settings.completed_archive_initial_started_at || null,
    initialDoneAt: settings.completed_archive_initial_done_at || null,
    initialCutoff: Number(settings.completed_archive_initial_cutoff_row_id || 0),
    initialCursor: Number(settings.completed_archive_initial_cursor || 0),
    lastError: settings.completed_archive_last_error || null,
    lastRunAt: settings.completed_archive_last_run_at || null,
    archivedTotal: Number(settings.completed_archive_total || 0),
  };
}

async function saveCompletedArchiveSettings(env, values) {
  const now = nowIso();
  const statements = Object.entries(values).map(([key, value]) =>
    env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at")
      .bind(key, String(value), now)
  );
  if (statements.length) await env.DB.batch(statements);
}

async function getCompletedArchiveStatus(env) {
  const config = await getCompletedArchiveSettings(env);
  const today = localDateString();
  const completed = await env.DB.prepare("SELECT COUNT(*) AS total FROM terms WHERE active=1 AND status IN ('CONCLUÍDO','CONCLUIDO') AND archive_bucket='CONCLUIDOS'").first();
  let initialRemaining = 0;
  if (config.initialStartedAt && !config.initialDoneAt) {
    const remaining = await env.DB.prepare("SELECT COUNT(*) AS total FROM terms WHERE active=1 AND row_id<=? AND updated_at<=? AND status IN ('CONCLUÍDO','CONCLUIDO') AND archive_bucket='CONCLUIDOS'")
      .bind(config.initialCutoff, config.initialStartedAt).first();
    initialRemaining = Number(remaining?.total || 0);
  }
  const eligibleDateReached = today >= COMPLETED_ARCHIVE_START_DATE;
  return {
    retentionDays: config.retentionDays,
    activationDate: COMPLETED_ARCHIVE_START_DATE,
    activatedAt: config.activatedAt,
    initialStartedAt: config.initialStartedAt,
    initialDoneAt: config.initialDoneAt,
    initialRemaining,
    currentConcludedCount: Number(completed?.total || 0),
    archivedTotal: config.archivedTotal,
    lastRunAt: config.lastRunAt,
    lastError: config.lastError,
    storageConfigured: !!env.ARCHIVE_VAULT,
    eligibleDateReached,
    canStartInitial: eligibleDateReached && !!env.ARCHIVE_VAULT && !config.initialStartedAt && !config.initialDoneAt,
    initialInProgress: !!config.initialStartedAt && !config.initialDoneAt,
    automaticEnabled: !!config.activatedAt && !!config.initialDoneAt,
  };
}

async function acquireCompletedArchiveLock(env) {
  const now = nowIso();
  const lockValue = new Date(Date.now() + 20 * 60 * 1000).toISOString() + "|" + crypto.randomUUID();
  const result = await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES('completed_archive_lock',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at WHERE substr(app_settings.setting_value,1,24)<?")
    .bind(lockValue, now, now).run();
  return Number(result.meta?.changes || 0) > 0 ? lockValue : null;
}

async function releaseCompletedArchiveLock(env, lockValue) {
  if (!lockValue) return;
  await env.DB.prepare("DELETE FROM app_settings WHERE setting_key='completed_archive_lock' AND setting_value=?")
    .bind(lockValue).run();
}

async function archiveCompletedBatch(env, mode, config, actorUser = null) {
  if (!env.ARCHIVE_VAULT || typeof env.ARCHIVE_VAULT.put !== "function") {
    throw new Error("O armazenamento privado de arquivamento não está conectado ao Worker.");
  }
  const snapshotAt = nowIso();
  let sql;
  let params;
  if (mode === "initial") {
    sql = "SELECT * FROM terms WHERE active=1 AND row_id>? AND row_id<=? AND updated_at<=? AND status IN ('CONCLUÍDO','CONCLUIDO') AND archive_bucket='CONCLUIDOS' ORDER BY row_id ASC LIMIT ?";
    params = [config.initialCursor, config.initialCutoff, config.initialStartedAt, COMPLETED_ARCHIVE_BATCH_SIZE];
  } else {
    const ageCutoff = new Date(Date.now() - config.retentionDays * 24 * 60 * 60 * 1000).toISOString();
    sql = "SELECT * FROM terms WHERE active=1 AND created_at>=? AND created_at<=? AND status IN ('CONCLUÍDO','CONCLUIDO') AND archive_bucket='CONCLUIDOS' ORDER BY created_at ASC,row_id ASC LIMIT ?";
    params = [config.activatedAt, ageCutoff, COMPLETED_ARCHIVE_BATCH_SIZE];
  }

  const rowsResult = await env.DB.prepare(sql).bind(...params).all();
  const rows = rowsResult.results || [];
  if (!rows.length) {
    if (mode === "initial") {
      await saveCompletedArchiveSettings(env, {
        completed_archive_initial_done_at: snapshotAt,
        completed_archive_last_run_at: snapshotAt,
        completed_archive_last_error: "",
      });
    } else {
      await saveCompletedArchiveSettings(env, {
        completed_archive_last_run_at: snapshotAt,
        completed_archive_last_error: "",
      });
    }
    return { done: true, processed: 0 };
  }

  const rowIds = rows.map(row => Number(row.row_id));
  const recordUuids = rows.map(row => String(row.record_uuid));
  const placeholders = recordUuids.map(() => "?").join(",");
  const transfersResult = await env.DB.prepare(
    "SELECT * FROM term_transfers WHERE record_uuid IN (" + placeholders + ") AND created_at<=? ORDER BY created_at ASC"
  ).bind(...recordUuids, snapshotAt).all();
  const transferRows = transfersResult.results || [];

  const pairs = [...new Map(rows.map(row => [
    String(row.unit_code) + "|" + String(row.matricula),
    { unit_code: String(row.unit_code), matricula: String(row.matricula) },
  ])).values()];
  let sensitiveRows = [];
  if (pairs.length) {
    const pairWhere = pairs.map(() => "(unit_code=? AND matricula=?)").join(" OR ");
    const sensitiveResult = await env.DB.prepare(
      "SELECT * FROM cadastro_sensitive WHERE (" + pairWhere + ") AND updated_at<=?"
    ).bind(...pairs.flatMap(pair => [pair.unit_code, pair.matricula]), snapshotAt).all();
    sensitiveRows = sensitiveResult.results || [];
  }

  const sortedIds = [...rowIds].sort((a, b) => a - b);
  const firstId = sortedIds[0];
  const lastId = sortedIds[sortedIds.length - 1];
  const day = localDateString(new Date(snapshotAt));
  const prefix = mode === "initial" ? "completed-terms/v1/initial/" : "completed-terms/v1/automatic/";
  const objectKey = prefix + day + "/terms-" + firstId + "-" + lastId + ".json";
  const archiveDocument = {
    archiveVersion: 1,
    archiveType: mode,
    archivedAt: snapshotAt,
    activationAt: config.activatedAt,
    retentionDays: config.retentionDays,
    initialCutoffRowId: mode === "initial" ? config.initialCutoff : null,
    requestedBy: actorUser?.id || null,
    terms: rows,
    termTransfers: transferRows,
    cadastroSensitiveEncrypted: sensitiveRows,
  };

  // R2 write must finish before any D1 row is removed.
  await env.ARCHIVE_VAULT.put(objectKey, JSON.stringify(archiveDocument), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: {
      archiveType: mode,
      archivedAt: snapshotAt,
      termCount: String(rows.length),
      firstRowId: String(firstId),
      lastRowId: String(lastId),
      retentionDays: String(config.retentionDays),
    },
  });

  const deleteStatements = [];
  for (const row of rows) {
    let matchSql = "row_id=? AND version=? AND updated_at=? AND active=1 AND status IN ('CONCLUÍDO','CONCLUIDO') AND archive_bucket='CONCLUIDOS'";
    const matchParams = [row.row_id, row.version, row.updated_at];
    if (mode === "initial") {
      matchSql += " AND updated_at<=?";
      matchParams.push(config.initialStartedAt);
    } else {
      const ageCutoff = new Date(Date.now() - config.retentionDays * 24 * 60 * 60 * 1000).toISOString();
      matchSql += " AND created_at>=? AND created_at<=?";
      matchParams.push(config.activatedAt, ageCutoff);
    }
    deleteStatements.push(
      env.DB.prepare("DELETE FROM term_transfers WHERE record_uuid=? AND created_at<=? AND EXISTS (SELECT 1 FROM terms WHERE " + matchSql + ")")
        .bind(row.record_uuid, snapshotAt, ...matchParams)
    );
    deleteStatements.push(
      env.DB.prepare("DELETE FROM terms WHERE " + matchSql).bind(...matchParams)
    );
  }

  const deleteResults = await env.DB.batch(deleteStatements);
  const deletedIds = [];
  const failedIds = [];
  for (let i = 0; i < rows.length; i++) {
    const changes = Number(deleteResults?.[i * 2 + 1]?.meta?.changes || 0);
    if (changes > 0) deletedIds.push(Number(rows[i].row_id));
    else failedIds.push(Number(rows[i].row_id));
  }

  // Keep encrypted unit data while another active term still references the same unit/matrícula.
  if (pairs.length) {
    try {
      const sensitiveDeletes = pairs.map(pair =>
        env.DB.prepare("DELETE FROM cadastro_sensitive WHERE unit_code=? AND matricula=? AND updated_at<=? AND NOT EXISTS (SELECT 1 FROM terms WHERE unit_code=? AND matricula=? AND active=1)")
          .bind(pair.unit_code, pair.matricula, snapshotAt, pair.unit_code, pair.matricula)
      );
      await env.DB.batch(sensitiveDeletes);
    } catch (error) {
      console.error(JSON.stringify({
        message: "Completed archive copied sensitive data to R2 but could not remove the D1 copy",
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }

  const nextCursor = mode === "initial"
    ? (failedIds.length ? Math.max(config.initialCursor, Math.min(...failedIds) - 1) : Math.max(...rowIds))
    : config.initialCursor;
  const nextTotal = config.archivedTotal + deletedIds.length;
  await saveCompletedArchiveSettings(env, {
    completed_archive_total: nextTotal,
    completed_archive_last_run_at: snapshotAt,
    completed_archive_last_error: "",
    ...(mode === "initial" ? { completed_archive_initial_cursor: nextCursor } : {}),
  });

  if (mode === "initial" && failedIds.length === 0) {
    const remaining = await env.DB.prepare("SELECT COUNT(*) AS total FROM terms WHERE active=1 AND row_id>? AND row_id<=? AND updated_at<=? AND status IN ('CONCLUÍDO','CONCLUIDO') AND archive_bucket='CONCLUIDOS'")
      .bind(nextCursor, config.initialCutoff, config.initialStartedAt).first();
    if (Number(remaining?.total || 0) === 0) {
      await saveCompletedArchiveSettings(env, {
        completed_archive_initial_done_at: nowIso(),
        completed_archive_last_error: "",
      });
    }
  }

  if (deletedIds.length) {
    try {
      await audit(env, actorUser, "ARCHIVE_COMPLETED_TERMS", "archive_batch", objectKey, null, {
        mode,
        archivedCount: deletedIds.length,
        candidateCount: rows.length,
        firstRowId: firstId,
        lastRowId: lastId,
      });
    } catch (error) {
      console.error(JSON.stringify({
        message: "Completed archive audit write failed",
        error: error instanceof Error ? error.message : String(error),
      }));
    }
    await bumpTermsRevision(env);
  }

  return {
    done: mode === "initial" ? !!(await getCompletedArchiveSettings(env)).initialDoneAt : rows.length < COMPLETED_ARCHIVE_BATCH_SIZE,
    processed: deletedIds.length,
    failed: failedIds.length,
    objectKey,
  };
}

async function processCompletedArchive(env, actorUser = null, maxBatches = COMPLETED_ARCHIVE_MAX_BATCHES) {
  const lockValue = await acquireCompletedArchiveLock(env);
  if (!lockValue) return { busy: true, processed: 0 };
  let processed = 0;
  try {
    for (let i = 0; i < maxBatches; i++) {
      const config = await getCompletedArchiveSettings(env);
      if (localDateString() < COMPLETED_ARCHIVE_START_DATE || !config.activatedAt) break;
      let mode = null;
      if (config.initialStartedAt && !config.initialDoneAt) mode = "initial";
      else if (config.initialDoneAt) mode = "automatic";
      if (!mode) break;
      const result = await archiveCompletedBatch(env, mode, config, actorUser);
      processed += Number(result.processed || 0);
      if (mode === "initial" && result.done) continue;
      if (result.done || Number(result.processed || 0) === 0 || Number(result.failed || 0) > 0) break;
    }
    return { busy: false, processed };
  } catch (error) {
    await saveCompletedArchiveSettings(env, {
      completed_archive_last_error: error instanceof Error ? error.message : String(error),
      completed_archive_last_run_at: nowIso(),
    });
    throw error;
  } finally {
    await releaseCompletedArchiveLock(env, lockValue);
  }
}

async function beginInitialCompletedArchive(env, user) {
  if (localDateString() < COMPLETED_ARCHIVE_START_DATE) {
    throw new Error("A limpeza inicial só poderá ser iniciada em 01/01/2027.");
  }
  if (!env.ARCHIVE_VAULT || typeof env.ARCHIVE_VAULT.put !== "function") {
    throw new Error("O armazenamento privado de arquivamento não está conectado ao Worker.");
  }
  const config = await getCompletedArchiveSettings(env);
  if (config.initialDoneAt) return { alreadyDone: true, status: await getCompletedArchiveStatus(env) };
  if (!config.initialStartedAt) {
    const maximum = await env.DB.prepare("SELECT COALESCE(MAX(row_id),0) AS max_row_id FROM terms").first();
    const startedAt = nowIso();
    await saveCompletedArchiveSettings(env, {
      completed_archive_retention_days: config.retentionDays,
      completed_archive_activated_at: startedAt,
      completed_archive_initial_started_at: startedAt,
      completed_archive_initial_cutoff_row_id: Number(maximum?.max_row_id || 0),
      completed_archive_initial_cursor: 0,
      completed_archive_last_error: "",
    });
  }
  const result = await processCompletedArchive(env, user, COMPLETED_ARCHIVE_MAX_BATCHES);
  return {
    started: true,
    alreadyRunning: !!result.busy,
    processed: Number(result.processed || 0),
    status: await getCompletedArchiveStatus(env),
  };
}

async function sensitiveEncrypt(env, object) {
  if (!env.APP_ENCRYPTION_KEY) throw new Error("A chave de criptografia de cadastro ainda não foi configurada.");
  const rawKey = fromBase64(env.APP_ENCRYPTION_KEY);
  if (rawKey.length !== 32) throw new Error("APP_ENCRYPTION_KEY deve conter 32 bytes em Base64.");
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const nonce = new Uint8Array(12); crypto.getRandomValues(nonce);
  const encrypted = await crypto.subtle.encrypt({ name:"AES-GCM", iv:nonce }, key, new TextEncoder().encode(JSON.stringify(object)));
  return { payload_ciphertext:toBase64(encrypted), payload_nonce:toBase64(nonce) };
}
async function sensitiveDecrypt(env, row) {
  if (!env.APP_ENCRYPTION_KEY) throw new Error("A chave de criptografia de cadastro ainda não foi configurada.");
  const rawKey = fromBase64(env.APP_ENCRYPTION_KEY);
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name:"AES-GCM", iv:fromBase64(row.payload_nonce) }, key, fromBase64(row.payload_ciphertext));
  return JSON.parse(new TextDecoder().decode(plaintext));
}
async function encryptStoredPassword(env, password) {
  const encrypted = await sensitiveEncrypt(env,{password:String(password)});
  return {password_ciphertext:encrypted.payload_ciphertext,password_nonce:encrypted.payload_nonce};
}
async function decryptStoredPassword(env, row) {
  if (!row || !row.password_ciphertext || !row.password_nonce) return null;
  const value = await sensitiveDecrypt(env,{payload_ciphertext:row.password_ciphertext,payload_nonce:row.password_nonce});
  return typeof value.password === "string" ? value.password : null;
}

function normalizeLegacyText(value) {
  return String(value == null ? "" : value).normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toUpperCase().replace(/\\s+/g," ").trim();
}
function legacyBaseIdentity(unitCode, matricula, initialDate, situation) {
  return [unitCode,normalizeLegacyText(matricula),String(initialDate || ""),normalizeLegacyText(situation)].join("\\u001f");
}
async function prepareLegacyExcelSync(env,user,payload) {
  if (!payload || payload.version !== 2 || !Array.isArray(payload.records) || payload.records.length < 1 || payload.records.length > 10000) {
    throw new Error("Arquivo Excel inválido ou sem registros reconhecidos.");
  }
  const unitResult = await env.DB.prepare("SELECT code,name FROM units WHERE active=1").all();
  const units = new Map((unitResult.results || []).map(row => [normalizeLegacyText(row.name),row.code]));
  const normalized = [];
  const occurrences = new Map();
  const unitCodes = new Set();
  const sheetCounts = {GERAL:0,CONCLUIDOS:0};
  for (const source of payload.records) {
    const sourceSheet = String(source.sourceSheet || "");
    if (sourceSheet !== "GERAL" && sourceSheet !== "CONCLUIDOS") throw new Error("A planilha precisa conter as abas GERAL e CONCLUIDOS.");
    const unitCode = units.get(normalizeLegacyText(source.local));
    const matricula = String(source.matricula == null ? "" : source.matricula).trim().replace(/\\.0$/,"");
    const nome = String(source.nome == null ? "" : source.nome).trim();
    const situacao = String(source.situacao == null ? "" : source.situacao).trim();
    const dataInicial = parseDate(source.dataInicial);
    const sourceRow = Number(source.sourceRow);
    if (!unitCode || !matricula || !nome || !dataInicial || !Number.isInteger(sourceRow) || sourceRow < 6 ||
        !Array.isArray(source.legacyValues) || source.legacyValues.length !== 16) {
      throw new Error("Há uma linha inválida ou uma unidade sem correspondência na linha " + (sourceRow || "?") + " da aba " + sourceSheet + ". Nenhum dado foi alterado.");
    }
    const base = legacyBaseIdentity(unitCode,matricula,dataInicial,situacao);
    const occurrence = (occurrences.get(base) || 0) + 1;
    occurrences.set(base,occurrence);
    const normalizedRow = {
      sourceSheet,sourceRow,unitCode,local:String(source.local || "").trim(),matricula,nome,situacao,
      dataInicial,horaInicial:String(source.horaInicial || "").trim().slice(0,5),
      dataFinal:parseDate(source.dataFinal),status:String(source.status == null ? "" : source.status).trim(),
      finalizado:String(source.finalizado || "PENDENTE").trim().toUpperCase(),
      servidor:String(source.servidor || "").trim(),observacoes:String(source.observacoes || ""),
      dataPrimeiroTermo:sourceSheet === "GERAL" ? parseDate(source.dataPrimeiroTermo) : null,
      tipoTermo:String(source.tipoTermo || "").trim(),tipoMonitorado:String(source.tipoMonitorado || "").trim(),
      historicoTransferencia:String(source.historicoTransferencia || ""),oficioEmitido:String(source.oficioEmitido || ""),
      legacyValues:source.legacyValues,base,occurrence,archiveBucket:sourceSheet === "CONCLUIDOS" ? "CONCLUIDOS" : "GERAL"
    };
    if (!["PENDENTE","FINALIZADO"].includes(normalizedRow.finalizado)) normalizedRow.finalizado = "PENDENTE";
    unitCodes.add(unitCode);
    sheetCounts[sourceSheet]++;
    normalized.push(normalizedRow);
  }
  if (!sheetCounts.GERAL || !sheetCounts.CONCLUIDOS) throw new Error("O arquivo precisa conter registros nas duas abas: GERAL e CONCLUIDOS.");

  const codes = [...unitCodes];
  const existingResult = await env.DB.prepare(
    "SELECT * FROM terms WHERE unit_code IN (" + codes.map(() => "?").join(",") + ") ORDER BY row_id"
  ).bind(...codes).all();
  const existingBySource = new Map();
  const existingByIdentity = new Map();
  const existingLocalByIdentity = new Map();
  const legacyOccurrences = new Map();
  const localOccurrences = new Map();
  for (const record of (existingResult.results || [])) {
    const base = legacyBaseIdentity(record.unit_code,record.matricula,record.initial_date,record.situation);
    if (record.legacy_source_sheet) {
      const occurrence = (legacyOccurrences.get(base) || 0) + 1;
      legacyOccurrences.set(base,occurrence);
      const identity = base + "\\u001f" + occurrence;
      if (!existingByIdentity.has(identity)) existingByIdentity.set(identity,record);
      if (record.legacy_source_row) existingBySource.set(String(record.legacy_source_sheet) + ":" + String(record.legacy_source_row),record);
    } else {
      const occurrence = (localOccurrences.get(base) || 0) + 1;
      localOccurrences.set(base,occurrence);
      const identity = base + "\\u001f" + occurrence;
      if (!existingLocalByIdentity.has(identity)) existingLocalByIdentity.set(identity,record);
    }
  }

  const operations = [];
  const matchedIds = new Set();
  const summary = {
    total:normalized.length,geral:sheetCounts.GERAL,concluidos:sheetCounts.CONCLUIDOS,
    novos:0,atualizados:0,movidos:0,reamostrados:0,inalterados:0,conflitos:0,foraDoArquivo:0,exemplos:[]
  };
  for (const row of normalized) {
    const identity = row.base + "\\u001f" + row.occurrence;
    const sourceKey = "excel-v2:" + await sha256(identity);
    row.sourceKey = sourceKey;
    const sourceCandidate = existingBySource.get(row.sourceSheet + ":" + row.sourceRow) || null;
    const exactSource = sourceCandidate &&
      sourceCandidate.unit_code === row.unitCode &&
      normalizeLegacyText(sourceCandidate.matricula) === normalizeLegacyText(row.matricula)
      ? sourceCandidate : null;
    const current = exactSource || existingByIdentity.get(identity) || existingLocalByIdentity.get(identity) || null;
    const values = {
      person_name:row.nome,situation:row.situacao,initial_date:row.dataInicial,
      initial_time:row.horaInicial || null,final_date:row.dataFinal,status:row.status,
      finalization_status:row.finalizado,server_name:row.servidor || null,
      observations:row.observacoes || null,first_term_date:row.dataPrimeiroTermo,
      term_type:row.tipoTermo || null,monitored_type:row.tipoMonitorado || null,
      transfer_history:row.historicoTransferencia || null,office_issued:row.oficioEmitido || null,
      archive_bucket:row.archiveBucket,archived_for_unit:row.archiveBucket === "CONCLUIDOS" ? 1 : 0,
      legacy_source_sheet:row.sourceSheet,legacy_source_row:row.sourceRow,
      legacy_source_key:current && current.legacy_source_key ? current.legacy_source_key : sourceKey,
      legacy_values_json:JSON.stringify(row.legacyValues),legacy_status_locked:1
    };
    if (!current) {
      summary.novos++;
      operations.push({kind:"insert",row,values});
      if (summary.exemplos.length < 12) summary.exemplos.push({acao:"NOVO",matricula:row.matricula,nome:row.nome,unidade:row.local,aba:row.archiveBucket});
      continue;
    }
    matchedIds.add(current.row_id);
    if (current.unit_code !== row.unitCode || Number(current.legacy_status_locked || 0) !== 1) {
      summary.conflitos++;
      if (summary.exemplos.length < 12) summary.exemplos.push({
        acao:current.unit_code !== row.unitCode ? "CONFERIR UNIDADE" : "ALTERADO NO SITE",
        matricula:row.matricula,nome:row.nome,unidade:row.local,aba:row.archiveBucket
      });
      continue;
    }
    const differs =
      String(current.person_name || "") !== values.person_name ||
      String(current.situation || "") !== values.situation ||
      String(current.initial_date || "") !== values.initial_date ||
      String(current.initial_time || "").slice(0,5) !== String(values.initial_time || "").slice(0,5) ||
      String(current.final_date || "") !== String(values.final_date || "") ||
      String(current.status || "") !== values.status ||
      String(current.finalization_status || "") !== values.finalization_status ||
      String(current.server_name || "") !== String(values.server_name || "") ||
      String(current.observations || "") !== String(values.observations || "") ||
      String(current.first_term_date || "") !== String(values.first_term_date || "") ||
      String(current.term_type || "") !== String(values.term_type || "") ||
      String(current.monitored_type || "") !== String(values.monitored_type || "") ||
      String(current.transfer_history || "") !== String(values.transfer_history || "") ||
      String(current.office_issued || "") !== String(values.office_issued || "") ||
      String(current.legacy_values_json || "") !== values.legacy_values_json;
    const moved = String(current.archive_bucket || "GERAL") !== row.archiveBucket;
    const metadataChanged = moved ||
      String(current.legacy_source_sheet || "") !== row.sourceSheet ||
      Number(current.legacy_source_row || 0) !== row.sourceRow ||
      String(current.legacy_source_key || "") !== String(values.legacy_source_key || "") ||
      Number(current.archived_for_unit || 0) !== values.archived_for_unit;
    if (differs || metadataChanged) {
      if (differs) summary.atualizados++;
      if (moved) summary.movidos++;
      else if (metadataChanged && !differs) summary.reamostrados++;
      operations.push({kind:"update",row,values,rowId:current.row_id,unitCode:current.unit_code,matricula:current.matricula,wasFinalized:current.finalization_status === "FINALIZADO"});
      if (summary.exemplos.length < 12) summary.exemplos.push({acao:moved ? "MOVIDO DE ABA" : (differs ? "ATUALIZAR" : "REINDEXAR"),matricula:row.matricula,nome:row.nome,unidade:row.local,aba:row.archiveBucket});
    } else {
      summary.inalterados++;
    }
  }
  summary.foraDoArquivo = (existingResult.results || []).filter(record => record.legacy_source_sheet && !matchedIds.has(record.row_id)).length;
  return {summary,operations,unitCodes:codes,sourceFileName:String(payload.sourceFileName || "planilha.xlsx")};
}

async function applyLegacyExcelSync(env,user,plan) {
  const statements = [];
  const insertedUuids = [];
  for (const op of plan.operations) {
    const r = op.row, v = op.values;
    if (op.kind === "insert") {
      const uuid = crypto.randomUUID();
      insertedUuids.push(uuid);
      statements.push(env.DB.prepare(`INSERT INTO terms(
        record_uuid,matricula,person_name,situation,initial_date,initial_time,final_date,status,finalization_status,
        unit_code,server_name,observations,first_term_date,term_type,monitored_type,transfer_history,office_issued,
        active,created_by,updated_by,archive_bucket,archived_for_unit,legacy_source_sheet,legacy_source_row,
        legacy_source_key,legacy_values_json,legacy_status_locked,created_at,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
        uuid,r.matricula,v.person_name,v.situation,v.initial_date,v.initial_time,v.final_date,v.status,v.finalization_status,
        r.unitCode,v.server_name,v.observations,v.first_term_date,v.term_type,v.monitored_type,v.transfer_history,v.office_issued,
        1,user.id,user.id,v.archive_bucket,v.archived_for_unit,v.legacy_source_sheet,v.legacy_source_row,v.legacy_source_key,
        v.legacy_values_json,1,nowIso(),nowIso()
      ));
    } else {
      statements.push(env.DB.prepare(`UPDATE terms SET person_name=?,situation=?,initial_date=?,initial_time=?,final_date=?,status=?,
        finalization_status=?,server_name=?,observations=?,first_term_date=?,term_type=?,monitored_type=?,transfer_history=?,
        office_issued=?,archive_bucket=?,archived_for_unit=?,legacy_source_sheet=?,legacy_source_row=?,legacy_source_key=?,
        legacy_values_json=?,legacy_status_locked=1,updated_by=?,updated_at=?,version=version+1 WHERE row_id=?`).bind(
        v.person_name,v.situation,v.initial_date,v.initial_time,v.final_date,v.status,v.finalization_status,v.server_name,
        v.observations,v.first_term_date,v.term_type,v.monitored_type,v.transfer_history,v.office_issued,v.archive_bucket,
        v.archived_for_unit,v.legacy_source_sheet,v.legacy_source_row,v.legacy_source_key,v.legacy_values_json,user.id,
        nowIso(),op.rowId
      ));
      if (v.finalization_status === "FINALIZADO" && !op.wasFinalized) {
        statements.push(env.DB.prepare("DELETE FROM cadastro_sensitive WHERE unit_code=? AND matricula=?").bind(op.unitCode,op.matricula));
      }
    }
  }
  for (let i=0;i<statements.length;i+=50) await env.DB.batch(statements.slice(i,i+50));
  if (statements.length) await bumpTermsRevision(env);
  await audit(env,user,"LEGACY_EXCEL_SYNC","terms",null,null,{
    sourceFileName:plan.sourceFileName,total:plan.summary.total,new:plan.summary.novos,updated:plan.summary.atualizados,
    moved:plan.summary.movidos,unchanged:plan.summary.inalterados,preservedMissing:plan.summary.foraDoArquivo
  });
  return {success:true,...plan.summary,message:"Atualização concluída: "+plan.summary.novos+" novo(s), "+plan.summary.atualizados+" atualizado(s), "+plan.summary.movidos+" movido(s) para outra aba e "+plan.summary.inalterados+" sem alteração."};
}

async function deleteDirectorProfileRecord(env, actor, target) {
  const unitName=String(await unitNameFromCode(env,target.unit_code)||target.unit_code||"UNIDADE NÃO DEFINIDA").toLocaleUpperCase("pt-BR");
  const timestamp=nowIso();
  const suffix=String(target.id).replace(/[^a-z0-9]/gi,"").toLowerCase();
  const disabledUsername="deleted_director_"+suffix;
  const disabledSalt=randomHex(16);
  const disabledHash=randomHex(32);
  const loginIdentityHashes=[await sha256(("admin:user:"+target.id).toLowerCase())];
  if(target.unit_code)loginIdentityHashes.push(await sha256(("admin:director:"+target.unit_code).toLowerCase()));
  const statements=[
    env.DB.prepare("UPDATE users SET username=?,display_name=?,role='deleted_director',unit_code=NULL,password_hash=?,password_salt=?,password_iterations=?,password_ciphertext=NULL,password_nonce=NULL,must_change_password=1,active=0,failed_attempts=0,locked_until=NULL,updated_at=? WHERE id=? AND role='director'")
      .bind(disabledUsername,"DIRETOR REMOVIDO — "+unitName,disabledHash,disabledSalt,PBKDF2_ITERATIONS,timestamp,target.id),
    env.DB.prepare("DELETE FROM web_sessions WHERE user_id=?").bind(target.id),
    env.DB.prepare("DELETE FROM user_unit_access WHERE user_id=?").bind(target.id),
    ...loginIdentityHashes.map(hash=>env.DB.prepare("DELETE FROM login_attempts WHERE identifier_hash=?").bind(hash))
  ];
  const results=await env.DB.batch(statements);
  if(Number(results?.[0]?.meta?.changes||0)!==1)throw new Error("O perfil já foi removido ou alterado.");
  await audit(env,actor,"DELETE_DIRECTOR_PROFILE","user",target.id,target.unit_code,{
    role:"director",unitName,preservedHistoricalReferences:true,removalMode:"tombstone"
  });
  return {unitName};
}

const QUOTA_ACCOUNT_MAIN = "b5c0f4b8fc960c9b01ae2a165c3403a2";
const QUOTA_ACCOUNT_CHAT = "2bd297c0d85af079d1e0f04eb3040086";
const QUOTA_CHAT_DO_NAMESPACE = "91b238d13f9f4cbebac52706787e1b87";

async function cloudflareAnalyticsQuery(token, query, variables) {
  try {
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql",{
      method:"POST",headers:{"authorization":"Bearer "+token,"content-type":"application/json"},
      body:JSON.stringify({query,variables})
    });
    let payload={};try{payload=await response.json();}catch{}
    if(!response.ok||(payload.errors&&payload.errors.length))return {available:false,error:(payload.errors&&payload.errors[0]&&payload.errors[0].message)||"Métrica indisponível."};
    const account=payload.data&&payload.data.viewer&&payload.data.viewer.accounts&&payload.data.viewer.accounts[0];
    return account?{available:true,data:account}:{available:false,error:"A conta não retornou dados de Analytics."};
  }catch(error){return {available:false,error:error instanceof Error?error.message:"Falha ao consultar Analytics."};}
}

function classifyR2Operations(groups){
  const classA=new Set(["LISTBUCKETS","PUTBUCKET","LISTOBJECTS","PUTOBJECT","COPYOBJECT","COMPLETEMULTIPARTUPLOAD","CREATEMULTIPARTUPLOAD","LIFECYCLESTORAGETIERTRANSITION","LISTMULTIPARTUPLOADS","UPLOADPART","UPLOADPARTCOPY","LISTPARTS","PUTBUCKETENCRYPTION","PUTBUCKETCORS","PUTBUCKETLIFECYCLECONFIGURATION"]);
  const classB=new Set(["HEADBUCKET","HEADOBJECT","GETOBJECT","USAGESUMMARY","GETBUCKETENCRYPTION","GETBUCKETLOCATION","GETBUCKETCORS","GETBUCKETLIFECYCLECONFIGURATION"]);
  const totals={classA:0,classB:0,other:0,byAction:{}};
  for(const group of groups||[]){
    const action=String(group.dimensions&&group.dimensions.actionType||"").replace(/[^a-z0-9]/gi,"").toUpperCase();
    const requests=Number(group.sum&&group.sum.requests||0);
    if(!action){totals.other+=requests;continue;}
    totals.byAction[action]=(totals.byAction[action]||0)+requests;
    if(classA.has(action))totals.classA+=requests;else if(classB.has(action))totals.classB+=requests;else totals.other+=requests;
  }
  return totals;
}

async function collectR2QuotaAnalytics(token,accountTag,bucketName,now=new Date()){
  const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString(),end=now.toISOString();
  const query="query R2Quota($accountTag:String!,$start:Time!,$end:Time!,$bucketName:String!){viewer{accounts(filter:{accountTag:$accountTag}){operations:r2OperationsAdaptiveGroups(limit:10000,filter:{datetime_geq:$start,datetime_leq:$end,bucketName:$bucketName}){sum{requests} dimensions{actionType}} storage:r2StorageAdaptiveGroups(limit:1000,filter:{datetime_geq:$start,datetime_leq:$end,bucketName:$bucketName},orderBy:[datetime_DESC]){max{objectCount payloadSize metadataSize} dimensions{datetime}}}}}";
  const result=await cloudflareAnalyticsQuery(token,query,{accountTag,start,end,bucketName});
  if(!result.available)return result;
  const totals=classifyR2Operations(result.data.operations||[]);
  const latest=(result.data.storage||[]).reduce((best,item)=>{
    const date=String(item.dimensions&&item.dimensions.datetime||"");
    return !best||date>best.date?{date,objectCount:Number(item.max&&item.max.objectCount||0),bytes:Number(item.max&&item.max.payloadSize||0)+Number(item.max&&item.max.metadataSize||0)}:best;
  },null);
  return {available:true,bucketName,periodStart:start,periodEnd:end,classA:totals.classA,classB:totals.classB,otherOperations:totals.other,byAction:totals.byAction,storageBytes:latest?latest.bytes:null,objectCount:latest?latest.objectCount:null,storageDate:latest?latest.date:null};
}

async function collectChatAccountQuotaAnalytics(token,now=new Date()){
  const accountTag=QUOTA_ACCOUNT_CHAT,today=now.toISOString().slice(0,10);
  const dayStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
  const dayDate=offset=>new Date(dayStart.getTime()+offset*86400000).toISOString().slice(0,10);
  const yesterday=dayDate(-1),sevenStart=dayDate(-6),thirtyStart=dayDate(-29);
  const startTime=new Date(dayStart.getTime()-29*86400000).toISOString(),endTime=now.toISOString();
  const query="query ChatQuota($accountTag:String!,$today:Date!,$yesterday:Date!,$sevenStart:Date!,$thirtyStart:Date!,$start:Time!,$end:Time!,$namespaceId:String!){viewer{accounts(filter:{accountTag:$accountTag}){d1Current:d1AnalyticsAdaptiveGroups(limit:1000,filter:{date_geq:$today,date_leq:$today}){sum{rowsRead rowsWritten} dimensions{databaseId}} d1Previous:d1AnalyticsAdaptiveGroups(limit:1000,filter:{date_geq:$yesterday,date_leq:$yesterday}){sum{rowsRead rowsWritten} dimensions{databaseId}} d1Seven:d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$sevenStart,date_leq:$today}){sum{rowsRead rowsWritten} dimensions{date databaseId}} d1Thirty:d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$thirtyStart,date_leq:$today}){sum{rowsRead rowsWritten} dimensions{date databaseId}} d1Storage:d1StorageAdaptiveGroups(limit:1000,filter:{date_geq:$thirtyStart,date_leq:$today}){max{databaseSizeBytes} dimensions{databaseId datetime}} workers:workersInvocationsAdaptive(limit:10000,filter:{datetime_geq:$start,datetime_leq:$end,scriptName:\"painel-termo-chat-api\"}){sum{requests errors subrequests} dimensions{datetime status scriptName}} doInvocations:durableObjectsInvocationsAdaptiveGroups(limit:10000,filter:{date_geq:$thirtyStart,date_leq:$today,scriptName:\"painel-termo-chat-api\",namespaceId:$namespaceId,isPreview:0}){sum{requests errors} dimensions{date}} doPeriodic:durableObjectsPeriodicGroups(limit:10000,filter:{date_geq:$thirtyStart,date_leq:$today,namespaceId:$namespaceId}){sum{cpuTime duration rowsRead rowsWritten inboundWebsocketMsgCount outboundWebsocketMsgCount} dimensions{date}} doStorage:durableObjectsSqlStorageGroups(limit:1000,filter:{date_geq:$thirtyStart,date_leq:$today,namespaceId:$namespaceId}){max{storedBytes} dimensions{date}}}}}";
  const [metrics,r2]=await Promise.all([
    cloudflareAnalyticsQuery(token,query,{accountTag,today,yesterday,sevenStart,thirtyStart,start:startTime,end:endTime,namespaceId:QUOTA_CHAT_DO_NAMESPACE}),
    collectR2QuotaAnalytics(token,accountTag,"painel-termo-chat-media",now)
  ]);
  if(!metrics.available)return {available:false,configured:false,error:metrics.error||"O token não tem acesso à conta exclusiva do chat."};
  const data=metrics.data;
  const sumD1=groups=>(groups||[]).reduce((total,item)=>{
    total.rowsRead+=Number(item.sum&&item.sum.rowsRead||0);total.rowsWritten+=Number(item.sum&&item.sum.rowsWritten||0);return total;
  },{rowsRead:0,rowsWritten:0});
  const summarizeD1=(groups,dayCount)=>{
    const byDay={};
    for(const item of groups||[]){
      const date=String(item.dimensions&&item.dimensions.date||"");if(!date)continue;
      if(!byDay[date])byDay[date]={date,rowsRead:0,rowsWritten:0};
      byDay[date].rowsRead+=Number(item.sum&&item.sum.rowsRead||0);
      byDay[date].rowsWritten+=Number(item.sum&&item.sum.rowsWritten||0);
    }
    const days=Object.values(byDay);
    const total=days.reduce((value,item)=>({rowsRead:value.rowsRead+item.rowsRead,rowsWritten:value.rowsWritten+item.rowsWritten}),{rowsRead:0,rowsWritten:0});
    const peakRead=days.reduce((best,item)=>item.rowsRead>best.rowsRead?{date:item.date,rowsRead:item.rowsRead}:best,{date:"",rowsRead:0});
    const peakWrite=days.reduce((best,item)=>item.rowsWritten>best.rowsWritten?{date:item.date,rowsWritten:item.rowsWritten}:best,{date:"",rowsWritten:0});
    return {...total,averageReadPerDay:Math.round(total.rowsRead/dayCount),averageWritePerDay:Math.round(total.rowsWritten/dayCount),peakRead,peakWrite};
  };
  const d1Current=sumD1(data.d1Current),d1Previous=sumD1(data.d1Previous);
  const d1Seven=summarizeD1(data.d1Seven,7),d1Thirty=summarizeD1(data.d1Thirty,30);
  const d1Storage=(data.d1Storage||[]).reduce((best,item)=>{
    const date=String(item.dimensions&&item.dimensions.datetime||"");
    return !best||date>best.date?{date,bytes:Number(item.max&&item.max.databaseSizeBytes||0)}:best;
  },null);

  const workerByDay={},emptyWorker=()=>({requests:0,errors:0,subrequests:0});
  for(const item of data.workers||[]){
    const date=String(item.dimensions&&item.dimensions.datetime||"").slice(0,10);if(!date)continue;
    if(!workerByDay[date])workerByDay[date]=emptyWorker();
    for(const key of ["requests","errors","subrequests"])workerByDay[date][key]+=Number(item.sum&&item.sum[key]||0);
  }
  const workerForDate=date=>workerByDay[date]||emptyWorker();
  const datesFrom=count=>Array.from({length:count},(_,index)=>dayDate(index-(count-1)));
  const summarizeWorkers=days=>{
    const total=days.reduce((acc,date)=>{const item=workerForDate(date);for(const key of ["requests","errors","subrequests"])acc[key]+=item[key];return acc;},emptyWorker());
    const peak=days.reduce((best,date)=>{const item=workerForDate(date);return item.requests>best.requests?{date,requests:item.requests}:best;},{date:"",requests:0});
    return {...total,averagePerDay:Math.round(total.requests/days.length),peak};
  };
  const workerCurrent=workerForDate(today),workerPrevious=workerForDate(yesterday);
  const workerSeven=summarizeWorkers(datesFrom(7)),workerThirty=summarizeWorkers(datesFrom(30));

  const doFields=["requests","errors","cpuTime","duration","rowsRead","rowsWritten","inboundWebsocketMsgCount","outboundWebsocketMsgCount"];
  const emptyDo=()=>Object.fromEntries(doFields.map(key=>[key,0]));
  const doByDay={},ensureDoDay=date=>{if(!doByDay[date])doByDay[date]=emptyDo();return doByDay[date];};
  for(const item of data.doInvocations||[]){
    const date=String(item.dimensions&&item.dimensions.date||"");if(!date)continue;
    const day=ensureDoDay(date);day.requests+=Number(item.sum&&item.sum.requests||0);day.errors+=Number(item.sum&&item.sum.errors||0);
  }
  for(const item of data.doPeriodic||[]){
    const date=String(item.dimensions&&item.dimensions.date||"");if(!date)continue;
    const day=ensureDoDay(date);
    for(const key of ["cpuTime","duration","rowsRead","rowsWritten","inboundWebsocketMsgCount","outboundWebsocketMsgCount"])day[key]+=Number(item.sum&&item.sum[key]||0);
  }
  const doForDate=date=>doByDay[date]||emptyDo();
  const summarizeDo=days=>{
    const total=days.reduce((acc,date)=>{const item=doForDate(date);for(const key of doFields)acc[key]+=item[key];return acc;},emptyDo());
    const peak={};
    for(const key of ["requests","duration","rowsRead","rowsWritten"]){
      peak[key]=0;peak[key+"Date"]="";
      for(const date of days){const value=doForDate(date)[key];if(value>peak[key]){peak[key]=value;peak[key+"Date"]=date;}}
    }
    const averagePerDay={};
    for(const key of doFields)averagePerDay[key]=key==="duration"?total[key]/days.length:Math.round(total[key]/days.length);
    return {...total,averagePerDay,peak};
  };
  const doCurrent=doForDate(today),doPrevious=doForDate(yesterday);
  const doSeven=summarizeDo(datesFrom(7)),doThirty=summarizeDo(datesFrom(30));
  const doStorage=(data.doStorage||[]).reduce((best,item)=>{
    const date=String(item.dimensions&&item.dimensions.date||"");
    return !best||date>best.date?{date,bytes:Number(item.max&&item.max.storedBytes||0)}:best;
  },null);
  return {
    available:true,configured:true,accountId:accountTag,accountName:"Conta exclusiva do chat",generatedAt:nowIso(),
    cycle:{startUtc:dayStart.toISOString(),endUtc:new Date(dayStart.getTime()+86400000).toISOString()},
    limits:{rowsRead:5000000,rowsWritten:100000,storageBytes:5000000000,workerRequests:100000,durableObjects:{requests:100000,duration:13000,rowsRead:5000000,rowsWritten:100000,storageBytes:5000000000},kv:{read:100000,write:1000,delete:1000,list:1000,storageBytes:1073741824},r2:{classA:1000000,classB:10000000,storageBytes:10*1024*1024*1024}},
    d1:{available:true,rowsRead:d1Current.rowsRead,rowsWritten:d1Current.rowsWritten,current:d1Current,previous:d1Previous,sevenDays:d1Seven,thirtyDays:d1Thirty,storageBytes:d1Storage?d1Storage.bytes:null,storageDate:d1Storage?d1Storage.date:null},
    workers:{available:true,requests:workerCurrent.requests,errors:workerCurrent.errors,subrequests:workerCurrent.subrequests,current:workerCurrent,previous:workerPrevious,sevenDays:workerSeven,thirtyDays:workerThirty},
    durableObjects:{available:true,requests:doCurrent.requests,errors:doCurrent.errors,duration:doCurrent.duration,cpuTime:doCurrent.cpuTime,rowsRead:doCurrent.rowsRead,rowsWritten:doCurrent.rowsWritten,inboundWebsocketMsgCount:doCurrent.inboundWebsocketMsgCount,outboundWebsocketMsgCount:doCurrent.outboundWebsocketMsgCount,current:doCurrent,previous:doPrevious,sevenDays:doSeven,thirtyDays:doThirty,storageBytes:doStorage?doStorage.bytes:null,storageDate:doStorage?doStorage.date:null},
    kv:{available:false,error:"Nenhum namespace KV provisionado na conta exclusiva do chat."},r2
  };
}
async function compat(request, env, user, body) {
  const method = request.url.split("/api/compat/")[1]?.split("?")[0] || "";
  const args = Array.isArray(body.args) ? body.args : [];
  const front = body.front === "chat_admin" ? "chat_admin" : body.front === "admin" ? "admin" : "units";
  const success = (data) => json(data);
  const fail = (error, status = 400) => json({ success:false, error }, status);
  const manager = ROLE_SUPERVISION.has(user.role);
  const admin = ROLE_ADMIN.has(user.role);
  const unit = user.unit_code;
  if (method === "recordActivity") {
    const idleTimeoutMs = ROLE_IDLE_TIMEOUT_MS[user.role] || 0;
    if (!idleTimeoutMs) return success({ success:true, idleTimeoutMs:0, lastActivityAt:nowIso() });
    const lastActivityAt = nowIso();
    const updated = await env.DB.prepare("UPDATE web_sessions SET last_seen_at=? WHERE id=? AND expires_at>?")
      .bind(lastActivityAt,user.session_id,nowIso()).run();
    if (Number(updated?.meta?.changes || 0) !== 1) return fail("Sessão expirada. Faça login novamente.",401);
    return success({ success:true, idleTimeoutMs, lastActivityAt });
  }
  if (user.role === "sme" && SME_READ_ONLY_METHODS.has(method)) {
    return fail("O perfil SME possui acesso somente para consulta.",403);
  }

  if (method === "analyzeLegacyExcelUpdate" || method === "applyLegacyExcelUpdate") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode importar ou atualizar as planilhas.",403);
    await ensureLegacyImportSchema(env);
    let plan;
    try { plan = await prepareLegacyExcelSync(env,user,args[0] || {}); }
    catch (error) { return fail(error instanceof Error ? error.message : "Planilha inválida.",400); }
    if (method === "analyzeLegacyExcelUpdate") {
      return success({success:true,...plan.summary,sourceFileName:plan.sourceFileName,message:"Comparação concluída. Nenhum registro foi alterado."});
    }
    const result = await applyLegacyExcelSync(env,user,plan);
    return success(result);
  }
  if (method === "saveD1AnalyticsToken") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode configurar o monitoramento de cotas.",403);
    const token = String(args[0] || "").trim();
    if (token.length < 20 || token.length > 5000) return fail("Token de leitura inválido.");
    const today = localDateString();
    const testQuery = "query ValidateD1Analytics($accountTag:String!,$today:Date!){viewer{accounts(filter:{accountTag:$accountTag}){d1AnalyticsAdaptiveGroups(limit:1,filter:{date_geq:$today,date_leq:$today}){sum{rowsRead rowsWritten}}}}}";
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql",{
      method:"POST",headers:{"authorization":"Bearer "+token,"content-type":"application/json"},
      body:JSON.stringify({query:testQuery,variables:{accountTag:"b5c0f4b8fc960c9b01ae2a165c3403a2",today}})
    });
    let data={};try{data=await response.json();}catch{}
    if (!response.ok || (data.errors && data.errors.length) || !data.data || !data.data.viewer || !Array.isArray(data.data.viewer.accounts) || !data.data.viewer.accounts.length) {
      const message = data.errors && data.errors[0] && data.errors[0].message;
      return fail(message || "O token não possui permissão de leitura das métricas D1. Verifique a permissão Account Analytics Read.",403);
    }
    const encrypted = await sensitiveEncrypt(env,{token});
    await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES('d1_analytics_token',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at")
      .bind(JSON.stringify(encrypted),nowIso()).run();
    await audit(env,user,"CONFIGURE_D1_ANALYTICS","app_settings",null,null,{configured:true});
    return success({success:true,configured:true,message:"Token de leitura validado e armazenado com criptografia."});
  }
  if (method === "saveChatAnalyticsToken") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode configurar o monitoramento da conta do chat.",403);
    const token=String(args[0]||"").trim();
    if(token.length<20||token.length>5000)return fail("Token de leitura inválido.");
    const today=localDateString();
    const testQuery="query ValidateChatAnalytics($accountTag:String!,$today:Date!){viewer{accounts(filter:{accountTag:$accountTag}){d1AnalyticsAdaptiveGroups(limit:1,filter:{date_geq:$today,date_leq:$today}){sum{rowsRead rowsWritten}}}}}";
    const validation=await cloudflareAnalyticsQuery(token,testQuery,{accountTag:QUOTA_ACCOUNT_CHAT,today});
    if(!validation.available)return fail(validation.error||"O token precisa ter a permissão Account Analytics Read na conta exclusiva do chat.",403);
    const encrypted=await sensitiveEncrypt(env,{token});
    await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES('chat_analytics_token',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at")
      .bind(JSON.stringify(encrypted),nowIso()).run();
    await audit(env,user,"CONFIGURE_CHAT_ANALYTICS","app_settings",null,null,{configured:true});
    return success({success:true,configured:true,message:"Token de Analytics da conta do chat validado e armazenado com criptografia."});
  }
  if (method === "getD1QuotaAnalytics") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode visualizar as cotas do servidor.",403);
    const setting = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='d1_analytics_token'").first();
    if (!setting) return success({success:true,configured:false});
    let credentials;
    try { credentials = await sensitiveDecrypt(env,JSON.parse(setting.setting_value)); }
    catch { return fail("Não foi possível abrir a configuração criptografada do monitoramento.",500); }
    const chatSetting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='chat_analytics_token'").first();
    let chatCredentials=credentials;
    if(chatSetting){
      try { chatCredentials=await sensitiveDecrypt(env,JSON.parse(chatSetting.setting_value)); }
      catch { return fail("Não foi possível abrir a configuração criptografada do monitoramento da conta do chat.",500); }
    }
    const now = new Date();
    const todayUtc = now.toISOString().slice(0,10);
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
    const dayDate = offset => {
      const d = new Date(dayStart.getTime()+offset*86400000);
      return d.toISOString().slice(0,10);
    };
    const yesterday = dayDate(-1), sevenStart = dayDate(-6), thirtyStart = dayDate(-29);
    const query = "query D1Usage($accountTag:String!,$today:Date!,$yesterday:Date!,$sevenStart:Date!,$thirtyStart:Date!){viewer{accounts(filter:{accountTag:$accountTag}){current:d1AnalyticsAdaptiveGroups(limit:1000,filter:{date_geq:$today,date_leq:$today}){sum{rowsRead rowsWritten} dimensions{databaseId}} previous:d1AnalyticsAdaptiveGroups(limit:1000,filter:{date_geq:$yesterday,date_leq:$yesterday}){sum{rowsRead rowsWritten} dimensions{databaseId}} seven:d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$sevenStart,date_leq:$today}){sum{rowsRead rowsWritten} dimensions{date databaseId}} thirty:d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$thirtyStart,date_leq:$today}){sum{rowsRead rowsWritten} dimensions{date databaseId}} storage:d1StorageAdaptiveGroups(limit:1000,filter:{date_geq:$thirtyStart,date_leq:$today},orderBy:[datetime_DESC]){max{databaseSizeBytes} dimensions{databaseId datetime}}}}}";
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql",{
      method:"POST",headers:{"authorization":"Bearer "+credentials.token,"content-type":"application/json"},
      body:JSON.stringify({query,variables:{accountTag:"b5c0f4b8fc960c9b01ae2a165c3403a2",today:todayUtc,yesterday,sevenStart,thirtyStart}})
    });
    let data={};try{data=await response.json();}catch{}
    if (!response.ok || (data.errors && data.errors.length)) {
      const message=data.errors&&data.errors[0]&&data.errors[0].message;
      return fail(message || "Não foi possível consultar as métricas do D1.",502);
    }
    const accountData=data.data && data.data.viewer && data.data.viewer.accounts && data.data.viewer.accounts[0];
    if (!accountData) return fail("A conta Cloudflare não retornou métricas D1.",502);
    const aggregate = groups => {
      const result={rowsRead:0,rowsWritten:0,databases:{}};
      for (const group of (groups || [])) {
        const id=String(group.dimensions && group.dimensions.databaseId || "unknown");
        const read=Number(group.sum && group.sum.rowsRead || 0), write=Number(group.sum && group.sum.rowsWritten || 0);
        result.rowsRead+=read;result.rowsWritten+=write;
        if(!result.databases[id])result.databases[id]={databaseId:id,rowsRead:0,rowsWritten:0};
        result.databases[id].rowsRead+=read;result.databases[id].rowsWritten+=write;
      }
      return result;
    };
    const dailyPeak = groups => {
      const days={};
      for (const group of (groups || [])) {
        const date=String(group.dimensions && group.dimensions.date || "");
        if(!date)continue;
        if(!days[date])days[date]={date,rowsRead:0,rowsWritten:0};
        days[date].rowsRead+=Number(group.sum && group.sum.rowsRead || 0);
        days[date].rowsWritten+=Number(group.sum && group.sum.rowsWritten || 0);
      }
      const all=Object.values(days);
      return {days:all.sort((a,b)=>a.date.localeCompare(b.date)),peakRead:all.reduce((best,item)=>item.rowsRead>best.rowsRead?item:best,{date:"",rowsRead:0,rowsWritten:0}),peakWrite:all.reduce((best,item)=>item.rowsWritten>best.rowsWritten?item:best,{date:"",rowsRead:0,rowsWritten:0})};
    };
    const current=aggregate(accountData.current), previous=aggregate(accountData.previous);
    const seven=aggregate(accountData.seven), thirty=aggregate(accountData.thirty);
    const sevenDaily=dailyPeak(accountData.seven), thirtyDaily=dailyPeak(accountData.thirty);
    const storageByDb={};
    for(const group of (accountData.storage || [])){
      const id=String(group.dimensions && group.dimensions.databaseId || "unknown");
      const size=Number(group.max && group.max.databaseSizeBytes || 0);
      const measuredAt=String(group.dimensions && group.dimensions.datetime || "");
      if(!storageByDb[id] || measuredAt>storageByDb[id].measuredAt) storageByDb[id]={databaseId:id,bytes:size,measuredAt};
    }
    const storageDatabases=Object.values(storageByDb);
    const storageBytes=storageDatabases.reduce((sum,item)=>sum+item.bytes,0);
    const mainId="6cae8296-55a7-4d06-a16c-33f4f2c94f38";
    const knownNames={[mainId]:"painel-termo-compromisso"};
    const restNames={};
    try {
      const restParams=new URLSearchParams({since:thirtyStart+"T00:00:00.000Z",until:now.toISOString(),limit:"1000",order_by:"rows_read"});
      const restResponse=await fetch("https://api.cloudflare.com/client/v4/accounts/b5c0f4b8fc960c9b01ae2a165c3403a2/d1/insights/databases?"+restParams.toString(),{
        headers:{"authorization":"Bearer "+credentials.token,"accept":"application/json"}
      });
      if(restResponse.ok){
        const restData=await restResponse.json();
        for(const row of (restData.result || [])) if(row.database_id && row.database_name) restNames[String(row.database_id)]=String(row.database_name);
      }
    } catch(error) {}
    const allIds=new Set([...Object.keys(thirty.databases),...storageDatabases.map(x=>x.databaseId)]);
    const databases=[...allIds].map(id=>({
      databaseId:id,name:knownNames[id] || restNames[id] || ("D1 — "+id.slice(0,8)),
      currentRowsRead:Number(current.databases[id] && current.databases[id].rowsRead || 0),
      currentRowsWritten:Number(current.databases[id] && current.databases[id].rowsWritten || 0),
      thirtyRowsRead:Number(thirty.databases[id] && thirty.databases[id].rowsRead || 0),
      thirtyRowsWritten:Number(thirty.databases[id] && thirty.databases[id].rowsWritten || 0),
      storageBytes:Number(storageByDb[id] && storageByDb[id].bytes || 0)
    })).sort((a,b)=>b.thirtyRowsRead-a.thirtyRowsRead);
    const analyticsRequest = async (query, variables) => {
      try {
        const res = await fetch("https://api.cloudflare.com/client/v4/graphql",{
          method:"POST",headers:{"authorization":"Bearer "+credentials.token,"content-type":"application/json"},
          body:JSON.stringify({query,variables})
        });
        const payload=await res.json();
        if(!res.ok || (payload.errors && payload.errors.length)) return {available:false,error:(payload.errors&&payload.errors[0]&&payload.errors[0].message)||"Métrica indisponível."};
        return {available:true,data:payload.data&&payload.data.viewer&&payload.data.viewer.accounts&&payload.data.viewer.accounts[0]||{}};
      } catch(error) {
        return {available:false,error:error instanceof Error?error.message:"Falha ao consultar analytics."};
      }
    };
    const thirtyStartTime=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())-29*86400000).toISOString();
    const yesterdayStartTime=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())-86400000).toISOString();
    const kvQuery="query KVUsage($accountTag:String!,$start:Date!,$today:Date!){viewer{accounts(filter:{accountTag:$accountTag}){operations:kvOperationsAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$today}){sum{requests} dimensions{date actionType namespaceId}} storage:kvStorageAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$today}){max{byteCount keyCount} dimensions{date namespaceId}}}}}";
    const workersQuery="query WorkerUsage($accountTag:String!,$start:Time!,$end:Time!){viewer{accounts(filter:{accountTag:$accountTag}){workers:workersInvocationsAdaptive(limit:10000,filter:{datetime_geq:$start,datetime_leq:$end}){sum{requests errors subrequests} dimensions{datetime status scriptName}}}}}";
    const durableObjectsQuery="query DurableObjectUsage($accountTag:String!,$start:Date!,$today:Date!,$namespaceId:String!){viewer{accounts(filter:{accountTag:$accountTag}){invocations:durableObjectsInvocationsAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$today,scriptName:\"painel-termo-chat-api\",namespaceId:$namespaceId,isPreview:0}){sum{requests errors} dimensions{date}} periodic:durableObjectsPeriodicGroups(limit:10000,filter:{date_geq:$start,date_leq:$today,namespaceId:$namespaceId}){sum{cpuTime duration rowsRead rowsWritten inboundWebsocketMsgCount outboundWebsocketMsgCount} dimensions{date}} storage:durableObjectsSqlStorageGroups(limit:1000,filter:{date_geq:$start,date_leq:$today,namespaceId:$namespaceId}){max{storedBytes} dimensions{date}}}}}";
    const [kvResult,workersResult]=await Promise.all([
      analyticsRequest(kvQuery,{accountTag:QUOTA_ACCOUNT_MAIN,start:thirtyStart,today:todayUtc}),
      analyticsRequest(workersQuery,{accountTag:QUOTA_ACCOUNT_MAIN,start:thirtyStartTime,end:now.toISOString()})
    ]);
    const durableObjectsResult={available:false,error:"O Durable Object do chat está na conta exclusiva do chat e é acompanhado no bloco separado."};
    const emptyOps=()=>({read:0,write:0,delete:0,list:0});
    const kvByDay={};
    if(kvResult.available) for(const group of (kvResult.data.operations||[])){
      const date=String(group.dimensions&&group.dimensions.date||"");
      const action=String(group.dimensions&&group.dimensions.actionType||"").toLowerCase();
      if(!date)continue;
      if(!kvByDay[date])kvByDay[date]=emptyOps();
      const key=action==="read"?"read":action==="write"?"write":action==="delete"?"delete":action==="list"?"list":null;
      if(key)kvByDay[date][key]+=Number(group.sum&&group.sum.requests||0);
    }
    const kvForDate=date=>kvByDay[date]||emptyOps();
    const kvStorageByDay={};
    if(kvResult.available) for(const group of (kvResult.data.storage||[])){
      const date=String(group.dimensions&&group.dimensions.date||"");
      if(!date)continue;
      if(!kvStorageByDay[date])kvStorageByDay[date]=0;
      kvStorageByDay[date]+=Number(group.max&&group.max.byteCount||0);
    }
    const kvStorageForDate=date=>Number(kvStorageByDay[date]||0);
    const sumOps=days=>days.reduce((total,date)=>{const item=kvForDate(date);for(const key of Object.keys(total))total[key]+=item[key];return total;},emptyOps());
    const datesFrom=(offset)=>Array.from({length:offset},(_,i)=>dayDate(i-(offset-1)));
    const kvToday=kvForDate(todayUtc),kvYesterday=kvForDate(yesterday);
    const kvSevenDays=sumOps(datesFrom(7)),kvThirtyDays=sumOps(datesFrom(30));
    const kvDailyPeak=days=>{
      const peak={read:0,write:0,delete:0,list:0};
      for(const date of days){const item=kvForDate(date);for(const key of Object.keys(peak))peak[key]=Math.max(peak[key],item[key]);}
      return peak;
    };
    const kvStorageLatestDate=Object.keys(kvStorageByDay).sort().pop()||"";
    const kvStoragePeak=days=>days.reduce((best,date)=>kvStorageForDate(date)>best.bytes?{date,bytes:kvStorageForDate(date)}:best,{date:"",bytes:0});
    const workerByDay={};
    let workerErrors=0,workerSubrequests=0;
    if(workersResult.available) for(const group of (workersResult.data.workers||[])){
      const datetime=String(group.dimensions&&group.dimensions.datetime||"");
      const date=datetime.slice(0,10);
      if(!date)continue;
      if(!workerByDay[date])workerByDay[date]=0;
      workerByDay[date]+=Number(group.sum&&group.sum.requests||0);
      workerErrors+=Number(group.sum&&group.sum.errors||0);
      workerSubrequests+=Number(group.sum&&group.sum.subrequests||0);
    }
    const workerForDate=date=>Number(workerByDay[date]||0);
    const workerDays=datesFrom(30);
    const workerTotal=workerDays.reduce((sum,date)=>sum+workerForDate(date),0);
    const workerSevenDays=datesFrom(7).reduce((sum,date)=>sum+workerForDate(date),0);
    const workerPeak=days=>days.reduce((best,date)=>workerForDate(date)>best.requests?{date,requests:workerForDate(date)}:best,{date:"",requests:0});

    const doByDay={};
    const ensureDoDay=date=>{
      if(!doByDay[date])doByDay[date]={requests:0,errors:0,cpuTime:0,duration:0,rowsRead:0,rowsWritten:0,inboundWebsocketMsgCount:0,outboundWebsocketMsgCount:0};
      return doByDay[date];
    };
    if(durableObjectsResult.available){
      for(const group of (durableObjectsResult.data.invocations||[])){
        const date=String(group.dimensions&&group.dimensions.date||"");
        if(!date)continue;
        const day=ensureDoDay(date);
        day.requests+=Number(group.sum&&group.sum.requests||0);
        day.errors+=Number(group.sum&&group.sum.errors||0);
      }
      for(const group of (durableObjectsResult.data.periodic||[])){
        const date=String(group.dimensions&&group.dimensions.date||"");
        if(!date)continue;
        const day=ensureDoDay(date);
        for(const key of ["cpuTime","duration","rowsRead","rowsWritten","inboundWebsocketMsgCount","outboundWebsocketMsgCount"]){
          day[key]+=Number(group.sum&&group.sum[key]||0);
        }
      }
    }
    const doForDate=date=>doByDay[date]||{requests:0,errors:0,cpuTime:0,duration:0,rowsRead:0,rowsWritten:0,inboundWebsocketMsgCount:0,outboundWebsocketMsgCount:0};
    const aggregateDoDays=days=>{
      const total={requests:0,errors:0,cpuTime:0,duration:0,rowsRead:0,rowsWritten:0,inboundWebsocketMsgCount:0,outboundWebsocketMsgCount:0};
      const peakRequests={date:"",requests:0},peakRead={date:"",rowsRead:0},peakWrite={date:"",rowsWritten:0};
      for(const date of days){
        const item=doForDate(date);
        for(const key of Object.keys(total))total[key]+=item[key];
        if(item.requests>peakRequests.requests){peakRequests.date=date;peakRequests.requests=item.requests;}
        if(item.rowsRead>peakRead.rowsRead){peakRead.date=date;peakRead.rowsRead=item.rowsRead;}
        if(item.rowsWritten>peakWrite.rowsWritten){peakWrite.date=date;peakWrite.rowsWritten=item.rowsWritten;}
      }
      return {...total,averagePerDay:{
        requests:Math.round(total.requests/days.length),
        duration:total.duration/days.length,
        rowsRead:Math.round(total.rowsRead/days.length),
        rowsWritten:Math.round(total.rowsWritten/days.length)
      },peak:{requests:peakRequests,rowsRead:peakRead,rowsWritten:peakWrite}};
    };
    const doCurrent=doForDate(todayUtc),doPrevious=doForDate(yesterday);
    const doSevenDays=aggregateDoDays(datesFrom(7)),doThirtyDays=aggregateDoDays(datesFrom(30));
    const doStorageRows=durableObjectsResult.available?(durableObjectsResult.data.storage||[]):[];
    const latestDoStorage=doStorageRows.reduce((best,item)=>{
      const date=String(item.dimensions&&item.dimensions.date||"");
      return !best||date>best.date?{date,bytes:Number(item.max&&item.max.storedBytes||0)}:best;
    },null);

    const localWindow = (date, time) => new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Fortaleza",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(date);
    const [chatQuota,mainR2Quota]=await Promise.all([
      collectChatAccountQuotaAnalytics(chatCredentials.token,now),
      collectR2QuotaAnalytics(credentials.token,QUOTA_ACCOUNT_MAIN,"painel-termo-concluidos-privado",now)
    ]);
    if(!chatSetting)chatQuota.tokenConfigured=false;
    const localStart = dayStart;
    const localEnd = new Date(dayStart.getTime()+86400000);
    return success({
      success:true,configured:true,generatedAt:nowIso(),todayUtc,
      cycle:{startUtc:dayStart.toISOString(),endUtc:new Date(dayStart.getTime()+86400000).toISOString(),startLocal:localWindow(localStart),nextResetLocal:localWindow(localEnd)},
      limits:{rowsRead:5000000,rowsWritten:100000,storageBytes:5000000000,kv:{read:100000,write:1000,delete:1000,list:1000,storageBytes:1073741824},workerRequests:100000,durableObjects:{requests:100000,duration:13000,rowsRead:5000000,rowsWritten:100000,storageBytes:5000000000},r2:{classA:1000000,classB:10000000,storageBytes:10*1024*1024*1024}},
      kv:{available:kvResult.available,error:kvResult.error||null,current:kvToday,previous:kvYesterday,sevenDays:{...kvSevenDays,averagePerDay:Object.fromEntries(Object.entries(kvSevenDays).map(([k,v])=>[k,Math.round(v/7)])),peak:kvDailyPeak(datesFrom(7)),storagePeak:kvStoragePeak(datesFrom(7))},thirtyDays:{...kvThirtyDays,averagePerDay:Object.fromEntries(Object.entries(kvThirtyDays).map(([k,v])=>[k,Math.round(v/30)])),peak:kvDailyPeak(datesFrom(30)),storagePeak:kvStoragePeak(datesFrom(30))},storageBytes:kvStorageForDate(kvStorageLatestDate),storagePreviousBytes:kvStorageForDate(yesterday),storageDate:kvStorageLatestDate,storagePeakBytes:kvStoragePeak(datesFrom(30)).bytes},
      workers:{available:workersResult.available,error:workersResult.error||null,scope:"Todos os Workers da conta",current:workerForDate(todayUtc),previous:workerForDate(yesterday),sevenDays:{requests:workerSevenDays,averagePerDay:Math.round(workerSevenDays/7),peak:workerPeak(datesFrom(7))},thirtyDays:{requests:workerTotal,averagePerDay:Math.round(workerTotal/30),peak:workerPeak(workerDays)},errors:workerErrors,subrequests:workerSubrequests},
      durableObjects:{available:false,error:durableObjectsResult.error,scope:"Durable Object da conta exclusiva do chat"},
      current:{rowsRead:current.rowsRead,rowsWritten:current.rowsWritten,databases:Object.values(current.databases)},
      previous:{rowsRead:previous.rowsRead,rowsWritten:previous.rowsWritten},
      sevenDays:{rowsRead:seven.rowsRead,rowsWritten:seven.rowsWritten,averageReadPerDay:Math.round(seven.rowsRead/7),averageWritePerDay:Math.round(seven.rowsWritten/7),peakRead:sevenDaily.peakRead,peakWrite:sevenDaily.peakWrite},
      thirtyDays:{rowsRead:thirty.rowsRead,rowsWritten:thirty.rowsWritten,averageReadPerDay:Math.round(thirty.rowsRead/30),averageWritePerDay:Math.round(thirty.rowsWritten/30),peakRead:thirtyDaily.peakRead,peakWrite:thirtyDaily.peakWrite},
      storage:{bytes:storageBytes,databases:storageDatabases},databases,
      r2:mainR2Quota,
      chat:chatQuota
    });
  }

  if (method === "importLegacyTerms") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode importar o histórico.",403);
    await ensureLegacyImportSchema(env);
    const payload = args[0] || {};
    const rows = Array.isArray(payload.records) ? payload.records : [];
    if (payload.version !== 1 || rows.length !== 1178) return fail("Arquivo de migração inválido. Esperados 1.178 registros.",400);
    const counts = rows.reduce((acc,row) => { const s=String(row.sourceSheet || ""); acc[s]=(acc[s] || 0)+1; return acc; },{});
    if (counts.GERAL !== 751 || counts.CONCLUIDOS !== 427) return fail("A distribuição do arquivo não corresponde às abas GERAL (751) e CONCLUÍDOS (427).",400);
    const unitRows = await env.DB.prepare("SELECT code,name FROM units WHERE active=1").all();
    const units = new Map((unitRows.results || []).map(row => [String(row.name).trim().toUpperCase(),row.code]));
    const sourceKeys = new Set();
    for (const row of rows) {
      const sheet = String(row.sourceSheet || "");
      const expectedBucket = sheet === "CONCLUIDOS" ? "CONCLUIDOS" : "GERAL";
      const sourceKey = String(row.sourceKey || "");
      const unitKey = String(row.local || "").trim().toUpperCase();
      if (!["GERAL","CONCLUIDOS"].includes(sheet) || row.archiveBucket !== expectedBucket ||
          !Number.isInteger(Number(row.sourceRow)) || Number(row.sourceRow) < 6 ||
          !sourceKey.startsWith("legacy-2026-12-17:" + sheet + ":") ||
          sourceKeys.has(sourceKey) || !units.has(unitKey) ||
          !row.recordUuid || !String(row.matricula || "").trim() ||
          !String(row.nome || "").trim() || !parseDate(row.dataInicial) ||
          !Array.isArray(row.legacyValues) || row.legacyValues.length !== 16) {
        return fail("O arquivo contém uma linha inválida ou uma unidade não cadastrada. Nenhum registro foi importado.",400);
      }
      sourceKeys.add(sourceKey);
    }
    const sql = `INSERT OR IGNORE INTO terms(
      record_uuid,matricula,person_name,situation,initial_date,initial_time,final_date,status,finalization_status,
      unit_code,server_name,observations,first_term_date,term_type,monitored_type,transfer_history,office_issued,
      active,created_by,updated_by,archive_bucket,archived_for_unit,legacy_source_sheet,legacy_source_row,
      legacy_source_key,legacy_values_json,legacy_status_locked,created_at,updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
    const statements = rows.map(row => env.DB.prepare(sql).bind(
      String(row.recordUuid),String(row.matricula).trim(),String(row.nome).trim(),String(row.situacao || ""),
      parseDate(row.dataInicial),String(row.horaInicial || ""),parseDate(row.dataFinal),String(row.status ?? ""),
      String(row.finalizado || "PENDENTE"),units.get(String(row.local).trim().toUpperCase()),
      row.servidor || null,row.observacoes || null,parseDate(row.dataPrimeiroTermo),row.tipoTermo || null,
      row.tipoMonitorado || null,row.historicoTransferencia || null,row.oficioEmitido || null,
      1,user.id,user.id,row.archiveBucket,row.archiveBucket === "CONCLUIDOS" ? 1 : 0,
      row.sourceSheet,Number(row.sourceRow),String(row.sourceKey),JSON.stringify(row.legacyValues),1,nowIso(),nowIso()
    ));
    let inserted = 0;
    for (let i=0; i<statements.length; i+=50) {
      const result = await env.DB.batch(statements.slice(i,i+50));
      inserted += (result || []).reduce((sum,item) => sum + Number(item?.meta?.changes || 0),0);
    }
    if (inserted > 0) await bumpTermsRevision(env);
    const totalRows = await env.DB.prepare("SELECT legacy_source_sheet,COUNT(*) AS total FROM terms WHERE legacy_source_sheet IS NOT NULL GROUP BY legacy_source_sheet").all();
    const totals = Object.fromEntries((totalRows.results || []).map(row => [row.legacy_source_sheet,Number(row.total)]));
    await audit(env,user,"LEGACY_IMPORT","terms",null,null,{inserted,skipped:rows.length-inserted,counts:totals});
    return success({success:true,inserted,skipped:rows.length-inserted,counts:totals,message:`Migração concluída: ${inserted} registro(s) importado(s), ${rows.length-inserted} já existentes.`});
  }

  if (method === "provisionLegacyOperators") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode executar o cadastro coletivo.",403);
    const supplied = Array.isArray(args[0]) ? args[0] : [];
    if (supplied.length !== 28) return fail("Importe o arquivo legado com as 28 senhas de unidade antes de continuar.",400);
    const unitsResult = await env.DB.prepare("SELECT code,name FROM units WHERE active=1 ORDER BY name").all();
    const unitRows = unitsResult.results || [];
    if (unitRows.length !== 28) return fail("O cadastro foi interrompido: o banco não retornou exatamente 28 unidades ativas.",409);
    const suppliedByCode = new Map();
    for (const item of supplied) {
      const unitCode = String(item?.unitCode || "").trim();
      if (!unitCode || suppliedByCode.has(unitCode)) return fail("O arquivo importado contém uma unidade ausente ou duplicada.",400);
      suppliedByCode.set(unitCode,item);
    }
    const expectedCodes = new Set(unitRows.map(row => row.code));
    if (suppliedByCode.size !== 28 || [...suppliedByCode.keys()].some(code => !expectedCodes.has(code))) {
      return fail("O arquivo importado não corresponde exatamente às 28 unidades ativas.",400);
    }
    const toCreate = [];
    const alreadyPresent = [];
    const defaultEntries = [];
    const existingPasswordStatements = [];
    for (const unitRow of unitRows) {
      const imported = suppliedByCode.get(unitRow.code);
      const username = String(imported?.username || "").trim();
      const password = String(imported?.password || "");
      if (username !== unitRow.name) return fail("O nome da unidade " + unitRow.name + " não corresponde ao arquivo importado.",400);
      if (password.length < 4) return fail("A senha de " + unitRow.name + " precisa ter pelo menos 4 caracteres. Nenhuma conta foi criada.",400);
      defaultEntries.push({unitCode:unitRow.code,password});
      const byUsername = await env.DB.prepare("SELECT id,role,unit_code,active,password_hash,password_salt,password_iterations FROM users WHERE username=? COLLATE NOCASE").bind(username).first();
      const byUnit = await env.DB.prepare("SELECT id,username,active FROM users WHERE role='operator' AND unit_code=? LIMIT 1").bind(unitRow.code).first();
      if (byUsername) {
        if (byUsername.role === "operator" && byUsername.unit_code === unitRow.code) {
          alreadyPresent.push({unitCode:unitRow.code,username,active:!!byUsername.active});
          const importedDigest=await passwordHash(password,byUsername.password_salt,byUsername.password_iterations || PBKDF2_ITERATIONS);
          if(await constantTimeEqual(importedDigest,byUsername.password_hash)){
            const encryptedCurrent=await encryptStoredPassword(env,password);
            existingPasswordStatements.push(env.DB.prepare("UPDATE users SET password_ciphertext=?,password_nonce=?,password_changed_at=COALESCE(password_changed_at,?) WHERE id=?")
              .bind(encryptedCurrent.password_ciphertext,encryptedCurrent.password_nonce,nowIso(),byUsername.id));
          }
          continue;
        }
        return fail("Já existe uma conta com o usuário da unidade " + unitRow.name + ". Nenhuma conta nova foi criada.",409);
      }
      if (byUnit) return fail("A unidade " + unitRow.name + " já possui uma conta Operador Master com outro usuário. Nenhuma conta nova foi criada.",409);
      toCreate.push({unitCode:unitRow.code,username,password});
    }
    const defaultStatements = [];
    for (const entry of defaultEntries) {
      const salt=randomHex(16);
      const digest=await passwordHash(entry.password,salt,PBKDF2_ITERATIONS);
      const encrypted=await encryptStoredPassword(env,entry.password);
      defaultStatements.push(env.DB.prepare("UPDATE units SET default_password_hash=?,default_password_salt=?,default_password_iterations=?,default_password_ciphertext=?,default_password_nonce=?,updated_at=? WHERE code=?")
        .bind(digest,salt,PBKDF2_ITERATIONS,encrypted.password_ciphertext,encrypted.password_nonce,nowIso(),entry.unitCode));
    }
    if (!toCreate.length) {
      await env.DB.batch([...defaultStatements,...existingPasswordStatements]);
      await audit(env,user,"SYNC_UNIT_PASSWORD_DEFAULTS","units",null,null,{updated:defaultEntries.length,source:"legacy_unit_operators"});
      return success({success:true,created:0,alreadyPresent:alreadyPresent.length,message:"As 28 senhas padrão das unidades foram sincronizadas com criptografia. Nenhuma conta existente foi alterada."});
    }
    const statements = [...defaultStatements,...existingPasswordStatements];
    const created = [];
    for (const entry of toCreate) {
      const salt = randomHex(16);
      const digest = await passwordHash(entry.password,salt,PBKDF2_ITERATIONS);
      const encryptedPassword = await encryptStoredPassword(env,entry.password);
      const id = crypto.randomUUID();
      statements.push(env.DB.prepare("INSERT INTO users(id,username,display_name,role,unit_code,password_hash,password_salt,password_iterations,password_ciphertext,password_nonce,password_changed_at,must_change_password,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,1)")
        .bind(id,entry.username,entry.username,"operator",entry.unitCode,digest,salt,PBKDF2_ITERATIONS,encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso()));
      statements.push(env.DB.prepare("UPDATE units SET default_password_hash=?,default_password_salt=?,default_password_iterations=?,default_password_ciphertext=?,default_password_nonce=?,updated_at=? WHERE code=?")
        .bind(digest,salt,PBKDF2_ITERATIONS,encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso(),entry.unitCode));
      statements.push(env.DB.prepare("INSERT INTO user_unit_access(user_id,unit_code) VALUES(?,?)").bind(id,entry.unitCode));
      statements.push(env.DB.prepare("INSERT INTO audit_logs(id,actor_user_id,action,entity_type,entity_id,unit_code,metadata_json) VALUES(?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(),user.id,"CREATE","user",id,entry.unitCode,JSON.stringify({role:"operator",username:entry.username,unitCodes:[entry.unitCode],source:"legacy_unit_operators"})));
      created.push({unitCode:entry.unitCode,username:entry.username});
    }
    try { await env.DB.batch(statements); }
    catch (e) { return fail("O banco recusou o cadastro coletivo. Nenhuma conta foi confirmada; verifique conflitos de usuário ou unidade.",409); }
    await audit(env,user,"BULK_PROVISION_LEGACY_OPERATORS","users",null,null,{created:created.length,alreadyPresent:alreadyPresent.length,source:"legacy_unit_operators"});
    return success({success:true,created:created.length,alreadyPresent:alreadyPresent.length,message:created.length + " conta(s) Operador Master criada(s); " + alreadyPresent.length + " já existia(m). As senhas padrão foram sincronizadas e novos acessos exigirão senha pessoal."});
  }
  if (method === "provisionUser") {
    if(user.role!=="super_admin"&&user.role!=="admin")return fail("Somente administradores podem cadastrar contas.",403);
    const d=args[0]||{};
    const role=String(d.role||"").trim();
    const allowedRoles=new Set(["operator","sme","cme","supervisor","supervisor_cme","director","admin"]);
    if(!allowedRoles.has(role))return fail("Selecione um perfil válido.");
    if(role==="admin"&&user.role!=="super_admin")return fail("Somente o superadministrador pode criar contas de administrador.",403);

    const singleUnitRole=["operator","director"].includes(role);
    const globalUnitRole=role==="sme";
    const multiUnitRole=["cme","supervisor","supervisor_cme"].includes(role);
    let unitCode=null;
    let requestedUnits=[];
    if(singleUnitRole){
      unitCode=String(d.unitCode||d.unit_code||"").trim();
      if(!unitCode)return fail("Selecione a unidade vinculada ao perfil.");
      if(role==="director"&&["SME","CME-IMPERATRIZ"].includes(unitCode.toLocaleUpperCase("pt-BR"))){
        return fail("SME e CME IMPERATRIZ são representadas pelos perfis do Sr. Inácio e do Sr. Renato; não podem receber cadastro de Diretor.");
      }
      requestedUnits=[unitCode];
    }else if(globalUnitRole){
      const allActiveUnits=await env.DB.prepare("SELECT code FROM units WHERE active=1 ORDER BY name").all();
      requestedUnits=(allActiveUnits.results||[]).map(row=>row.code);
      if(!requestedUnits.length)return fail("Não existem unidades ativas para vincular à SME.");
    }else if(multiUnitRole){
      requestedUnits=Array.isArray(d.unitCodes)?[...new Set(d.unitCodes.map(code=>String(code||"").trim()).filter(Boolean))]:[];
      if(!requestedUnits.length)return fail("Selecione ao menos uma unidade autorizada.");
    }
    for(const code of requestedUnits){
      if(!(await env.DB.prepare("SELECT code FROM units WHERE code=? AND active=1").bind(code).first())){
        return fail("Uma das unidades informadas não foi encontrada ou está inativa.");
      }
    }
    let existing=null;
    if(singleUnitRole){
      existing=await env.DB.prepare("SELECT id FROM users WHERE role=? AND unit_code=? LIMIT 1").bind(role,unitCode).first();
    }else if(["sme","cme","admin"].includes(role)){
      existing=await env.DB.prepare("SELECT id FROM users WHERE role=? LIMIT 1").bind(role).first();
    }
    if(existing){
      const duplicateLabel=singleUnitRole?await unitNameFromCode(env,unitCode):profileRoleLabel(role);
      return fail("Já existe um cadastro para "+duplicateLabel+" neste perfil. Localize a conta existente e reative-a, se necessário, em vez de criar outra.",409);
    }

    let initialPassword="SME@1234";
    if(role==="operator"){
      const baseline=await env.DB.prepare("SELECT default_password_ciphertext,default_password_nonce FROM units WHERE code=?").bind(unitCode).first();
      if(baseline?.default_password_ciphertext&&baseline?.default_password_nonce){
        try{initialPassword=await decryptStoredPassword(env,baseline);}
        catch{return fail("Não foi possível recuperar a senha padrão desta unidade. Reimporte a lista oficial de senhas antes de criar a conta.",500);}
      }else{
        return fail("A senha padrão desta unidade ainda não foi sincronizada. O Superadministrador deve carregar a lista oficial de senhas antes de criar ou redefinir esta conta.");
      }
    }

    const salt=randomHex(16);
    const digest=await passwordHash(initialPassword,salt,PBKDF2_ITERATIONS);
    const encryptedPassword=await encryptStoredPassword(env,initialPassword);
    const id=crypto.randomUUID();
    const internalUsername="account_"+role+"_"+id.replace(/-/g,"");
    const unitName=unitCode?await unitNameFromCode(env,unitCode):"";
    let displayName=profileRoleLabel(role);
    if(singleUnitRole)displayName+=" — "+(unitName||unitCode);
    try{
      const statements=[
        env.DB.prepare("INSERT INTO users(id,username,display_name,role,unit_code,password_hash,password_salt,password_iterations,password_ciphertext,password_nonce,password_changed_at,must_change_password,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,1)")
          .bind(id,internalUsername,displayName,role,unitCode,digest,salt,PBKDF2_ITERATIONS,encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso())
      ];
      if(role==="operator"){
        statements.push(env.DB.prepare("UPDATE units SET default_password_hash=?,default_password_salt=?,default_password_iterations=?,default_password_ciphertext=?,default_password_nonce=?,updated_at=? WHERE code=?")
          .bind(digest,salt,PBKDF2_ITERATIONS,encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso(),unitCode));
      }
      for(const code of requestedUnits){
        statements.push(env.DB.prepare("INSERT INTO user_unit_access(user_id,unit_code) VALUES(?,?)").bind(id,code));
      }
      await env.DB.batch(statements);
    }catch(error){
      return fail("Não foi possível cadastrar. Já pode existir uma conta ativa para esse perfil/unidade; atualize a lista e confira as contas cadastradas.",409);
    }
    await audit(env,user,"CREATE","user",id,unitCode,{role,unitCodes:requestedUnits,identityMode:"profile_and_unit"});
    const label=singleUnitRole?profileRoleLabel(role)+" — "+(unitName||unitCode):profileRoleLabel(role);
    return success({success:true,message:"Conta "+label+" criada com a senha padrão correspondente. No primeiro acesso, deverá criar uma senha pessoal.",userId:id});
  }
  if (method === "listUsers") {
    if(user.role!=="super_admin"&&user.role!=="admin")return fail("Sem permissão.",403);
    const rows=await env.DB.prepare(`
      SELECT u.id,u.role,u.unit_code,u.active,u.must_change_password,u.last_login_at,
        u.password_changed_at AS password_updated_at,
        CASE WHEN un.default_password_hash IS NOT NULL THEN 1 ELSE 0 END AS has_default_password,
        CASE WHEN u.password_ciphertext IS NOT NULL THEN 1 ELSE 0 END AS has_recoverable_password,
        (SELECT GROUP_CONCAT(un2.name,' · ')
          FROM user_unit_access ua JOIN units un2 ON un2.code=ua.unit_code
          WHERE ua.user_id=u.id) AS authorized_units,
        (SELECT GROUP_CONCAT(ua2.unit_code,',')
          FROM user_unit_access ua2 WHERE ua2.user_id=u.id) AS authorized_unit_codes
      FROM users u LEFT JOIN units un ON un.code=u.unit_code
      WHERE u.role<>'deleted_director'
      ORDER BY CASE u.role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 WHEN 'sme' THEN 2
        WHEN 'cme' THEN 3 WHEN 'supervisor' THEN 4 WHEN 'supervisor_cme' THEN 5 WHEN 'director' THEN 6
        WHEN 'operator' THEN 6 ELSE 7 END,COALESCE(un.name,'')
    `).all();
    return success({success:true,users:rows.results||[]});
  }
  if (method === "updateUserUnits") {
    if(user.role!=="super_admin"&&user.role!=="admin")return fail("Somente administradores podem editar as unidades vinculadas.",403);
    const targetId=String(args[0]||"");
    const target=await env.DB.prepare("SELECT id,username,role,unit_code FROM users WHERE id=?").bind(targetId).first();
    if(!target)return fail("Conta não encontrada.",404);
    if(target.role==="super_admin")return fail("A conta Superadministrador é protegida e não pode ter suas unidades alteradas.",403);
    if(target.role==="sme")return fail("A conta SME possui acesso automático a todas as unidades ativas e não permite edição manual do escopo.",403);
    if(!["cme","supervisor","supervisor_cme"].includes(target.role))return fail("Este perfil não utiliza seleção múltipla de unidades.",403);
    if(target.id===user.id)return fail("Não é permitido alterar as unidades da própria conta nesta tela.",403);
    const supplied=Array.isArray(args[1])?args[1]:[];
    const requestedUnits=[...new Set(supplied.map(code=>String(code||"").trim()).filter(Boolean))];
    if(!requestedUnits.length)return fail("Selecione pelo menos uma unidade para manter o acesso.");
    for(const code of requestedUnits){
      if(!(await env.DB.prepare("SELECT code FROM units WHERE code=? AND active=1").bind(code).first())){
        return fail("Uma das unidades informadas não foi encontrada ou está inativa.");
      }
    }
    const previousRows=await env.DB.prepare("SELECT unit_code FROM user_unit_access WHERE user_id=? ORDER BY unit_code").bind(target.id).all();
    const previousUnits=(previousRows.results||[]).map(row=>row.unit_code);
    const statements=[
      env.DB.prepare("DELETE FROM user_unit_access WHERE user_id=?").bind(target.id),
      ...requestedUnits.map(code=>env.DB.prepare("INSERT INTO user_unit_access(user_id,unit_code) VALUES(?,?)").bind(target.id,code)),
      env.DB.prepare("UPDATE users SET unit_code=NULL,display_name=?,updated_at=? WHERE id=?").bind(profileRoleLabel(target.role),nowIso(),target.id)
    ];
    try{
      await env.DB.batch(statements);
    }catch(error){
      return fail("Não foi possível atualizar as unidades desta conta. Confira se já existe outra conta ativa para este perfil.",409);
    }
    await audit(env,user,"UPDATE_USER_UNITS","user",target.id,null,{role:target.role,previousUnits,unitCodes:requestedUnits});
    return success({success:true,message:"Unidades de "+profileRoleLabel(target.role)+" atualizadas com sucesso.",unitCodes:requestedUnits});
  }
  if (method === "applyOperatorPasswordPolicy") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode aplicar esta configuração.",403);
    const updated = await env.DB.prepare("UPDATE users SET must_change_password=1,updated_at=? WHERE role='operator' AND must_change_password=0")
      .bind(nowIso()).run();
    const changed = Number(updated?.meta?.changes || 0);
    if (changed > 0) await audit(env,user,"ENABLE_OPERATOR_FORCED_PASSWORD_CHANGE","users",null,null,{updated:changed,policy:"require_personal_password"});
    return success({success:true,updated:changed,message:changed ? changed + " conta(s) Operador Master agora exigem senha pessoal no próximo acesso." : "As contas Operador Master já estão configuradas para exigir senha pessoal."});
  }
  if (method === "resetUserPassword") {
    if (!admin) return fail("Somente administradores podem redefinir senhas.",403);
    const targetId = String(args[0] || "");
    const mode = String(args[1] || "custom");
    const target = await env.DB.prepare("SELECT id,username,role,unit_code FROM users WHERE id=?").bind(targetId).first();
    if (!target) return fail("Conta não encontrada.",404);
    if (target.role === "super_admin") return fail("A conta Superadministrador é protegida e não pode ser redefinida por esta rotina.",403);
    if (target.role === "deleted_director") return fail("Este perfil de Diretor já foi apagado e não pode ser redefinido.",403);
    if (target.id === user.id) return fail("Para alterar sua própria senha, utilize a opção de troca de senha da conta.",403);

    let digest, salt, iterations, passwordCiphertext, passwordNonce, resetPassword;
    if (mode === "unit_default") {
      if (!target.unit_code) return fail("Esta conta não está vinculada a uma unidade e não possui senha padrão de unidade.");
      const baseline = await env.DB.prepare("SELECT default_password_hash,default_password_salt,default_password_iterations,default_password_ciphertext,default_password_nonce FROM units WHERE code=?")
        .bind(target.unit_code).first();
      if (!baseline || !baseline.default_password_hash || !baseline.default_password_salt) return fail("Ainda não existe senha padrão cadastrada para esta unidade.");
      if (!baseline.default_password_ciphertext || !baseline.default_password_nonce) return fail("A senha padrão desta unidade ainda não está disponível para recuperação. Reimporte a lista oficial de senhas.");
      resetPassword = await decryptStoredPassword(env,baseline);
      digest = baseline.default_password_hash;
      salt = baseline.default_password_salt;
      iterations = baseline.default_password_iterations || PBKDF2_ITERATIONS;
      passwordCiphertext = baseline.default_password_ciphertext;
      passwordNonce = baseline.default_password_nonce;
    } else {
      resetPassword = mode === "standard_default" ? "SME@1234" : String(args[2] || "");
      if (resetPassword.length < 4) return fail("A nova senha deve ter pelo menos 4 caracteres.");
      salt = randomHex(16);
      digest = await passwordHash(resetPassword,salt,PBKDF2_ITERATIONS);
      iterations = PBKDF2_ITERATIONS;
      const encryptedPassword = await encryptStoredPassword(env,resetPassword);
      passwordCiphertext = encryptedPassword.password_ciphertext;
      passwordNonce = encryptedPassword.password_nonce;
    }

    await env.DB.batch([
      env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,password_iterations=?,password_ciphertext=?,password_nonce=?,must_change_password=1,failed_attempts=0,locked_until=NULL,password_changed_at=?,updated_at=? WHERE id=?")
        .bind(digest,salt,iterations,passwordCiphertext,passwordNonce,nowIso(),nowIso(),target.id),
      env.DB.prepare("DELETE FROM web_sessions WHERE user_id=?").bind(target.id),
      env.DB.prepare("DELETE FROM chat_sessions WHERE user_id=?").bind(target.id)
    ]);
    await audit(env,user,"RESET_PASSWORD","user",target.id,target.unit_code,{mode});
    return success({success:true,message:mode === "unit_default" ? "Senha padrão da unidade restaurada. O usuário deverá criar uma nova senha no próximo acesso." : mode === "standard_default" ? "Senha padrão SME restaurada. O usuário deverá criar uma nova senha no próximo acesso." : "Senha redefinida. O usuário deverá criar uma nova senha no próximo acesso."});
  }
  if (method === "getUserPassword") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode visualizar senhas.",403);
    const targetId=String(args[0] || "");
    const target=await env.DB.prepare("SELECT id,username,role,unit_code,password_ciphertext,password_nonce FROM users WHERE id=?").bind(targetId).first();
    if (!target) return fail("Conta não encontrada.",404);
    if (!target.password_ciphertext || !target.password_nonce) return fail("Esta senha ainda não foi sincronizada para visualização. Quando o usuário entrar novamente, o sistema fará o registro criptografado.");
    let password;
    try { password=await decryptStoredPassword(env,target); }
    catch { return fail("Não foi possível descriptografar a senha. Confira a chave APP_ENCRYPTION_KEY.",500); }
    await audit(env,user,"VIEW_USER_PASSWORD","user",target.id,target.unit_code,{username:target.username});
    return success({success:true,password});
  }
  if (method === "listPasswordDefaults") {
    if (user.role !== "super_admin") return fail("Somente o superadministrador pode consultar as senhas padrão.",403);
    const rows=await env.DB.prepare("SELECT code,name,default_password_ciphertext,default_password_nonce FROM units WHERE active=1 ORDER BY name").all();
    const defaults=[];
    for (const row of rows.results || []) {
      let password=null;
      if (row.default_password_ciphertext && row.default_password_nonce) {
        try { password=await decryptStoredPassword(env,{password_ciphertext:row.default_password_ciphertext,password_nonce:row.default_password_nonce}); } catch {}
      }
      defaults.push({unitCode:row.code,unitName:row.name,password,available:!!password});
    }
    return success({success:true,standard:{label:"SME",password:"SME@1234"},units:defaults});
  }
  if (method === "deleteDirectorProfile") {
    if (!admin) return fail("Somente administradores podem apagar perfis de Diretor.",403);
    const targetId=String(args[0]||"");
    const target=await env.DB.prepare("SELECT id,role,unit_code FROM users WHERE id=?").bind(targetId).first();
    if(!target)return fail("Perfil não encontrado.",404);
    if(target.role!=="director")return fail("Esta ação está disponível somente para perfis de Diretor.",403);
    if(target.id===user.id)return fail("Você não pode apagar a própria conta durante a sessão atual.",403);
    let result;
    try{result=await deleteDirectorProfileRecord(env,user,target);}
    catch(error){return fail(error instanceof Error?error.message:"Não foi possível apagar o perfil de Diretor.",409);}
    return success({success:true,message:"Perfil de Diretor apagado. O acesso foi encerrado, o perfil saiu da lista e o histórico foi preservado. Já é possível cadastrar outro Diretor para esta unidade.",unitName:result.unitName});
  }
  if (method === "setUserActive") {
    if (!admin) return fail("Somente administradores podem alterar o acesso de usuários.",403);
    const targetId = String(args[0] || "");
    const active = args[1] === true || args[1] === 1 || args[1] === "true";
    const target = await env.DB.prepare("SELECT id,username,role,unit_code,active FROM users WHERE id=?").bind(targetId).first();
    if (!target) return fail("Conta não encontrada.",404);
    if (target.role === "super_admin") return fail("A conta Superadministrador é protegida e não pode ser desativada.",403);
    if (target.role === "deleted_director") return fail("Este perfil de Diretor já foi apagado e não pode ser reativado.",403);
    if (!active && target.id === user.id) return fail("Você não pode desativar a própria conta durante a sessão atual.",403);
    const activeStatements = [
      env.DB.prepare("UPDATE users SET active=?,updated_at=? WHERE id=?").bind(active ? 1 : 0,nowIso(),target.id)
    ];
    if (!active) activeStatements.push(env.DB.prepare("DELETE FROM web_sessions WHERE user_id=?").bind(target.id));
    activeStatements.push(env.DB.prepare("DELETE FROM chat_sessions WHERE user_id=?").bind(target.id));
    await env.DB.batch(activeStatements);
    await audit(env,user,active ? "ACTIVATE_USER" : "DEACTIVATE_USER","user",target.id,target.unit_code,{});
    return success({success:true,message:active ? "Conta reativada." : "Conta desativada. O acesso foi bloqueado e o histórico foi preservado."});
  }
  if (method === "changePassword") {
    if (user.master_unit_session) return fail("A senha do Administrador Master deve ser alterada pelo Controle Geral.",403);
    const [currentPassword,newPassword] = args;
    const nextPassword = String(newPassword ?? "");
    if (nextPassword.length < 4) return fail("A nova senha deve ter pelo menos 4 caracteres.");
    if (!user.must_change_password && !(await verifyCurrentPassword(env,user.id,String(currentPassword || "")))) return fail("Senha atual incorreta.",401);
    if (await passwordMatchesStoredPassword(env,user.id,nextPassword)) return fail("A nova senha deve ser diferente da senha atual.");
    const salt=randomHex(16), digest=await passwordHash(nextPassword,salt,PBKDF2_ITERATIONS);
    const encryptedPassword=await encryptStoredPassword(env,nextPassword);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,password_iterations=?,password_ciphertext=?,password_nonce=?,must_change_password=0,password_changed_at=?,updated_at=? WHERE id=?")
        .bind(digest,salt,PBKDF2_ITERATIONS,encryptedPassword.password_ciphertext,encryptedPassword.password_nonce,nowIso(),nowIso(),user.id),
      env.DB.prepare("DELETE FROM chat_sessions WHERE user_id=?").bind(user.id)
    ]);
    await audit(env,user,"CHANGE_PASSWORD","user",user.id,user.unit_code,{});
    return success({success:true,message:"Senha alterada com sucesso."});
  }
  if (method === "authMe") {
    return success({ success:true, user:{
      id:user.id, username:user.username,
      displayName:user.master_unit_session?"ADMINISTRADOR MASTER - YURI CRUZ":await profileDisplayName(env,user), role:user.role,
      unitCode:user.unit_code, unitName:await unitNameFromCode(env,user.unit_code),
      mustChangePassword:!!user.must_change_password,
      idleTimeoutMs:ROLE_IDLE_TIMEOUT_MS[user.role] || 0,
      lastActivityAt:user.last_seen_at || null,
      masterUnitSession:!!user.master_unit_session,
      authRole:user.auth_role || user.role
    } });
  }
  if (method === "logoutSession") return await logout(request,env,front);
  if (method === "loginAdmin") return json({ success:false, error:"Use a tela de autenticação administrativa para iniciar sessão." }, 400);
  if (method === "listarUnidades") return success({ success:true, data:await getUnits(env) });

  if (method === "obterConfiguracaoArquivamentoConcluidos") {
    if (user.role !== "super_admin" || front !== "admin") return fail("Somente o superadministrador pode consultar o arquivamento de concluídos.",403);
    return success({ success:true, data:await getCompletedArchiveStatus(env) });
  }
  if (method === "configurarPrazoArquivamentoConcluidos") {
    if (user.role !== "super_admin" || front !== "admin") return fail("Somente o superadministrador pode configurar o arquivamento de concluídos.",403);
    const days = Number(args[0]);
    if (![90,120].includes(days)) return fail("Escolha um prazo válido de 90 ou 120 dias.");
    await saveCompletedArchiveSettings(env, { completed_archive_retention_days: days });
    return success({ success:true, data:await getCompletedArchiveStatus(env), message:"Prazo de retenção salvo." });
  }
  if (method === "iniciarArquivamentoInicialConcluidos") {
    if (user.role !== "super_admin" || front !== "admin") return fail("Somente o superadministrador pode iniciar a limpeza inicial dos concluídos.",403);
    try {
      const result = await beginInitialCompletedArchive(env,user);
      return success({ success:true, ...result, message:result.alreadyDone ? "A limpeza inicial já foi concluída." : "Limpeza inicial iniciada. O processamento continuará automaticamente até terminar." });
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Não foi possível iniciar a limpeza inicial.",400);
    }
  }

  if (method === "buscarTodosRegistros") {
    const records = await fetchRecordsCached(env,user,front,request.url);
    if (front === "units") return success(JSON.stringify({ success:true, data:records, stats:calculateStats(records) }));
    const units = [...new Set(records.map(r=>r.colI_local).filter(Boolean))];
    const situations = [...new Set(records.map(r=>r.colG_status).filter(Boolean))];
    const generalRecords = records.filter(r => r.archiveBucket !== "CONCLUIDOS");
    const completedRecords = records.filter(r => r.archiveBucket === "CONCLUIDOS");
    return success({ success:true, data:records, totaisAbas:{geral:generalRecords.length,concluidos:completedRecords.length}, filtros:{ unidades:units, situacoes:situations }, estatisticas:calculateStats(generalRecords), estatisticasExtras:calculateStats(generalRecords) });
  }
  if (method === "buscarRegistroPorID") {
    const id = String(args[0] ?? "");
    if (!["unit","operator"].includes(user.role) || !user.unit_code) return fail("Perfil não autorizado.",403);
    const row = await env.DB.prepare(`SELECT t.*,u.name AS unit_name FROM terms t JOIN units u ON u.code=t.unit_code
      WHERE t.active=1 AND t.archived_for_unit=0 AND t.unit_code=? AND t.matricula=? ORDER BY t.row_id DESC LIMIT 1`)
      .bind(user.unit_code,id).first();
    const record = row ? formatRecord(row) : null;
    return success(JSON.stringify(record ? { success:true, registro:record } : { success:false, error:"ID não encontrado" }));
  }
  if (method === "obterEstatisticas") {
    const records = await fetchRecordsCached(env,user,front,request.url);
    const stats = calculateStats(records);
    return success({ success:true, stats });
  }
  if (method === "validarSenhaAdmin") {
    const senha = String(args[0] || "");
    return (await verifyCurrentPassword(env,user.id,senha)) ? success({success:true}) : fail("Senha incorreta.",401);
  }
  if (method === "validarLogin") {
    // The legacy page calls this method; login itself is handled before the authenticated bridge.
    return fail("A sessão de login não foi iniciada.",401);
  }
  if (method === "validarUnidadeParaMaster") return fail("O acesso Master por senha compartilhada foi desativado. Use uma conta individual.",403);

  if (method === "inserirRegistro") {
    const d = args[0] || {};
    const unitCode = await unitCodeFromName(env,d.local || await unitNameFromCode(env,unit));
    if (!unitCode || !(await canAccessUnit(env,user,unitCode))) return fail("Acesso negado para esta unidade.",403);
    const matricula = String(d.id || "").trim();
    const personName = String(d.nome || "").trim();
    const situation = String(d.situacao || "").trim();
    const initial = parseDate(d.dataInicial) || localDateString();
    if (!matricula || !personName || !situation) return fail("Preencha matrícula, nome e situação.");
    const dupe = await env.DB.prepare("SELECT row_id FROM terms WHERE unit_code=? AND matricula=? AND active=1 AND archive_bucket='GERAL' LIMIT 1").bind(unitCode,matricula).first();
    if (dupe) return fail("Matrícula já cadastrada nesta unidade. Use a edição do registro existente.");
    const finalDate = returnDateFor(situation,initial);
    const uuid = crypto.randomUUID();
    const status = computeStatus(d.finalizado || "PENDENTE",finalDate);
    const archiveBucket = status === "CONCLUÍDO" ? "CONCLUIDOS" : "GERAL";
    const result = await env.DB.prepare(`INSERT INTO terms(record_uuid,matricula,person_name,situation,initial_date,initial_time,final_date,status,finalization_status,unit_code,server_name,observations,first_term_date,term_type,monitored_type,transfer_history,office_issued,created_by,updated_by,archive_bucket,archived_for_unit)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(uuid,matricula,personName,situation,initial,localTimeString(),finalDate,status,d.finalizado || "PENDENTE",unitCode,d.servidor || "",d.observacoes || "",parseDate(d.dataPrimeiroTermo),d.tipoTermo || "",d.tipoMonitorado || "",d.historicoTransferencia || "",d.oficioEmitido || "",user.id,user.id,archiveBucket,status === "CONCLUÍDO" ? 1 : 0).run();
    await bumpTermsRevision(env);
    await audit(env,user,"CREATE","term",uuid,unitCode,{matricula});
    return success({success:true,message:`Registro ${matricula} inserido com sucesso!`,row:result.meta?.last_row_id});
  }
  if (method === "editarRegistro") {
    const d=args[0] || {};
    const rowId=Number(d.rowNumber);
    if (!Number.isInteger(rowId) || rowId <= 0) return fail("Registro inválido.");
    const current = await env.DB.prepare("SELECT * FROM terms WHERE row_id=? AND active=1").bind(rowId).first();
    if (!current || !(await canAccessUnit(env,user,current.unit_code))) return fail("Registro não encontrado ou sem permissão.",403);
    const initial = parseDate(d.dataInicial) || current.initial_date;
    const situation = d.situacao ?? current.situation;
    const finalization = d.finalizado ?? current.finalization_status;
    const finalDate = returnDateFor(situation,initial) || current.final_date;
    const status = d.finalizado !== undefined ? computeStatus(finalization,finalDate) : current.status;
    const archiveBucket = status === "CONCLUÍDO" ? "CONCLUIDOS" : (d.finalizado !== undefined ? "GERAL" : (current.archive_bucket || "GERAL"));
    const archivedForUnit = status === "CONCLUÍDO" ? 1 : (d.finalizado !== undefined ? 0 : Number(current.archived_for_unit || 0));
    await env.DB.prepare(`UPDATE terms SET person_name=?,situation=?,initial_date=?,final_date=?,status=?,finalization_status=?,server_name=?,observations=?,first_term_date=?,term_type=?,monitored_type=?,office_issued=?,archive_bucket=?,archived_for_unit=?,legacy_status_locked=0,updated_by=?,updated_at=?,version=version+1 WHERE row_id=?`)
      .bind(d.nome ?? current.person_name,situation,initial,finalDate,status,finalization,d.servidor ?? current.server_name,d.observacoes ?? current.observations,parseDate(d.dataPrimeiroTermo) || current.first_term_date,d.tipoTermo ?? current.term_type,d.tipoMonitorado ?? current.monitored_type,d.oficioEmitido ?? current.office_issued,archiveBucket,archivedForUnit,user.id,nowIso(),rowId).run();
    await bumpTermsRevision(env);
    await audit(env,user,"UPDATE","term",current.record_uuid,current.unit_code,{fields:Object.keys(d).filter(k=>k!=="rowNumber")});
    if (finalization === "FINALIZADO") await env.DB.prepare("DELETE FROM cadastro_sensitive WHERE unit_code=? AND matricula=?").bind(current.unit_code,current.matricula).run();
    return success({success:true,message:`Registro ${current.matricula} atualizado com sucesso!`});
  }
  if (method === "excluirRegistro" || method === "limparRegistro" || method === "limparRegistroAdmin") {
    if (method === "limparRegistroAdmin" && user.role !== "super_admin") {
      return fail("Somente o superadministrador pode limpar registros pelo painel administrativo.",403);
    }
    if (front === "admin" && (method === "excluirRegistro" || method === "limparRegistro") && user.role !== "super_admin") {
      return fail("Somente o superadministrador pode excluir ou limpar registros pelo painel administrativo.",403);
    }
    const rowId=Number(args[0]);
    const current=await env.DB.prepare("SELECT * FROM terms WHERE row_id=? AND active=1").bind(rowId).first();
    if (!current || !(await canAccessUnit(env,user,current.unit_code))) return fail("Registro não encontrado ou sem permissão.",403);
    if (method === "limparRegistroAdmin") {
      if (!args[1] || String(args[1]).trim()!==String(current.matricula).trim()) return fail("Os dados mudaram. Atualize a tela e tente novamente.",409);
    } else if (method === "excluirRegistro" && front === "admin") {
      if (!args[1] || !await verifyCurrentPassword(env,user.id,String(args[1]))) return fail("Confirme sua senha atual para excluir este registro.",401);
      if (!args[2] || String(args[2]).trim()!==String(current.matricula).trim()) return fail("Os dados mudaram. Atualize a tela e tente novamente.",409);
    } else if (method === "limparRegistro" && front === "admin") {
      if (!args[1] || String(args[1]).trim()!==String(current.matricula).trim()) return fail("Os dados mudaram. Atualize a tela e tente novamente.",409);
    } else if (method === "excluirRegistro" && args[1]) {
      if (!await verifyCurrentPassword(env,user.id,String(args[1]))) return fail("Senha incorreta.",401);
    }
    await env.DB.prepare("UPDATE terms SET active=0,deleted_at=?,deleted_by=?,updated_at=?,version=version+1 WHERE row_id=?").bind(nowIso(),user.id,nowIso(),rowId).run();
    await bumpTermsRevision(env);
    await env.DB.prepare("DELETE FROM cadastro_sensitive WHERE unit_code=? AND matricula=?").bind(current.unit_code,current.matricula).run();
    await audit(env,user,method === "excluirRegistro" ? "DELETE" : "CLEAR","term",current.record_uuid,current.unit_code,{matricula:current.matricula});
    return success({success:true,message:method === "excluirRegistro" ? "Registro " + current.matricula + " excluído com sucesso!" : "Registro limpo com sucesso!"});
  }
  if (method === "transferirRegistro") {
    if (user.master_unit_session) return fail("No modo Administrador Master por unidade, transferências entre unidades não estão disponíveis.",403);
    const [id,originName,destName,server,history]=args;
    const origin=await unitCodeFromName(env,originName), destination=await unitCodeFromName(env,destName);
    if (!origin || !destination || !(await canAccessUnit(env,user,origin))) return fail("Acesso negado para a unidade de origem.",403);
    if (origin===destination) return fail("A unidade de destino deve ser diferente da origem.");
    if (!server) return fail("Informe o servidor responsável pela transferência.");
    const record=await env.DB.prepare("SELECT * FROM terms WHERE matricula=? AND unit_code=? AND active=1 ORDER BY row_id DESC LIMIT 1").bind(String(id),origin).first();
    if (!record) return fail("Registro não encontrado nesta unidade.");
    const duplicateAtDestination = await env.DB.prepare("SELECT row_id FROM terms WHERE matricula=? AND unit_code=? AND active=1 AND row_id<>? LIMIT 1")
      .bind(String(id),destination,record.row_id).first();
    if (duplicateAtDestination) return fail("A matrícula já possui um registro ativo na unidade de destino.",409);
    const historyText=history || `${originName} / ${destName}`;
    await env.DB.batch([
      env.DB.prepare("UPDATE terms SET unit_code=?,server_name=?,transfer_history=?,archived_for_unit=0,updated_by=?,updated_at=?,version=version+1 WHERE row_id=?").bind(destination,String(server).toUpperCase(),historyText,user.id,nowIso(),record.row_id),
      env.DB.prepare("INSERT INTO term_transfers(id,record_uuid,from_unit_code,to_unit_code,transfer_server,history_text,transferred_by) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),record.record_uuid,origin,destination,String(server).toUpperCase(),historyText,user.id),
      env.DB.prepare("UPDATE cadastro_sensitive SET unit_code=?,updated_at=? WHERE unit_code=? AND matricula=?").bind(destination,nowIso(),origin,record.matricula)
    ]);
    await bumpTermsRevision(env);
    await audit(env,user,"TRANSFER","term",record.record_uuid,origin,{to:destination,matricula:String(id)});
    return success({success:true,message:`Registro ${id} transferido com sucesso de ${originName} para ${destName} por ${server}!`});
  }
  if (method === "buscarBaseCadastro") {
    const matricula=String(args[0] || "");
    const linked=await findAccessibleTermForMatricula(env,user,matricula);
    if (!linked) return fail("Sem autorização para consultar este cadastro.",403);
    const row=await env.DB.prepare("SELECT * FROM cadastro_sensitive WHERE unit_code=? AND matricula=?").bind(linked.unit_code,matricula).first();
    if (!row) return success(JSON.stringify({success:true,encontrado:false}));
    const data=await sensitiveDecrypt(env,row);
    return success(JSON.stringify({success:true,encontrado:true,dados:data}));
  }
  if (method === "salvarBaseCadastro") {
    const data=args[0] || {};
    const matricula=String(data.matricula || "");
    if (!matricula) return fail("Matrícula não informada.");
    const record=await findAccessibleTermForMatricula(env,user,matricula);
    if (!record) return fail("Sem autorização para atualizar este cadastro.",403);
    const encrypted=await sensitiveEncrypt(env,{cpf:data.cpf || "",rg:data.rg || "",tzpr:data.tzpr || "",nomeMae:data.nomeMae || "",nomePai:data.nomePai || ""});
    await env.DB.prepare(`INSERT INTO cadastro_sensitive(unit_code,matricula,payload_ciphertext,payload_nonce,key_version,updated_by,updated_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(unit_code,matricula) DO UPDATE SET payload_ciphertext=excluded.payload_ciphertext,payload_nonce=excluded.payload_nonce,key_version=excluded.key_version,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .bind(record.unit_code,matricula,encrypted.payload_ciphertext,encrypted.payload_nonce,"v1",user.id,nowIso()).run();
    await audit(env,user,"UPSERT","cadastro_sensitive",matricula,record.unit_code,{});
    return success({success:true});
  }
  if (method === "removerDaBaseCadastro") {
    const matricula=String(args[0] || "");
    const record=await findAccessibleTermForMatricula(env,user,matricula);
    if (record) await env.DB.prepare("DELETE FROM cadastro_sensitive WHERE unit_code=? AND matricula=?").bind(record.unit_code,matricula).run();
    return success({success:true});
  }
  if (method === "forcarProcessoAutomatico" || method === "executarProcessamento") {
    if (method === "executarProcessamento") {
      if (!admin || !await verifyCurrentPassword(env,user.id,String(args[0] || ""))) return fail("Senha incorreta ou perfil não autorizado.",403);
    } else if (!(manager || ["unit","operator"].includes(user.role))) return fail("Perfil não autorizado para processamento.",403);
    await recalcAll(env,admin ? null : unit);
    const archiveResult = await env.DB.prepare(`UPDATE terms SET archived_for_unit=1,archive_bucket='CONCLUIDOS',updated_at=? WHERE active=1 AND status='CONCLUÍDO' AND legacy_status_locked=0 ${admin ? "" : "AND unit_code=?"}`).bind(...(admin ? [nowIso()] : [nowIso(),unit])).run();
    if (Number(archiveResult.meta?.changes || 0) > 0) await bumpTermsRevision(env);
    await audit(env,user,"PROCESS","terms",null,unit,{});
    return success({success:true,message:"Processamento executado com sucesso!",mensagem:"Processamento executado com sucesso!"});
  }
  if (method === "limparCacheHTML") return success({success:true,message:"Não há cache legado de planilha para limpar na nova plataforma."});

  return fail(`Operação não implementada no adaptador: ${method}`,404);
}


export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        await recalcAll(env);
        const archiveResult = await env.DB.prepare("UPDATE terms SET archived_for_unit=1,archive_bucket='CONCLUIDOS',updated_at=? WHERE active=1 AND status='CONCLUÍDO' AND legacy_status_locked=0 AND (archived_for_unit=0 OR archive_bucket<>'CONCLUIDOS')").bind(nowIso()).run();
        if (Number(archiveResult.meta?.changes || 0) > 0) await bumpTermsRevision(env);
        if (env.ARCHIVE_VAULT && localDateString() >= COMPLETED_ARCHIVE_START_DATE) {
          await processCompletedArchive(env,null,COMPLETED_ARCHIVE_MAX_BATCHES);
        }
      } catch (error) {
        console.error(JSON.stringify({
          message: "Scheduled completed archive task failed",
          error: error instanceof Error ? error.message : String(error),
        }));
      }
    })());
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return json({ ok:true, service:"termo-compromisso-api", database:!!env.DB });
    if (!(await proxyAuthorized(request,env))) return json({ success:false,error:"Proxy não autorizado." },403);
    try {
      if (url.pathname === "/api/auth/bootstrap" && request.method === "POST") {
        const body=await readJson(request);
        const count=await env.DB.prepare("SELECT COUNT(*) AS total FROM users").first();
        if ((count?.total || 0) > 0 || !env.BOOTSTRAP_TOKEN || !(await constantTimeEqual(body.token || "",env.BOOTSTRAP_TOKEN))) return json({success:false,error:"Configuração inicial não autorizada ou já concluída."},403);
        const username=String(body.username || "").trim();
        const displayName=username;
        const password=String(body.password || "");
        if (!username || password.length < 4) return json({success:false,error:"Informe usuário e senha com pelo menos 4 caracteres."},400);
        const salt=randomHex(16), digest=await passwordHash(password,salt,PBKDF2_ITERATIONS), id=crypto.randomUUID();
        await env.DB.prepare("INSERT INTO users(id,username,display_name,role,password_hash,password_salt,password_iterations,must_change_password,active) VALUES(?,?,?,'super_admin',?,?,?,0,1)")
          .bind(id,username,displayName,digest,salt,PBKDF2_ITERATIONS).run();
        const token=await createLoginSession(env,request,{id});
        await audit(env,{id,role:"super_admin"},"BOOTSTRAP","user",id,null,{});
        return json({success:true,message:"Administrador inicial criado."},200,{"set-cookie":sessionCookie(token)});
      }
      if (url.pathname === "/api/auth/login" && request.method === "POST") return await handleLogin(request,env,await readJson(request));
      if (url.pathname === "/api/auth/logout" && request.method === "POST") return await logout(request,env);
      if (url.pathname === "/api/auth/me" && request.method === "GET") {
        const user=await getSession(request,env);
        if (!user) return json({success:false,error:"Sessão expirada."},401);
        return json({success:true,user:{
          id:user.id,username:user.username,
          displayName:user.master_unit_session?"ADMINISTRADOR MASTER - YURI CRUZ":await profileDisplayName(env,user),
          role:user.role,unitCode:user.unit_code,unitName:await unitNameFromCode(env,user.unit_code),
          mustChangePassword:!!user.must_change_password,masterUnitSession:!!user.master_unit_session,
          authRole:user.auth_role||user.role
        }});
      }
      if (url.pathname.startsWith("/api/chat/")) {
        return json({success:false,error:"O chat utiliza o serviço independente.",code:"CHAT_SERVICE_MOVED"},410);
      }
      if (url.pathname.startsWith("/api/compat/") && request.method === "POST") {
        const method=url.pathname.slice("/api/compat/".length);
        const body=await readJson(request);
        if (method === "listarOpcoesLoginAdmin") {
          return await listAdminLoginOptions(env,body.front || "admin");
        }
        if (method === "validarLogin") {
          const [unit,password]=body.args || [];
          return await handleLogin(request,env,{front:"units",unit,password});
        }
        if (method === "loginAdmin") {
          const [selection,password]=body.args || [];
          const account=selection&&typeof selection==="object"?selection:{};
          return await handleLogin(request,env,{
            front:body.front === "chat_admin" ? "chat_admin" : "admin",
            role:account.role,unitCode:account.unitCode||null,userId:account.userId||null,password
          });
        }
        const cookieName=body.front === "chat_admin" ? CHAT_ADMIN_SESSION_COOKIE : body.front === "admin" ? SESSION_COOKIE : "";
        const user=await getSession(request,env,cookieName);
        if (!user) {
          const cookies=parseCookies(request);
          const expiredFront=body.front === "chat_admin" ? "chat_admin"
            : body.front === "units" && cookies[MASTER_UNIT_SESSION_COOKIE] ? "master_unit" : "";
          return json(
            {success:false,error:"Sessão expirada. Faça login novamente."},
            401,
            {"set-cookie":sessionCookie("",0,expiredFront)}
          );
        }
        if (user.must_change_password && !["changePassword","authMe","logoutSession","recordActivity"].includes(method)) {
          return json({success:false,error:"Atualize sua senha provisória para continuar."},428);
        }
        return await compat(request,env,user,{...body,method});
      }
      return json({success:false,error:"Rota não encontrada."},404);
    } catch (error) {
      console.error(JSON.stringify({message:"api request failed",path:url.pathname,error:error instanceof Error ? error.message : String(error)}));
      return json({success:false,error:"Falha interna ao processar a solicitação."},500);
    }
  },
};