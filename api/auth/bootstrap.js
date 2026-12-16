export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success:false, error:"Método não permitido." });
  }
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) return res.status(503).json({ success:false, error:"A API ainda não foi configurada." });
  try {
    const upstream = await fetch(workerUrl.replace(/\/$/, "") + "/api/auth/bootstrap", {
      method:"POST",
      headers:{
        "content-type":"application/json",
        "x-vercel-proxy-secret":proxySecret,
        ...(req.headers["user-agent"] ? {"user-agent":req.headers["user-agent"]} : {}),
        ...(req.headers["x-forwarded-for"] ? {"x-forwarded-for":req.headers["x-forwarded-for"]} : {})
      },
      body:JSON.stringify(req.body || {})
    });
    const cookie=upstream.headers.get("set-cookie");
    if(cookie) res.setHeader("Set-Cookie",cookie);
    res.setHeader("Cache-Control","no-store");
    res.status(upstream.status);
    res.setHeader("Content-Type",upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.send(await upstream.text());
  } catch(error) {
    console.error("Bootstrap proxy failed:",error);
    return res.status(502).json({success:false,error:"Não foi possível comunicar com o servidor."});
  }
}