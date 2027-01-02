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
