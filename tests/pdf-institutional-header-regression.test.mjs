import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const rootHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const unitHtml = rootHtml;
const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../public/shared/pdf-institutional.js', import.meta.url), 'utf8');

function buildApi() {
  const context = { window: { setTimeout, Promise, open: () => null } };
  vm.runInNewContext(helper, context, { filename: 'pdf-institutional.js' });
  return context.window.PdfInstitutional;
}

test('estrutura institucional mantém os cinco textos oficiais e o mesmo brasão/marca d’água/rodapé', () => {
  const api = buildApi();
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
  assert.match(html, /size: A4 landscape; margin: 0/);
  assert.match(html, /logo-seap-2\.vercel\.app\/logo\.png/);
  assert.match(html, /logo-seap-3\.vercel\.app\/logo\.png/);
  assert.match(html, /class=\\?"pdf-watermark/);
  assert.match(html, /class=\\?"pdf-institutional-header/);
  assert.match(html, /class=\\?"pdf-institutional-footer/);
  assert.match(html, /class=\\?"pdf-identification/);
  assert.match(html, /class=\\?"pdf-source-content/);
  assert.match(html, /class=\\?"pdf-pages/);
  assert.match(html, /data-pdf-ready/);
  assert.match(html, /position: absolute/);
  assert.match(html, /page-break-after: always/);
  assert.match(html, /break-after: page/);
  assert.match(html, /pdf-page-content/);
  assert.match(html, /AV\. JERÔNIMO DE ALBUQUERQUE/);
  assert.match(html, /Fone: \(98\) 99219-8113 \/ \(98\) 99238-2613/);
  assert.match(html, /CONTEÚDO DO RELATÓRIO/);
  assert.doesNotMatch(html, /position: fixed/);
  assert.doesNotMatch(html, /top: -34mm|bottom: -31mm/);
});

test('orientação retrato também cria folhas A4 físicas independentes', () => {
  const html = buildApi().buildDocument({ orientation: 'portrait', label: 'TOTAIS POR UNIDADE', contentHtml: '<p>Dados</p>' });
  assert.match(html, /size: A4 portrait; margin: 0/);
  assert.match(html, /width: 210mm/);
  assert.match(html, /height: 297mm/);
  assert.match(html, /bottom: 30mm/);
});

test('demonstrativos das unidades usam a moldura institucional sem alterar o gerador do termo individual', () => {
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
  assert.match(fn, /querySelectorAll\('thead \.table-sort-button'\)/);
  assert.match(fn, /querySelector\('\.table-sort-indicator'\)/);
  assert.match(fn, /botao\.replaceWith\(document\.createTextNode\(botao\.textContent\.trim\(\)\)\)/);
  assert.match(fn, /querySelectorAll\('thead th\[aria-sort\]'\)/);
  assert.match(fn, /removeAttribute\('aria-sort'\)/);
  assert.match(adminHtml, /class="table-sort-button/);
  assert.match(fn, /button, input, select, textarea/);
});

test('relatórios Maria da Penha e totais por unidade preservam os próprios títulos e rótulos', () => {
  assert.match(adminHtml, /label: 'RELATÓRIO\\nMARIA DA PENHA'/);
  assert.match(helper, /white-space: pre-line/);
  assert.match(adminHtml, /RELAÇÃO DE PRIORIDADES EMERGENCIAIS \( MARIA DA PENHA \)/);
  assert.match(adminHtml, /label: 'TOTAIS POR UNIDADE'/);
  assert.match(adminHtml, /TOTAL DE TERMOS EMITIDOS POR UNIDADE — Gerado em/);
  assert.match(adminHtml, /CENTRAL DE MONITORAMENTO - CME/);
  assert.match(adminHtml, /SUPERVISÃO DE MONITORAMENTO - SME/);
  assert.match(adminHtml, /src="\/shared\/pdf-institutional\.js"/);
});

test('PDF de totais por unidade mantém as quatro colunas alinhadas entre CME e SME', () => {
  const start = adminHtml.indexOf('function gerarPDFUnidades()');
  const end = adminHtml.indexOf('// ============ MODAL OBSERVAÇÃO', start);
  assert.ok(start >= 0 && end > start);
  const fn = adminHtml.slice(start, end);
  assert.ok(fn.includes('pdf-report-table pdf-report-table-unidades'));
  assert.ok(fn.includes('table-layout:fixed'));
  assert.ok(fn.includes('<colgroup><col style="width:42%"><col style="width:16%"><col style="width:21%"><col style="width:21%"></colgroup>'));
  assert.ok(fn.includes('text-align:center;'));
  assert.ok(fn.includes('text-align:center;">TOTAL GERAL'));
  assert.ok(helper.includes('["CAPTION","COLGROUP"]'));
});

test('paginação cria páginas com elementos próprios e repete cabeçalho das colunas', () => {
  assert.match(helper, /function paginateTable\(/);
  assert.match(helper, /function makePage\(/);
  assert.match(helper, /state\.box=makePage\(\)/);
  assert.match(helper, /original\.tHead/);
  assert.match(helper, /break-after: page/);
  assert.match(helper, /pdf-page-content/);
  assert.match(helper, /popup\.print\(\)/);
  assert.match(helper, /popup\.__pdfReady/);
});

test('scripts inline e helper permanecem sintaticamente válidos', () => {
  assert.doesNotThrow(() => new vm.Script(helper, { filename: 'pdf-institutional.js' }));
  for (const [file, html] of [
    ['public/index.html', rootHtml],
    ['/unidades/ (rewrite para public/index.html)', unitHtml],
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
