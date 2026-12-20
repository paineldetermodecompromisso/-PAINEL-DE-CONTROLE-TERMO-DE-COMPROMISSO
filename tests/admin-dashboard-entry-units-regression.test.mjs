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

test('confirmação de acesso fica no rodapé da tela de login antes de abrir o dashboard', () => {
  assert.ok(authScript.includes('function authenticated(user, chatSessionReady, showLoginSuccessNotice)'));
  assert.ok(authScript.includes('authenticated(result.user, false, true)'));
  assert.ok(authScript.includes('Acesso confirmado com sucesso!'));
  assert.ok(authScript.includes('const footer = card.querySelector("#adminAuthFoot")'));
  assert.ok(authScript.includes('footer.parentNode.insertBefore(notice, footer)'));
  assert.ok(authScript.includes('showAdminLoginSuccessNotice().then(() => revealAdminDashboard())'));
  assert.ok(authScript.includes('aria-live", "polite"'));
  assert.ok(authScript.includes('notice.classList.add("saindo")'));
  assert.ok(authScript.includes('notice.remove()'));
  assert.ok(authScript.includes('}, 450);'));
  assert.ok(authScript.includes('}, 2000);'));
  assert.ok(authScript.includes('#adminAuthSuccessNotice.saindo'));
  assert.equal(authScript.includes('position: fixed; left: 50%; bottom: 24px'), false);
});

test('abertura do dashboard é gradual e respeita movimento reduzido', () => {
  assert.ok(authScript.includes('html.admin-auth-revealing .page'));
  assert.ok(authScript.includes('transition: opacity 1.65s cubic-bezier'));
  assert.ok(authScript.includes('transform 1.8s cubic-bezier'));
  assert.ok(authScript.includes('#adminAuthOverlay { opacity: 1; transform: translateY(0); transition: opacity 1.25s'));
  assert.ok(authScript.includes('admin-auth-closing'));
  assert.ok(authScript.includes('prefers-reduced-motion: reduce'));
  assert.ok(authScript.includes('function revealAdminDashboard()'));
});

test('erro de acesso no admin entra com destaque e desaparece suavemente após dois segundos', () => {
  assert.ok(authScript.includes('function clearAdminAuthError()'));
  assert.ok(authScript.includes('function setError(message)'));
  assert.ok(authScript.includes('el.classList.add("saindo")'));
  assert.ok(authScript.includes('adminAuthErrorTimer = window.setTimeout'));
  assert.ok(authScript.includes('adminAuthErrorExitTimer = window.setTimeout'));
  assert.ok(authScript.includes('#adminAuthError.visivel'));
  assert.ok(authScript.includes('#adminAuthError.saindo'));
  assert.ok(authScript.includes('clearAdminAuthError();'));
});

test('bridge anterior da tela principal foi restaurado e não injeta o aviso admin nela', () => {
  assert.doesNotMatch(bridgeScript, /app:login-success|loginSuccessNotice/);
});

test('botões CME/SME são ocultados somente quando o perfil autenticado é diretor', () => {
  const match = adminHtml.match(/const iniciarPainel = function\(user\) \{[\s\S]*?\n      \};/);
  assert.ok(match, 'inicialização do dashboard deve existir');
  const directorBlock = match[0].match(/if \(adminRoleAtual === 'director'\) \{[\s\S]*?\n        \}/);
  assert.ok(directorBlock, 'a regra deve ser restrita ao perfil diretor');
  assert.match(directorBlock[0], /btnGrupoCME[\s\S]*?style\.display = 'none'/);
  assert.match(directorBlock[0], /btnGrupoSME[\s\S]*?style\.display = 'none'/);
  assert.doesNotMatch(match[0], /else\s*\{[\s\S]*?btnGrupo(?:CME|SME)/);
});

function simularInicializacaoDashboard(role) {
  const makeNode = () => ({
    style: { display: '' },
    children: [],
    parentNode: null,
    classes: new Set(),
    classList: { add(value) { this.owner.classes.add(value); }, owner: null },
    appendChild(child) {
      if (child.parentNode) {
        child.parentNode.children = child.parentNode.children.filter(item => item !== child);
      }
      child.parentNode = this;
      this.children.push(child);
    },
  });
  const header = makeNode();
  const groupRow = makeNode();
  const summary = makeNode();
  const btnCme = makeNode();
  const btnSme = makeNode();
  const btnClear = makeNode();
  const btnArchive = makeNode();
  [header, groupRow, summary, btnCme, btnSme, btnClear, btnArchive].forEach(node => {
    node.classList.owner = node;
  });
  groupRow.appendChild(summary);
  const elements = {
    resumoTiposTermoHeader: summary,
    btnGrupoCME: btnCme,
    btnGrupoSME: btnSme,
    btnLimparRegistro: btnClear,
    btnAbrirArquivoConcluidos: btnArchive,
  };
  const document = {
    getElementById(id) { return elements[id] || null; },
    querySelector(selector) {
      return selector === '.table-header' ? header :
        selector === '.grupo-botoes-linha' ? groupRow : null;
    },
  };
  const start = adminHtml.indexOf('const iniciarPainel = function(user) {');
  const end = adminHtml.indexOf('\n      };', start) + '\n      };'.length;
  assert.ok(start >= 0 && end > start, 'inicialização do dashboard deve existir');
  const initializerSource = adminHtml.slice(start, end);
  const createInitializer = new Function(
    'document', 'carregarDados', 'iniciarTimerAtualizacao', 'atualizarTimerDisplay',
    'let adminRoleAtual = null; ' + initializerSource + '; return iniciarPainel;'
  );
  createInitializer(document, () => {}, () => {}, () => {})({ role });
  return { header, groupRow, summary, btnCme, btnSme, btnClear, btnArchive };
}

test('resumo colorido fica ao lado do título para todos os perfis e preserva os botões por perfil', () => {
  for (const role of ['admin', 'super_admin', 'director']) {
    const ui = simularInicializacaoDashboard(role);
    assert.equal(ui.summary.parentNode, ui.header, 'resumo deve ser movido para o cabeçalho: ' + role);
    assert.ok(ui.header.classes.has('table-header-com-resumo'), 'estilo compartilhado deve ser aplicado: ' + role);
  }

  const admin = simularInicializacaoDashboard('admin');
  assert.equal(admin.btnCme.style.display, '');
  assert.equal(admin.btnSme.style.display, '');
  assert.equal(admin.groupRow.style.display, '');
  assert.equal(admin.btnClear.style.display, 'none');
  assert.equal(admin.btnArchive.style.display, 'none');

  const superAdmin = simularInicializacaoDashboard('super_admin');
  assert.equal(superAdmin.btnCme.style.display, '');
  assert.equal(superAdmin.btnSme.style.display, '');
  assert.equal(superAdmin.groupRow.style.display, '');
  assert.equal(superAdmin.btnClear.style.display, 'inline-flex');
  assert.equal(superAdmin.btnArchive.style.display, 'inline-flex');

  const director = simularInicializacaoDashboard('director');
  assert.equal(director.btnCme.style.display, 'none');
  assert.equal(director.btnSme.style.display, 'none');
  assert.equal(director.groupRow.style.display, 'none');
  assert.equal(director.btnClear.style.display, 'none');
  assert.equal(director.btnArchive.style.display, 'none');

  assert.match(adminHtml, /resumo-chip-manutencao/);
  assert.match(adminHtml, /resumo-chip-reu-solto/);
  assert.match(adminHtml, /resumo-chip-requer-atencao/);
  assert.match(adminHtml, /\.table-header-com-resumo \.total-filtrado-card/);
});
