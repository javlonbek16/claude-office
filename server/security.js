'use strict';
// Xavfsizlik yordamchilari: pane allowlist va proxy ortidagi klient IP.
// Sof modul — faqat Node built-in, boshqa server/* modullariga bog'liq emas.

const net = require('net');

const PANE_RE = /^%\d+$/;

// pane joriy ofisning agentlari yoki servislari ro'yxatida bormi.
// state: office lastState {agents:[{pane}], services:[{pane}]}; noto'g'ri shakl → false.
function isOfficePane(state, pane) {
  if (typeof pane !== 'string' || !PANE_RE.test(pane)) return false;
  if (!state || typeof state !== 'object') return false;
  for (const key of ['agents', 'services']) {
    const list = state[key];
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (it && typeof it === 'object' && it.pane === pane) return true;
    }
  }
  return false;
}

// "::ffff:1.2.3.4" → "1.2.3.4", bo'shliqlar olib tashlanadi.
function normalizeIp(addr) {
  if (typeof addr !== 'string') return '';
  let a = addr.trim();
  if (/^::ffff:/i.test(a) && net.isIPv4(a.slice(7))) a = a.slice(7);
  return a;
}

// trustProxy: IP massivi yoki vergul bilan ajratilgan satr (masalan OFFICE_TRUSTED_PROXY).
function trustedSet(trustProxy) {
  let list = [];
  if (Array.isArray(trustProxy)) list = trustProxy;
  else if (typeof trustProxy === 'string') list = trustProxy.split(',');
  const set = new Set();
  for (const x of list) {
    const ip = normalizeIp(x);
    if (ip && net.isIP(ip)) set.add(ip);
  }
  return set;
}

// Klient IP. Ishonchli proxy bo'lmasa X-Forwarded-For umuman hisobga olinmaydi (spoofing).
// Ishonchli proxy bo'lsa XFF o'ngdan chapga yuriladi, ishonchli yozuvlar o'tkazib yuboriladi.
function clientIp(req, opts = {}) {
  const remote = normalizeIp(req && req.socket && req.socket.remoteAddress);
  const trusted = trustedSet(opts && opts.trustProxy);
  if (!remote || !trusted.has(remote)) return remote;

  let xff = req.headers && req.headers['x-forwarded-for'];
  if (Array.isArray(xff)) xff = xff.join(',');
  if (typeof xff !== 'string' || !xff.trim()) return remote;

  // O'ngdan chapga: ishonchli yozuvlar o'tkaziladi, birinchi ishonchsiz to'g'ri IP — klient.
  // Undan oldin buzilgan yozuv chiqsa — o'ngdagi oxirgi ko'rilgan yozuv (yoki remote). Chapdagi qism
  // hujumchi nazoratida, shuning uchun u yerdagi axlat natijani umumiy proxy IP'siga tushira olmaydi.
  const entries = xff.split(',').map(normalizeIp);
  let last = remote;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (!e || !net.isIP(e)) return last;
    if (!trusted.has(e)) return e;
    last = e;
  }
  return last;
}

// So'rov to'g'ridan-to'g'ri shu kompyuterdan: proxy sarlavhalari yo'q va Host aynan 127.0.0.1/localhost/[::1]:<port>.
// Lokal reverse proxy (Tailscale Funnel va h.k.) orqali kelgan so'rov terminalga yetmasin.
// port — server porti (berilmasa so'rov kelgan lokal port)
const PROXY_HEADERS = new Set(["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "x-real-ip", "via"]);
const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];
function isLocalRequest(req, port = req && req.socket && req.socket.localPort) {
  if (!req || !req.headers) return false;
  if (Object.keys(req.headers).some((h) => PROXY_HEADERS.has(h) || h.startsWith("x-forwarded-") || h.startsWith("tailscale-"))) return false;
  const m = /^(127\.0\.0\.1|localhost|\[::1\]):(\d+)$/.exec(typeof req.headers.host === "string" ? req.headers.host : "");
  return !!m && port != null && m[2] === String(port);
}

// WS Origin: yo'q (brauzer emas) yoki aynan http://<lokal host>:<port>
function isLocalOrigin(origin, port) {
  return !origin || LOCAL_HOSTS.some((h) => origin === `http://${h}:${port}`);
}

module.exports = {
  isOfficePane,
  paneAllowed: isOfficePane,
  clientIp,
  normalizeIp,
  isLocalRequest,
  isLocalOrigin,
  PROXY_HEADERS,
};
