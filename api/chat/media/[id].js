module.exports = async function handler(req, res) {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ success: false, error: "Método não permitido." });
  }
  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!id || !/^[a-f0-9-]{36}$/i.test(String(id))) return res.status(400).json({ success: false, error: "Identificador de mídia inválido." });
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  const base = workerUrl.endsWith("/") ? workerUrl.slice(0, -1) : workerUrl;
  const headers = { "x-vercel-proxy-secret": proxySecret };
  for (const name of ["cookie", "user-agent", "range"]) if (req.headers[name]) headers[name] = req.headers[name];
  try {
    const upstream = await fetch(base + "/api/chat/media/" + encodeURIComponent(id), { method: req.method, headers });
    res.status(upstream.status);
    for (const name of ["content-type", "content-length", "content-disposition", "cache-control", "content-range", "accept-ranges", "x-content-type-options"]) {
      const value = upstream.headers.get(name); if (value) res.setHeader(name, value);
    }
    if (req.method === "HEAD") return res.end();
    return res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("Chat media proxy error:", error);
    return res.status(502).json({ success: false, error: "Não foi possível carregar a mídia do chat." });
  }
};
module.exports.config = { api: { responseLimit: false } };