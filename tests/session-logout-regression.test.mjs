import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const bridge = readFileSync(new URL("../public/shared/gs-bridge.js", import.meta.url), "utf8");
const unitPage = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const adminAuth = readFileSync(new URL("../public/shared/admin-auth.js", import.meta.url), "utf8");

test("a ponte reconhece o prefixo institucional sem alterar os endpoints existentes", () => {
  assert.ok(bridge.includes('const institutionalPrefix = "/termo-de-compromisso";'));
  assert.ok(bridge.includes('return basePath + normalized;'));
  assert.ok(bridge.includes('"/api/compat/logoutSession"'));
  assert.ok(bridge.includes('"/api/chat/logout"'));
  assert.ok(bridge.includes('"x-app-front": front'));
  assert.ok(bridge.includes('"x-chat-front": front'));
  assert.ok(bridge.includes('}, { front }, false);'));
  assert.ok(bridge.includes('"content-type": "application/json"'));
});

test("o logout da unidade aguarda o chat e a sessão principal antes de limpar a interface", () => {
  const start = unitPage.indexOf("async function fazerLogout()");
  const end = unitPage.indexOf("function formatarDataBrasil", start);
  const block = unitPage.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(block.indexOf('await window.APP_SESSION.logoutChat("units")') <
    block.indexOf('await window.APP_SESSION.logoutApplication("units")'));
  assert.ok(block.indexOf('await window.APP_SESSION.logoutApplication("units")') <
    block.indexOf("limparSessao();"));
  assert.ok(block.includes('window.APP_PATHS.route("/login/")'));
  assert.ok(block.includes("mostrarAlerta("));
  assert.ok(!block.includes("google.script.run.logoutSession"));
  assert.ok(!block.includes('fetch("/api/chat/logout"'));
});

test("somente a superconta recebe o atalho para a Central do Chat e ele não autentica automaticamente", () => {
  assert.ok(adminAuth.includes('user.role === "super_admin" && !window.APP_CHAT_ADMIN_ONLY'));
  assert.ok(adminAuth.includes('window.location.assign("https://www.supervisaodemonitoramento.com.br/termo-de-compromisso/chat/")'));
  const clickStart = adminAuth.indexOf('chatLink.addEventListener("click"');
  const clickEnd = adminAuth.indexOf("});", clickStart);
  const clickBlock = adminAuth.slice(clickStart, clickEnd);
  assert.ok(clickBlock.includes("window.location.assign("));
  assert.ok(!clickBlock.includes("APP_SESSION") && !clickBlock.includes("loginAdmin"));
});

test("o logout administrativo aguarda a invalidação da sessão correta e preserva o prefixo ao retornar", () => {
  const start = adminAuth.indexOf('logout.addEventListener("click", async () =>');
  const end = adminAuth.indexOf("\n  });", start) + 6;
  const block = adminAuth.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(block.includes('await window.APP_SESSION.logoutChat("chat_admin")'));
  assert.ok(block.includes('await window.APP_SESSION.logoutApplication(chatOnly ? "chat_admin" : "admin")'));
  assert.ok(block.indexOf("await window.APP_SESSION.logoutApplication") < block.indexOf("window.location.replace(destination)"));
  assert.ok(block.includes('window.APP_PATHS.route(route)'));
  assert.ok(!block.includes("google.script.run"));
  assert.ok(!block.includes("alert("));
});
