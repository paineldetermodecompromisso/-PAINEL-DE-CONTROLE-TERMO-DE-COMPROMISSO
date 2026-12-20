import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');
const adminUsersHtml = readFileSync(new URL('../public/admin/usuarios/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/shared/admin-ui-protection.css', import.meta.url), 'utf8');
const guard = readFileSync(new URL('../public/shared/admin-ui-protection.js', import.meta.url), 'utf8');

test('proteção compartilhada é carregada em todas as páginas administrativas servidas', () => {
  for (const [route, html] of [['/admin/', adminHtml], ['/admin/usuarios/', adminUsersHtml]]) {
    assert.ok(html.includes('href="/shared/admin-ui-protection.css"'), route + ' carrega o CSS comum');
    assert.ok(html.includes('src="/shared/admin-ui-protection.js"'), route + ' carrega o bloqueio de seleção/arraste');
  }
});

test('CSS impede seleção e arraste no painel, abas, cartões, rodapé e textos dos modais', () => {
  assert.match(css, /body, body \*/);
  assert.match(css, /-webkit-user-select: none !important/);
  assert.match(css, /user-select: none !important/);
  assert.match(css, /-webkit-user-drag: none !important/);
  assert.match(css, /body img[\s\S]*?pointer-events: none !important/);
  assert.match(css, /body input,[\s\S]*?user-select: text !important/);
  assert.match(css, /body textarea/);
  assert.match(css, /contenteditable="plaintext-only"/);
  for (const id of ['modalObservacao','modalMariaPenha','modalUnidades','modalArquivoConcluidos','modalLimparRegistro']) {
    assert.ok(adminHtml.includes('id="' + id + '"'), 'modal ' + id + ' continua presente e coberto pelo body');
  }
  for (const id of ['viewPasswordOverlay','excelPreviewOverlay','accountStatusOverlay','editUnitsOverlay','resetOverlay']) {
    assert.ok(adminUsersHtml.includes('id="' + id + '"'), 'modal ' + id + ' continua presente e coberto pelo body');
  }
});

test('guard bloqueia texto estático e arraste, mas mantém campos editáveis e formulários', () => {
  assert.doesNotThrow(() => new vm.Script(guard, { filename: 'admin-ui-protection.js' }));
  const handlers = {};
  const fakeDocument = { addEventListener: (name, fn) => { handlers[name] = fn; } };
  vm.runInNewContext(guard, { window: { document: fakeDocument } });

  function target(editable) {
    return { closest: () => editable ? {} : null };
  }
  function dispatch(name, editable) {
    let prevented = false;
    handlers[name]({ target: target(editable), preventDefault: () => { prevented = true; } });
    return prevented;
  }

  assert.equal(dispatch('selectstart', false), true, 'texto estático não pode ser selecionado');
  assert.equal(dispatch('dragstart', false), true, 'imagens e elementos não podem ser arrastados');
  assert.equal(dispatch('selectstart', true), false, 'inputs e textareas mantêm seleção');
  assert.equal(dispatch('dragstart', true), false, 'áreas editáveis não têm o arraste cancelado');
});

test('abas e funções administrativas existentes permanecem intactas', () => {
  assert.ok(adminHtml.includes("alternarAbaRegistros('GERAL')"));
  assert.ok(adminHtml.includes("alternarAbaRegistros('CONCLUIDOS')"));
  assert.ok(adminHtml.includes('function aplicarTodosFiltros()'));
  assert.ok(adminHtml.includes('function gerarDemonstrativo()'));
  assert.ok(adminUsersHtml.includes('id="createUserForm"'));
  assert.ok(adminUsersHtml.includes('id="excelWorkbookFile"'));
  assert.ok(adminUsersHtml.includes('id="resetPassword"'));
  assert.ok(!adminHtml.includes('admin-static-ui'));
  assert.ok(!adminHtml.includes('protectedSelector'));
});
