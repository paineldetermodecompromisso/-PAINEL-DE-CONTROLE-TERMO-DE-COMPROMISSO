import assert from "node:assert/strict";
import handler from "../api/chat/admin/completed-conversations/index.js";

const oldFetch = globalThis.fetch;
const oldUrl = process.env.CF_CHAT_WORKER_URL;
const oldSecret = process.env.CHAT_DESTINATION_PROXY_SECRET;
process.env.CF_CHAT_WORKER_URL = "https://chat-worker.example/";
process.env.CHAT_DESTINATION_PROXY_SECRET = "proxy-test-secret";

const makeRes = () => ({
  statusCode: 200,
  headers: {},
  body: "",
  setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
  status(code) { this.statusCode = code; return this; },
  send(body) { this.body = body; return this; },
  json(body) { this.body = body; return this; },
});

try {
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ success: true, conversations: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const cookie = "__Host-termo_chat_service_admin=admin-session";
  const response = makeRes();
  await handler({ method: "GET", headers: { cookie, "user-agent": "regression-test" } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(captured.url, "https://chat-worker.example/api/chat/admin/completed-conversations");
  assert.equal(captured.options.method, "GET");
  assert.equal(captured.options.headers["x-chat-front"], "chat_admin");
  assert.equal(captured.options.headers["x-chat-proxy-secret"], "proxy-test-secret");
  assert.equal(captured.options.headers.cookie, cookie);
  assert.equal(captured.options.headers["user-agent"], "regression-test");
  assert.equal(response.headers["cache-control"], "no-store");
  console.log("PASS: completed-conversations route forwards GET, admin cookie and proxy authentication");

  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("ECONNRESET");
    return new Response(JSON.stringify({ success: true, conversations: [] }), { status: 200 });
  };
  const retryResponse = makeRes();
  await handler({ method: "GET", headers: {} }, retryResponse);
  assert.equal(attempts, 2);
  assert.equal(retryResponse.statusCode, 200);
  console.log("PASS: completed-conversations route retries a transient upstream connection failure");

  const methodResponse = makeRes();
  await handler({ method: "POST", headers: {} }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.allow, "GET");
  console.log("PASS: completed-conversations proxy rejects unsupported methods");
} finally {
  globalThis.fetch = oldFetch;
  if (oldUrl === undefined) delete process.env.CF_CHAT_WORKER_URL;
  else process.env.CF_CHAT_WORKER_URL = oldUrl;
  if (oldSecret === undefined) delete process.env.CHAT_DESTINATION_PROXY_SECRET;
  else process.env.CHAT_DESTINATION_PROXY_SECRET = oldSecret;
}
