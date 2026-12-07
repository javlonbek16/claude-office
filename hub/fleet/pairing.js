"use strict";
// Qurilma juftlash (RFC 8628 device flow): noutbuk start qiladi va XXXX-XXXX kodni ko'rsatadi -> admin shu kodni (ro'yxatdan emas,
// noutbuk ekranidan) terib tasdiqlaydi -> noutbuk poll'da tokenni BIR marta oladi, registry qatori shu paytda yaratiladi.
// Holatlar: pending -> approved -> consumed (o'chiriladi) | denied | expired. Xotirada faqat xeshlar: device_code va user_code saqlanmaydi.
// Har funksiya {status, body} qaytaradi; HTTP (server.js) faqat yo'naltiradi.
const crypto = require("crypto");
const { checkName, validateEnterUrl } = require("./registry");
const { createLimiter } = require("./admin");

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";   // 0 O 1 I L U yo'q (adashmasin)
const USER_RE = new RegExp(`^[${ALPHABET}]{8}$`);
const DEVICE_RE = /^[A-Za-z0-9_-]{43}$/;
const WINDOW = 60 * 1000;
const DEFAULTS = {
  interval: 5,            // poll oralig'i (s); erta poll'da +5
  expiresIn: 600,         // juftlash umri (s)
  perIpPerMin: 5,         // start: IP boshiga minutiga
  maxLive: 16,            // tirik (pending | approved) juftlashlar
  maxLivePerIp: 3,        // bitta IP'dan tirik juftlashlar (16 slotni bir necha IP band qilolmasin)
  pollFailsPerMin: 10,    // noma'lum device_code: IP boshiga minutiga
  wrongCodePerMin: 5,     // approve/deny'da noto'g'ri user_code (admin va panel umumiy)
};

const sha = (x) => crypto.createHash("sha256").update(String(x)).digest("hex");
const reply = (status, body) => ({ status, body });

// 8 belgi, rad etish usuli: 240 = 30 * 8 dan katta bayt tashlanadi (modul og'ishi yo'q)
function newUserCode() {
  let s = "";
  while (s.length < 8) {
    for (const b of crypto.randomBytes(8)) if (b < 240 && s.length < 8) s += ALPHABET[b % ALPHABET.length];
  }
  return s;
}

// Foydalanuvchi kiritgani: bo'sh joy va "-" olib tashlanadi, katta harf; aks holda null
function normUser(input) {
  if (typeof input !== "string" || input.length > 32) return null;
  const c = input.replace(/[\s-]/g, "").toUpperCase();
  return USER_RE.test(c) ? c : null;
}

// Kalit (IP) boshiga oynadagi hodisalar; xarita 1000 kalitdan oshsa tozalanadi (cheksiz o'smasin)
function perKey({ now, max, windowMs = WINDOW }) {
  const m = new Map();
  const live = (k) => {
    const t = now();
    const a = (m.get(k) || []).filter((x) => t - x < windowMs);
    if (a.length) m.set(k, a); else m.delete(k);
    return a;
  };
  return {
    limited: (k) => live(k).length >= max,
    hit(k) {
      if (m.size > 1000) m.clear();
      m.set(k, [...live(k), now()]);
    },
  };
}

// writer — hub'ning registry yozuvchisi (add/revoke/setEnterUrl); registry — hub o'quvchisi (check/list)
function createPairing({ now = Date.now, writer, registry, audit = () => {}, verificationUri = () => "/fleet/", opts = {} }) {
  const o = { ...DEFAULTS, ...opts };
  const recs = new Map();     // sha256(device_code) -> yozuv
  const byUser = new Map();   // sha256(user_code) -> sha256(device_code)
  const starts = perKey({ now, max: o.perIpPerMin });
  const pollFails = perKey({ now, max: o.pollFailsPerMin });
  const wrongCodes = createLimiter({ now, max: o.wrongCodePerMin, windowMs: WINDOW });

  const isLive = (r, t) => r.expiresAt > t && (r.status === "pending" || r.status === "approved");
  function drop(dh) {
    const r = recs.get(dh);
    if (!r) return;
    recs.delete(dh);
    if (byUser.get(r.userHash) === dh) byUser.delete(r.userHash);
  }
  // Muddati o'tgani yana expiresIn davomida turadi (poll "expired_token" ni ko'rsin), hisoblarga kirmaydi; keyin o'chadi
  function sweep() {
    const t = now();
    for (const [dh, r] of recs) if (r.expiresAt + o.expiresIn * 1000 <= t) drop(dh);
  }
  const liveCount = (ip) => {
    const t = now();
    let n = 0;
    for (const r of recs.values()) if (isLive(r, t) && (ip === undefined || r.ip === ip)) n++;
    return n;
  };
  // Tasdiqlangan, hali olinmagan juftlash nomni band qiladi (admin add ham shu nomni ololmaydi)
  function reserved(name) {
    const t = now();
    for (const r of recs.values()) if (r.status === "approved" && r.expiresAt > t && r.approval.name === name) return true;
    return false;
  }
  const nameActive = (name) => {
    registry.check();
    return registry.list().some((d) => d.name === name);
  };

  function start({ ip, name }) {
    sweep();
    const requestedName = name == null ? null : name;
    if (requestedName !== null) {
      try { checkName(requestedName); } catch { return reply(400, { error: "invalid_request" }); }
    }
    if (starts.limited(ip)) {
      audit("pair-start", { ip, name: requestedName, result: "rate" });
      return reply(429, { error: "rate" });
    }
    starts.hit(ip);
    if (liveCount(ip) >= o.maxLivePerIp) {
      audit("pair-start", { ip, name: requestedName, result: "rate-live" });
      return reply(429, { error: "rate" });
    }
    if (liveCount() >= o.maxLive) {
      audit("pair-start", { ip, name: requestedName, result: "busy" });
      return reply(503, { error: "busy" });
    }
    const deviceCode = crypto.randomBytes(32).toString("base64url");
    let userCode, userHash;
    do { userCode = newUserCode(); userHash = sha(userCode); } while (byUser.has(userHash));
    const t = now(), dh = sha(deviceCode);
    recs.set(dh, {
      userHash, hint: `${userCode.slice(0, 2)}**-**${userCode.slice(6)}`, ip, requestedName,
      createdAt: t, expiresAt: t + o.expiresIn * 1000, interval: o.interval, lastPollAt: null, status: "pending", approval: null,
    });
    byUser.set(userHash, dh);
    audit("pair-start", { ip, name: requestedName, result: "ok" });
    return reply(200, {
      device_code: deviceCode, user_code: `${userCode.slice(0, 4)}-${userCode.slice(4)}`,
      interval: o.interval, expires_in: o.expiresIn, verification_uri: verificationUri(),
    });
  }

  function poll({ ip, deviceCode }) {
    sweep();
    const dh = typeof deviceCode === "string" && DEVICE_RE.test(deviceCode) ? sha(deviceCode) : null;
    const r = dh && recs.get(dh);
    if (!r) {
      if (pollFails.limited(ip)) return reply(429, { error: "rate" });
      pollFails.hit(ip);
      return reply(400, { error: "invalid_grant" });
    }
    const t = now();
    if (r.expiresAt <= t) {
      drop(dh);
      audit("pair-poll", { name: r.requestedName, result: "expired" });
      return reply(400, { error: "expired_token" });
    }
    const early = r.lastPollAt !== null && t < r.lastPollAt + r.interval * 1000;
    r.lastPollAt = t;
    if (early) {
      r.interval += 5;
      return reply(400, { error: "slow_down", interval: r.interval });
    }
    if (r.status === "denied") {
      drop(dh);
      audit("pair-poll", { name: r.requestedName, result: "denied" });
      return reply(400, { error: "access_denied" });
    }
    if (r.status === "pending") return reply(400, { error: "authorization_pending" });
    // approved -> consumed: yozuv shu sinxron qadamda o'chadi — ikkinchi poll invalid_grant oladi, token ikki marta berilmaydi
    drop(dh);
    const { name, enterUrl } = r.approval;
    if (nameActive(name)) {
      audit("pair-poll", { name, result: "name-conflict" });
      return reply(400, { error: "access_denied" });
    }
    let dev;
    try { dev = writer.add(name, { enterUrl }); } catch {
      audit("pair-poll", { name, result: "error" });
      return reply(400, { error: "access_denied" });
    }
    audit("pair-poll", { deviceId: dev.id, name, result: "consumed" });
    return reply(200, { token: dev.token, device_id: dev.id, name });
  }

  // Faqat tirik pending yozuv; boshqasi (noma'lum, muddati o'tgan, allaqachon hal qilingan) — noto'g'ri kod
  function findPending(userCode) {
    const uc = normUser(userCode);
    const dh = uc && byUser.get(sha(uc));
    const r = dh && recs.get(dh);
    return r && r.status === "pending" && r.expiresAt > now() ? r : null;
  }
  // To'g'ri kod limiter'dan o'tadi; noto'g'rilari minutiga wrongCodePerMin, keyin 429
  function wrongCode(event, via) {
    if (wrongCodes.limited()) {
      audit(event, { result: "rate", via });
      return reply(429, { error: "rate" });
    }
    wrongCodes.fail();
    audit(event, { result: "not-found", via });
    return reply(404, { error: "not-found" });
  }

  function approve({ userCode, name, enterUrl, via }) {
    sweep();
    let origin = null;
    try {
      checkName(name);
      origin = enterUrl == null ? null : validateEnterUrl(enterUrl);
    } catch (e) { return reply(400, { error: "invalid", message: e.message }); }
    const r = findPending(userCode);
    if (!r) return wrongCode("pair-approve", via);
    if (nameActive(name) || reserved(name)) {
      audit("pair-approve", { name, ip: r.ip, result: "conflict", via });
      return reply(409, { error: "exists", message: `"${name}" nomli qurilma allaqachon bor yoki tasdiqlangan juftlashda band` });
    }
    r.status = "approved";
    r.approval = { name, enterUrl: origin };
    audit("pair-approve", { name, ip: r.ip, result: "ok", via });
    return reply(200, { name, ip: r.ip });
  }

  function deny({ userCode, via }) {
    sweep();
    const r = findPending(userCode);
    if (!r) return wrongCode("pair-deny", via);
    r.status = "denied";
    audit("pair-deny", { ip: r.ip, result: "ok", via });
    return reply(200, { ok: true });
  }

  // To'liq user_code hech qachon (u saqlanmaydi ham): admin kodni noutbuk ekranidan teradi
  function pending() {
    sweep();
    const t = now();
    const rows = [...recs.values()].filter((r) => r.expiresAt > t).sort((a, b) => a.createdAt - b.createdAt).map((r) => ({
      hint: r.hint, ip: r.ip, name: r.requestedName, ageSec: Math.floor((t - r.createdAt) / 1000),
      expiresInSec: Math.ceil((r.expiresAt - t) / 1000), status: r.status,
    }));
    return reply(200, { pending: rows });
  }

  return { start, poll, approve, deny, pending, reserved };
}

module.exports = { createPairing, normUser, ALPHABET, DEFAULTS };
