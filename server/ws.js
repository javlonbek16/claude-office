// WebSocket: ulanishlar, xabarlarni marshrutlash, klient holati, bildirishnoma broadcast'i.
// Klient: { ws, office, v: 1|2, visible, guest, mirror, chosen }. v2 klient {t:"hello", v:2} yuboradi; yubormagani v1.
"use strict";

const path = require("path");
const { WebSocketServer } = require("ws");
const config = require("./config");
const security = require("./security");
const { isOfficePane, isLocalRequest, isLocalOrigin } = security;
const log = require("./log").createLogger("ws");
const { validateClientFrame } = require("./ws-validate");
const { sidFromReq, NOOP } = require("./guest-audit");

// Mehmon faqat ofislar orasida o'tadi (va ko'rinish/versiya xabarlari)
const GUEST_OK = new Set(["office", "hello", "visibility"]);
// Rad etilgan kadr logi: klient boshiga 10 s da ko'pi bilan bitta, har sabab bir marta (ko'pi bilan REJECT_REASONS xil)
const REJECT_WARN_MS = 10000;
const REJECT_REASONS = 16;
// answer_permission maydoni tekshiruvdan o'tmasa — permission-result xato kodi (pane alohida, authorizePane bilan)
const PERM_FIELD_ERR = new Map([["id", "stale"], ["choice", "choice"], ["confirm", "choice"]]);

// Papka yo'li: "~/x", "/abs/x" yoki uy papkasiga nisbatan ("Desktop/x")
function normalizeDir(d, home) {
  d = d.trim();
  return d.startsWith("~") ? path.join(home, d.slice(1)) : path.isAbsolute(d) ? d : path.join(home, d);
}

// Yangi bildirishnomalar: v2 klientga faqat yangilari, v1 klientga (va rotate'da hammaga) to'liq ro'yxat
function broadcastNotifs(clients, change, items) {
  let full = null, add = null;
  for (const c of clients) {
    if (c.guest || !c.ws || c.ws.readyState !== 1) continue;
    if (c.v >= 2 && !change.reset) c.ws.send((add ||= JSON.stringify({ t: "notif-add", items: change.added })));
    else c.ws.send((full ||= JSON.stringify({ t: "notifs", items })));
  }
}

// Mehmon WS: Origin sahifa bilan bir xil host'dan. URL bo'lmagan Origin ("null", "%%%") — rad, throw qilmaydi
function sameHostOrigin(origin, host) {
  if (!origin) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

function createRouter({ guest = false, home, poller, actions, answerPermission = null, warn = log.warn, now = Date.now }) {
  // permission-result'da klientga qaytariladigan qiymat: faqat qisqa satr
  const echo = (x) => (typeof x === "string" && x.length <= 64 ? x : null);
  const short = (x, n) => typeof x === "string" && x.length > 0 && x.length <= n;
  // Logga klient satri: qisqartirilgan, boshqaruv belgilari escape qilingan (64 KiB'lik pane log'ni to'ldirmasin)
  const clip = (x) => (x ? JSON.stringify(String(x).slice(0, 32)).slice(1, -1) + (String(x).length > 32 ? "…" : "") : "-");

  // Pane talab qiladigan barcha amallar shu yerdan o'tadi (security.isOfficePane).
  // agentsOnly — faqat agent pane'i (topshiriq, model, ruxsat javobi); servis pane'i rad etiladi
  async function authorizePane(client, pane, { agentsOnly = false } = {}) {
    if (typeof pane !== "string" || !pane) return false;
    // holat hali yo'q (yangi ulanish) — bir marta darhol poll, sekundiga ko'pi bilan bir marta
    if (client.office && !poller.stateOf(client.office) && Date.now() - (client.kickedAt || 0) > 1000) {
      client.kickedAt = Date.now();
      await poller.kick(client.office);
    }
    const st = poller.stateOf(client.office);
    if (isOfficePane(st, pane) && (!agentsOnly || (st.agents || []).some((a) => a && a.pane === pane))) return true;
    warn(`pane rad etildi: ${clip(pane)} (ofis: ${clip(client.office)})`);
    return false;
  }

  // Rad etilgan kadr jim tashlanadi, ulanish ochiq. answer_permission — javob kutadi: permission-result bilan
  const rejectLog = new WeakMap(); // client -> { at, seen }
  async function rejected(client, r) {
    if (r.t === "answer_permission" && r.msg) {
      let err = "guest";
      if (!(guest || client.guest)) {
        const paneOk = r.field !== "pane" && (await authorizePane(client, r.msg.pane, { agentsOnly: true }));
        err = paneOk ? PERM_FIELD_ERR.get(r.field) || "choice" : "pane";
      }
      return permissionResult(client, r.msg, { ok: false, err });
    }
    let st = rejectLog.get(client);
    if (!st) rejectLog.set(client, (st = { at: -Infinity, seen: new Set() }));
    const t = now();
    if (st.seen.has(r.reason) || st.seen.size >= REJECT_REASONS || t - st.at < REJECT_WARN_MS) return;
    st.seen.add(r.reason);
    st.at = t;
    warn(`ws: kadr rad etildi: ${r.reason}`);
  }

  async function handle(client, raw) {
    const r = validateClientFrame(raw);
    if (!r.ok) return rejected(client, r);
    const m = r.msg;
    if (typeof m.dir === "string" && m.dir.trim()) m.dir = normalizeDir(m.dir, home);
    if ((guest || client.guest) && !GUEST_OK.has(m.t)) {
      // Ruxsatga javob natija kutadi — mehmonga jim tashlash o'rniga rad javobi
      if (m.t === "answer_permission") permissionResult(client, m, { ok: false, err: "guest" });
      return;
    }
    const mirror = client.mirror;
    switch (m.t) {
      case "hello":
        // faqat son yoki satr: chuqur ichma-ich massivda Number() rekursiv toString bilan stack'ni to'ldiradi (chaos testi)
        if ((typeof m.v === "number" || typeof m.v === "string") && Number(m.v) >= 2) client.v = 2;
        break;
      case "visibility": {
        const hidden = !!m.hidden;
        if (mirror) hidden ? mirror.pause() : mirror.resume();
        await poller.setVisible(client, !hidden);
        break;
      }
      case "office":
        client.chosen = true;
        await poller.subscribe(client, typeof m.sess === "string" ? m.sess : null);
        break;
      case "watch": {
        const pane = m.pane || null; // bo'sh pane — drawer yopildi (tekshiruvsiz)
        // Qayta ulanish: eski klient faqat `watch` yuboradi (`office`ni emas). Ofis hali tanlanmagan bo'lsa va
        // pane boshqa ma'lum ofisda bo'lsa — klient o'sha ofisga o'tadi (bir marta)
        if (pane && !client.chosen && !isOfficePane(poller.stateOf(client.office), pane)) {
          const other = poller.findOffice(pane);
          if (other && other !== client.office) {
            client.chosen = true;
            await poller.subscribe(client, other);
          }
        }
        if (pane && !(await authorizePane(client, pane))) break;
        if (mirror) await mirror.watch(pane);
        break;
      }
      case "fit": {
        // faqat butun son va pane-mirror.fitWindow bilan bir xil oraliq (40–400 × 10–200); aks holda jim e'tiborsiz
        const cols = Number(m.cols), rows = Number(m.rows);
        if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 40 || cols > 400 || rows < 10 || rows > 200) break;
        if (mirror && (await authorizePane(client, m.pane))) await mirror.fit(m.pane, cols, rows);
        break;
      }
      case "scroll":
        if (mirror && (await authorizePane(client, m.pane))) mirror.scroll(m.pane, !!m.up, Number(m.n) || 1, Number(m.x) || 1, Number(m.y) || 1);
        break;
      case "input":
        if (mirror && typeof m.data === "string" && (await authorizePane(client, m.pane))) {
          await mirror.input(m.pane, m.data);
          poller.input(client.office); // tez rejim, kick sekundiga ko'pi bilan bir marta
        }
        break;
      case "task":
        if (m.pane && m.text && (await authorizePane(client, m.pane, { agentsOnly: true }))) await actions.task(client, m);
        break;
      case "model":
        if (await authorizePane(client, m.pane, { agentsOnly: true })) await actions.model(client, m);
        break;
      case "convos":
        // dir satr bo'lmasa so'rov e'tiborsiz (cpanel-sessions'ga faqat satr); berilmasa "."
        if (m.dir !== undefined && typeof m.dir !== "string") break;
        if (typeof m.dir !== "string" || !m.dir.trim()) m.dir = ".";
        await actions.convos(client, m);
        break;
      case "open":
        client.chosen = true;
        actions.open(client, m);
        break;
      case "answer_permission":
        permissionResult(client, m, await answer(client, m));
        break;
    }
  }

  async function answer(client, m) {
    if (!(await authorizePane(client, m.pane, { agentsOnly: true }))) return { ok: false, err: "pane" };
    if (!short(m.id, 64)) return { ok: false, err: "stale" };
    if (!short(m.choice, 8)) return { ok: false, err: "choice" };
    if (!answerPermission) return { ok: false, err: "tmux" };
    // confirm faqat aniq "always" bo'lsa uzatiladi (allow_always ikkinchi tasdig'i)
    const msg = { pane: m.pane, id: m.id, choice: m.choice };
    if (m.confirm === "always") msg.confirm = "always";
    try {
      const office = client.office;
      const r = await answerPermission(msg, { guest: false, state: poller.stateOf(office), kick: () => poller.activity(office), office });
      // answerPermission har urinishni o'zi logga yozadi
      return r && typeof r === "object" ? { ok: !!r.ok, err: r.err, logged: true } : { ok: false, err: "tmux" };
    } catch {
      return { ok: false, err: "tmux" };
    }
  }

  // Pane matni logga yozilmaydi — faqat sabab, pane va id (answerPermission'gacha yetmagan rad etishlar)
  function permissionResult(client, m, r) {
    const out = { t: "permission-result", ok: !!r.ok, pane: echo(m.pane), id: echo(m.id), choice: echo(m.choice) };
    if (!out.ok) {
      out.err = r.err || "tmux";
      if (!r.logged) {
        const pane = /^%\d+$/.test(out.pane || "") ? out.pane : "-";
        const id = /^[0-9a-f]{12}$/.test(out.id || "") ? out.id : "-";
        warn(`answer_permission ${out.err} pane=${pane} type=- kind=- id=${id}`);
        // audit: ws darajasida rad etilganlar ham (mehmon, begona pane, buzilgan maydonlar)
        if (answerPermission && typeof answerPermission.reject === "function") {
          try { answerPermission.reject(m, { err: out.err, office: client.office, guest: !!(guest || client.guest) }); } catch {}
        }
      }
    }
    client.send(out);
  }

  return { handle, authorizePane };
}

// Bitta xabar hajmi chegarasi (ws standarti 100 MiB); mehmon rejimida bir vaqtdagi ulanishlar soni
const MAX_PAYLOAD = 64 * 1024;
const MAX_GUESTS = 20;

// Mehmon IP'si — login bilan bir xil manba (security.clientIp, XFF faqat ishonchli proxy'dan)
const guestIp = (req) => security.clientIp(req, { trustProxy: config.TRUSTED_PROXIES });

// owner — mehmon emas rejimida majburiy: server/owner.js createOwner() yoki aniq false (OFFICE_OWNER_TOKEN=on emas)
function attachWs({
  server, guest, guestAuthed, owner, home, poller, actions, answerPermission, notifs, makeMirror, warn = log.warn, port,
  maxGuests = MAX_GUESTS, maxPerIp = config.GUEST_MAX_PER_IP, clientIp = guestIp, now = Date.now,
  audit = NOOP, // server/guest-audit.js (faqat mehmon rejimi): ws_reject, ws_close
}) {
  if (!guest && owner === undefined) throw new Error("attachWs: owner berilmagan (egasi tokeni yoki aniq false)");
  const clients = new Set();
  const perIp = new Map(); // mehmon rejimi: ip -> ochiq ulanishlar soni
  const router = createRouter({ guest, home, poller, actions, answerPermission, warn, now });
  const wss = new WebSocketServer({
    server,
    maxPayload: MAX_PAYLOAD,
    // Boshqa saytlar brauzeringiz orqali localhost'ga ulana olmasin; mehmon emas — faqat lokal so'rov (proxy orqali emas).
    // Rad etish kodi: 401 — mehmon kirmagan, 403 — begona Origin yoki lokal bo'lmagan/proxy so'rov, 503 — umumiy mehmon
    // limiti, 429 — IP limiti. cb sinxron chaqiriladi: connection shu tick'da keladi (IP hisobi shunga tayanadi).
    // Egasi rejimida lokal tekshiruvdan keyin co_owner cookie yoki X-Office-Token ham shart (aks holda 403)
    verifyClient: ({ origin, req }, cb) => {
      if (guest) {
        const reject = (code, reason, extra) => {
          audit.record("ws_reject", { ip: clientIp(req), code, reason, sid: sidFromReq(req), ...extra });
          return cb(false, code);
        };
        if (!guestAuthed(req)) return reject(401, "auth");
        if (!sameHostOrigin(origin, req.headers.host)) return reject(403, "origin", { origin });
        if (clients.size >= maxGuests) return reject(503, "max_guests");
        if ((perIp.get(clientIp(req)) || 0) >= maxPerIp) return reject(429, "per_ip");
        return cb(true);
      }
      const p = port || req.socket.localPort;
      if (!(isLocalRequest(req, p) && isLocalOrigin(origin, p))) return cb(false, 403);
      if (owner && !owner.authed(req)) return cb(false, 403);
      return cb(true);
    },
  });

  wss.on("connection", (ws, req) => {
    const client = { ws, office: null, v: 1, visible: true, guest, mirror: null, chosen: false, closed: false };
    // verifyClient va connection bir xil tick'da (sinxron) — tekshiruv va hisob orasida boshqa ulanish kirmaydi
    if (guest) {
      client.ip = clientIp(req);
      client.sid = sidFromReq(req);
      perIp.set(client.ip, (perIp.get(client.ip) || 0) + 1);
    }
    client.send = (obj) => ws.readyState === 1 && ws.send(JSON.stringify(obj));
    if (!guest) client.mirror = makeMirror(client.send);
    clients.add(client);
    client.send({ t: "hello", guest, v: 2 });
    if (!guest && notifs) client.send({ t: "notifs", items: notifs.items(), initial: true });
    poller.subscribe(client, null);

    // protokol xatosi (masalan maxPayload'dan katta xabar) — ws ulanishni o'zi yopadi, process tushmasin
    ws.on("error", (err) => {
      warn(`ws: ${err && err.message}`);
      if (guest && err && err.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH") {
        audit.record("ws_close", { ip: client.ip, sid: client.sid, code: 1009, reason: "size" });
      }
    });
    // Mehmon xabar tezligi (config.GUEST_MSG_*): token bucket; ortiqchasi jim tashlanadi, ko'p tashlansa 1008
    const rate = guest ? { n: config.GUEST_MSG_BURST, at: now(), dropped: 0, since: now() } : null;
    ws.on("message", (raw) => {
      if (rate) {
        if (ws.readyState !== 1) return;
        const t = now();
        rate.n = Math.min(config.GUEST_MSG_BURST, rate.n + ((t - rate.at) * config.GUEST_MSG_PER_SEC) / 1000);
        rate.at = t;
        if (rate.n < 1) {
          if (t - rate.since > config.GUEST_MSG_DROP_WINDOW_MS) { rate.since = t; rate.dropped = 0; }
          if (++rate.dropped > config.GUEST_MSG_DROP_CLOSE) {
            warn(`ws: mehmon xabar tezligi oshdi (${client.ip}) — ulanish yopildi`);
            ws.close(1008, "rate limit");
            audit.record("ws_close", { ip: client.ip, sid: client.sid, code: 1008, reason: "rate" });
          }
          return;
        }
        rate.n -= 1;
      }
      router.handle(client, raw).catch((err) => warn(`ws: ${err && err.message}`));
    });
    ws.on("close", () => {
      client.closed = true;
      clients.delete(client);
      if (guest) {
        const n = (perIp.get(client.ip) || 1) - 1;
        if (n > 0) perIp.set(client.ip, n); else perIp.delete(client.ip);
      }
      poller.unsubscribe(client);
      if (client.mirror) client.mirror.close().catch(() => {});
    });
  });

  // /health uchun: ochiq ulanishlar, ulardan mehmonlar va v2 protokolli klientlar
  const stats = () => {
    let guests = 0, v2 = 0;
    for (const c of clients) {
      if (c.guest) guests++;
      if (c.v >= 2) v2++;
    }
    return { clients: clients.size, guests, v2 };
  };

  return { wss, clients, router, stats, broadcastNotifs: (change, items) => broadcastNotifs(clients, change, items) };
}

module.exports = { attachWs, createRouter, broadcastNotifs, normalizeDir, GUEST_OK, MAX_PAYLOAD, MAX_GUESTS };
