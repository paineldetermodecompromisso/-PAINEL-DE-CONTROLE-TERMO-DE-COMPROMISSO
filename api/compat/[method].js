export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Método não permitido." });
  }
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  const method = Array.isArray(req.query.method) ? req.query.method[0] : req.query.method;
  if (!method || !/^[A-Za-z][A-Za-z0-9_]*$/.test(method)) return res.status(400).json({ success: false, error: "Operação inválida." });
  const upstreamUrl = workerUrl.replace(/\/$/, "") + "/api/compat/" + encodeURIComponent(method);
  try {
    const headers = { "content-type":"application/json", "x-vercel-proxy-secret":proxySecret };
    if (req.headers.cookie) headers.cookie = req.headers.cookie;
    if (req.headers["user-agent"]) headers["user-agent"] = req.headers["user-agent"];
    if (req.headers["x-forwarded-for"]) headers["x-forwarded-for"] = req.headers["x-forwarded-for"];
    const upstream = await fetch(upstreamUrl, { method:"POST", headers, body:JSON.stringify(req.body || {}) });
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) res.setHeader("Set-Cookie", setCookie);
    res.setHeader("Cache-Control", "no-store");
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.send(await upstream.text());
  } catch (error) {
    console.error("Cloudflare API proxy error:", error);
    return res.status(502).json({ success:false, error:"Não foi possível comunicar com o servidor." });
  }
}