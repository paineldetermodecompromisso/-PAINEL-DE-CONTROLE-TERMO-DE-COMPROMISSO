module.exports = async function handler(req, res) {
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) {
    return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  }
  const upstreamUrl = workerUrl.replace(/\/$/, "") + "/api/chat/admin/conversations";
  const headers = { "x-vercel-proxy-secret": proxySecret };
  for (const name of ["cookie", "user-agent", "x-forwarded-for"]) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  try {
    const upstream = await fetch(upstreamUrl, { method: "GET", headers });
    const raw = await upstream.text();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.status(upstream.status).send(raw);
  } catch (error) {
    console.error("Chat admin conversations proxy error:", error);
    return res.status(502).json({ success: false, error: "Não foi possível comunicar com o servidor do chat." });
  }
};
