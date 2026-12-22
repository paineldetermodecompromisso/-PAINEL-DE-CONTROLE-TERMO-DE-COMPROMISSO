const { chatCookieHeader } = require("../cookies");
module.exports = async function handler(req, res) {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ success: false, error: "Método não permitido.", code: "CHAT_MEDIA_METHOD_NOT_ALLOWED" });
  }
  const id = String(req.query.id || "");
  if (!/^[a-f0-9-]{36}$/i.test(id)) return res.status(400).json({ success: false, error: "Identificador de mídia inválido.", code: "CHAT_MEDIA_ID_INVALID" });
  const front = String(req.query.front || req.headers["x-chat-front"] || "");
  if (!["units", "chat_admin"].includes(front)) return res.status(400).json({ success: false, error: "Área do chat não informada para consulta da mídia.", code: "CHAT_FRONT_REQUIRED" });
  const workerUrl = process.env.CF_CHAT_WORKER_URL;
  const proxySecret = process.env.CHAT_DESTINATION_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "O serviço independente do chat ainda não foi configurado.", code: "CHAT_SERVICE_NOT_CONFIGURED" });
  try {
    const headers = { "x-chat-proxy-secret": proxySecret, "x-chat-front": front };
    const cookie=chatCookieHeader(req,front); if(cookie)headers.cookie=cookie;
    const target = new URL(workerUrl.replace(/\/$/, "") + "/api/chat/media-url");
    target.searchParams.set("attachmentId", id);
    const upstream = await fetch(target.toString(), { method: "GET", headers });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok || !data.success || !data.url) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(upstream.status || 502).json(data.success === false ? data : {
        success: false, error: "Não foi possível autorizar a leitura da mídia.", code: "CHAT_MEDIA_AUTHORIZATION_FAILED"
      });
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Location", data.url);
    return res.status(302).end();
  } catch (error) {
    console.error("Chat media redirect failure:", JSON.stringify({ code: "CHAT_MEDIA_REDIRECT_FAILED", front }));
    return res.status(502).json({ success: false, error: "Não foi possível encaminhar a mídia para o armazenamento privado.", code: "CHAT_MEDIA_REDIRECT_FAILED" });
  }
};
