const SESSION_COOKIE = "__Host-termo_session";
const SESSION_HOURS = 8;
const PBKDF2_ITERATIONS = 310000;
const ROLE_ADMIN = new Set(["super_admin", "admin"]);
const ROLE_SUPERVISION = new Set(["super_admin", "admin", "director", "supervisor", "sme", "cme"]);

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
  return crypto.subtle.timingSafeEqual(fromHex(a), fromHex(b));
}
async function passwordHash(password, salt, iterations = PBKDF2_ITERATIONS) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations, hash: "SHA-256" }, material, 256);
  return hex(bits);
}
function randomHex(length = 32) { const b = new Uint8Array(length); crypto.getRandomValues(b); return hex(b); }
function parseCookies(request) {
  const raw = request.headers.get("cookie") || "";
  return Object.fromEntries(raw.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
    const i = part.indexOf("="); return [part.slice(0, i), decodeURIComponent(part.slice(i + 1))];
  }));
}
function sessionCookie(value, maxAge = SESSION_HOURS * 3600) {
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}
async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}
async function proxyAuthorized(request, env) {
  const supplied = request.headers.get("x-vercel-proxy-secret") || "";
  const expected = env.VERCEL_PROXY_SECRET || "";
  return expected.length > 0 && await constantTimeEqual(supplied, expected);
}
async function getSession(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`
    SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.display_name, u.role,
           u.unit_code, u.active, u.must_change_password
    FROM web_sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.active=1
  `).bind(tokenHash, nowIso()).first();
  if (!row) return null;
  await env.DB.prepare("UPDATE web_sessions SET last_seen_at=? WHERE id=?").bind(nowIso(), row.session_id).run();
  return row;
}
async function canAccessUnit(env, user, unitCode) {
  if (!unitCode) return false;
  if (ROLE_ADMIN.has(user.role)) return true;
  if (user.unit_code && user.unit_code === unitCode) return true;
  if (!ROLE_SUPERVISION.has(user.role)) return false;
  const grant = await env.DB.prepare("SELECT 1 AS allowed FROM user_unit_access WHERE user_id=? AND unit_code=?")
    .bind(user.id, unitCode).first();
  return !!grant;
}
async function getAccessibleUnits(env, user) {
  if (ROLE_ADMIN.has(user.role)) {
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
  await env.DB.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,entity_type,entity_id,unit_code,metadata_json)
    VALUES(?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), user?.id || null, action, entityType, entityId, unitCode, JSON.stringify(metadata)).run();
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
function formatRecord(row) {
  const unitName = row.unit_name || row.unit_code || "";
  return {
    rowNumber: row.row_id,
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
    colL_registroPrimeiroTermo: row.first_term_date || "",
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
async function createLoginSession(env, request, user) {
  const token = randomHex(32);
  await env.DB.prepare("INSERT INTO web_sessions(id,user_id,token_hash,expires_at,ip_hash,user_agent_hash) VALUES(?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), user.id, await sha256(token), new Date(Date.now()+SESSION_HOURS*3600*1000).toISOString(),
      await sha256(request.headers.get("cf-connecting-ip") || ""), await sha256(request.headers.get("user-agent") || "")).run();
  await env.DB.prepare("UPDATE users SET failed_attempts=0,locked_until=NULL,last_login_at=?,updated_at=? WHERE id=?")
    .bind(nowIso(), nowIso(), user.id).run();
  return token;
}
async function handleLogin(request, env, body) {
  const front = body.front === "admin" ? "admin" : "units";
  const unitName = body.unit || "";
  const password = String(body.password || body.senha || "");
  const username = String(body.username || "");
  let unitCode = null;
  let user = null;
  let identity = "";
  if (!password) return json({ success:false, error:"Informe a senha." }, 400);
  if (front === "units") {
    unitCode = await unitCodeFromName(env, unitName);
    if (!unitCode) return json({ success:false, error:"Unidade não reconhecida." }, 403);
    identity = `${unitCode}:${unitCode}`;
    user = await env.DB.prepare("SELECT * FROM users WHERE unit_code=? AND active=1 AND role='unit' LIMIT 1").bind(unitCode).first();
  } else {
    identity = `admin:${username}`;
    user = await env.DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE AND active=1 LIMIT 1").bind(username).first();
    if (user && !ROLE_SUPERVISION.has(user.role)) user = null;
  }
  if (!user) { await recordLoginFailure(env, identity); return json({ success:false, error:"Usuário não provisionado ou sem permissão para esta área." }, 401); }
  const key = await sha256(identity.toLowerCase());
  const attempts = await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE identifier_hash=?").bind(key).first();
  if (attempts?.locked_until && Date.parse(attempts.locked_until) > Date.now()) {
    return json({ success:false, error:"Acesso temporariamente bloqueado. Tente novamente mais tarde." }, 429);
  }
  const actual = await passwordHash(password, user.password_salt, user.password_iterations || PBKDF2_ITERATIONS);
  if (!(await constantTimeEqual(actual, user.password_hash))) {
    await recordLoginFailure(env, identity);
    return json({ success:false, error:"Senha incorreta." }, 401);
  }
  if (front === "units" && user.unit_code !== unitCode && !ROLE_ADMIN.has(user.role)) {
    return json({ success:false, error:"Esta conta não está autorizada para a unidade selecionada." }, 403);
  }
  if (front === "admin" && !ROLE_SUPERVISION.has(user.role)) return json({ success:false, error:"Acesso não autorizado ao Controle Geral." }, 403);
  const token = await createLoginSession(env, request, user);
  await audit(env, user, "LOGIN", "session", null, user.unit_code, { front });
  const userInfo = { id:user.id, username:user.username, displayName:user.display_name, role:user.role, unitCode:user.unit_code, unitName:await unitNameFromCode(env,user.unit_code), mustChangePassword:!!user.must_change_password };
  return json({ success:true, user:userInfo }, 200, { "set-cookie":sessionCookie(token) });
}
async function logout(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (token) await env.DB.prepare("DELETE FROM web_sessions WHERE token_hash=?").bind(await sha256(token)).run();
  return json({ success:true }, 200, { "set-cookie":sessionCookie("",0) });
}
async function getUnits(env) {
  const r = await env.DB.prepare("SELECT code,name FROM units WHERE active=1 ORDER BY name").all();
  return r.results || [];
}
async function fetchRecords(env, user, front) {
  let sql = `SELECT t.*,u.name AS unit_name FROM terms t JOIN units u ON u.code=t.unit_code WHERE t.active=1`;
  const params = [];
  if (front === "units") {
    if (user.role !== "unit" || !user.unit_code) return [];
    sql += " AND t.unit_code=? AND t.archived_for_unit=0";
    params.push(user.unit_code);
  } else {
    if (!ROLE_SUPERVISION.has(user.role)) return [];
    const accessible = await getAccessibleUnits(env, user);
    if (!accessible.length) return [];
    sql += ` AND t.unit_code IN (${accessible.map(() => "?").join(",")})`;
    params.push(...accessible);
  }
  sql += " ORDER BY t.initial_date DESC,t.row_id DESC";
  const r = await env.DB.prepare(sql).bind(...params).all();
  return (r.results || []).map(formatRecord);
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
async function recalcAll(env, unitCode = null) {
  const rows = await env.DB.prepare(`SELECT row_id,finalization_status,final_date FROM terms WHERE active=1 ${unitCode ? "AND unit_code=?" : ""}`).bind(...(unitCode ? [unitCode] : [])).all();
  const statements = (rows.results || []).map((r) => env.DB.prepare("UPDATE terms SET status=?,updated_at=? WHERE row_id=?")
    .bind(computeStatus(r.finalization_status,r.final_date), nowIso(), r.row_id));
  if (statements.length) await env.DB.batch(statements);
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
async function compat(request, env, user, body) {
  const method = request.url.split("/api/compat/")[1]?.split("?")[0] || "";
  const args = Array.isArray(body.args) ? body.args : [];
  const front = body.front === "admin" ? "admin" : "units";
  const success = (data) => json(data);
  const fail = (error, status = 400) => json({ success:false, error }, status);
  const manager = ROLE_SUPERVISION.has(user.role);
  const admin = ROLE_ADMIN.has(user.role);
  const unit = user.unit_code;

  if (method === "provisionUser") {
    if (user.role !== "super_admin" && user.role !== "admin") return fail("Somente administradores podem cadastrar usuários.",403);
    const d = args[0] || {};
    const role = String(d.role || "");
    const username = String(d.username || "").trim();
    const displayName = String(d.displayName || d.display_name || "").trim();
    const password = String(d.password || "");
    const unitCode = d.unitCode || d.unit_code || null;
    const allowedRoles = new Set(["unit","sme","cme","supervisor","director","admin","super_admin"]);
    if (!username || !displayName || password.length < 14 || !allowedRoles.has(role)) return fail("Informe usuário, nome, perfil válido e senha com pelo menos 14 caracteres.");
    if (user.role !== "super_admin" && ["admin","super_admin"].includes(role)) return fail("Somente o superadministrador pode criar administradores.",403);
    if (role === "unit" && !unitCode) return fail("Conta de unidade exige uma unidade vinculada.");
    if (role === "unit") {
      const existingUnitUser = await env.DB.prepare("SELECT id FROM users WHERE role='unit' AND unit_code=? AND active=1 LIMIT 1").bind(unitCode).first();
      if (existingUnitUser) return fail("Esta unidade já possui uma conta operacional. Desative ou redefina a conta existente antes de criar outra.",409);
    }
    if (unitCode && !(await env.DB.prepare("SELECT code FROM units WHERE code=? AND active=1").bind(unitCode).first())) return fail("Unidade não encontrada.");
    const requestedUnits = Array.isArray(d.unitCodes) ? [...new Set(d.unitCodes)] : [];
    if (role === "unit" && !requestedUnits.includes(unitCode)) requestedUnits.push(unitCode);
    if (["sme","cme","supervisor","director"].includes(role) && !requestedUnits.length && !unitCode) return fail("Associe ao menos uma unidade ou conceda escopo explicitamente.");
    for (const code of requestedUnits) {
      if (!(await env.DB.prepare("SELECT code FROM units WHERE code=? AND active=1").bind(code).first())) return fail("Uma das unidades informadas não foi encontrada.");
    }
    const salt = randomHex(16);
    const digest = await passwordHash(password,salt,PBKDF2_ITERATIONS);
    const id = crypto.randomUUID();
    try {
      const statements = [env.DB.prepare("INSERT INTO users(id,username,display_name,role,unit_code,password_hash,password_salt,password_iterations,must_change_password,active) VALUES(?,?,?,?,?,?,?,?,1,1)")
        .bind(id,username,displayName,role,unitCode,digest,salt,PBKDF2_ITERATIONS)];
      for (const code of requestedUnits) statements.push(env.DB.prepare("INSERT INTO user_unit_access(user_id,unit_code) VALUES(?,?)").bind(id,code));
      await env.DB.batch(statements);
    } catch (e) { return fail("Não foi possível cadastrar. Verifique usuário e permissões das unidades.",409); }
    await audit(env,user,"CREATE","user",id,unitCode,{role,username,unitCodes:requestedUnits});
    return success({success:true,message:"Usuário cadastrado. No primeiro acesso, deverá trocar a senha.",userId:id});
  }
  if (method === "listUsers") {
    if (user.role !== "super_admin" && user.role !== "admin") return fail("Sem permissão.",403);
    const rows = await env.DB.prepare("SELECT id,username,display_name,role,unit_code,active,must_change_password,last_login_at FROM users ORDER BY display_name").all();
    return success({success:true,users:rows.results || []});
  }
  if (method === "changePassword") {
    const [currentPassword,newPassword] = args;
    if (String(newPassword || "").length < 14) return fail("A nova senha deve ter pelo menos 14 caracteres.");
    if (!(await verifyCurrentPassword(env,user.id,String(currentPassword || "")))) return fail("Senha atual incorreta.",401);
    const salt=randomHex(16), digest=await passwordHash(String(newPassword),salt,PBKDF2_ITERATIONS);
    await env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,password_iterations=?,must_change_password=0,updated_at=? WHERE id=?")
      .bind(digest,salt,PBKDF2_ITERATIONS,nowIso(),user.id).run();
    await audit(env,user,"CHANGE_PASSWORD","user",user.id,user.unit_code,{});
    return success({success:true,message:"Senha alterada com sucesso."});
  }
  if (method === "authMe") {
    return success({ success:true, user:{ id:user.id, username:user.username, displayName:user.display_name, role:user.role, unitCode:user.unit_code, unitName:await unitNameFromCode(env,user.unit_code), mustChangePassword:!!user.must_change_password } });
  }
  if (method === "logoutSession") return await logout(request,env);
  if (method === "loginAdmin") return json({ success:false, error:"Use a tela de autenticação administrativa para iniciar sessão." }, 400);
  if (method === "listarUnidades") return success({ success:true, data:await getUnits(env) });

  if (method === "buscarTodosRegistros") {
    const records = await fetchRecords(env,user,front);
    if (front === "units") return success(JSON.stringify({ success:true,  --- TRUNCATED --- 39,214 chars