import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const widget = readFileSync(new URL('../public/shared/chat-widget.js', import.meta.url), 'utf8');

function getScrollHelper() {
  const start = widget.indexOf('function keepChatAtLatest(area,images,shouldStick){');
  const end = widget.indexOf('\n  function draw(messages)', start);
  assert.ok(start >= 0 && end > start, 'helper de rolagem até a última mensagem deve existir');
  const callbacks = [];
  const helper = new Function(
    'requestAnimationFrame',
    widget.slice(start, end) + '\nreturn keepChatAtLatest;'
  )(callback => callbacks.push(callback));
  return { helper, callbacks };
}

function eventTarget(properties = {}) {
  const listeners = new Map();
  return {
    ...properties,
    addEventListener(type, callback, options = {}) {
      const entries = listeners.get(type) || [];
      entries.push({ callback, once: !!options.once });
      listeners.set(type, entries);
    },
    removeEventListener(type, callback) {
      listeners.set(type, (listeners.get(type) || []).filter(entry => entry.callback !== callback));
    },
    dispatch(type) {
      for (const entry of [...(listeners.get(type) || [])]) {
        if (entry.once) this.removeEventListener(type, entry.callback);
        entry.callback();
      }
    }
  };
}

test('chat acompanha a última mensagem depois que imagens terminam de carregar', () => {
  const { helper } = getScrollHelper();
  const area = eventTarget({ scrollTop: 0, scrollHeight: 420 });
  const image = eventTarget({ complete: false });

  helper(area, [image], true);
  assert.equal(area.scrollTop, 420, 'primeiro posicionamento vai ao fim da conversa');

  area.scrollHeight = 760;
  image.complete = true;
  image.dispatch('load');
  assert.equal(area.scrollTop, 760, 'a conclusão do carregamento da imagem reposiciona no fim');
});

test('chat corrige a posição após a próxima atualização de layout mesmo sem anexos', () => {
  const { helper, callbacks } = getScrollHelper();
  const area = eventTarget({ scrollTop: 0, scrollHeight: 420 });

  helper(area, [], true);
  area.scrollHeight = 610;
  while (callbacks.length) callbacks.shift()();

  assert.equal(area.scrollTop, 610, 'a posição final acompanha a altura real renderizada');
});

test('rolagem manual para cima interrompe o acompanhamento automático', () => {
  const { helper } = getScrollHelper();
  const area = eventTarget({ scrollTop: 420, scrollHeight: 720 });
  const image = eventTarget({ complete: false });

  helper(area, [image], true);
  area.dispatch('wheel');
  area.scrollTop = 260;
  area.scrollHeight = 980;
  image.complete = true;
  image.dispatch('load');

  assert.equal(area.scrollTop, 260, 'carregamento tardio não tira o usuário da posição que escolheu');
});

test('renderização coleta anexos de imagem e aplica o acompanhamento apenas quando estava no fim ou era a carga inicial', () => {
  assert.match(widget, /shouldStickToBottom=atBottom\|\|!known\.size/);
  assert.match(widget, /imagesToFollow\.push\(im\)/);
  assert.match(widget, /keepChatAtLatest\(area,imagesToFollow,shouldStickToBottom\)/);
  assert.match(widget, /im\.addEventListener\("click",\(\)=>imageZoom\(url\)\)/);
});
