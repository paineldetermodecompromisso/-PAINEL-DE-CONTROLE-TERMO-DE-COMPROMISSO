import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rootHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const unitsHtml = readFileSync(new URL('../public/unidades/index.html', import.meta.url), 'utf8');
const authScript = readFileSync(new URL('../public/shared/admin-auth.js', import.meta.url), 'utf8');

for (const [screen, html] of [['painel raiz', rootHtml], ['/unidades/', unitsHtml]]) {
  test(screen + ': cabeçalho lista supervisão, central e secretaria, com espaçamento', () => {
    const headerStart = html.indexOf('<div class="header-titles">');
    assert.notEqual(headerStart, -1);
    const header = html.slice(headerStart, headerStart + 900);
    const supervision = header.indexOf('SUPERVISÃO DE MONITORAMENTO ELETRÔNICO');
    const central = header.indexOf('CENTRAL DE MONITORAÇÃO ELETRÔNICA');
    const secretariat = header.indexOf('SECRETARIA DE ESTADO DE ADMINISTRAÇÃO PENITENCIÁRIA');
    assert.ok(supervision >= 0 && central > supervision && secretariat > central);
    assert.match(html, /\.header-titles\s*\{[^}]*gap:\s*7px/s);
  });

  test(screen + ': botão Sair tem estilo próprio e mantém a ação de logout', () => {
    assert.ok(html.includes('id="btnSair" onclick="fazerLogout()"'));
    assert.ok(html.includes('class="btn btn-logout" id="btnSair"'));
    assert.ok(html.includes('.btn.btn-logout {'));
    assert.ok(html.includes('.btn.btn-logout:hover'));
    assert.ok(html.includes('.btn.btn-logout:focus-visible'));
  });
}

test('telas administrativas usam o mesmo padrão visual de saída', () => {
  assert.ok(authScript.includes('.auth-nav-logout,.auth-page-logout{min-height:40px'));
  assert.ok(authScript.includes('.auth-nav-logout:hover,.auth-page-logout:hover'));
  assert.ok(authScript.includes('.auth-nav-logout:focus-visible,.auth-page-logout:focus-visible'));
});
