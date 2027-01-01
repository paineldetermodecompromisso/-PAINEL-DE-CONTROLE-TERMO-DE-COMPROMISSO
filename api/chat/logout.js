const { chatCookieHeader, resolveChatFront } = require("./cookies");
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Método não permitido.", code: "CHAT_LOGOUT_METHOD_NOT_ALLOWED" });
  }
  const workerUrl = process.env.CF_CHAT_WORKER_URL;
  const proxySecret = process.env.CHAT_DESTINATION_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "O serviço independente do chat ainda não foi configurado.", code: "CHAT_SERVICE_NOT_CONFIGURED" });
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  const bodyFront = body && typeof body === "object" ? body.front : "";
  const queryFront = req.query && typeof req.query.front === "string" ? req.query.front : "";
  const front = String(req.headers["x-chat-front"] || bodyFront || queryFront || resolveChatFront(req) || "");
  if (!["units", "chat_admin"].includes(front)) return res.status(400).json({ success: false, error: "Área de sessão do chat inválida.", code: "CHAT_FRONT_INVALID" });
  try {
    const headers = { "x-chat-proxy-secret": proxySecret, "x-chat-front": front };
    const cookie=chatCookieHeader(req,front); if(cookie)headers.cookie=cookie;
    const upstream = await fetch(workerUrl.replace(/\/$/, "") + "/api/chat/logout", { method: "POST", headers });
    const raw = await upstream.text();
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) res.setHeader("Set-Cookie", setCookie);
    res.setHeader("Cache-Control", "no-store");
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.send(raw);
  } catch (error) {
    console.error("Chat logout failure:", JSON.stringify({ code: "CHAT_LOGOUT_FAILED", front }));
    return res.status(502).json({ success: false, error: "Não foi possível encerrar a sessão independente do chat.", code: "CHAT_LOGOUT_FAILED" });
  }
};
