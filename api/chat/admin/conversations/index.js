module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ success: false, error: "Método não permitido." });
  }
  const workerUrl = process.env.CF_CHAT_WORKER_URL;
  const proxySecret = process.env.CHAT_WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "O serviço independente do chat ainda não foi configurado." });
  const base = workerUrl.endsWith("/") ? workerUrl.slice(0, -1) : workerUrl;
  const headers = { "x-chat-proxy-secret": proxySecret, "cache-control": "no-store", "x-chat-front": "chat_admin" };
  if (req.headers.cookie) headers.cookie = req.headers.cookie;
  if (req.headers["user-agent"]) headers["user-agent"] = req.headers["user-agent"];
  try {
    // A autorização é feita uma única vez no Worker, que é a fonte de verdade
    // para sessão e papel. Evita divergência entre a pré-checagem do proxy e a rota.
    // GET é idempotente: repetir uma falha transitória de conexão evita 502 por ECONNRESET.
    let upstream;
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        upstream = await fetch(base + "/api/chat/admin/conversations", { method: "GET", headers });
        break;
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 250));
      }
    }
    if (!upstream) throw lastError;
    const raw = await upstream.text();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.status(upstream.status).send(raw);
  } catch (error) {
    console.error("Chat admin conversations proxy failure:", JSON.stringify({ code:"CHAT_ADMIN_CONVERSATIONS_PROXY_FAILED", method:"GET", path:"/api/chat/admin/conversations" }));
    return res.status(502).json({ success: false, error: "Não foi possível comunicar com o servidor do chat." });
  }
};
