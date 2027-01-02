import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=relative=>readFileSync(path.join(root,relative),"utf8");
const worker=read("cloudflare/worker/worker.js"),index=read("public/index.html");
const password=read("public/shared/password-change.js"),bridge=read("public/shared/gs-bridge.js");
const proxy=read("api/compat/[method].js"),migration=read("database/migrations/0016_master_unit_session_scope.sql");
test("Master session preserves identity and restricts the session to one unit",()=>{
  assert.match(worker,/MASTER_UNIT_SESSION_COOKIE\s*=\s*"__Host-termo_master_unit_session"/);
  assert.match(worker,/s\.session_mode, s\.unit_context_code/);
  assert.match(worker,/row\.auth_role = row\.role/);
  assert.match(worker,/row\.role = "operator"/);
  assert.match(worker,/row\.unit_code = row\.unit_context_code/);
  assert.match(worker,/if \(user\.master_unit_session\) return user\.unit_code === unitCode/);
  assert.match(worker,/if \(user\.master_unit_session\) return user\.unit_code \? \[user\.unit_code\] : \[\]/);
  assert.match(worker,/session_mode:"master_unit"/);
  assert.match(worker,/const masterIdentity="admin:user:"\+masterUser\.id/);
  assert.match(migration,/ALTER TABLE web_sessions ADD COLUMN session_mode TEXT/);
  assert.match(migration,/ALTER TABLE web_sessions ADD COLUMN unit_context_code TEXT/);
});
test("Master unit session cannot change Master password or transfer units",()=>{
  assert.match(worker,/transferências entre unidades não estão disponíveis/);
  assert.match(worker,/A senha do Administrador Master deve ser alterada pelo Controle Geral/);
});
test("Unit UI shows banner, keeps chat independent, and hides password control",()=>{
  assert.match(index,/function renderMasterUnitSessionBanner\(\)/);
  assert.match(index,/VOCÊ ESTÁ LOGADO NA UNIDADE:/);
  assert.match(index,/YURI CRUZ/);
  assert.match(index,/!window\.APP_AUTH_USER\.masterUnitSession/);
  assert.match(password,/selfService\.remove\(\)/);
  assert.match(bridge,/master_unit/);
  assert.match(proxy,/__Host-termo_master_unit_session/);
});
test("Normal unit login continues to enforce the initial password-change flow",()=>{
  assert.match(index,/if\(result && result\.user && result\.user\.mustChangePassword\)/);
  assert.match(index,/result\.user&&result\.user\.masterUnitSession/);
  assert.doesNotMatch(index,/senha\.addEventListener\('input',persistir\)/);
});
test("Master unit login suppresses the unit support notice",()=>{
  assert.match(index,/if\(!sessaoRestaurada&&!window\.APP_AUTH_USER\?\.masterUnitSession\)\{setTimeout\(function\(\)\{mostrarModalInfo\('LOGIN REALIZADO COM SUCESSO!'/);
  assert.match(index,/ATENÇÃO — NOVO CANAL DE SUPORTE/);
});

test("Every new unit session starts a fresh five-minute inactivity countdown",()=>{
  assert.match(index,/function iniciarMonitoramentoInatividade\(\)\{resetInactivityTimer\(\);iniciarContagemInatividade\(\)/);
  assert.match(index,/function resetInactivityTimer\(\)\{inactivitySeconds=300;/);
});

test("Master banner is pinned edge-to-edge with dark background and outlined yellow text",()=>{
  assert.match(index,/position:fixed;z-index:20050;top:0;left:0;right:0/);
  assert.match(index,/border-radius:0;background:linear-gradient\(110deg,#222 0%,#303030 50%,#222 100%\)/);
  assert.match(index,/-webkit-text-stroke:\.5px #a51d29/);
  assert.match(index,/filter:grayscale\(\.15\) sepia\(1\) saturate\(5\) hue-rotate\(315deg\)/);
  assert.match(index,/body\.master-unit-session-active\{padding-top:/);
  assert.match(index,/window\.APP_AUTH_USER=null;\s*renderMasterUnitSessionBanner\(\)/);
});
