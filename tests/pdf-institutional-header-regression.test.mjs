import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const rootHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const unitHtml = readFileSync(new URL('../public/unidades/index.html', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../public/shared/pdf-institutional.js', import.meta.url), 'utf8');

test('estrutura institucional reutilizável preserva brasão, marca d’água e rodapé de referência', () => {
  const context = { window: { setTimeout, open: () => null } };
  vm.runInNewContext(helper, context);
  const api = context.window.PdfInstitutional;
  assert.ok(api);
  assert.deepEqual(Array.from(api.institutionLines), [
    'ESTADO DO MARANHÃO',
    'SECRETARIA DE ESTADO DE ADMINISTRAÇÃO PENITENCIÁRIA – SEAP',
    'SECRETARIA ADJUNTA DE MODERNIZAÇÃO E ARTICULAÇÃO INSTITUCIONAL – SAMOD',
    'SUPERVISÃO DE MONITORAÇÃO ELETRÔNICA – SME',
    'CENTRAL DE MONITORAÇÃO ELETRÔNICA – CME'
  ]);
  const html = api.buildDocument({
    title: 'Teste',
    label: 'DEMONSTRATIVO GERAL',
    orientation: 'landscape',
    contentHtml: '<h1>CONTEÚDO DO RELATÓRIO</h1>'
  });
  assert.match(html, /size: A4 landscape/);
  assert.match(html, /logo-seap-2\.vercel\.app\/logo\.png/);
  assert.match(html, /logo-seap-3\.vercel\.app\/logo\.png/);
  assert.match(html, /class="pdf-watermark"/);
  assert.match(html, /top: -34mm/);
  assert.match(html, /bottom: -31mm/);
  assert.match(html, /white-space: nowrap/);
  assert.match(html, /class="pdf-identification">DEMONSTRATIVO GERAL/);
  assert.match(html, /AV\. JERÔNIMO DE ALBUQUERQUE/);
  assert.match(html, /Fone: \(98\) 99219-8113 \/ \(98\) 99238-2613/);
  assert.match(html, /CONTEÚDO DO RELATÓRIO/);
});

test('demonstrativo das unidades usa a moldura institucional sem alterar o gerador do termo individual', () => {
  for (const html of [rootHtml, unitHtml]) {
    assert.match(html, /src="\/shared\/pdf-institutional\.js"/);
    assert.match(html, /window\.PdfInstitutional\.buildDocument/);
    assert.match(html, /label: 'DEMONSTRATIVO GERAL'/);
    assert.match(html, /orientation: 'landscape'/);
    assert.match(html, /DEMONSTRATIVO GERAL DE TERMOS/);
    assert.match(html, /Documento gerado em:/);
    assert.match(html, /function gerarTermoNovaAba\(/);
    assert.match(html, /class="header-right">TERMO DE<br>COMPROMISSO<\/div>/);
    assert.match(html, /class="watermark"/);
  }
});

test('demonstrativo administrativo imprime uma tabela limpa, e não a tela com saudação e controles', () => {
  const start = adminHtml.indexOf('function gerarDemonstrativo()');
  const end = adminHtml.indexOf('function escaparTexto(', start);
  assert.ok(start >= 0 && end > start);
  const fn = adminHtml.slice(start, end);
  assert.match(fn, /cloneNode\(true\)/);
  assert.match(fn, /linha\.lastElementChild\.remove\(\)/);
  assert.match(fn, /window\.PdfInstitutional\.buildDocument/);
  assert.doesNotMatch(fn, /window\.print\(\)/);
  assert.doesNotMatch(fn, /Bom dia/);
  assert.match(fn, /label: 'DEMONSTRATIVO GERAL'/);
  assert.match(fn, /orientation: 'landscape'/);
  assert.match(fn, /resumoItensHeader/);
  assert.match(fn, /resumoGrupoUnidadeHeader/);
  assert.match(fn, /button, input, select, textarea/);
});

test('relatórios Maria da Penha e totais por unidade preservam seus títulos e rótulos próprios', () => {
  assert.match(adminHtml, /label: 'RELATÓRIO MARIA DA PENHA'/);
  assert.match(adminHtml, /RELAÇÃO DE PRIORIDADES EMERGENCIAIS \( MARIA DA PENHA \)/);
  assert.match(adminHtml, /label: 'TOTAIS POR UNIDADE'/);
  assert.match(adminHtml, /TOTAL DE TERMOS EMITIDOS POR UNIDADE — Gerado em/);
  assert.match(adminHtml, /CENTRAL DE MONITORAMENTO - CME/);
  assert.match(adminHtml, /SUPERVISÃO DE MONITORAMENTO - SME/);
  assert.match(adminHtml, /src="\/shared\/pdf-institutional\.js"/);
});

test('scripts inline e helper permanecem sintaticamente válidos', () => {
  assert.doesNotThrow(() => new vm.Script(helper, { filename: 'pdf-institutional.js' }));
  for (const [file, html] of [
    ['public/index.html', rootHtml],
    ['public/unidades/index.html', unitHtml],
    ['public/admin/index.html', adminHtml]
  ]) {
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
  }
});