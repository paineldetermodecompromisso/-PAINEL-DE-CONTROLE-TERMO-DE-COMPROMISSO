import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const worker = readFileSync(new URL("../cloudflare/worker/worker.js", import.meta.url), "utf8");
const auth = readFileSync(new URL("../public/shared/admin-auth.js", import.meta.url), "utf8");
const admin = readFileSync(new URL("../public/admin/index.html", import.meta.url), "utf8");

test("política de inatividade usa os perfis corretos e preserva o Super Master", () => {
  assert.match(worker, /sme:\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.match(worker, /cme:\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.match(worker, /supervisor:\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.match(worker, /supervisor_cme:\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.match(worker, /director:\s*5\s*\*\s*60\s*\*\s*1000/);
  assert.match(worker, /admin:\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.doesNotMatch(worker.match(/const ROLE_IDLE_TIMEOUT_MS = Object\.freeze\(\{([\s\S]*?)\}\);/)?.[1] || "", /super_admin/);
});

test("consultas automáticas não renovam os perfis limitados; o servidor bloqueia e remove sessão vencida", () => {
  assert.match(worker, /if \(idleTimeoutMs > 0 && \(!Number\.isFinite\(lastSeenAt\) \|\| Date\.now\(\) - lastSeenAt >= idleTimeoutMs\)\)/);
  assert.match(worker, /DELETE FROM web_sessions WHERE id=\?/);
  assert.match(worker, /if \(!idleTimeoutMs && \(!Number\.isFinite\(lastSeenAt\) \|\| Date\.now\(\) - lastSeenAt >= 15 \* 60 \* 1000\)\)/);
});

test("somente o endpoint de atividade humana renova last_seen_at e authMe informa o prazo", () => {
  assert.match(worker, /if \(method === "recordActivity"\)/);
  assert.match(worker, /UPDATE web_sessions SET last_seen_at=\? WHERE id=\? AND expires_at>\?/);
  assert.match(worker, /idleTimeoutMs:ROLE_IDLE_TIMEOUT_MS\[user\.role\] \|\| 0/);
  assert.match(worker, /lastActivityAt:user\.last_seen_at \|\| null/);
});

test("frontend observa interação real, valida ao retornar e sincroniza abas", () => {
  assert.match(auth, /pointerdown.*keydown.*touchstart.*wheel.*scroll.*input.*change.*mousemove/);
  assert.match(auth, /new BroadcastChannel\(IDLE_CHANNEL_NAME\)/);
  assert.match(auth, /IDLE_ACTIVITY_KEY/);
  assert.match(auth, /verifyIdleSessionOnReturn/);
  assert.match(auth, /sendIdleActivityPing/);
  assert.match(auth, /window\.location\.reload\(\)/);
});

test("o contador visual aparece no cabeçalho administrativo e acompanha a inatividade por segundo", () => {
  assert.match(auth, /id = "adminIdleTimer"/);
  assert.match(auth, /admin-idle-timer__label">Inatividade/);
  assert.match(auth, /function updateAdminIdleTimer\(\)/);
  assert.match(auth, /window\.setInterval\(updateAdminIdleTimer, 1000\)/);
  assert.match(auth, /String\(minutes\)\.padStart\(2, "0"\)/);
  assert.match(auth, /mountAdminIdleTimer\(\)/);
  assert.match(auth, /function removeAdminIdleTimer\(\)/);
  assert.match(auth, /if \(!idleTimeoutMs\) \{\s*removeAdminIdleTimer\(\);/);
});

test("expiração interrompe os timers de atualização do painel administrativo", () => {
  assert.match(admin, /tc:session-expired/);
  assert.match(admin, /clearInterval\(timerAtualizacaoAutomatica\)/);
  assert.match(admin, /clearInterval\(modalTimerInterval\)/);
  assert.match(admin, /clearTimeout\(timeoutListarTodos\)/);
});
