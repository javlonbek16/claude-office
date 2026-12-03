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

  const entries = xff.split(',').map(normalizeIp);
  for (const e of entries) {
    if (!e || !net.isIP(e)) return remote; // buzilgan yozuv
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    if (!trusted.has(entries[i])) return entries[i];
  }
  return entries[0];
}

module.exports = {
  isOfficePane,
  paneAllowed: isOfficePane,
  clientIp,
  normalizeIp,
};
