// Fleet v0 runner tomoni (docs/saas/fleet-v0.md §2–§5, §4a): server hub'ga CHIQUVCHI WS orqali holatini yuboradi.
// Faqat CO_FLEET_HUB_URL va device token fayli (~/.config/claude-office/fleet.token: 0600, symlink emas) bo'lsa ishga
// tushadi; aks holda hech narsa qilmaydi. Protokol fleet/0 (be-1 bilan kelishilgan sim kontrakti):
//   runner -> hub: {t:"hello", v:3, proto:"fleet/0", runnerVersion, enter} (birinchi kadr; enterUrl hub CLI'da qayd etiladi),
//                  {t:"fleet-state", offices:[{office, name, agents:[{agentId, role, status, model}]}]} (o'zgarganda, debounce 1 s),
//                  {t:"heartbeat"} (15 s), {t:"login", reqId, code} | {t:"login", reqId, err}.
//   hub -> runner: yagona buyruq {t:"mint_login", reqId, office}; boshqa har qanday kadr e'tiborsiz + log.
// Ma'lumot poller'ning ichki holatidan ALLOWLIST bilan olinadi: pane, terminal, yo'l, branch, notif matni yuborilmaydi.
// Shu faylda createRemoteGate ham: CO_FLEET_REMOTE_ORIGIN — egasi so'rovlarini bitta tailscale serve manzilidan qabul qilish.
"use strict";

const { execFile } = require("child_process");
const { readToken } = require("./owner");
const { officeRepo } = require("./office-name");
const { normalizeIp } = require("./security");
const log = require("./log").createLogger("fleet");

const PROTO = "fleet/0";
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;      // 32 bayt base64url, padding yo'q (hub cli.js add)
const MAX_FRAME = 64 * 1024;                 // kadr chegarasi (ikki tomonga)
const MAX_OFFICES = 50;
const MAX_AGENTS = 64;
const RATE_WINDOW = 1100;                    // hub: 1 s oynada 2 kadrdan ko'p — uziladi; zaxira bilan 1.1 s
const RATE_MAX = 2;
const DEBOUNCE_MS = 1000;
const HEARTBEAT_MS = 15 * 1000;
const PING_MS = 30 * 1000;                   // WS ping; keyingi ping'gacha pong kelmasa — ulanish o'lik
const BACKOFF_MIN = 1000;
const BACKOFF_MAX = 60 * 1000;
const STABLE_MS = 30 * 1000;                 // shundan uzoq tirik bo'lgan ulanishdan keyin backoff boshidan
const DUP_HOLD_MS = 5 * 60 * 1000;           // 4409 (shu token boshqa joyda ulangan) dan keyin kutish
const TOKEN_CHECK_MS = 5 * 1000;             // 401/403/4401 dan keyin token faylini shu oraliqda o'qish (tarmoqsiz)
const REVOKED_RETRY_MS = 30 * 60 * 1000;     // 401/403/4401 dan keyin shu token bilan qayta urinish oralig'i
const HANDSHAKE_MS = 10 * 1000;
const MINT_PER_MIN = 5;
const IN_PER_SEC = 5;                        // hub'dan kiruvchi kadrlar: ortig'i tashlanadi
const STATUSES = new Set(["busy", "waiting", "idle", "off"]);
const AGENT_ID_RE = /^a_[0-9a-f]{16}$/;
const REQ_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

const str = (x, n) => (typeof x === "string" ? x.slice(0, n) : "");
const safeWord = (x) => (typeof x === "string" ? x.replace(/[^\w.:-]/g, "?").slice(0, 32) : typeof x);

// Hub URL: faqat wss://, yoki loopback'da ws:// (tailnet ichida ham ochiq matn yo'q). Yaroqsiz — null
function hubUrlOk(v) {
  let u;
  try { u = new URL(v); } catch { return null; }
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === "wss:") return u.href;
  if (u.protocol === "ws:" && LOOPBACK_HOSTS.has(u.hostname)) return u.href;
  return null;
}

// Ichki ofis holati -> fleet/0 ofis yozuvi (allowlist). st — poller.stateOf(sess) (null bo'lishi mumkin)
function officeEntry(sess, st) {
  const agents = [];
  for (const a of (st && Array.isArray(st.agents) ? st.agents : [])) {
    if (!a || typeof a !== "object" || typeof a.agentId !== "string" || !AGENT_ID_RE.test(a.agentId)) continue;
    agents.push({ agentId: a.agentId, role: str(a.role, 64), status: STATUSES.has(a.state) ? a.state : "off", model: str(a.model, 32) });
    if (agents.length >= MAX_AGENTS) break;
  }
  return { office: sess, name: officeRepo(sess).slice(0, 64), agents };
}

// offices — poller.offices(), stateOf — poller.stateOf. Kadr MAX_FRAME dan oshsa oxirgi ofislar tashlanadi
function buildState(offices, stateOf, warn = log.warn) {
  const list = (Array.isArray(offices) ? offices : []).filter((s) => typeof s === "string" && s).slice(0, MAX_OFFICES);
  const out = list.map((s) => officeEntry(s, stateOf(s)));
  let json = JSON.stringify({ t: "fleet-state", offices: out });
  if (Buffer.byteLength(json) > MAX_FRAME) {
    while (out.length && Buffer.byteLength(json) > MAX_FRAME) {
      out.pop();
      json = JSON.stringify({ t: "fleet-state", offices: out });
    }
    warn(`fleet: holat ${MAX_FRAME} baytdan katta — ${list.length - out.length} ofis yuborilmadi`);
  }
  return json;
}

// Qayta ulanish kutishi: 1 -> 60 s eksponensial, jitter [base/2, base]
const backoffDelay = (attempt, random = Math.random) => {
  const base = Math.min(BACKOFF_MAX, BACKOFF_MIN * 2 ** Math.min(attempt, 16));
  return Math.round(base / 2 + random() * (base / 2));
};

// hubUrl, tokenFile — config.FLEET; enter — CO_FLEET_ENTER=1; poller — state-poller; owner — createOwner() yoki false;
// notify(item) — ofis UI bildirishnomasi (notifs.add). WebSocket — `ws` klienti (testda soxta)
function createFleetLink({
  hubUrl, tokenFile, enter = false, runnerVersion = "", poller, owner = null, notify = () => {},
  WebSocket = require("ws"), now = Date.now, random = Math.random, warn = log.warn, info = log.info,
  setTimer = setTimeout, clearTimer = clearTimeout, backoff = (n) => backoffDelay(n, random), dupHold = DUP_HOLD_MS, tokenCheck = TOKEN_CHECK_MS, revokedRetry = REVOKED_RETRY_MS,
}) {
  const url = hubUrlOk(hubUrl);
  if (!hubUrl) return null;
  if (!url) {
    warn("fleet: CO_FLEET_HUB_URL faqat wss:// (yoki loopback'da ws://) bo'lishi kerak — fleet o'chiq");
    return null;
  }
  const loadToken = () => readToken(tokenFile, TOKEN_RE).token;
  // Fayl yo'q — juftlash kutiladi (npm run fleet:pair yozsa ≤ tokenCheck da ulanadi); buzuq fayl — fleet o'chiq
  try { loadToken(); } catch (e) {
    if (e.code !== "ENOENT") {
      warn(`fleet: token: ${e.message} — fleet o'chiq`);
      return null;
    }
  }

  let ws = null, stopped = false, attempt = 0, openedAt = 0;
  let authWarned = false;  // 401/403/4401 warn'i faqat birinchi marta (muvaffaqiyatli ulanishgacha)
  let missingTold = false; // "token fayli yo'q" xabari faqat birinchi marta
  let reconnectT = null, heartbeatT = null, pingT = null, debounceT = null, pumpT = null, alive = true;
  let queue = [];          // {kind, frame?} — "state" kadri yuborilish paytida quriladi (eng yangisi)
  let sentAt = [];         // oxirgi yuborilgan kadrlar vaqti (chiquvchi limit)
  let inAt = [];           // kiruvchi kadrlar vaqti
  let mints = [];          // mint_login vaqtlari (≤ MINT_PER_MIN / daq)
  let lastSent = null;     // oxirgi yuborilgan fleet-state JSON
  const vclients = new Map(); // sess -> poller'ning virtual klienti (ulanish ochiq paytida hamma ofis kuzatiladi)
  let root = null, syncQueued = false;

  const isOpen = () => !!ws && ws.readyState === 1;
  const stateJson = () => buildState(poller.offices(), poller.stateOf, warn);

  // ---- chiquvchi navbat: hub limiti (≤ 2 kadr / s) hech qachon oshmaydi
  function pump() {
    pumpT = null;
    while (isOpen() && queue.length) {
      const t = now();
      sentAt = sentAt.filter((x) => t - x < RATE_WINDOW);
      if (sentAt.length >= RATE_MAX) {
        pumpT = setTimer(pump, Math.max(1, RATE_WINDOW - (t - sentAt[0])));
        return;
      }
      const it = queue.shift();
      const frame = it.kind === "state" ? stateJson() : it.frame;
      if (it.kind === "state") {
        if (frame === lastSent && !it.force) continue;
        lastSent = frame;
      }
      try { ws.send(frame); } catch (e) { warn(`fleet: send: ${e.message}`); return; }
      sentAt.push(t);
    }
  }
  function enqueue(kind, obj, { front = false, force = false } = {}) {
    if (kind === "state") {
      const q = queue.find((x) => x.kind === "state");
      if (q) { q.force = q.force || force; return; }
    }
    const it = { kind, force, frame: obj ? JSON.stringify(obj) : null };
    // front: hello va oldingi javoblardan keyin, holat/heartbeat'dan oldin (javoblar tartibi saqlanadi)
    if (front) {
      let i = 0;
      while (i < queue.length && (queue[i].kind === "hello" || queue[i].kind === kind)) i++;
      queue.splice(i, 0, it);
    } else queue.push(it);
    if (!pumpT) pump();
  }

  // ---- holat: poller'dagi virtual klientlar (poller faqat obunachisi bor ofislarni o'qiydi)
  function markDirty() {
    if (debounceT || !isOpen()) return;
    if (stateJson() === lastSent) return;
    debounceT = setTimer(() => { debounceT = null; enqueue("state"); }, DEBOUNCE_MS);
  }
  function vclient(sess) {
    // poller xabari (holat o'zgardi / ro'yxat o'zgardi) — faqat signal; matni ishlatilmaydi
    return { ws: { readyState: 1, send: onPollerSend }, office: sess, v: 3, visible: true, guest: false, fleet: true };
  }
  function onPollerSend() {
    if (syncQueued) return;
    syncQueued = true;
    setImmediate(() => { syncQueued = false; if (isOpen()) { reconcile(); markDirty(); } });
  }
  function reconcile() {
    const list = poller.offices().slice(0, MAX_OFFICES);
    for (const [sess, c] of vclients) if (!list.includes(sess)) { poller.unsubscribe(c); vclients.delete(sess); }
    for (const sess of list) {
      if (vclients.has(sess)) continue;
      const c = vclient(sess);
      vclients.set(sess, c);
      Promise.resolve(poller.subscribe(c, sess)).catch(() => {});
    }
  }
  function attach() {
    root = vclient(null); // ro'yxat o'zgarishini (va 0 ofisni) kuzatish uchun
    Promise.resolve(poller.subscribe(root, null)).catch(() => {});
    reconcile();
  }
  function detach() {
    if (root) poller.unsubscribe(root);
    root = null;
    for (const c of vclients.values()) poller.unsubscribe(c);
    vclients.clear();
  }

  // ---- hub buyruqlari
  function mintLogin(m) {
    const reqId = m.reqId;
    if (typeof reqId !== "string" || !REQ_ID_RE.test(reqId)) return warn("fleet: mint_login reqId yaroqsiz — e'tiborsiz");
    const office = typeof m.office === "string" ? m.office : "";
    const reply = (extra) => enqueue("login", { t: "login", reqId, ...extra }, { front: true });
    if (!enter) {
      info(`fleet: mint_login rad etildi (CO_FLEET_ENTER=1 emas) reqId=${reqId}`);
      return reply({ err: "disabled" });
    }
    if (!office || !poller.offices().includes(office)) {
      warn(`fleet: mint_login noma'lum ofis reqId=${reqId}`);
      return reply({ err: "office" });
    }
    const t = now();
    mints = mints.filter((x) => t - x < 60 * 1000);
    if (mints.length >= MINT_PER_MIN) {
      warn(`fleet: mint_login limit (${MINT_PER_MIN}/daq) office=${office} reqId=${reqId}`);
      return reply({ err: "rate" });
    }
    if (!owner || typeof owner.mintCode !== "function") return reply({ err: "owner" });
    mints.push(t);
    const code = owner.mintCode();
    // lokal iz (kodsiz) va ofis UI'da bildirishnoma — masofadan egasi huquqi berildi (security M1)
    info(`fleet: mint_login office=${office} reqId=${reqId} — egasi kirish kodi hub'ga berildi`, { office, reqId });
    try {
      notify({
        ts: t / 1000, sess: office, office, role: "", kind: "error", warn: false,
        msg: "Fleet hub orqali egasi kirish kodi berildi (masofadan \"Kirish\")",
      });
    } catch (e) { warn(`fleet: bildirishnoma: ${e.message}`); }
    reply({ code });
  }

  function onMessage(data, isBinary) {
    const t = now();
    inAt = inAt.filter((x) => t - x < 1000);
    if (inAt.length >= IN_PER_SEC) return; // hub sekundiga IN_PER_SEC dan ko'p yubormaydi — ortig'i jim tashlanadi
    inAt.push(t);
    let m;
    try { m = isBinary ? null : JSON.parse(String(data)); } catch { m = null; }
    if (!m || typeof m !== "object" || Array.isArray(m)) return warn("fleet: hub kadri JSON obyekt emas — e'tiborsiz");
    if (m.t === "mint_login") return mintLogin(m);
    warn(`fleet: hub kadri t=${safeWord(m.t)} — e'tiborsiz`);
  }

  // ---- ulanish
  function clearTimers() {
    for (const t of [heartbeatT, pingT, debounceT, pumpT]) if (t) clearTimer(t);
    heartbeatT = pingT = debounceT = pumpT = null;
  }
  function schedule(minDelay = 0) {
    if (stopped || reconnectT) return;
    const d = Math.max(backoff(attempt++), minDelay);
    reconnectT = setTimer(() => { reconnectT = null; connect(); }, d);
  }
  // 401/403/4401: token yaroqsiz — shu token bilan faqat har revokedRetry da bir urinish; fayl o'zgarsa darhol ulanadi
  function waitNewToken(bad) {
    const retryAt = now() + revokedRetry;
    const next = () => setTimer(check, Math.max(0, Math.min(tokenCheck, retryAt - now())));
    const check = () => {
      reconnectT = null;
      if (stopped) return;
      let t = null;
      try { t = loadToken(); } catch {}
      if (t && t !== bad) {
        info("fleet: token fayli yangilandi — qayta ulanish");
        attempt = 0;
        return connect();
      }
      if (now() >= retryAt) return connect();
      reconnectT = next();
    };
    reconnectT = next();
  }
  function connect() {
    if (stopped) return;
    let token;
    try { token = loadToken(); } catch (e) {
      if (e.code === "ENOENT") {
        if (!missingTold) info(`fleet: ${tokenFile} yo'q — juftlash kutilmoqda (npm run fleet:pair), fayl paydo bo'lsa ulanadi`);
        missingTold = true;
        return waitNewToken(null);  // tarmoqsiz: faylni tokenCheck da o'qiydi
      }
      warn(`fleet: token: ${e.message} — keyinroq qayta urinish`);
      return schedule();
    }
    let sock;
    try {
      // TLS tekshiruvi standart (rejectUnauthorized o'zgartirilmaydi); token faqat sarlavhada, URL'da emas
      sock = new WebSocket(url, { headers: { Authorization: `Bearer ${token}` }, maxPayload: MAX_FRAME, handshakeTimeout: HANDSHAKE_MS, followRedirects: false });
    } catch (e) {
      warn(`fleet: ulanish: ${e.message}`);
      return schedule();
    }
    ws = sock;
    let authFail = false;    // HTTP 401/403 qo'l siqishda
    sock.on("open", () => {
      if (ws !== sock) return;
      openedAt = now();
      alive = true;
      authWarned = false;
      missingTold = false;
      queue = [];
      sentAt = [];
      lastSent = null;
      info(`fleet: hub'ga ulandi (${new URL(url).host})`);
      enqueue("hello", { t: "hello", v: 3, proto: PROTO, runnerVersion: String(runnerVersion), enter: !!enter });
      enqueue("state", null, { force: true });
      attach();
      heartbeatT = setInterval(() => enqueue("heartbeat", { t: "heartbeat" }), HEARTBEAT_MS);
      pingT = setInterval(() => {
        if (!alive) { warn("fleet: hub javob bermayapti (pong yo'q) — qayta ulanish"); return sock.terminate(); }
        alive = false;
        try { sock.ping(); } catch {}
      }, PING_MS);
    });
    sock.on("pong", () => { alive = true; });
    sock.on("message", (data, isBinary) => { if (ws === sock) onMessage(data, isBinary); });
    sock.on("error", (e) => {
      if (/Unexpected server response: 40[13]\b/.test(e.message)) authFail = true;
      warn(`fleet: hub: ${e.message}`);
    });
    sock.on("close", (code) => {
      if (ws !== sock) return;
      ws = null;
      clearTimers();
      detach();
      queue = [];
      if (openedAt && now() - openedAt >= STABLE_MS) attempt = 0;
      openedAt = 0;
      if (code === 4401 || authFail) {
        if (!authWarned) warn(`fleet: hub tokenni ${code === 4401 ? "bekor qilgan (4401)" : "qabul qilmadi (HTTP 401/403)"} — token fayli almashtirilsa darhol, aks holda har ${Math.round(revokedRetry / 60000)} daq da bir marta qayta urinadi`);
        authWarned = true;
        return waitNewToken(token);
      }
      if (code === 4409) {
        warn(`fleet: shu token bilan boshqa joydan ulanilgan (4409) — bitta token ikki mashinada ishlatilmasin; ${Math.round(dupHold / 60000)} daq dan keyin qayta urinish`);
        return schedule(dupHold);
      }
      info(`fleet: hub ulanishi yopildi (${code})`);
      schedule();
    });
  }

  function start() { connect(); return api; }
  function stop() {
    stopped = true;
    if (reconnectT) clearTimer(reconnectT);
    reconnectT = null;
    clearTimers();
    detach();
    const s = ws;
    ws = null;
    if (s) try { s.close(1000); } catch {}
  }
  const api = { start, stop, connected: isOpen, stats: () => ({ connected: isOpen(), attempt, offices: vclients.size }) };
  return api;
}

// ---- CO_FLEET_REMOTE_ORIGIN (security H2): egasi so'rovlari faqat bitta tailscale serve manzilidan.
// Yoqilmaydi: origin yo'q (sukut), mehmon rejimi, HOST 127.0.0.1 emas, egasi tokeni o'chiq, login berilmagan, origin
// noto'g'ri. Funnel holati ishga tushishda va har FUNNEL_EVERY da tekshiriladi: aniqlansa yoki tekshirib bo'lmasa — o'chiq.
const FUNNEL_EVERY = 60 * 1000;
const LOOPBACK_IPS = new Set(["127.0.0.1", "::1"]);

// Log uchun: "dev@example.com" -> "d***@example.com" (login to'liq yozilmaydi)
const maskLogin = (v) => { const [u, d] = String(v).split("@"); return `${u.slice(0, 1)}***${d !== undefined ? `@${d}` : ""}`; };

function originOk(v) {
  let u;
  try { u = new URL(v); } catch { return null; }
  if (u.protocol !== "https:" || u.origin !== v) return null; // aynan "https://<host>[:<port>]", yo'l/so'rovsiz
  return u;
}

// `tailscale funnel status --json` -> ServeConfig; AllowFunnel["<host>:<port>"] === true — shu manzil internetga ochiq
function funnelOn(cfg, u) {
  const af = cfg && typeof cfg === "object" && cfg.AllowFunnel;
  if (!af || typeof af !== "object") return false;
  const port = u.port || "443";
  return Object.keys(af).some((k) => af[k] === true && (k === `${u.hostname}:${port}` || k.endsWith(`:${port}`)));
}

function defaultFunnelStatus(cmd) {
  return () => new Promise((resolve, reject) => {
    execFile(cmd, ["funnel", "status", "--json"], { timeout: 5000, maxBuffer: 1 << 20 }, (err, out) => {
      if (err) return reject(err);
      try { resolve(JSON.parse(out || "{}")); } catch (e) { reject(e); }
    });
  });
}

function createRemoteGate({
  origin, ownerLogin, host, guest = false, ownerEnabled = true, tailscaleCmd = "tailscale",
  funnelStatus = null, warn = log.warn, info = log.info, everyMs = FUNNEL_EVERY,
}) {
  if (!origin) return null;
  const off = (why) => { warn(`fleet: CO_FLEET_REMOTE_ORIGIN o'chiq — ${why}`); return null; };
  if (guest) return off("mehmon serverida ishlatilmaydi");
  if (host !== "127.0.0.1") return off("server HOST 127.0.0.1 emas");
  if (!ownerEnabled) return off("egasi tokeni o'chiq (OFFICE_OWNER_TOKEN=off)");
  if (!ownerLogin) return off("CO_FLEET_OWNER_LOGIN berilmagan (majburiy)");
  const u = originOk(origin);
  if (!u) return off("faqat https://<host>[:<port>] shaklida (yo'l/so'rovsiz)");
  const status = funnelStatus || defaultFunnelStatus(tailscaleCmd);
  const wantLogin = ownerLogin.toLowerCase(); // login (email) katta-kichik harfga sezgir emas
  let active = false, timer = null, stopped = false, lastWhy = "";

  async function check() {
    let why = "";
    try { if (funnelOn(await status(), u)) why = "Funnel yoqilgan (internetga ochiq)"; } catch (e) { why = `funnel holati tekshirilmadi (${e.message})`; }
    if (stopped) return active;
    const was = active;
    active = !why;
    if (why && why !== lastWhy) warn(`fleet: masofaviy kirish o'chiq — ${why}`);
    if (!was && active) info(`fleet: masofaviy kirish yoqildi: ${u.origin} (login ${maskLogin(ownerLogin)})`);
    lastWhy = why;
    return active;
  }
  const ready = check();
  timer = setInterval(check, everyMs);
  if (timer.unref) timer.unref();

  const header = (req, name) => {
    const v = req.headers[name];
    return typeof v === "string" ? v : null;
  };
  // needOrigin — POST va WS uchun Origin majburiy (GET navigatsiyada brauzer Origin yubormaydi; bo'lsa aniq teng bo'lsin)
  function allows(req, { needOrigin = false } = {}) {
    if (!active || !req || !req.headers || !req.socket) return false;
    if (!LOOPBACK_IPS.has(normalizeIp(req.socket.remoteAddress))) return false;    // faqat lokal tailscaled proxy
    if (req.headers["tailscale-funnel-request"] !== undefined) return false;        // Funnel orqali kelgan
    const login = header(req, "tailscale-user-login");
    if (!login || login.toLowerCase() !== wantLogin) return false;
    if (header(req, "host") !== u.host) return false;
    const xfh = req.headers["x-forwarded-host"];
    if (xfh !== undefined && xfh !== u.host) return false;
    const o = req.headers.origin;
    if (o === undefined ? needOrigin : o !== u.origin) return false;
    return true;
  }
  return { allows, origin: u.origin, ready, check, active: () => active, stop: () => { stopped = true; clearInterval(timer); } };
}

module.exports = {
  createFleetLink, createRemoteGate, buildState, maskLogin, officeEntry, backoffDelay, hubUrlOk, originOk, funnelOn,
  TOKEN_RE, MAX_FRAME, MAX_OFFICES, MAX_AGENTS, DEBOUNCE_MS, HEARTBEAT_MS, MINT_PER_MIN, PROTO,
};
