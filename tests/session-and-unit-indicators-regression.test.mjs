import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const units = readFileSync(new URL("../public/unidades/index.html", import.meta.url), "utf8");

test("tela de restauração exibe o brasão institucional acima da mensagem", () => {
  assert.match(root, /html\.session-restoring::before\s*\{[^}]*https:\/\/logo-seap\.vercel\.app\/logo\.png/s);
  assert.match(root, /html\.session-restoring::after\s*\{[^}]*Restaurando sessão\.\.\./s);
});

test("os quatro indicadores mantêm seus IDs e recebem apresentação em cartões responsivos", () => {
  for (const id of ["faltaContatoTotal", "ausenciaSinalTotal", "faltaEquipamentoTotal", "mariaPenhaTotal"]) {
    assert.equal((units.match(new RegExp('id="' + id + '"', "g")) || []).length, 1, id + " deve permanecer único");
  }
  for (const kind of ["falta-contato", "ausencia-sinal", "falta-equipamento", "maria-penha"]) {
    assert.ok(units.includes('class="header-total-card ' + kind + '"'), kind + " deve ter cartão próprio");
  }
  assert.match(units, /\.header-totals\s*\{[^}]*display:\s*grid[^}]*repeat\(4,/s);
  assert.match(units, /@media\s*\(max-width:\s*960px\)\s*\{\s*\.header-totals\s*\{[^}]*repeat\(2,/s);
});
console.log("PASS: brasão no preloader e indicadores institucionais responsivos");
