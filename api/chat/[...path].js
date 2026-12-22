const { chatCookieHeader } = require("./cookies");
module.exports = async function handler(req, res) {
  if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, HEAD, POST, PUT, PATCH, DELETE");
    return res.status(405).json({ success: false, error: "Método não permitido.", code: "CHAT_METHOD_NOT_ALLOWED" });
  }
  const workerUrl = process.env.CF_CHAT_WORKER_URL;
  const proxySecret = process.env.CHAT_DESTINATION_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "O serviço independente do chat ainda não foi configurado.", code: "CHAT_SERVICE_NOT_CONFIGURED" });
  const incoming = new URL(req.url, "https://vercel.local");
  const prefix = "/api/chat/";
  let relativePath = incoming.pathname.startsWith(prefix) ? incoming.pathname.slice(prefix.length) : "";
  if (!relativePath) {
    const raw = req.query && req.query.path;
    relativePath = Array.isArray(raw) ? raw.join("/") : String(raw || "");
  }
  const parts = relativePath.split("/").filter(Boolean);
  if (!parts.length || parts.some(part => part === "." || part === "..")) {
    return res.status(400).json({ success: false, error: "Caminho inválido.", code: "CHAT_PATH_INVALID" });
  }
  const upstreamUrl = workerUrl.replace(/\/$/, "") + "/api/chat/" + parts.map(encodeURIComponent).join("/") + incoming.search;
  const headers = { "x-chat-proxy-secret": proxySecret };
  for (const name of ["cookie", "content-type", "user-agent", "x-chat-front", "range"]) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  delete headers.cookie; const chatCookie=chatCookieHeader(req,String(req.headers["x-chat-front"]||"")); if(chatCookie)headers.cookie=chatCookie;
  try {
    const init = { method: req.method, headers };
    if (!["GET", "HEAD"].includes(req.method)) {
      init.body = req;
      init.duplex = "half";
    }
    const upstream = await fetch(upstreamUrl, init);
    res.status(upstream.status);
    for (const name of ["content-type", "cache-control", "content-disposition", "content-range", "accept-ranges", "content-length", "x-content-type-options"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (req.method === "HEAD") return res.end();
    return res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("Chat service proxy failure:", JSON.stringify({ code: "CHAT_PROXY_UPSTREAM_FAILED", method: req.method, path: incoming.pathname }));
    return res.status(502).json({ success: false, error: "Não foi possível comunicar com o serviço independente do chat.", code: "CHAT_PROXY_UPSTREAM_FAILED" });
  }
};
module.exports.config = { api: { bodyParser: false } };
