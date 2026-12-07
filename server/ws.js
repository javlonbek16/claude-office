// WebSocket: ulanishlar, xabarlarni marshrutlash, klient holati, bildirishnoma broadcast'i.
// Klient: { ws, office, v: 1|2|3, vLocked, caps, visible, guest, mirror, chosen }. Klient {t:"hello", v} yuboradi (v>=3 — 3,
// v>=2 — 2), yubormagani v1 (v1 va v2 — bir xil `pane` shakli, farq faqat bildirishnomalarda).
// Ichki model — barqaror agent/servis id'lari (runtime `resolve`); wire shakli faqat chekkada: server/protocol/v2.js
// (`pane`) yoki v3.js (`agentId`/`serviceId`), client.v bo'yicha. caps (server/policy.js) — ulanishda bir marta,
// har xabarda CAP_OF[t] tekshiriladi (docs/protocol-v3.md §6.5).
"use strict";

const path = require("path");
const { WebSocketServer } = require("ws");
const config = require("./config");
const security = require("./security");
const { isLocalRequest, isLocalOrigin } = security;
const log = require("./log").createLogger("ws");
const { validateClientFrame, PERM_FIELD_ERR } = require("./ws-validate");
const { capsFor, CAP_OF } = require("./policy");
const { sidFromReq, NOOP } = require("./guest-audit");
const { PROTECTED, isProtected } = require("./office-name");
const { ERR_RUNTIME } = require("./runtime/port");
const { createV2 } = require("./protocol/v2");
const { createV3 } = require("./protocol/v3");

// Mehmon faqat ofislar orasida o'tadi (va ko'rinish/versiya xabarlari): policy'da `view` cap beradigan turlar
const GUEST_OK = new Set(Object.keys(CAP_OF).filter((t) => CAP_OF[t] === "view"));
// Rad etilgan kadr logi: klient boshiga 10 s da ko'pi bilan bitta, har sabab bir marta (ko'pi bilan REJECT_REASONS xil)
const REJECT_WARN_MS = 10000;
const REJECT_REASONS = 16;

// Papka yo'li: "~/x", "/abs/x" yoki uy papkasiga nisbatan ("Desktop/x")
function normalizeDir(d, home) {
  d = d.trim();
  return d.startsWith("~") ? path.join(home, d.slice(1)) : path.isAbsolute(d) ? d : path.join(home, d);
}

// Yangi bildirishnomalar: v2+ klientga faqat yangilari, v1 klientga (va rotate'da hammaga) to'liq ro'yxat.
// v3 klientga — v3 shaklida (toV3(items): pane o'rnida agentId/serviceId). Har variant ko'pi bilan bir marta
function broadcastNotifs(clients, change, items, toV3 = null) {
  const cache = {};
  const frame = (k, make) => (cache[k] ||= JSON.stringify(make()));
  for (const c of clients) {
    if (c.guest || !c.ws || c.ws.readyState !== 1) continue;
    const v3 = c.v >= 3 && toV3;
    if (c.v >= 2 && !change.reset) {
      c.ws.send(v3 ? frame("add3", () => ({ t: "notif-add", items: toV3(change.added) })) : frame("add", () => ({ t: "notif-add", items: change.added })));
    } else c.ws.send(v3 ? frame("full3", () => ({ t: "notifs", items: toV3(items) })) : frame("full", () => ({ t: "notifs", items })));
  }
}

// Mehmon WS: Origin sahifa bilan bir xil host'dan. URL bo'lmagan Origin ("null", "%%%") — rad, throw qilmaydi
function sameHostOrigin(origin, host) {
  if (!origin) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

// closeOffice — server/office-close.js (egasi serverida; null — yopish "failed"), clients — broadcast va mirror'lar uchun,
// audit — guest-audit (mehmonning close_office urinishi), info — close_office natijasi logi (ok),
// protectedOffices — OFFICE_PROTECTED (shaxsiy ofis: close_office -> personal, buyruq chaqirilmaydi),
// runtime — AgentRuntime (`resolve`: id egaligi, `capabilities`: caps), legacy — runtime legacyPaneMap (v2 chekkasi),
// notifs — {items()} (v3 ga o'tgan klientga ro'yxat v3 shaklida qayta yuboriladi)
function createRouter({
  guest = false, home, poller, actions, answerPermission = null, warn = log.warn, now = Date.now,
  closeOffice = null, clients = new Set(), audit = NOOP, info = log.info, protectedOffices = PROTECTED,
  runtime = null, legacy = null, notifs = null, debug = log.debug,
}) {
  // Wire chekkasi klient versiyasi bo'yicha: v1/v2 — pane, v3 — agentId/serviceId
  const v2 = createV2(legacy), v3 = createV3();
  const wireOf = (client) => (client.v >= 3 ? v3 : v2);
  // Ulanish caps'i (attachWs hello'da hisoblaydi; router testlarida — shu yerda birinchi so'rovda)
  const capsOf = (client) => client.caps || (client.caps = capsFor({
    runtimeCaps: runtime && runtime.capabilities, principal: { role: guest || client.guest ? "guest" : "owner" },
  }));
  // v3 bildirishnoma uchun (ofis, rol|servis) -> id: poller keshidagi ichki holatdan (ofis hali ko'rilmagan bo'lsa — null)
  const refOf = (sess, kind, name) => {
    const st = poller.stateOf(sess);
    const list = st && (kind === "service" ? st.services : st.agents);
    const it = Array.isArray(list) ? list.find((x) => x && (kind === "service" ? x.name : x.role) === name) : null;
    return (it && (kind === "service" ? it.serviceId : it.agentId)) || null;
  };
  const notifsV3 = (items) => (Array.isArray(items) ? items.map((n) => v3.notif(n, refOf)) : items);
  const short = (x, n) => typeof x === "string" && x.length > 0 && x.length <= n;
  // Logga klient satri: qisqartirilgan, boshqaruv belgilari escape qilingan (64 KiB'lik satr log'ni to'ldirmasin)
  const clip = (x) => (x ? JSON.stringify(String(x).slice(0, 32)).slice(1, -1) + (String(x).length > 32 ? "…" : "") : "-");

  // id -> {office, kind} | null (runtime jadvali; xato yoki noma'lum — null)
  async function resolve(id) {
    if (!runtime || typeof id !== "string" || !id) return null;
    try {
      const r = await runtime.call("resolve", { id });
      return r && typeof r.office === "string" && r.office ? r : null;
    } catch {
      return null;
    }
  }

  // Yopilayotgan ofislar (close_office bajarilmoqda): office -> { office, warned }. Shu ofis agentlariga amallar rad etiladi
  const closing = new Map();

  // holat hali yo'q (yangi ulanish) — bir marta darhol poll, sekundiga ko'pi bilan bir marta (id jadvali ham to'ladi)
  async function primed(client) {
    if (client.office && !poller.stateOf(client.office) && Date.now() - (client.kickedAt || 0) > 1000) {
      client.kickedAt = Date.now();
      await poller.kick(client.office);
    }
  }

  // Kadrdagi agent/servis havolasi -> ichki id (v2: pane -> idOfPane klient ofisida, v3: id o'zi). reconnect — boshqa
  // ma'lum ofislarda ham qidiriladi (watch qayta ulanish qoidasi). Havola yo'q yoki topilmasa — null
  async function targetOf(client, m, { reconnect = false } = {}) {
    const wire = wireOf(client);
    if (!wire.ref(m)) return null;
    await primed(client);
    return wire.target(m, client.office, reconnect ? poller.offices() : null);
  }

  // Agent/servis talab qiladigan barcha amallar shu yerdan o'tadi: id runtime jadvalida klient ofisiga tegishli
  // (runtime ham o'zi tekshiradi — ikki qatlam). agentsOnly — faqat agent (topshiriq, model, ruxsat javobi); servis rad.
  // Ofis yopilayotgan bo'lsa — rad (log yopilish boshiga bir marta). ref — klient yuborgan havola (log uchun);
  // kind — kutilgan tur (v3: agentId maydoni — agent, serviceId — servis), boshqa turdagi id rad etiladi
  async function authorizeAgent(client, id, { agentsOnly = false, ref = id, kind = null } = {}) {
    if (typeof id !== "string" || !id) {
      if (typeof ref === "string" && ref) warn(`agent rad etildi: ${clip(ref)} (ofis: ${clip(client.office)})`);
      return false;
    }
    await primed(client);
    const r = await resolve(id);
    const lock = r && closing.get(r.office);
    if (lock) {
      if (!lock.warned) warn(`agent rad etildi: ${clip(ref)} — ofis yopilmoqda (${lock.office})`);
      lock.warned = true;
      return false;
    }
    if (r && r.office === client.office && (!agentsOnly || r.kind === "agent") && (!kind || r.kind === kind)) return true;
    warn(`agent rad etildi: ${clip(ref)} (ofis: ${clip(client.office)})`);
    return false;
  }

  // Kadr havolasi -> tekshirilgan ichki id yoki null (rad etilgani logda)
  async function authorized(client, m, opts = {}) {
    const wire = wireOf(client);
    const id = await targetOf(client, m);
    return (await authorizeAgent(client, id, { kind: wire.kindOf(m), ...opts, ref: wire.ref(m) })) ? id : null;
  }

  // Rad etilgan kadr jim tashlanadi, ulanish ochiq. answer_permission — javob kutadi: permission-result bilan
  const rejectLog = new WeakMap(); // client -> { at, seen }
  async function rejected(client, r) {
    if (r.t === "answer_permission" && r.msg) {
      let err = guest || client.guest ? "guest" : "cap";
      if (!(guest || client.guest) && capsOf(client).includes(CAP_OF.answer_permission)) {
        // target — faqat server qo'yadigan maydon (kadrdagi noma'lum `target` ham shu yerda almashadi)
        r.msg.target = r.field !== wireOf(client).refField ? await authorized(client, r.msg, { agentsOnly: true }) : null;
        // havola rad etildi — "pane" (v3 chekkasi "agent" ga aylantiradi)
        err = r.msg.target ? PERM_FIELD_ERR.get(r.field) || "choice" : "pane";
      } else r.msg.target = null;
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
    const r = validateClientFrame(raw, client.v);
    if (!r.ok) return rejected(client, r);
    const m = r.msg;
    // Versiya ulanishda bir marta qotadi: birinchi hello bilan, hello'siz klientda — birinchi boshqa kadr bilan
    // (pane shakli). Keyingi hello'lar jim tashlanadi (docs/decisions.md 2026-12-05)
    const vLocked = client.vLocked;
    client.vLocked = true;
    if (typeof m.dir === "string" && m.dir.trim()) m.dir = normalizeDir(m.dir, home);
    // close_office: ofis nomi yoki aynan "close" tasdig'i bo'lmasa — kadr tashlanadi (mehmonga ham javobsiz)
    if (m.t === "close_office" && (typeof m.office !== "string" || m.confirm !== "close")) {
      return rejected(client, { reason: typeof m.office !== "string" ? "bad_field:office" : "bad_field:confirm" });
    }
    // caps (§6.5): CAP_OF[t] klient caps'ida bo'lmasa — bajarilmaydi. Ruxsatga javob va ofis yopish natija kutadi —
    // jim tashlash o'rniga rad javobi (mehmonga "guest", audit close_denied o'zgarmaydi; egasiga "cap"); qolgani jim
    if (!capsOf(client).includes(CAP_OF[m.t])) {
      const g = guest || client.guest;
      if (m.t === "answer_permission") permissionResult(client, m, { ok: false, err: g ? "guest" : "cap" });
      else if (m.t === "close_office") {
        if (g) audit.record("close_denied", { ip: client.ip, sid: client.sid, req: m.office });
        closeResult(client, m.office, m.force === true, { ok: false, err: g ? "guest" : "cap" });
      } else debug(`ws: ${m.t} — cap yo'q (${CAP_OF[m.t]})`);
      return;
    }
    // v3: watch/fit/scroll/input da agentId va serviceId ikkalasi — jim tashlanadi (§7-1)
    if (wireOf(client).conflict(m)) return debug(`ws: ${m.t} — agentId va serviceId ikkalasi`);
    const mirror = client.mirror;
    switch (m.t) {
      case "hello": {
        // faqat son yoki satr: chuqur ichma-ich massivda Number() rekursiv toString bilan stack'ni to'ldiradi (chaos testi).
        // await'siz: keyingi kadr yangi RULES bilan tekshiriladi. v3 chegarasidan o'tilsa holat va bildirishnomalar
        // yangi shaklda qayta yuboriladi. Qotgan versiyada hello — javobsiz, holat o'zgarmaydi
        if (vLocked) return debug("ws: hello — versiya allaqachon qotgan");
        if (typeof m.v !== "number" && typeof m.v !== "string") break;
        const n = Number(m.v);
        const was = client.v;
        client.v = n >= 3 ? 3 : n >= 2 ? 2 : was;
        if ((was >= 3) !== (client.v >= 3)) {
          if (!(guest || client.guest) && notifs) {
            const items = notifs.items();
            client.send({ t: "notifs", items: client.v >= 3 ? notifsV3(items) : items, initial: true });
          }
          poller.refresh(client);
        }
        break;
      }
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
        const wire = wireOf(client);
        const ref = wire.ref(m); // bo'sh havola — drawer yopildi (tekshiruvsiz)
        if (!ref) {
          if (mirror) await mirror.watch(null);
          break;
        }
        // Qayta ulanish: eski klient faqat `watch` yuboradi (`office`ni emas). Ofis hali tanlanmagan bo'lsa va
        // agent boshqa ma'lum ofisda bo'lsa — klient o'sha ofisga o'tadi (bir marta)
        const id = await targetOf(client, m, { reconnect: !client.chosen });
        if (id && !client.chosen) {
          const r = await resolve(id);
          if (r && r.office !== client.office && poller.offices().includes(r.office)) {
            client.chosen = true;
            await poller.subscribe(client, r.office);
          }
        }
        if (!(await authorizeAgent(client, id, { ref, kind: wire.kindOf(m) }))) break;
        wire.remember(client, m, id);
        if (mirror) await mirror.watch(id, client.office);
        break;
      }
      case "fit": {
        // faqat butun son va runtime fit (fitWindow) bilan bir xil oraliq (40–400 × 10–200); aks holda jim e'tiborsiz
        const cols = Number(m.cols), rows = Number(m.rows);
        if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 40 || cols > 400 || rows < 10 || rows > 200) break;
        const id = mirror && (await authorized(client, m));
        if (id) await mirror.fit(id, cols, rows);
        break;
      }
      case "scroll": {
        const id = mirror && (await authorized(client, m));
        if (id) mirror.scroll(id, !!m.up, Number(m.n) || 1, Number(m.x) || 1, Number(m.y) || 1);
        break;
      }
      case "input": {
        const id = mirror && typeof m.data === "string" && (await authorized(client, m));
        if (id) {
          await mirror.input(id, m.data, client.office);
          poller.input(client.office); // tez rejim, kick sekundiga ko'pi bilan bir marta
        }
        break;
      }
      case "task":
        if (wireOf(client).ref(m) && m.text && (m.target = await authorized(client, m, { agentsOnly: true }))) await actions.task(client, m);
        break;
      case "model":
        if ((m.target = await authorized(client, m, { agentsOnly: true }))) await actions.model(client, m);
        break;
      case "convos":
        // dir satr bo'lmasa so'rov e'tiborsiz (suhbatlar ro'yxatiga faqat satr); berilmasa "."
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
      case "close_office":
        await closeOfficeReq(client, m.office, m.force === true);
        break;
    }
  }

  // Barcha egasi klientlariga (mehmonga hech qachon)
  function broadcast(obj) {
    const s = JSON.stringify(obj);
    for (const c of clients) if (!c.guest && c.ws && c.ws.readyState === 1) c.ws.send(s);
  }

  // Natija va audit logi: `close_office <office> force=<bool> -> ok|<err>` (buyruq chiqishi yozilmaydi va uzatilmaydi)
  function closeResult(client, office, force, r) {
    (r.ok ? info : warn)(`close_office ${office} force=${force} -> ${r.ok ? "ok" : r.err}`);
    const out = { t: "close-result", ok: !!r.ok, office };
    if (!r.ok) out.err = r.err;
    if (r.err === "busy" && Array.isArray(r.busy)) out.busy = r.busy;
    client.send(out);
  }

  // Ofisni yopish (docs/tasks/close-office.md §2): klient boshiga bitta va ofis boshiga bitta so'rov (aks holda
  // busy-request). Tekshiruv va qulf bir xil tick'da (await'dan oldin) — parallel so'rov orasiga kira olmaydi
  async function closeOfficeReq(client, office, force) {
    if (client.closing || closing.has(office)) return closeResult(client, office, force, { ok: false, err: "busy-request" });
    if (!poller.offices().includes(office)) return closeResult(client, office, force, { ok: false, err: "unknown" });
    if (isProtected(office, protectedOffices)) return closeResult(client, office, force, { ok: false, err: "personal" });
    closing.set(office, { office, warned: false });
    client.closing = office;
    let r;
    try {
      broadcast({ t: "office-closing", office, state: "closing" });
      // shu ofis agentlarini kuzatayotgan ko'zgular to'xtaydi (hamma klientda)
      await Promise.all([...clients].map(async (c) => {
        if (c.mirror && c.mirror.watched && ((await resolve(c.mirror.watched)) || {}).office === office) await c.mirror.watch(null);
      }));
      r = closeOffice ? await closeOffice(office, force) : { ok: false, err: "failed" };
    } catch (err) {
      warn(`close_office ${office}: ${(err && err.message) || err}`);
      r = { ok: false, err: "failed" };
    } finally {
      closing.delete(office);
      client.closing = null;
    }
    closeResult(client, office, force, r);
    broadcast(r.ok ? { t: "office-closing", office, state: "closed" } : { t: "office-closing", office, state: "error", err: r.err });
    // ofis `offices` dan darhol chiqadi; undagi klientlar poller qoidasi bilan birinchi ofisga o'tadi
    if (r.ok) await poller.kick();
  }

  async function answer(client, m) {
    if (!(m.target = await authorized(client, m, { agentsOnly: true }))) return { ok: false, err: "pane" };
    if (!short(m.id, 64)) return { ok: false, err: "stale" };
    if (!short(m.choice, 8)) return { ok: false, err: "choice" };
    if (!answerPermission) return { ok: false, err: ERR_RUNTIME };
    // confirm faqat aniq "always" bo'lsa uzatiladi (allow_always ikkinchi tasdig'i)
    const msg = { agentId: m.target, id: m.id, choice: m.choice };
    if (m.confirm === "always") msg.confirm = "always";
    try {
      const office = client.office;
      const r = await answerPermission(msg, { guest: false, state: poller.stateOf(office), kick: () => poller.activity(office), office });
      // answerPermission har urinishni o'zi logga yozadi
      return r && typeof r === "object" ? { ok: !!r.ok, err: r.err, logged: true } : { ok: false, err: ERR_RUNTIME };
    } catch {
      return { ok: false, err: ERR_RUNTIME };
    }
  }

  // Pane matni logga yozilmaydi — faqat sabab, havola va id (answerPermission'gacha yetmagan rad etishlar)
  function permissionResult(client, m, r) {
    const wire = wireOf(client);
    const out = wire.permissionResult(m, r);
    if (!out.ok && !r.logged) {
      const id = /^[0-9a-f]{12}$/.test(out.id || "") ? out.id : "-";
      warn(`answer_permission ${out.err} ${wire.logRef(m)} type=- kind=- id=${id}`);
      // audit: ws darajasida rad etilganlar ham (mehmon, begona agent, buzilgan maydonlar)
      if (answerPermission && typeof answerPermission.reject === "function") {
        const msg = { agentId: typeof m.target === "string" ? m.target : null, id: m.id, choice: m.choice, confirm: m.confirm };
        try { answerPermission.reject(msg, { err: out.err, office: client.office, guest: !!(guest || client.guest) }); } catch {}
      }
    }
    client.send(out);
  }

  return { handle, authorizeAgent, wireOf, capsOf, notifsV3 };
}

// Bitta xabar hajmi chegarasi (ws standarti 100 MiB); mehmon rejimida bir vaqtdagi ulanishlar soni
const MAX_PAYLOAD = 64 * 1024;
const MAX_GUESTS = 20;

// Mehmon IP'si — login bilan bir xil manba (security.clientIp, XFF faqat ishonchli proxy'dan)
const guestIp = (req) => security.clientIp(req, { trustProxy: config.TRUSTED_PROXIES });

// owner — mehmon emas rejimida majburiy: server/owner.js createOwner() yoki aniq false (OFFICE_OWNER_TOKEN=off)
function attachWs({
  server, guest, guestAuthed, owner, home, poller, actions, answerPermission, notifs, makeMirror, warn = log.warn, port,
  closeOffice = null, info = log.info, // server/office-close.js (faqat egasi serveri), close_office natijasi logi
  runtime = null, legacy = null, // AgentRuntime (resolve) va uning legacyPaneMap'i (v2 chekkasi)
  maxGuests = MAX_GUESTS, maxPerIp = config.GUEST_MAX_PER_IP, clientIp = guestIp, now = Date.now,
  audit = NOOP, // server/guest-audit.js (faqat mehmon rejimi): ws_reject, ws_close, close_denied
  remote = null, // server/fleet-link.js createRemoteGate() (CO_FLEET_REMOTE_ORIGIN) yoki null — xulq avvalgidek
}) {
  if (!guest && owner === undefined) throw new Error("attachWs: owner berilmagan (egasi tokeni yoki aniq false)");
  const clients = new Set();
  const perIp = new Map(); // mehmon rejimi: ip -> ochiq ulanishlar soni
  const router = createRouter({
    guest, home, poller, actions, answerPermission, warn, now, closeOffice, clients, audit, info, runtime, legacy,
    notifs: guest ? null : notifs,
  });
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
      if (!(isLocalRequest(req, p) && isLocalOrigin(origin, p))) {
        // masofadan (tailscale serve): gate (Host/Origin/login/Funnel) + faqat egasi cookie (X-Office-Token emas)
        if (remote && owner && remote.allows(req, { needOrigin: true }) && owner.cookieOk(req)) return cb(true);
        return cb(false, 403);
      }
      if (owner && !owner.authed(req)) return cb(false, 403);
      return cb(true);
    },
  });

  wss.on("connection", (ws, req) => {
    const client = { ws, office: null, v: 1, visible: true, guest, mirror: null, chosen: false, closed: false, caps: null, vLocked: false };
    // verifyClient va connection bir xil tick'da (sinxron) — tekshiruv va hisob orasida boshqa ulanish kirmaydi
    if (guest) {
      client.ip = clientIp(req);
      client.sid = sidFromReq(req);
      perIp.set(client.ip, (perIp.get(client.ip) || 0) + 1);
    }
    client.send = (obj) => ws.readyState === 1 && ws.send(JSON.stringify(obj));
    // ko'zgu kadri ichki shaklda ({t:"screen", target}) — wire chekkasi orqali yuboriladi
    if (!guest) client.mirror = makeMirror((obj) => {
      const out = router.wireOf(client).screen(obj, client);
      if (out) client.send(out);
    });
    clients.add(client);
    // hello hammaga bir xil (§6.4): v2 klient ortiqcha maydonlarni e'tiborsiz qoldiradi; caps — ulanish davomida o'zgarmaydi
    client.caps = router.capsOf(client);
    client.send({ t: "hello", guest, v: 3, caps: client.caps, catalogVersion: "" });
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

  return { wss, clients, router, stats, broadcastNotifs: (change, items) => broadcastNotifs(clients, change, items, router.notifsV3) };
}

module.exports = { attachWs, createRouter, broadcastNotifs, normalizeDir, GUEST_OK, MAX_PAYLOAD, MAX_GUESTS };
