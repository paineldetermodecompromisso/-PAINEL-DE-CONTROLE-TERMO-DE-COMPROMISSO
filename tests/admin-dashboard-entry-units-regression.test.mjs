import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');
const authScript = readFileSync(new URL('../public/shared/admin-auth.js', import.meta.url), 'utf8');
const bridgeScript = readFileSync(new URL('../public/shared/gs-bridge.js', import.meta.url), 'utf8');

function getUnitSorter() {
  const match = adminHtml.match(/function ordenarUnidadesFiltro\(unidades\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(match, 'função de prioridade da lista de unidades deve existir');
  return vm.runInNewContext('(' + match[0] + ')');
}

test('filtro de unidade prioriza SME, CME/Imperatriz e UPR/UFR de Pinheiro', () => {
  const sortUnits = getUnitSorter();
  const original = [
    'UPR DE BACABAL',
    'UPR DE PINHEIRO',
    'CME - IMPERATRIZ',
    'SME',
    'UPR DE AÇAILÂNDIA',
  ];
  const result = Array.from(sortUnits(original));

  assert.deepEqual(result, [
    'SME',
    'CME - IMPERATRIZ',
    'UPR DE PINHEIRO',
    'UPR DE BACABAL',
    'UPR DE AÇAILÂNDIA',
  ]);
  assert.deepEqual(original, [
    'UPR DE BACABAL',
    'UPR DE PINHEIRO',
    'CME - IMPERATRIZ',
    'SME',
    'UPR DE AÇAILÂNDIA',
  ], 'a lista original recebida da API não pode ser modificada');
});

test('prioridade reconhece grafias em minúsculas e a variante UFR de Pinheiro', () => {
  const sortUnits = getUnitSorter();
  assert.deepEqual(Array.from(sortUnits(['ufr de pinheiro', 'cme - imperatriz', 'sme'])), [
    'sme',
    'cme - imperatriz',
    'ufr de pinheiro',
  ]);
});

test('prioridade reconhece CME/Imperatriz com barra e UFR de Pinheiro', () => {
  const sortUnits = getUnitSorter();
  assert.deepEqual(Array.from(sortUnits(['UFR DE PINHEIRO', 'UPR DE OUTRA UNIDADE', 'CME/IMPERATRIZ', 'SME'])), [
    'SME',
    'CME/IMPERATRIZ',
    'UFR DE PINHEIRO',
    'UPR DE OUTRA UNIDADE',
  ]);
});

test('preencherFiltros usa a lista priorizada sem alterar os outros seletores', () => {
  assert.match(adminHtml, /ordenarUnidadesFiltro\(filtros && filtros\.unidades\)\.forEach/);
  assert.match(adminHtml, /filtros\.situacoes\.forEach/);
  assert.match(adminHtml, /tiposTermo\.sort\(\)\.forEach/);
  assert.match(adminHtml, /tiposMon\.sort\(\)\.forEach/);
});

test('aviso verde é acionado somente no caminho de login concluído do painel admin', () => {
  assert.match(authScript, /function authenticated\(user, chatSessionReady, showLoginSuccessNotice\)/);
  assert.match(authScript, /authenticated\(result\.user, false, true\)/);
  assert.match(authScript, /Acesso confirmado com sucesso!/);
  assert.match(authScript, /setTimeout\(\(\) => notice\.classList\.remove\("visivel"\), 4200\)/);
  assert.match(authScript, /aria-live", "polite"/);
});

test('entrada do dashboard tem transição reduzida para preferências de movimento reduzido', () => {
  assert.match(authScript, /html\.admin-auth-revealing \.page/);
  assert.match(authScript, /prefers-reduced-motion: reduce/);
  assert.match(authScript, /function revealAdminDashboard\(showSuccessNotice\)/);
});

test('bridge anterior da tela principal foi restaurado e não injeta o aviso admin nela', () => {
  assert.doesNotMatch(bridgeScript, /app:login-success|loginSuccessNotice/);
});
