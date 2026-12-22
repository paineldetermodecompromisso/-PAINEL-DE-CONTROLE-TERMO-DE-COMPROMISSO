const { chatCookieHeader } = require("../../cookies");
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ success: false, error: "Método não permitido." });
  }

  const workerUrl = process.env.CF_CHAT_WORKER_URL;
  const proxySecret = process.env.CHAT_DESTINATION_PROXY_SECRET;
  if (!workerUrl || !proxySecret) {
    return res.status(503).json({ success: false, error: "O serviço independente do chat ainda não foi configurado." });
  }

  const base = workerUrl.endsWith("/") ? workerUrl.slice(0, -1) : workerUrl;
  const headers = {
    "x-chat-proxy-secret": proxySecret,
    "x-chat-front": "chat_admin",
    "cache-control": "no-store",
  };
  const cookie=chatCookieHeader(req,"chat_admin"); if(cookie)headers.cookie=cookie;
  if (req.headers["user-agent"]) headers["user-agent"] = req.headers["user-agent"];

  try {
    let upstream;
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        upstream = await fetch(base + "/api/chat/admin/completed-conversations", {
          method: "GET",
          headers,
        });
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
    console.error("Chat completed conversations proxy failure:", JSON.stringify({
      code: "CHAT_COMPLETED_CONVERSATIONS_PROXY_FAILED",
      method: req.method,
      path: "/api/chat/admin/completed-conversations",
    }));
    return res.status(502).json({
      success: false,
      error: "Não foi possível comunicar com o servidor do chat.",
    });
  }
};
