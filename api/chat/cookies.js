const CHAT_NAMES = { units: "__Host-termo_chat_service_unit", chat_admin: "__Host-termo_chat_service_admin" };
const APP_NAMES = { units: "__Host-termo_session", chat_admin: "__Host-termo_chat_admin_session" };
function pickCookie(req, name) {
  if (!name) return '';
  return String(req.headers && req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '=')) || '';
}
function chatCookieHeader(req, front) { return pickCookie(req, CHAT_NAMES[front]); }
function applicationCookieHeader(req, front) { return pickCookie(req, APP_NAMES[front]); }
function queryValue(req, name) {
  const supplied = req.query && req.query[name];
  if (typeof supplied === 'string') return supplied;
  if (Array.isArray(supplied) && typeof supplied[0] === 'string') return supplied[0];
  try { return new URL(String(req.url || '/'), 'https://app.invalid').searchParams.get(name) || ''; }
  catch (_) { return ''; }
}
function resolveChatFront(req) {
  const headers = req.headers || {};
  const valid = value => value === 'units' || value === 'chat_admin';
  const explicit = String(headers['x-chat-front'] || '');
  if (valid(explicit)) return explicit;
  const appFront = String(headers['x-app-front'] || '');
  if (valid(appFront)) return appFront;
  const queryFront = String(queryValue(req, 'front') || '');
  if (valid(queryFront)) return queryFront;
  const referer = String(headers.referer || headers.referrer || '');
  if (referer) {
    try {
      const path = new URL(referer, 'https://app.invalid').pathname;
      if (/(^|\/)chat(?:\/|$)/i.test(path)) return 'chat_admin';
      if (/(^|\/)(?:unidades|login)(?:\/|$)/i.test(path)) return 'units';
    } catch (_) {}
  }
  if (pickCookie(req, CHAT_NAMES.chat_admin) || pickCookie(req, APP_NAMES.chat_admin)) return 'chat_admin';
  if (pickCookie(req, CHAT_NAMES.units) || pickCookie(req, APP_NAMES.units)) return 'units';
  return '';
}
module.exports = { chatCookieHeader, applicationCookieHeader, resolveChatFront };
