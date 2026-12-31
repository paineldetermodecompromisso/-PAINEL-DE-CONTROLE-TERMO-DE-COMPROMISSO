import assert from "node:assert/strict";
import { test } from "node:test";
import handler from "../api/chat/logout.js";

const originalFetch = globalThis.fetch;
const originalWorkerUrl = process.env.CF_CHAT_WORKER_URL;
const originalProxySecret = process.env.CHAT_DESTINATION_PROXY_SECRET;

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    send(value) { this.body = value; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("logout aceita front no corpo quando o proxy institucional remove o cabeçalho customizado", async () => {
  process.env.CF_CHAT_WORKER_URL = "https://chat-worker.example/";
  process.env.CHAT_DESTINATION_PROXY_SECRET = "proxy-test-secret";
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "set-cookie": "__Host-termo_chat_service_admin=; Path=/; Max-Age=0; HttpOnly"
      }
    });
  };

  try {
    const req = {
      method: "POST",
      headers: {
        cookie: "__Host-termo_chat_service_admin=admin-chat-session",
        "content-type": "application/json"
      },
      body: { front: "chat_admin" }
    };
    const res = makeResponse();
    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://chat-worker.example/api/chat/logout");
    assert.equal(calls[0].options.headers["x-chat-front"], "chat_admin");
    assert.equal(calls[0].options.headers.cookie, req.headers.cookie);
    assert.equal(res.headers["set-cookie"], "__Host-termo_chat_service_admin=; Path=/; Max-Age=0; HttpOnly");
    assert.deepEqual(JSON.parse(res.body), { success: true });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWorkerUrl === undefined) delete process.env.CF_CHAT_WORKER_URL;
    else process.env.CF_CHAT_WORKER_URL = originalWorkerUrl;
    if (originalProxySecret === undefined) delete process.env.CHAT_DESTINATION_PROXY_SECRET;
    else process.env.CHAT_DESTINATION_PROXY_SECRET = originalProxySecret;
  }
});

test("logout continua rejeitando áreas inválidas mesmo quando enviadas no corpo", async () => {
  const oldFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("não deveria chamar"); };
  try {
    const res = makeResponse();
    await handler({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: { front: "admin" }
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, "CHAT_FRONT_INVALID");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
