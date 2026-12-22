const CHAT_NAMES = { units: "__Host-termo_chat_service_unit", chat_admin: "__Host-termo_chat_service_admin" };
const APP_NAMES = { units: "__Host-termo_session", chat_admin: "__Host-termo_chat_admin_session" };
function pickCookie(req, name) {
  if (!name) return "";
  return String(req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith(name + "=")) || "";
}
function chatCookieHeader(req, front) { return pickCookie(req, CHAT_NAMES[front]); }
function applicationCookieHeader(req, front) { return pickCookie(req, APP_NAMES[front]); }
module.exports = { chatCookieHeader, applicationCookieHeader };
