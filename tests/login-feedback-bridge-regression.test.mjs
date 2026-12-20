import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync(new URL('../public/shared/gs-bridge.js', import.meta.url), 'utf8');

test('só sinaliza o login após retorno positivo dos métodos de autenticação', () => {
  assert.match(bridge, /property === "validarLogin" \|\| property === "validarUnidadeParaMaster"/);
  assert.match(bridge, /value\?\.success === true/);
  assert.match(bridge, /window\.dispatchEvent\(new CustomEvent\("app:login-success"\)\)/);
  assert.ok(bridge.indexOf('window.dispatchEvent(new CustomEvent("app:login-success"))') < bridge.indexOf('if(typeof successHandler==="function") successHandler(value)'));
});

test('confirmação verde é criada no rodapé e tem anúncio acessível', () => {
  assert.match(bridge, /notice\.id = "loginSuccessNotice"/);
  assert.match(bridge, /notice\.setAttribute\("role", "status"\)/);
  assert.match(bridge, /notice\.setAttribute\("aria-live", "polite"\)/);
  assert.match(bridge, /Acesso confirmado com sucesso!/);
  assert.match(bridge, /bottom:24px/);
  assert.match(bridge, /4200/);
});

test('painel entra com movimento suave e respeita preferência de movimento reduzido', () => {
  assert.match(bridge, /animation: loginPanelEntrance \.88s cubic-bezier/);
  assert.match(bridge, /transform: translate3d\(0,20px,0\) scale\(\.99\); filter: blur\(3px\)/);
  assert.match(bridge, /prefers-reduced-motion:reduce/);
  assert.match(bridge, /observer\.observe\(panel, \{ attributes:true, attributeFilter:\["style"\] \}\)/);
});
