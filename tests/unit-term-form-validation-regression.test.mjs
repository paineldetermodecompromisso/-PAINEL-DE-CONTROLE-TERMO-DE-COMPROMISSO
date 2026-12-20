import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const pages = [
  ['public/index.html', readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')],
  ['public/unidades/index.html', readFileSync(new URL('../public/unidades/index.html', import.meta.url), 'utf8')]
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

test('contador de observações respeita 500 caracteres e muda de cor perto do limite', () => {
  for (const [file, html] of pages) {
    assert.match(html, /id="termoObservacoes"[^>]*maxlength="500"/);
    assert.match(html, /id="termoObservacoesContador"[^>]*class="termo-obs-contador"/);
    assert.match(html, /atualizarContadorObservacoesTermo\(this\)/);
    const { update, counter } = getObservationsCounter(html);
    const input = { value: 'x'.repeat(399) };
    update(input);
    assert.equal(counter.textContent, '399 de 500 caracteres', file + ': contagem normal');
    assert.equal(counter.classes.has('aviso'), false);
    assert.equal(counter.classes.has('limite'), false);
    input.value = 'x'.repeat(400);
    update(input);
    assert.equal(counter.classes.has('aviso'), true, file + ': aviso laranja a partir de 400');
    input.value = 'x'.repeat(474);
    update(input);
    assert.equal(counter.classes.has('aviso'), true);
    assert.equal(counter.classes.has('limite'), false);
    input.value = 'x'.repeat(475);
    update(input);
    assert.equal(counter.classes.has('aviso'), false);
    assert.equal(counter.classes.has('limite'), true, file + ': alerta vermelho a partir de 475');
    input.value = 'x'.repeat(550);
    update(input);
    assert.equal(input.value.length, 500, file + ': limite efetivo também protege valor programático');
    assert.equal(counter.textContent, '500 de 500 caracteres');
    assert.equal(counter.classes.has('limite'), true);
  }
});
