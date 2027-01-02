function passwordPolicyError(value) {
  const password=String(value ?? "");
  if(Array.from(password).length<8)return "A nova senha precisa ter no mínimo 8 caracteres.";
  if(!/\p{Lu}/u.test(password))return "Inclua pelo menos uma letra maiúscula.";
  if(!/\p{Ll}/u.test(password))return "Inclua pelo menos uma letra minúscula.";
  if(!/\p{Nd}/u.test(password))return "Inclua pelo menos um número.";
  if(!/[\p{P}\p{S}]/u.test(password))return "Inclua pelo menos um caractere especial, como @, ! ou #.";
  return "";
}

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
  const payload = req.body || {};
  const args = Array.isArray(payload.args) ? payload.args : [];
  let passwordToValidate = null;
  if (method === "changePassword") {
    const currentPassword = String(args[0] ?? "");
    passwordToValidate = String(args[1] ?? "");
    if (currentPassword && currentPassword === passwordToValidate) {
      return res.status(400).json({ success:false, error:"A nova senha deve ser diferente da senha atual." });
    }
  }
  else if (method === "resetUserPassword" && !["unit_default", "standard_default"].includes(String(args[1] || "custom"))) passwordToValidate = String(args[2] ?? "");
  if (passwordToValidate !== null) {
    const passwordError = passwordPolicyError(passwordToValidate);
    if (passwordError) return res.status(400).json({ success:false, error:passwordError });
  }
  // Logout must not pass through the compatibility adapter's getSession lookup.
  // The main Worker already exposes /api/auth/logout, which invalidates only the
  // session cookie sent by this browser and is safe to call repeatedly.
  const logoutFront = String(payload.front || req.headers["x-app-front"] || "");
  if (method === "logoutSession" && !["units", "admin", "chat_admin", "master_unit"].includes(logoutFront)) {
    return res.status(400).json({ success:false, error:"Área de sessão inválida." });
  }
  const upstreamPath = method === "logoutSession"
    ? "/api/auth/logout"
    : "/api/compat/" + encodeURIComponent(method);
  const upstreamUrl = workerUrl.replace(/\/$/, "") + upstreamPath;
  try {
    const headers = { "content-type":"application/json", "x-vercel-proxy-secret":proxySecret };
    if (method === "logoutSession") {
      const cookieName = logoutFront === "chat_admin" ? "__Host-termo_chat_admin_session"
        : logoutFront === "master_unit" ? "__Host-termo_master_unit_session" : "__Host-termo_session";
      const sessionCookie = String(req.headers.cookie || "").split(";").map(part => part.trim()).find(part => {
        const separator = part.indexOf("=");
        return separator > 0 && part.slice(0, separator).trim() === cookieName;
      });
      if (sessionCookie) headers.cookie = sessionCookie;
      headers["x-app-front"] = logoutFront;
    } else {
      if (req.headers.cookie) headers.cookie = req.headers.cookie;
      if (req.headers["x-app-front"]) headers["x-app-front"] = req.headers["x-app-front"];
    }
    if (req.headers["user-agent"]) headers["user-agent"] = req.headers["user-agent"];
    if (req.headers["x-forwarded-for"]) headers["x-forwarded-for"] = req.headers["x-forwarded-for"];
    const upstream = await fetch(upstreamUrl, { method:"POST", headers, body:JSON.stringify(payload) });
    const raw = await upstream.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch {}
    // A central do chat aceita exclusivamente super_admin. Se a autenticação
    // retornar outro perfil, não propague o Set-Cookie: a sessão da unidade
    // ou do painel que já existe no navegador precisa permanecer intacta.
    if (method === "loginAdmin" && payload.front === "chat_admin" &&
        data && data.success && (!data.user || data.user.role !== "super_admin")) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(403).json({ success:false, error:"A Central do Chat é exclusiva da conta superadministradora." });
    }
    const setCookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [upstream.headers.get("set-cookie")].filter(Boolean);
    if (setCookies.length === 1) res.setHeader("Set-Cookie", setCookies[0]);
    else if (setCookies.length > 1) res.setHeader("Set-Cookie", setCookies);
    res.setHeader("Cache-Control", "no-store");
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.send(raw);
  } catch (error) {
    console.error("Cloudflare API proxy error:", error);
    return res.status(502).json({ success:false, error:"Não foi possível comunicar com o servidor." });
  }
}