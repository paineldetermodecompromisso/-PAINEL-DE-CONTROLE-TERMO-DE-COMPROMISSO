import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const units = readFileSync(new URL("../public/unidades/index.html", import.meta.url), "utf8");

test("tela de restauração exibe o brasão institucional acima da mensagem", () => {
  assert.match(root, /html\.session-restoring::before\s*\{[^}]*https:\/\/logo-seap\.vercel\.app\/logo\.png/s);
  assert.match(root, /html\.session-restoring::after\s*\{[^}]*Restaurando sessão\.\.\./s);
});

function assertUnitIndicatorCards(html, screen) {
  const ids = ["faltaContatoTotal", "ausenciaSinalTotal", "faltaEquipamentoTotal", "mariaPenhaTotal"];
  const kinds = ["falta-contato", "ausencia-sinal", "falta-equipamento", "maria-penha"];

  for (const id of ids) {
    assert.equal((html.match(new RegExp('id="' + id + '"', "g")) || []).length, 1, screen + ": " + id + " deve permanecer único");
  }
  for (const kind of kinds) {
    assert.ok(html.includes('class="header-total-card ' + kind + '"'), screen + ": " + kind + " deve ter cartão próprio");
  }
  assert.match(html, /\.header-totals\s*\{[^}]*display:\s*grid[^}]*repeat\(4,/s);
  assert.match(html, /@media\s*\(max-width:\s*960px\)\s*\{\s*\.header-totals\s*\{[^}]*repeat\(2,/s);
}

test("indicadores aparecem em cartões responsivos na tela principal de login das unidades", () => {
  assertUnitIndicatorCards(root, "public/index.html");
});

test("indicadores preservam os cartões responsivos na rota alternativa de unidades", () => {
  assertUnitIndicatorCards(units, "public/unidades/index.html");
});
console.log("PASS: brasão na restauração e cartões de indicadores nas telas de unidades");
