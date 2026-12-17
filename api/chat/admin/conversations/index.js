export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  const workerUrl = process.env.CF_WORKER_URL;
  const proxySecret = process.env.WORKER_PROXY_SECRET;
  if (!workerUrl || !proxySecret) {
    return res.status(503).json({ success: false, error: "A API ainda não foi configurada no ambiente." });
  }

  const upstreamUrl = workerUrl.replace(/\\/$/, "") + "/api/chat/admin/conversations";
  const headers = { "x-vercel-proxy-secret": proxySecret };
  for (const name of ["cookie", "content-type", "user-agent", "x-forwarded-for"]) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }

  try {
    const init = { method: req.method, headers };
    if (!["GET", "HEAD"].includes(req.method)) {
      init.body = req;
      init.duplex = "half";
    }
    const upstream = await fetch(upstreamUrl, init);
    res.status(upstream.status);
    for (const name of ["content-type", "cache-control", "content-disposition", "x-content-type-options"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    return res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("Chat admin conversations proxy error:", error);
    return res.status(502).json({ success: false, error: "Não foi possível comunicar com o servidor do chat." });
  }
}
