import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const pages = [
  ['public/index.html', readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')],
  ['/unidades/ (rewrite para public/index.html)', readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')]
];

function getCpfValidator(html) {
  const start = html.indexOf('function validarCPF(valor){');
  const end = html.indexOf('\n\nfunction atualizarFeedbackCPF(', start);
  assert.ok(start >= 0 && end > start, 'validador de CPF deve estar presente');
  const context = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.validarCPF = validarCPF;', context);
  return context.validarCPF;
}

test('CPF é validado pelos dígitos verificadores nas duas rotas', () => {
  for (const [file, html] of pages) {
    const validarCPF = getCpfValidator(html);
    assert.equal(validarCPF('529.982.247-25'), true, file + ': CPF válido formatado');
    assert.equal(validarCPF('52998224725'), true, file + ': CPF válido sem máscara');
    assert.equal(validarCPF('529.982.247-24'), false, file + ': dígito incorreto');
    assert.equal(validarCPF('111.111.111-11'), false, file + ': sequência repetida');
    assert.equal(validarCPF('00000000000'), false, file + ': zeros repetidos');
    assert.equal(validarCPF('1234567890'), false, file + ': quantidade incompleta');
  }
});

test('CPF tem feedback imediato e nome do pai é opcional no documento', () => {
  for (const [file, html] of pages) {
    const modalStart = html.indexOf('<div id="modalGerarTermo"');
    const modalEnd = html.indexOf('<!-- MODAL ARQUIVO SALVO -->', modalStart);
    assert.ok(modalStart >= 0 && modalEnd > modalStart, file + ': modal de geração encontrado');
    const modal = html.slice(modalStart, modalEnd);
    assert.match(modal, /id="termoCpfFeedback"[^>]*aria-live="polite"/);
    assert.match(modal, /class="termo-required-legend"[^>]*>\s*<span[^>]*>\*<\/span> Itens obrigatórios de preenchimento/);
    assert.doesNotMatch(modal, /<label class="required">[^<]*\*<\/label>/);
    assert.match(modal, /<label>NOME DO PAI<\/label>/);
    assert.doesNotMatch(modal, /<label class="required">NOME DO PAI/);
    assert.match(html, /atualizarFeedbackCPF\(document\.getElementById\('termo_cpf'\), true\)/);
    assert.doesNotMatch(html, /if\(!nomePai\)\s*\{\s*mostrarErroTermo/);
    assert.match(html, /const filiacaoFinal = nomePai \? .+ : nomeMae;/);
    assert.match(html, /CPF inválido\. Adicione um CPF válido\./);
    assert.match(html, /CPF válido\./);
  }
});

test('scripts inline das duas rotas continuam sintaticamente válidos', () => {
  for (const [file, html] of pages) {
    const scripts = html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi);
    let index = 0;
    for (const match of scripts) {
      const source = match[1].trim();
      if (!source) continue;
      index++;
      assert.doesNotThrow(
        () => new vm.Script(source, { filename: file + ' inline script ' + index }),
        file + ' contém script inline válido #' + index
      );
    }
    assert.ok(index > 0, file + ': ao menos um script inline deve existir');
  }
});


function getObservationsCounter(html) {
  const start = html.indexOf('function atualizarContadorObservacoesTermo(input){');
  const end = html.indexOf('\nfunction formatarTelefone(', start);
  assert.ok(start >= 0 && end > start, 'contador de observações deve estar presente');
  const counter = {
    textContent: '',
    classes: new Set(),
    classList: {
      remove(...names) { for (const name of names) counter.classes.delete(name); },
      add(...names) { for (const name of names) counter.classes.add(name); }
    }
  };
  const document = { getElementById(id) { return id === 'termoObservacoesContador' ? counter : null; } };
  const update = new Function('document', html.slice(start, end) + '\nreturn atualizarContadorObservacoesTermo;')(document);
  return { update, counter };
}

test('observações adicionais da criação do termo respeitam 100 caracteres e alertas em 75 e 90', () => {
  for (const [file, html] of pages) {
    const modalStart = html.indexOf('<div id="modalGerarTermo"');
    const modalEnd = html.indexOf('<!-- MODAL ARQUIVO SALVO -->', modalStart);
    assert.ok(modalStart >= 0 && modalEnd > modalStart, file + ': modal de criação do termo encontrado');
    const modal = html.slice(modalStart, modalEnd);
    assert.match(modal, /id="termoObservacoes"[^>]*maxlength="100"/);
    assert.match(modal, /id="termoObservacoesContador"[^>]*class="termo-obs-contador">0 de 100 caracteres/);
    assert.match(modal, /atualizarContadorObservacoesTermo\(this\)/);
    const { update, counter } = getObservationsCounter(html);
    const input = { value: 'x'.repeat(74) };
    update(input);
    assert.equal(counter.textContent, '74 de 100 caracteres', file + ': contagem normal');
    assert.equal(counter.classes.has('aviso'), false);
    assert.equal(counter.classes.has('limite'), false);
    input.value = 'x'.repeat(75);
    update(input);
    assert.equal(counter.classes.has('aviso'), true, file + ': aviso laranja a partir de 75');
    input.value = 'x'.repeat(89);
    update(input);
    assert.equal(counter.classes.has('aviso'), true);
    assert.equal(counter.classes.has('limite'), false);
    input.value = 'x'.repeat(90);
    update(input);
    assert.equal(counter.classes.has('aviso'), false);
    assert.equal(counter.classes.has('limite'), true, file + ': alerta vermelho a partir de 90');
    input.value = 'x'.repeat(101);
    update(input);
    assert.equal(input.value.length, 100, file + ': limite efetivo também protege valor programático');
    assert.equal(counter.textContent, '100 de 100 caracteres');
    assert.equal(counter.classes.has('limite'), true);
  }
});


function getPdfFunctionSource(html, name) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf('\nfunction ', start + 1);
  assert.ok(start >= 0 && end > start, name + ' deve estar presente');
  return html.slice(start, end);
}

function createPdfModalHarness(html, initialRecords, serverRecords) {
  const elements = {
    modalFiltrosPDF: { style: { display: 'none' } },
    pdfBusca: { value: '' },
    pdfListaRegistros: { innerHTML: '', style: { display: 'none' } },
    pdfRegistroSelecionadoDisplay: { innerHTML: '', style: { display: 'none' } },
    pdfResultados: { innerHTML: 'Total de registros: 0' },
    pdfUnidadeDisplay: { innerHTML: '' }
  };
  const values = {
    pdf_situacao: ['', 'FALTA DE CONTATO', 'FALTA DE EQUIPAMENTO', 'AUSÊNCIA DE SINAL'],
    pdf_status: ['', 'CONCLUÍDO', 'REQUER ATENÇÃO', 'AGUARDANDO', 'SEM STATUS'],
    pdf_tipoTermo: ['', 'MANUTENÇÃO', 'RÉU SOLTO'],
    pdf_tipoMonitorado: ['', 'MARIA DA PENHA/MEDIDA PROTETIVA', 'MEDIDA CAUTELAR DIVERSA DA PRISÃO']
  };
  const groups = Object.fromEntries(Object.entries(values).map(([name, options]) => [
    name, options.map(value => ({ value, checked: false }))
  ]));
  const getName = selector => {
    const match = selector.match(/name="([^"]+)"/);
    return match ? match[1] : '';
  };
  const document = {
    getElementById(id) { return elements[id] || null; },
    querySelectorAll(selector) { return groups[getName(selector)] || []; },
    querySelector(selector) {
      const group = groups[getName(selector)] || [];
      return group.find(item => item.checked) || null;
    }
  };
  const makeRunner = () => {
    let successHandler = null;
    return {
      withSuccessHandler(fn) { successHandler = fn; return this; },
      withFailureHandler() { return this; },
      buscarTodosRegistros() {
        successHandler({ success: true, data: serverRecords, stats: {} });
        return this;
      },
      obterEstatisticas() {
        successHandler({ success: true, stats: {} });
        return this;
      }
    };
  };
  const google = { script: { get run() { return makeRunner(); } } };
  const context = {
    document, google, unidadeLogada: 'SME', todosRegistros: initialRecords,
    pdfRegistroSelecionado: null, pdfRegistroSelecionadoNome: null,
    aplicarOcultosVisual: data => data,
    atualizarStats() {}, atualizarRadarPendencias() {},
    atualizarDropdownsDinamicos() {}, atualizarTotalMariaPenha() {},
    mostrarAlerta() {}, setTimeout() { return 1; }
  };
  const source = ['limparBuscaPDF', 'filtrarPDF', 'abrirModalFiltrosPDF', 'carregarDados']
    .map(name => getPdfFunctionSource(html, name)).join('\n');
  vm.runInNewContext(source + '\nthis.__pdfApi = { open: abrirModalFiltrosPDF, clear: limparBuscaPDF, filter: filtrarPDF, load: carregarDados };', context);
  return { api: context.__pdfApi, elements, groups, context };
}

test('demonstrativo mostra todos os registros ao abrir e quando a carga termina, nas duas rotas', () => {
  const registrosSME = Array.from({ length: 31 }, (_, index) => ({
    colA_id: String(100000 + index),
    colB: 'MONITORADO ' + index,
    colC_situacao: 'FALTA DE CONTATO',
    colG_status: index < 10 ? 'CONCLUÍDO' : 'AGUARDANDO',
    colM_tipoTermo: 'MANUTENÇÃO',
    colN_tipoMonitorado: 'MARIA DA PENHA/MEDIDA PROTETIVA',
    colI_local: 'SME'
  }));
  const registrosServidor = [...registrosSME, {
    colA_id: '999999', colB: 'OUTRA UNIDADE', colG_status: 'CONCLUÍDO', colI_local: 'OUTRA UNIDADE'
  }];

  for (const [file, html] of pages) {
    const pronto = createPdfModalHarness(html, registrosServidor, registrosServidor);
    pronto.api.open();
    assert.equal(pronto.elements.pdfResultados.innerHTML, 'Total de registros: 31', file + ': total inicial da SME');
    for (const group of Object.values(pronto.groups)) {
      assert.equal(group.find(item => item.value === '').checked, true, file + ': opção TODOS marcada');
    }

    pronto.groups.pdf_status.forEach(item => { item.checked = item.value === 'CONCLUÍDO'; });
    pronto.api.filter();
    assert.equal(pronto.elements.pdfResultados.innerHTML, 'Total de registros: 10', file + ': filtro reduz a contagem');
    pronto.api.open();
    assert.equal(pronto.elements.pdfResultados.innerHTML, 'Total de registros: 31', file + ': reabrir restaura TODOS');

    pronto.elements.pdfBusca.value = '100000';
    pronto.api.filter();
    assert.equal(pronto.elements.pdfResultados.innerHTML, 'Total de registros: 1', file + ': busca individual');
    pronto.api.clear();
    assert.equal(pronto.elements.pdfResultados.innerHTML, 'Total de registros: 31', file + ': limpar busca restaura o total');

    const duranteCarga = createPdfModalHarness(html, [], registrosServidor);
    duranteCarga.api.open();
    assert.equal(duranteCarga.elements.pdfResultados.innerHTML, 'Total de registros: 0', file + ': antes da resposta ainda não há dados');
    duranteCarga.api.load();
    assert.equal(duranteCarga.elements.pdfResultados.innerHTML, 'Total de registros: 31', file + ': atualiza quando os dados chegam com o modal aberto');
  }
});


test('Novo Registro mostra um único asterisco vermelho e a legenda no rodapé nas duas rotas', () => {
  for (const [file, html] of pages) {
    const start = html.indexOf('<div class="form-panel" id="formPanel">');
    const end = html.indexOf('\n    <div class="footer">', start);
    assert.ok(start >= 0 && end > start, file + ': formulário Novo Registro encontrado');
    const form = html.slice(start, end);
    const requiredLabels = [...form.matchAll(new RegExp('<label class="(?:required|required-observacao|required-tipo|required-monitorado)">([^<]*)</label>', 'g'))];
    assert.equal(requiredLabels.length, 9, file + ': apenas os nove campos obrigatórios continuam marcados');
    for (const label of requiredLabels) {
      assert.equal(label[1].includes('*'), false, file + ': sem asterisco duplicado no texto do rótulo');
    }
    assert.equal((form.split('class="termo-required-legend"').length - 1), 1, file + ': uma única legenda');
    assert.ok(form.includes('<div class="termo-required-legend"><span aria-hidden="true">*</span> Itens obrigatórios de preenchimento</div>'));
    assert.ok(form.indexOf('id="btnSalvar"') < form.indexOf('class="termo-required-legend"'), file + ': legenda abaixo das ações do formulário');
    assert.ok(html.includes('.form-group label.required::after { content: " *"; color: #dc3545; }'), file + ': asterisco vermelho preservado');
    assert.ok(html.includes('.form-panel .termo-required-legend { margin: 10px 0 0; }'), file + ': espaçamento da legenda preservado');
  }
});


function getCadastroObservationsCounter(html) {
  const start = html.indexOf('function atualizarContadorObservacoesCadastro(input, contadorId){');
  const end = html.indexOf('\nfunction formatarTelefone(', start);
  assert.ok(start >= 0 && end > start, 'contador informativo de Observações encontrado');
  const counter = {
    textContent: '',
    classes: new Set(),
    classList: {
      remove(...names) { for (const name of names) counter.classes.delete(name); },
      add(...names) { for (const name of names) counter.classes.add(name); }
    }
  };
  const document = { getElementById() { return counter; } };
  const update = new Function('document', html.slice(start, end) + '\nreturn atualizarContadorObservacoesCadastro;')(document);
  return { update, counter };
}

test('Observações é opcional e mantém contador informativo de 40 caracteres, sem redimensionamento', () => {
  for (const [file, html] of pages) {
    const formStart = html.indexOf('<div class="form-panel" id="formPanel">');
    const formEnd = html.indexOf('\n    <div class="footer">', formStart);
    assert.ok(formStart >= 0 && formEnd > formStart, file + ': formulário encontrado');
    const form = html.slice(formStart, formEnd);
    const createStart = form.indexOf('<div class="form-group" id="fg-observacoes">');
    const createEnd = form.indexOf('</div>', createStart);
    const create = form.slice(createStart, createEnd);
    assert.ok(create.includes('<label>Observações</label>'));
    assert.match(create, /id="observacoes"[^>]*maxlength="40"/);
    assert.doesNotMatch(create, /\brequired\b|obrigat/);
    assert.ok(create.includes('id="observacoesContador"'));
    assert.doesNotMatch(create, /alerta-observacoes|modalLimiteCaracteres/);
    assert.ok(html.includes('.form-group textarea#observacoes { min-height: 80px; width: 100%; height: 100%; resize: none; }'));

    const editStart = html.indexOf('<textarea id="edit_observacoes"');
    const editEnd = html.indexOf('</small>', editStart) + 8;
    const edit = html.slice(editStart, editEnd);
    assert.match(edit, /maxlength="40"/);
    assert.ok(edit.includes('editObservacoesContador'));
    assert.doesNotMatch(edit, /modalLimiteCaracteres/);

    const verifyStart = html.indexOf('function verificarTodosCamposPreenchidos(){');
    const verifyEnd = html.indexOf('\n}', verifyStart);
    assert.ok(verifyStart >= 0 && verifyEnd > verifyStart, file + ': verificação de preenchimento');
    assert.doesNotMatch(html.slice(verifyStart, verifyEnd), /observacoes/);
    const saveStart = html.indexOf('function salvarRegistro(){');
    const saveEnd = html.indexOf('\nfunction ', saveStart + 1);
    assert.ok(saveStart >= 0 && saveEnd > saveStart, file + ': salvarRegistro');
    assert.doesNotMatch(html.slice(saveStart, saveEnd), /if\(!observacoes\)/);

    const { update, counter } = getCadastroObservationsCounter(html);
    const input = { value: 'x'.repeat(35) };
    update(input);
    assert.equal(counter.textContent, '35 de 40 caracteres');
    assert.equal(counter.classes.has('aviso'), true);
    input.value = 'x'.repeat(40);
    update(input);
    assert.equal(counter.textContent, '40 de 40 caracteres');
    assert.equal(counter.classes.has('limite'), true);
    input.value = 'x'.repeat(47);
    update(input);
    assert.equal(input.value.length, 40, file + ': limite permanece em 40');
    assert.equal(counter.textContent, '40 de 40 caracteres');
  }
});
