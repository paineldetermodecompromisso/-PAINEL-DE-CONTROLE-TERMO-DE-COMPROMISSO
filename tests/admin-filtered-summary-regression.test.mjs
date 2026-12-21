import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');

function getSummaryHelper() {
  const match = adminHtml.match(/function atualizarResumoTiposTermo\(dadosFiltrados\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(match, 'função dos indicadores deve receber os registros já filtrados');
  const document = {
    target: { innerHTML: '' },
    getElementById(id) {
      assert.equal(id, 'resumoItensHeader');
      return this.target;
    }
  };
  const normalizarTexto = value => String(value || '').toUpperCase()
    .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim();
  const helper = new Function('document', 'normalizarTexto', match[0] + '; return atualizarResumoTiposTermo;');
  return { update: helper(document, normalizarTexto), document };
}

test('Manutenção, Réu Solto e Requer Atenção usam exatamente o conjunto exibido após os filtros', () => {
  const { update, document } = getSummaryHelper();
  const filtered = [
    { colM_tipoTermo: 'MANUTENÇÃO', colG_status: 'REQUER ATENÇÃO' },
    { colM_tipoTermo: 'MANUTENÇÃO', colG_status: 'AGUARDANDO' },
    { colM_tipoTermo: 'RÉU SOLTO', colG_status: 'REQUER ATENÇÃO' },
    { colM_tipoTermo: 'RÉU SOLTO', colG_status: 'CONCLUÍDO' }
  ];

  update(filtered);
  assert.match(document.target.innerHTML, /MANUTENÇÃO: <span class="resumo-valor">2<\\/span>/);
  assert.match(document.target.innerHTML, /RÉU SOLTO: <span class="resumo-valor">2<\\/span>/);
  assert.match(document.target.innerHTML, /REQUER ATENÇÃO: <span class="resumo-valor">2<\\/span>/);
});

test('lista filtrada vazia apresenta zero indicadores, sem recuperar totais globais', () => {
  const { update, document } = getSummaryHelper();
  update([]);
  assert.equal(document.target.innerHTML, '<span class="resumo-item">Nenhum tipo</span>');
  assert.doesNotMatch(document.target.innerHTML, /REQUER ATENÇÃO/);
});

test('a aplicação de todos os filtros atualiza os indicadores e o total com a mesma lista', () => {
  const apply = adminHtml.match(/function aplicarTodosFiltros\(\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(apply, 'função de filtros deve existir');
  assert.match(apply[0], /atualizarResumoTiposTermo\(dados\);\\s*atualizarTabela\(dados\);/);
  assert.match(adminHtml, /function atualizarTabela\(dados\)[\\s\\S]*?totalFiltradoEl\.textContent = dados \? dados\.length : 0;/);
  const load = adminHtml.match(/function carregarDados\(\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(load);
  assert.doesNotMatch(load[0], /atualizarResumoTiposTermo\(\)/, 'o carregamento não deve substituir os totais filtrados pelos globais');
});
