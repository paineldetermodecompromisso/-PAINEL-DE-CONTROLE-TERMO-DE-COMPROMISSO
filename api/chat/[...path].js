module.exports = async function handler(req, res) {
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  const incoming = new URL(req.url, "https://vercel.local");
  const prefix = "/api/chat/";
  let relativePath = incoming.pathname.startsWith(prefix) ? incoming.pathname.slice(prefix.length) : "";
  // Com trailingSlash habilitado, o parâmetro dinâmico da rota catch-all pode vir vazio.
  // O caminho original em req.url é a fonte principal; req.query.path é somente fallback.
  if (!relativePath) {
    const raw = req.query && req.query.path;
    relativePath = Array.isArray(raw) ? raw.join("/") : String(raw || "");
  }
  const parts = relativePath.split("/").filter(Boolean);
  if (!parts.length || parts.some(part => part === "." || part === "..")) {
    return res.status(400).json({ success: false, error: "Caminho inválido." });
  }
  const upstreamUrl = workerUrl.replace(/\/$/, "") + "/api/chat/" + parts.map(encodeURIComponent).join("/") + incoming.search;
  const headers = { "x-vercel-proxy-secret": proxySecret };
  for (const name of ["cookie", "content-type", "user-agent", "x-forwarded-for", "x-app-front", "range"]) if (req.headers[name]) headers[name] = req.headers[name];
  try {
    const init = { method: req.method, headers };
    if (!["GET", "HEAD"].includes(req.method)) { init.body = req; init.duplex = "half"; }
    const upstream = await fetch(upstreamUrl, init);
    res.status(upstream.status);
    for (const name of ["content-type", "cache-control", "content-disposition", "content-range", "accept-ranges", "content-length", "x-content-type-options"]) { const value = upstream.headers.get(name); if (value) res.setHeader(name, value); }
    if (req.method === "HEAD") return res.end();
    return res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("Chat proxy error:", error);
    return res.status(502).json({ success: false, error: "Não foi possível comunicar com o servidor do chat." });
  }
};
module.exports.config = { api: { bodyParser: false } };
