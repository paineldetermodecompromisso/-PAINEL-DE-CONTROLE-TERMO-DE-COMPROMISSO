module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ success: false, error: "Método não permitido." });
  }
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  try {
    const upstream = await fetch(workerUrl.replace(/\/$/, "") + "/api/auth/me", {
      method: "GET",
      headers: { "x-vercel-proxy-secret": proxySecret, "x-app-front": "chat_admin", ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}) }
    });
    const data = await upstream.json().catch(() => ({}));
    if (upstream.status === 401) return res.status(200).json({ success: false, authenticated: false });
    return res.status(upstream.status).json(data);
  } catch (error) {
    console.error("Chat auth proxy error:", error);
    return res.status(502).json({ success: false, error: "Não foi possível verificar a sessão do chat." });
  }
};
