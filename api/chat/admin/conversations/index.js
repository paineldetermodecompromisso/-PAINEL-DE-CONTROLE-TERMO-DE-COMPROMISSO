module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ success: false, error: "Método não permitido." });
  }
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  const base = workerUrl.endsWith("/") ? workerUrl.slice(0, -1) : workerUrl;
  const headers = { "x-vercel-proxy-secret": proxySecret, "cache-control": "no-store" };
  if (req.headers.cookie) headers.cookie = req.headers.cookie;
  if (req.headers["user-agent"]) headers["user-agent"] = req.headers["user-agent"];
  try {
    const auth = await fetch(base + "/api/auth/me", { method: "GET", headers });
    const session = await auth.json().catch(() => ({}));
    if (!auth.ok || !session.success || !session.user) {
      const status = auth.status === 403 ? 403 : 401;
      return res.status(status).json({ success: false, error: status === 403 ? "A verificação de acesso foi recusada." : "Sessão expirada. Entre novamente na central." });
    }
    if (session.user.role !== "super_admin") return res.status(403).json({ success: false, error: "Acesso exclusivo ao superadministrador." });
    const upstream = await fetch(base + "/api/chat/admin/conversations", { method: "GET", headers });
    const raw = await upstream.text();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.status(upstream.status).send(raw);
  } catch (error) {
    console.error("Chat admin conversations proxy error:", error);
    return res.status(502).json({ success: false, error: "Não foi possível comunicar com o servidor do chat." });
  }
};