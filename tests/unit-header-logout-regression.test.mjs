import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rootHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const unitsHtml = rootHtml;
const authScript = readFileSync(new URL('../public/shared/admin-auth.js', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');
const adminUsersHtml = readFileSync(new URL('../public/admin/usuarios/index.html', import.meta.url), 'utf8');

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

for (const [screen, html] of [['painel raiz', rootHtml], ['/unidades/', unitsHtml]]) {
  test(screen + ': identificação da unidade e contador de inatividade seguem o novo padrão visual', () => {
    assert.match(html, /\.unidade-info\s*\{[^}]*border-left:\s*3px solid[^}]*text-transform:\s*uppercase/s);
    assert.match(html, /\.unidade-info::before\s*\{[^}]*content:\s*"▥"/s);
    assert.match(html, /\.inactivity-timer\s*\{[^}]*border:\s*1px solid[^}]*background:\s*linear-gradient/s);
    assert.match(html, /\.inactivity-icon\s*\{[^}]*background:/s);
    assert.match(html, /\.inactivity-label\s*\{[^}]*text-transform:\s*uppercase/s);
    assert.match(html, /\.inactivity-value\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
    assert.ok(html.includes('id="unidadeLogadaDisplay"'));
    assert.ok(html.includes('class="inactivity-timer" id="inactivityTimer" aria-label="Tempo restante para encerramento automático por inatividade"'));
    assert.ok(html.includes('<span class="inactivity-label">Inatividade</span>'));
    assert.ok(html.includes('<span id="inactivitySeconds" class="inactivity-value">05:00</span>'));
    assert.match(html, /function resetInactivityTimer\(\)\{inactivitySeconds=300;/);
    assert.match(html, /function atualizarDisplayInatividade\(\)[\s\S]*getElementById\('inactivitySeconds'\)/);
    assert.match(html, /function iniciarContagemInatividade\(\)[\s\S]*fazerLogoutPorInatividade\(\)/);
    assert.ok(html.includes("document.getElementById('unidadeLogadaDisplay').innerHTML=unidadeLogada;"));
  });
}


test('logout do Controle Geral retorna ao login administrativo e preserva o destino da Central do Chat', () => {
  assert.ok(adminHtml.includes('<script src="/shared/admin-auth.js"></script>'));
  assert.ok(adminUsersHtml.includes('<script src="/shared/admin-auth.js"></script>'));
  assert.ok(authScript.includes('window.location.replace(window.APP_CHAT_ADMIN_ONLY ? "/chat/" : "/admin/")'));
  assert.ok(authScript.includes('.logoutSession();'));
  assert.ok(authScript.includes('fetch("/api/chat/logout"'));
});
