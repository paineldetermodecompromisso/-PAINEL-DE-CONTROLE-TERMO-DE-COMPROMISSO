module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ success: false, error: "Método não permitido.", code: "CHAT_AUTH_METHOD_NOT_ALLOWED" });
  }
  const workerUrl = process.env.CF_CHAT_WORKER_URL;
  const proxySecret = process.env.CHAT_WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "O serviço independente do chat ainda não foi configurado.", code: "CHAT_SERVICE_NOT_CONFIGURED" });
  const front = String(req.headers["x-app-front"] || "");
  if (!["units", "chat_admin"].includes(front)) return res.status(400).json({ success: false, error: "Área de autenticação do chat inválida.", code: "CHAT_FRONT_INVALID" });
  try {
    const headers = { "content-type": "application/json", "x-chat-proxy-secret": proxySecret, "x-app-front": front };
    if (req.headers.cookie) headers.cookie = req.headers.cookie;
    if (req.headers["user-agent"]) headers["user-agent"] = req.headers["user-agent"];
    const upstream = await fetch(workerUrl.replace(/\/$/, "") + "/api/chat/session", { method: "POST", headers, body: "{}" });
    const raw = await upstream.text();
    let payload = null;
    try { payload = raw ? JSON.parse(raw) : null; } catch {}
    if (upstream.status === 401 && payload && ["APP_SESSION_COOKIE_MISSING", "APP_SESSION_NOT_FOUND"].includes(payload.code)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ success: false, authenticated: false, error: payload.error, code: payload.code });
    }
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) res.setHeader("Set-Cookie", setCookie);
    res.setHeader("Cache-Control", "no-store");
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.send(raw);
  } catch (error) {
    console.error("Chat session bootstrap failure:", JSON.stringify({ code: "CHAT_SESSION_BOOTSTRAP_FAILED", front }));
    return res.status(502).json({ success: false, error: "Não foi possível iniciar a sessão independente do chat.", code: "CHAT_SESSION_BOOTSTRAP_FAILED" });
  }
};
