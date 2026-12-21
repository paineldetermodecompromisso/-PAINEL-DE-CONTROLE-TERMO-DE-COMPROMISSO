import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const units = readFileSync(new URL("../public/unidades/index.html", import.meta.url), "utf8");
const widget = readFileSync(new URL("../public/shared/chat-widget.js", import.meta.url), "utf8");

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

test("indicadores da tela principal usam cartões compactos e mantêm a grade responsiva", () => {
  assert.ok(root.includes(".header-totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-top: 6px; width: calc(100% - 184px); }"));
  assert.ok(root.includes("grid-template-columns: 24px minmax(0, 1fr) auto; align-items: center; gap: 6px; min-width: 0; min-height: 48px; padding: 6px 8px;"));
  assert.ok(root.includes(".header-total-icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;"));
  assert.ok(root.includes(".header-total-label { min-width: 0; font-size: 11px;"));
  assert.ok(root.includes("min-width: 24px; min-height: 24px; padding: 2px 6px;"));
  assert.ok(root.includes("min-height: 38px; padding: 5px 6px;"));
});

test("os quatro indicadores continuam ligados aos contadores dinâmicos existentes", () => {
  assert.ok(root.includes("getElementById('faltaContatoTotal').innerText=s.faltaContato||0"));
  assert.ok(root.includes("getElementById('ausenciaSinalTotal').innerText=s.ausenciaSinal||0"));
  assert.ok(root.includes("getElementById('faltaEquipamentoTotal').innerText=s.faltaEquipamento||0"));
  assert.ok(root.includes("getElementById('mariaPenhaTotal').innerText = totalMariaPenha"));
});

test("o mesmo ponto verde do botão do chat pulsa sem alterar posição nem fluxo do botão", () => {
  assert.ok(widget.includes('launch.innerHTML=\'<span class="tc-chat-live-dot"'));
  assert.ok(widget.includes(".tc-chat-live-dot{display:inline-block;width:9px;height:9px;flex:0 0 9px;border-radius:50%;background:#18a66f;box-shadow:0 0 0 4px rgba(24,166,111,.13);animation:tcChatGreenPulse 1.8s ease-in-out infinite}"));
  assert.ok(widget.includes("transform:scale(1.14)"));
  assert.ok(widget.includes("prefers-reduced-motion:reduce){.tc-chat-live-dot{animation:none!important}"));
  assert.ok(widget.includes("#tcChatLaunch.has-unread .tc-chat-live-dot{background:#d7192d"));
  assert.ok(widget.includes('launch.style.position="absolute";launch.style.right="18px";launch.style.bottom="12px";'));
  assert.ok(widget.includes('launch.addEventListener("click",open);'));
});

test("indicadores reservam espaço à direita para o botão existente do chat", () => {
  assert.match(root, /\.header-totals\s*\{[^}]*width:\s*calc\(100% - 184px\)/s);
  assert.match(root, /@media\s*\(max-width:\s*960px\)\s*\{[^}]*\.header-totals\s*\{[^}]*width:\s*calc\(100% - 140px\)/s);
  assert.match(root, /@media\s*\(max-width:\s*768px\)\s*\{[^}]*\.header-totals\s*\{[^}]*width:\s*100%/s);
  assert.match(root, /\.header-total-card\s*\{[^}]*min-height:\s*48px/s);
});

test("os rótulos mais longos quebram em duas linhas sem alterar seus contadores", () => {
  assert.ok(root.includes('class="header-total-label">Falta de<br>equipamento</span>'));
  assert.ok(root.includes('class="header-total-label">Maria da Penha /<br>Medida Protetiva</span>'));
  assert.ok(root.includes('id="faltaEquipamentoTotal"'));
  assert.ok(root.includes('id="mariaPenhaTotal"'));
});

test("aumenta somente um pouco a fonte dos quatro rótulos, sem ampliar os cartões", () => {
  assert.ok(root.includes(".header-total-label { min-width: 0; font-size: 11px; font-weight: 750; line-height: 1.2; white-space: normal; }"));
  assert.ok(root.includes(".header-total-label { font-size: 10px; }"));
  assert.ok(root.includes("min-height: 48px; padding: 6px 8px;"));
  assert.ok(root.includes("width: calc(100% - 184px);"));
  assert.ok(root.includes("width: calc(100% - 140px);"));
  assert.ok(root.includes('class="header-total-label">Falta de<br>equipamento</span>'));
  assert.ok(root.includes('class="header-total-label">Maria da Penha /<br>Medida Protetiva</span>'));
});
