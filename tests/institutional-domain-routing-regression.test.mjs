import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const require = createRequire(import.meta.url);
const { resolveChatFront, chatCookieHeader, applicationCookieHeader } = require("../api/chat/cookies.js");
const chatProxyHandler = require("../api/chat/[...path].js");
const bridge = readFileSync(new URL("../public/shared/gs-bridge.js", import.meta.url), "utf8");
const passwordChange = readFileSync(new URL("../public/shared/password-change.js", import.meta.url), "utf8");
const chatProxy = readFileSync(new URL("../api/chat/[...path].js", import.meta.url), "utf8");
const chatAuth = readFileSync(new URL("../api/chat/auth.js", import.meta.url), "utf8");
const chatLogout = readFileSync(new URL("../api/chat/logout.js", import.meta.url), "utf8");
const compat = readFileSync(new URL("../api/compat/[method].js", import.meta.url), "utf8");
const mainUsers = readFileSync(new URL("../admin/usuarios/index.html", import.meta.url), "utf8");
const publicUsers = readFileSync(new URL("../public/admin/usuarios/index.html", import.meta.url), "utf8");
const mainWorkerSource = readFileSync(new URL("../cloudflare/worker/worker.js", import.meta.url), "utf8");
const mainWorker = await import(`data:text/javascript;base64,${Buffer.from(mainWorkerSource).toString("base64")}`);

function installPathHelper(pathname) {
  const browser = { location: { pathname }, google: {} };
  new Function("window", "fetch", bridge)(browser, async () => {});
  return browser.APP_PATHS;
}

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    send(value) { this.body = value; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; }
  };
}

test("rotas institucionais não duplicam o prefixo e preservam query/hash", () => {
  const paths = installPathHelper("/termo-de-compromisso/admin/");
  assert.equal(paths.route("/admin/usuarios/"), "/termo-de-compromisso/admin/usuarios/");
  assert.equal(paths.route("/termo-de-compromisso/admin/usuarios/"), "/termo-de-compromisso/admin/usuarios/");
  assert.equal(paths.route("/termo-de-compromisso/termo-de-compromisso/admin/usuarios/"), "/termo-de-compromisso/admin/usuarios/");
  assert.equal(paths.route("/login/?from=logout"), "/termo-de-compromisso/login/?from=logout");
});

test("proxy institucional reconstrói a área do chat pelo referer mesmo sem cabeçalhos customizados", () => {
  const adminRequest = {
    url: "/api/chat/messages/?conversationId=abc",
    headers: {
      cookie: "__Host-termo_chat_service_unit=unit-token; __Host-termo_chat_service_admin=admin-token; __Host-termo_chat_admin_session=app-admin",
      referer: "https://www.supervisaodemonitoramento.com.br/termo-de-compromisso/chat/"
    },
    query: {}
  };
  assert.equal(resolveChatFront(adminRequest), "chat_admin");
  assert.equal(chatCookieHeader(adminRequest, resolveChatFront(adminRequest)), "__Host-termo_chat_service_admin=admin-token");
  assert.equal(applicationCookieHeader(adminRequest, resolveChatFront(adminRequest)), "__Host-termo_chat_admin_session=app-admin");

  const unitRequest = {
    url: "/api/chat/messages/?conversationId=abc",
    headers: {
      cookie: "__Host-termo_chat_service_unit=unit-token; __Host-termo_chat_service_admin=admin-token; __Host-termo_session=app-unit",
      referer: "https://www.supervisaodemonitoramento.com.br/termo-de-compromisso/unidades/"
    },
    query: {}
  };
  assert.equal(resolveChatFront(unitRequest), "units");
  assert.equal(chatCookieHeader(unitRequest, resolveChatFront(unitRequest)), "__Host-termo_chat_service_unit=unit-token");
  assert.equal(applicationCookieHeader(unitRequest, resolveChatFront(unitRequest)), "__Host-termo_session=app-unit");
});

test("proxy das mensagens injeta front e cookie corretos mesmo sem x-chat-front no navegador", async () => {
  const oldUrl = process.env.CF_CHAT_WORKER_URL;
  const oldSecret = process.env.CHAT_DESTINATION_PROXY_SECRET;
  const oldFetch = globalThis.fetch;
  const calls = [];
  process.env.CF_CHAT_WORKER_URL = "https://chat-worker.example/";
  process.env.CHAT_DESTINATION_PROXY_SECRET = "proxy-secret";
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const req = {
      method: "GET",
      url: "/api/chat/messages/?conversationId=abc&read=1",
      headers: {
        cookie: "__Host-termo_chat_service_unit=unit-token; __Host-termo_chat_service_admin=admin-token",
        referer: "https://www.supervisaodemonitoramento.com.br/termo-de-compromisso/chat/"
      },
      query: {}
    };
    const res = makeResponse();
    await chatProxyHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(calls[0].url, "https://chat-worker.example/api/chat/messages?conversationId=abc&read=1");
    assert.equal(calls[0].options.headers["x-chat-front"], "chat_admin");
    assert.equal(calls[0].options.headers["x-app-front"], "chat_admin");
    assert.equal(calls[0].options.headers.cookie, "__Host-termo_chat_service_admin=admin-token");
  } finally {
    globalThis.fetch = oldFetch;
    if (oldUrl === undefined) delete process.env.CF_CHAT_WORKER_URL; else process.env.CF_CHAT_WORKER_URL = oldUrl;
    if (oldSecret === undefined) delete process.env.CHAT_DESTINATION_PROXY_SECRET; else process.env.CHAT_DESTINATION_PROXY_SECRET = oldSecret;
  }
});

test("autenticação e logout do chat usam o mesmo resolvedor de área", () => {
  assert.match(chatAuth, /const front=resolveChatFront\(req\)/);
  assert.match(chatLogout, /resolveChatFront\(req\)/);
  assert.match(chatProxy, /lastIndexOf\(prefix\)/);
});

test("logout principal encaminha somente o cookie da sessão selecionada", () => {
  assert.match(compat, /logoutFront === "chat_admin" \? "__Host-termo_chat_admin_session" : "__Host-termo_session"/);
  assert.match(compat, /headers\["x-app-front"\] = logoutFront/);
});

test("sair da troca obrigatória encerra as sessões e volta à entrada da área", () => {
  assert.match(passwordChange, /await window\.APP_SESSION\.logoutApplication\(front\)/);
  assert.match(passwordChange, /await window\.APP_SESSION\.logoutChat\(chatFront\)/);
  assert.match(passwordChange, /window\.location\.replace\(destination\)/);
  assert.doesNotMatch(passwordChange, /location\.reload\(\)/);
});

test("a página de usuários retorna ao painel pela rota institucional nos dois caminhos publicados", () => {
  for (const html of [mainUsers, publicUsers]) {
    assert.match(html, /window\.goToAdminDashboard/);
    assert.match(html, /window\.APP_PATHS&&typeof window\.APP_PATHS\.route/);
    assert.doesNotMatch(html, /location\.href=\\*'\/admin\/\\*'/);
  }
});


test("logout principal tolera cookie secundário com codificação inválida", async () => {
  const deleted = [];
  const request = new Request("https://worker.example/api/auth/logout", {
    method: "POST",
    headers: {
      "x-vercel-proxy-secret": "test-secret",
      "x-app-front": "units",
      cookie: "__Host-termo_session=valid-session-token; unrelated=%E0%A4%A"
    }
  });
  const DB = {
    prepare(sql) {
      assert.equal(sql, "DELETE FROM web_sessions WHERE token_hash=?");
      return {
        bind(hash) {
          assert.equal(typeof hash, "string");
          assert.equal(hash.length, 64);
          return { run: async () => { deleted.push(hash); return { meta: { changes: 1 } }; } };
        }
      };
    }
  };
  const response = await mainWorker.default.fetch(request, { VERCEL_PROXY_SECRET: "test-secret", DB });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, sessionRevoked: true });
  assert.equal(deleted.length, 1);
  assert.match(response.headers.get("set-cookie"), /__Host-termo_session=.*Max-Age=0/);
});

test("logout principal expira o cookie mesmo quando D1 falha ao revogar a sessão", async () => {
  const request = new Request("https://worker.example/api/auth/logout", {
    method: "POST",
    headers: {
      "x-vercel-proxy-secret": "test-secret",
      "x-app-front": "units",
      cookie: "__Host-termo_session=valid-session-token"
    }
  });
  const DB = {
    prepare() {
      return {
        bind() {
          return { run: async () => { throw new Error("D1 temporariamente indisponível"); } };
        }
      };
    }
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    const response = await mainWorker.default.fetch(request, { VERCEL_PROXY_SECRET: "test-secret", DB });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, sessionRevoked: false });
    assert.match(response.headers.get("set-cookie"), /__Host-termo_session=.*Max-Age=0/);
  } finally {
    console.error = originalError;
  }
});
