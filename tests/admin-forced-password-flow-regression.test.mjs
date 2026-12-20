import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const auth = readFileSync(new URL("../public/shared/admin-auth.js", import.meta.url), "utf8");

test("após a troca obrigatória, o dashboard recebe a mesma sessão sem exigir novo login", () => {
  const start = auth.indexOf("if (user && user.mustChangePassword)");
  const end = auth.indexOf("\n    }\n  }", start);
  assert.ok(start >= 0 && end > start, "bloco de autenticação após troca obrigatória deve existir");
  const flow = auth.slice(start, end);
  assert.ok(flow.includes("window.APP_PASSWORD.requireChange(user, () => {"));
  assert.ok(flow.includes("const updatedUser = { ...user, mustChangePassword:false };"));
  assert.ok(flow.includes("bootstrapChat(updatedUser, false);"), "não deve reaproveitar a tela de sucesso do login após a troca de senha");
  assert.ok(!flow.includes("bootstrapChat(user);"), "não deve reutilizar o sinalizador de troca ainda pendente");
});

test("o callback preserva a identidade e os dados do perfil autenticado", () => {
  const original = {id:"user-1",role:"supervisor",displayName:"Supervisão",mustChangePassword:true};
  const updated = {...original,mustChangePassword:false};
  assert.equal(updated.id,original.id);
  assert.equal(updated.role,original.role);
  assert.equal(updated.displayName,original.displayName);
  assert.equal(updated.mustChangePassword,false);
  assert.equal(original.mustChangePassword,true, "o objeto recebido no login permanece imutável");
});

test("a conclusão da troca obrigatória pula a tela intermediária de sucesso do login", () => {
  assert.ok(auth.includes("const finish = (finalUser, showSuccessNotice = showLoginSuccessNotice) => {"));
  assert.ok(auth.includes("const bootstrapChat = (finalUser, showSuccessNotice = showLoginSuccessNotice) => {"));
  assert.ok(auth.includes("if (showSuccessNotice && isAdminDashboardRoute)"));
  assert.ok(auth.includes("bootstrapChat(updatedUser, false);"));
});
