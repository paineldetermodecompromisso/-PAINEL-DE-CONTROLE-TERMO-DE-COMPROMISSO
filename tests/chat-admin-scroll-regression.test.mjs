import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../public/chat/index.html", import.meta.url), "utf8");

function getScrollHelper() {
  const start = html.indexOf("let adminMessagesFollowCleanup=null;");
  const end = html.indexOf("\n function drawMessages(items)", start);
  assert.ok(start >= 0 && end > start, "helper de rolagem da Central do Chat deve existir");
  const callbacks = [];
  const helper = new Function(
    "requestAnimationFrame",
    html.slice(start, end) + "\nreturn keepAdminMessagesAtLatest;"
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
        entry.callback({ type, target: this });
      }
    }
  };
}

test("Central do Chat posiciona a conversa no fim após o carregamento tardio de imagens", () => {
  const { helper } = getScrollHelper();
  const area = eventTarget({ scrollTop: 0, scrollHeight: 420, clientHeight: 200 });
  const image = eventTarget({ tagName: "IMG", complete: false });

  helper(area, [image], true);
  assert.equal(area.scrollTop, 420);
  area.scrollHeight = 760;
  image.dispatch("load");
  assert.equal(area.scrollTop, 760);
});

test("Central do Chat corrige a posição após a próxima atualização do layout", () => {
  const { helper, callbacks } = getScrollHelper();
  const area = eventTarget({ scrollTop: 0, scrollHeight: 420, clientHeight: 200 });

  helper(area, [], true);
  area.scrollHeight = 610;
  while (callbacks.length) callbacks.shift()();

  assert.equal(area.scrollTop, 610);
});

test("a rolagem manual do administrador interrompe o acompanhamento automático", () => {
  const { helper, callbacks } = getScrollHelper();
  const area = eventTarget({ scrollTop: 0, scrollHeight: 720, clientHeight: 200 });
  const image = eventTarget({ tagName: "IMG", complete: false });

  helper(area, [image], true);
  area.dispatch("wheel");
  area.scrollTop = 260;
  area.scrollHeight = 980;
  image.dispatch("load");
  while (callbacks.length) callbacks.shift()();

  assert.equal(area.scrollTop, 260);
});

test("atualizações não forçam o fim quando o administrador já está lendo mensagens antigas", () => {
  const { helper } = getScrollHelper();
  const area = eventTarget({ scrollTop: 180, scrollHeight: 900, clientHeight: 200 });

  helper(area, [], false);

  assert.equal(area.scrollTop, 180);
});

test("renderização coleta mídias e reset da conversa começa na posição inicial", () => {
  assert.ok(html.includes('keepAdminMessagesAtLatest(area,Array.from(area.querySelectorAll("img,audio,video")),atBottom)'));
  assert.ok(html.includes('$("messages").innerHTML="";$("messages").scrollTop=0;'));
});
console.log("PASS: rolagem inicial, mídias tardias e respeito à rolagem manual na Central do Chat");
