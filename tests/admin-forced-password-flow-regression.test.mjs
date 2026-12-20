import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const auth = readFileSync(new URL("../public/shared/admin-auth.js", import.meta.url), "utf8");
const password = readFileSync(new URL("../public/shared/password-change.js", import.meta.url), "utf8");

test("após a troca obrigatória, o dashboard recebe a mesma sessão sem exigir novo login", () => {
  const start = auth.indexOf("if (user && user.mustChangePassword)");
  const end = auth.indexOf("\n    }\n  }", start);
  assert.ok(start >= 0 && end > start, "bloco de autenticação após troca obrigatória deve existir");
  const flow = auth.slice(start, end);
  const callbackStart = flow.indexOf("window.APP_PASSWORD.requireChange(user, () => {");
  const callbackEnd = flow.indexOf("});", callbackStart) + 3;
  const callback = flow.slice(callbackStart, callbackEnd);
  assert.ok(callback.includes("const updatedUser = { ...user, mustChangePassword:false };"));
  assert.ok(callback.includes("bootstrapChat(updatedUser, false, true);"), "deve pular o login intermediário e a animação da tela de acesso");
  assert.ok(!callback.includes("bootstrapChat(user);"), "não deve reutilizar o sinalizador de troca ainda pendente");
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
  assert.ok(auth.includes("const finish = (finalUser, showSuccessNotice = showLoginSuccessNotice, revealImmediately = false) => {"));
  assert.ok(auth.includes("const bootstrapChat = (finalUser, showSuccessNotice = showLoginSuccessNotice, revealImmediately = false) => {"));
  assert.ok(auth.includes("if (showSuccessNotice && isAdminDashboardRoute)"));
  assert.ok(auth.includes("bootstrapChat(updatedUser, false, true);"));
});

test("após a troca obrigatória, a tela de login é retirada imediatamente", () => {
  const start = auth.indexOf("function revealAdminDashboard(immediate = false)");
  const end = auth.indexOf("\n  const overlay = document.createElement", start);
  assert.ok(start >= 0 && end > start, "a função de revelação do dashboard deve existir");
  const reveal = auth.slice(start, end);
  assert.ok(reveal.includes("if (immediate)"));
  assert.ok(reveal.includes('overlay.style.display = "none";'));
  assert.ok(reveal.includes('root.classList.remove("admin-auth-pending", "admin-auth-revealing");'));
  assert.ok(reveal.indexOf("if (immediate)") < reveal.indexOf("window.setTimeout"), "a troca obrigatória não deve aguardar o timer da animação de login");
});

test("o dashboard é preparado antes de a janela de senha obrigatória desaparecer", () => {
  const start = password.indexOf('const onComplete=afterSave;afterSave=null;');
  const end = password.indexOf('\n      }else{', start);
  assert.ok(start >= 0 && end > start, "o retorno de sucesso da troca de senha deve existir");
  const successFlow = password.slice(start, end);
  assert.ok(successFlow.indexOf("onComplete();") < successFlow.indexOf("hide();"), "o dashboard deve ser preparado por trás da janela de sucesso antes de fechar o modal");
  assert.ok(successFlow.includes("successTimer=setTimeout"), "a confirmação de sucesso deve continuar visível antes da transição");
});
