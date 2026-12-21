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
});

test("a tela de login e o rodapé principal exibem os dois créditos na área de unidades", () => {
  assert.ok(units.includes('class="credits-dev">' + loginCredit));
  assert.ok(units.includes('class="footer-dev">' + footerCredit));
});

test("o rodapé da administração exibe os dois créditos", () => {
  assert.ok(admin.includes('<p class="footer-nome">' + adminCredit + '</p>'));
});
