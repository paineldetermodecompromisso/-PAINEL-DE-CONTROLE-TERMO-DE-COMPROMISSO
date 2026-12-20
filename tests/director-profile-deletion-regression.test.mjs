import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const admin = readFileSync(new URL("../public/admin/usuarios/index.html", import.meta.url), "utf8");
const worker = readFileSync(new URL("../cloudflare/worker/worker.js", import.meta.url), "utf8");

test("a ação de apagar aparece somente para perfis de Diretor", () => {
  assert.ok(admin.includes('if(u.role==="director")appendActionButton(group,"APAGAR PERFIL"'));
  assert.ok(admin.includes('()=>openDeleteDirectorConfirm(u)'));
  assert.ok(admin.includes('if(deleting)runner.deleteDirectorProfile(target.id);'));
  assert.ok(admin.includes('APAGAR PERFIL DE DIRETOR?'));
});

test("confirmação informa preservação do histórico", () => {
  assert.ok(admin.includes('Termos, transferências, mensagens, anexos e registros de auditoria serão preservados.'));
  assert.ok(admin.includes('el("statusConfirmCancel").disabled=false;'));
});

test("Worker restringe a ação a administradores e contas Diretor", () => {
  const start = worker.indexOf('if (method === "deleteDirectorProfile")');
  const end = worker.indexOf('if (method === "setUserActive")', start);
  assert.ok(start >= 0 && end > start);
  const handler = worker.slice(start, end);
  assert.ok(handler.includes('if (!admin)'));
  assert.ok(handler.includes('target.role!=="director"'));
  assert.ok(handler.includes('if(target.id===user.id)'));
  assert.ok(handler.includes('deleteDirectorProfileRecord(env,user,target)'));
});

test("remoção invalida credenciais e sessões, mantendo referências históricas", async () => {
  const start = worker.indexOf("async function deleteDirectorProfileRecord(");
  const end = worker.indexOf("\n}\n", start) + 2;
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  const auditCapture = { args:null };
  const helper = new Function("unitNameFromCode","randomHex","nowIso","sha256","audit","PBKDF2_ITERATIONS","auditCapture",
    "return (" + source + ");")(
      async () => "ESCOLA TESTE",
      length => "r".repeat(length),
      () => "2026-12-20T15:00:00.000Z",
      async value => "hash:" + value,
      async (...args) => { auditCapture.args=args; },
      100000,
      auditCapture
    );
  const statements = [];
  const env = { DB: {
    prepare(sql) { return { bind(...values) { const item={sql,values}; statements.push(item); return item; } }; },
    async batch(items) { assert.equal(items.length,5); return [{meta:{changes:1}}]; }
  }};
  const result = await helper(env,{id:"admin-1"},{id:"director-1",unit_code:"U-01"});
  assert.equal(result.unitName,"ESCOLA TESTE");
  assert.ok(statements[0].sql.includes("role='deleted_director'"));
  assert.ok(statements[0].sql.includes("password_ciphertext=NULL"));
  assert.ok(statements[0].sql.includes("active=0"));
  assert.ok(statements.some(item => item.sql==="DELETE FROM web_sessions WHERE user_id=?"));
  assert.ok(statements.some(item => item.sql==="DELETE FROM user_unit_access WHERE user_id=?"));
  assert.ok(statements.every(item => !/DELETE FROM users|DELETE FROM terms|DELETE FROM term_transfers|DELETE FROM chat_messages|DELETE FROM chat_attachments/i.test(item.sql)));
  assert.equal(auditCapture.args[2],"DELETE_DIRECTOR_PROFILE");
  assert.equal(auditCapture.args[6].preservedHistoricalReferences,true);
});

test("listagem omite tombstones e operações de reset/reativação os protegem", () => {
  assert.ok(worker.includes("WHERE u.role<>'deleted_director'"));
  assert.ok(worker.includes('if (target.role === "deleted_director") return fail("Este perfil de Diretor já foi apagado e não pode ser redefinido.",403);'));
  assert.ok(worker.includes('if (target.role === "deleted_director") return fail("Este perfil de Diretor já foi apagado e não pode ser reativado.",403);'));
});
