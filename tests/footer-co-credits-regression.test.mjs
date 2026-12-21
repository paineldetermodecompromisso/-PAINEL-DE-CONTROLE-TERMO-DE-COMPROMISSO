import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const units = readFileSync(new URL("../public/unidades/index.html", import.meta.url), "utf8");
const admin = readFileSync(new URL("../public/admin/index.html", import.meta.url), "utf8");

const loginCredit = "Desenvolvido e Elaborado por <span>Uriandson's Cruz</span> © &amp; <span>Reinaldo Junior</span> ©";
const footerCredit = "Desenvolvido e Elaborado por <span>Uriandson's Cruz</span> © &amp; <span>Reinaldo Junior</span> ©";
const adminCredit = "Desenvolvido e Elaborado por Uriandson's Cruz © &amp; Reinaldo Junior ©";

test("a tela de login e o rodapé principal exibem os dois créditos na página principal", () => {
  assert.ok(root.includes('class="credits-dev">' + loginCredit));
  assert.ok(root.includes('class="footer-dev">' + footerCredit));
  assert.ok(root.includes(".login-credits .credits-dev { font-size: 14px; font-weight: 600; margin-bottom: 5px; white-space: nowrap; }"));
  assert.ok(root.includes(".footer-dev { font-size: 14px; font-weight: 600; color: #12304f; white-space: nowrap; }"));
});

test("a tela de login e o rodapé principal exibem os dois créditos na área de unidades", () => {
  assert.ok(units.includes('class="credits-dev">' + loginCredit));
  assert.ok(units.includes('class="footer-dev">' + footerCredit));
  assert.ok(units.includes(".login-credits .credits-dev { font-size: 14px; font-weight: 600; margin-bottom: 5px; white-space: nowrap; }"));
  assert.ok(units.includes(".footer-dev { font-size: 14px; font-weight: 600; color: #12304f; white-space: nowrap; }"));
});

test("o rodapé da administração exibe os dois créditos", () => {
  assert.ok(admin.includes('<p class="footer-nome">' + adminCredit + '</p>'));
  assert.ok(admin.includes(".footer-content .footer-nome { font-weight: 700; font-size: 13px; color: var(--navy-1); white-space: nowrap; }"));
});
