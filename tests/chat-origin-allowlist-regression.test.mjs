import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workerSource = readFileSync(new URL("../cloudflare/chat-worker/worker.js", import.meta.url), "utf8");
const match = workerSource.match(/function allowedOrigin\(origin\) \{[\s\S]*?\n\}/);
assert.ok(match, "A política allowedOrigin deve existir no Worker do chat.");
const allowedOrigin = new Function(`${match[0]}; return allowedOrigin;`)();

test("chat aceita WebSocket e uploads apenas dos domínios oficiais", () => {
  assert.equal(allowedOrigin("https://www.supervisaodemonitoramento.com.br"), true);
  assert.equal(allowedOrigin("https://supervisaodemonitoramento.com.br"), true);
  assert.equal(allowedOrigin("https://paineltermocompromisso.vercel.app"), true);
  assert.equal(allowedOrigin("http://localhost:3000"), true);
});

test("chat rejeita origens parecidas, HTTP institucional e domínios não autorizados", () => {
  assert.equal(allowedOrigin("https://www.supervisaodemonitoramento.com.br.attacker.test"), false);
  assert.equal(allowedOrigin("http://www.supervisaodemonitoramento.com.br"), false);
  assert.equal(allowedOrigin("https://outro-dominio.example"), false);
  assert.equal(allowedOrigin(""), false);
});
