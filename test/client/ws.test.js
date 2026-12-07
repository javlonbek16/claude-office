// net/ws.js: soxta WebSocket, soxta document va taymer bilan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWs, HELLO_WAIT_MS } from "../../public/src/net/ws.js";
import { createStore, initialState } from "../../public/src/core/store.js";
import { NOTIF_LIMIT, CAPS } from "../../public/src/net/protocol.js";

function setup({ hidden = false, current = null, initialOffice = null } = {}) {
  const socks = [];
  class FakeWS {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; this.closed = false; socks.push(this); }
    send(s) { this.sent.push(JSON.parse(s)); }
    close() { this.closed = true; }
    // test yordamchilari
    open() { this.readyState = 1; this.onopen(); }
    msg(obj) { this.onmessage({ data: typeof obj === "string" ? obj : JSON.stringify(obj) }); }
    drop() { this.readyState = 3; this.onclose(); }
  }
  const listeners = new Map();
  const doc = {
    hidden,
    addEventListener: (t, f) => listeners.set(t, f),
    removeEventListener: (t, f) => { if (listeners.get(t) === f) listeners.delete(t); },
    fire(t) { const f = listeners.get(t); if (f) f(); },
    listeners,
  };
  const timers = [];
  const setTimer = (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; };
  const clearTimer = (t) => { t.cleared = true; };
  const store = createStore({ ...initialState(), current });
  const ws = createWs({ store, url: "ws://x/ws", WebSocketImpl: FakeWS, doc, setTimer, clearTimer, initialOffice });
  const last = () => socks[socks.length - 1];
  const rc = () => timers.filter((t) => t.fn.name === "connect");        // qayta ulanish taymerlari
  const hello = () => timers.filter((t) => t.ms === HELLO_WAIT_MS && t.fn.name !== "connect");   // hello kutish taymerlari
  return { ws, store, socks, last, doc, timers, rc, hello };
}

const office = (agents) => ({ sess: "cp-a", agents, services: [{ name: "app", running: true }] });

test("open: server hello'sigacha hech narsa yuborilmaydi; hello v2 → javob {v:2}, current bo'lmasa watch yo'q", () => {
  const { ws, last } = setup();
  ws.connect();
  last().open();
  assert.deepEqual(last().sent, []);
  last().msg({ t: "hello", guest: false, v: 2 });
  assert.deepEqual(last().sent, [{ t: "hello", v: 2 }]);
});

test("hello: javob v = min(klient max 3, server v)", () => {
  for (const [sv, want] of [[2, 2], [3, 3], [4, 3], ["3", 3], [undefined, 1], [1, 1]]) {
    const { ws, store, last } = setup();
    ws.connect(); last().open();
    last().msg({ t: "hello", guest: false, v: sv });
    assert.deepEqual(last().sent[0], { t: "hello", v: want }, `server v=${sv}`);
    assert.equal(store.get().proto, want);
  }
});

test("open: store.current bo'lsa watch server hello'sidan keyin, v2 shaklida (pane) qayta yuboriladi", () => {
  const { ws, last } = setup({ current: { kind: "agent", role: "qa", agentId: "A3" } });
  ws.connect();
  last().open();
  assert.deepEqual(last().sent, []);
  last().msg({ t: "hello", guest: false, v: 2 });
  assert.deepEqual(last().sent, [{ t: "hello", v: 2 }, { t: "watch", pane: "A3" }]);
});

test("open: v3 serverda watch v3 shaklida (serviceId), pane yo'q", () => {
  const { ws, last } = setup({ current: { kind: "service", name: "app", serviceId: "S1" } });
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 3, caps: [...CAPS], catalogVersion: "" });
  assert.deepEqual(last().sent, [{ t: "hello", v: 3 }, { t: "watch", serviceId: "S1" }]);
});

test("open: watch cap'siz (v3 caps) — watch qayta yuborilmaydi", () => {
  const { ws, last } = setup({ current: { kind: "agent", role: "qa", agentId: "A3" } });
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 3, caps: ["view", "task"] });
  assert.deepEqual(last().sent, [{ t: "hello", v: 3 }]);
});

test("conn: connecting → open → closed", () => {
  const { ws, store, last } = setup();
  const seen = [];
  store.subscribe((s) => s.conn, (c) => seen.push(c));
  ws.connect();
  assert.equal(store.get().conn, "connecting");
  last().open();
  last().drop();
  assert.deepEqual(seen, ["open", "closed"]);
});

test("send: ochiq bo'lmasa false", () => {
  const { ws, last } = setup();
  assert.equal(ws.send({ t: "x" }), false);
  ws.connect();
  assert.equal(ws.send({ t: "x" }), false);
  last().open();
  assert.equal(ws.send({ t: "x" }), true);
});

test("hello → guest, proto va caps store'ga", () => {
  const { ws, store, last } = setup();
  assert.deepEqual(store.get().caps, []);   // hello'gacha — faqat o'qish
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: true, v: 2 });
  assert.equal(store.get().guest, true);
  assert.equal(store.get().proto, 2);
  assert.deepEqual(store.get().caps, ["view"]);
  const b = setup();
  b.ws.connect(); b.last().open();
  b.last().msg({ t: "hello", guest: false });   // v1 server
  assert.equal(b.store.get().guest, false);
  assert.equal(b.store.get().proto, 1);
  assert.deepEqual(b.store.get().caps, [...CAPS]);
  const c = setup();
  c.ws.connect(); c.last().open();
  c.last().msg({ t: "hello", guest: false, v: 3, caps: ["view", "watch", "bogus"], catalogVersion: "" });
  assert.equal(c.store.get().proto, 3);
  assert.deepEqual(c.store.get().caps, ["view", "watch"]);
});

test("takror hello: versiya o'zgarmaydi, javob/office/watch qayta ketmaydi; guest va caps yangilanadi", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 3, caps: [...CAPS] });
  last().msg({ t: "hello", guest: true, v: 2 });
  assert.equal(store.get().proto, 3);
  assert.equal(store.get().guest, true);
  assert.deepEqual(store.get().caps, ["view"]);   // v3 hello'da caps yo'q → faqat view
  assert.deepEqual(last().sent, [{ t: "hello", v: 3 }]);
});

test("state → offices/office normalizatsiya; bir xil state'da identifikator saqlanadi", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  const st = { t: "state", offices: ["cp-a", "cp-b"], office: office([{ role: "lead", pane: "%1", state: "idle" }]) };
  last().msg(st);
  const s1 = store.get();
  assert.deepEqual(s1.offices, ["cp-a", "cp-b"]);
  assert.equal(s1.office.sess, "cp-a");
  last().msg(st);   // JSON orqali — yangi obyektlar
  const s2 = store.get();
  assert.equal(s2.office, s1.office);
  assert.equal(s2.offices, s1.offices);
  assert.equal(s2, s1);   // hech narsa o'zgarmadi → state ham o'sha
});

test("state: office null", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "state", offices: [], office: null });
  assert.equal(store.get().office, null);
});

test("notifs → ro'yxat almashtiriladi", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "notifs", items: [{ id: "1" }, { id: "2" }] });
  last().msg({ t: "notifs", items: [{ id: "3" }] });
  assert.deepEqual(store.get().notifs, [{ id: "3" }]);
  last().msg({ t: "notifs" });
  assert.deepEqual(store.get().notifs, []);
});

test("notif-add → takrorsiz qo'shadi, NOTIF_LIMIT bilan cheklanadi", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "notifs", items: [{ id: "1" }] });
  last().msg({ t: "notif-add", items: [{ id: "1" }, { id: "2" }] });
  assert.deepEqual(store.get().notifs.map((n) => n.id), ["1", "2"]);
  const many = Array.from({ length: 250 }, (_, i) => ({ id: `x${i}` }));
  last().msg({ t: "notif-add", items: many });
  const ids = store.get().notifs.map((n) => n.id);
  assert.equal(NOTIF_LIMIT, 200);
  assert.equal(ids.length, 200);
  assert.equal(ids[199], "x249");
  assert.equal(ids[0], "x50");
});

test("screen store'ga yozilmaydi, on('screen') ga normalize qilingan holda beriladi", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  const before = store.get();
  const got = [];
  ws.on("screen", (m) => got.push(m));
  last().msg({ t: "screen", pane: "%1", screen: "hi", cols: 80, rows: 24 });
  assert.equal(store.get(), before);
  assert.equal(got.length, 1);
  assert.equal(got[0].screen, "hi");
  assert.equal(got[0].agentId, "%1");
  assert.equal("pane" in got[0], false);
});

test("kiruvchi v2 kadrlar store'ga ichki shaklda: agentId/serviceId, pane yo'q", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 2 });
  last().msg({ t: "state", offices: ["cp-a"], office: { sess: "cp-a", agents: [{ role: "lead", pane: "%1", state: "idle" }], services: [{ name: "app", pane: "%9", running: true }] } });
  assert.deepEqual(store.get().office.agents[0], { role: "lead", agentId: "%1", state: "idle" });
  assert.deepEqual(store.get().office.services[0], { name: "app", serviceId: "%9", running: true });
  last().msg({ t: "notifs", items: [{ id: "1", pane: "%1", role: "lead" }, { id: "2", pane: "%9", role: "", service: "app" }] });
  assert.deepEqual(store.get().notifs, [{ id: "1", agentId: "%1", role: "lead" }, { id: "2", serviceId: "%9", role: "", service: "app" }]);
});

test("chiquvchi kadrlar wire orqali: v2 da pane, v3 da agentId", () => {
  for (const [v, want] of [[2, { t: "task", pane: "A1", text: "x" }], [3, { t: "task", agentId: "A1", text: "x" }]]) {
    const { ws, last } = setup();
    ws.connect(); last().open();
    last().msg({ t: "hello", guest: false, v, caps: [...CAPS] });
    ws.send({ t: "task", agentId: "A1", text: "x" });
    assert.deepEqual(last().sent.at(-1), want);
  }
});

test("err:'cap' — caps o'zgarmaydi, kadr on() ga beriladi (toast UI'da)", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 3, caps: [...CAPS] });
  const caps = store.get().caps;
  const got = [];
  ws.on("close-result", (m) => got.push(m.err));
  last().msg({ t: "close-result", ok: false, office: "cp-a", err: "cap" });
  assert.deepEqual(got, ["cap"]);
  assert.equal(store.get().caps, caps);
});

// --- hello kutish (server hello'si kelmasa klient osilib qolmaydi) ---
test("hello timeout: 2 s da server hello'si kelmasa — proto 2, hello {v:2}, keyin office va watch (v2 shakli)", () => {
  const { ws, store, last, hello } = setup({ current: { kind: "agent", role: "qa", agentId: "A3" } });
  ws.connect(); last().open();
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: { ...office([]), sess: "cp-b" } });
  assert.deepEqual(last().sent, []);
  const t = hello();
  assert.equal(t.length, 1);
  t[0].fn();
  assert.equal(store.get().proto, 2);
  assert.deepEqual(store.get().caps, [...CAPS]);   // guest noma'lum → egasi
  assert.deepEqual(last().sent, [{ t: "hello", v: 2 }, { t: "office", sess: "cp-b" }, { t: "watch", pane: "A3" }]);
  // kech hello: qayta ishlanadi (guest/caps), lekin javob va office/watch ikki marta ketmaydi, versiya v2 da qoladi
  last().msg({ t: "hello", guest: true, v: 3, caps: ["view"] });
  assert.equal(store.get().guest, true);
  assert.equal(store.get().proto, 2);
  assert.deepEqual(store.get().caps, ["view"]);
  assert.equal(last().sent.length, 3);
});

test("hello timeout: hello o'z vaqtida kelsa taymer bekor va hech narsa yubormaydi", () => {
  const { ws, last, hello } = setup({ current: { kind: "agent", role: "qa", agentId: "A3" } });
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 2 });
  const n = last().sent.length;
  const t = hello()[0];
  assert.equal(t.cleared, true);
  t.fn();   // bekor qilingan taymer baribir ishlasa ham
  assert.equal(last().sent.length, n);
});

test("hello timeout: onclose va close() taymerni tozalaydi", () => {
  const a = setup();
  a.ws.connect(); a.last().open();
  a.last().drop();
  assert.equal(a.hello()[0].cleared, true);
  const b = setup();
  b.ws.connect(); b.last().open();
  b.ws.close();
  assert.equal(b.hello()[0].cleared, true);
});

test("on: unsubscribe va facade faqat on", () => {
  const { ws } = setup();
  const got = [];
  const off = ws.facade.on("toast", (m) => got.push(m.text));
  ws.dispatch({ t: "toast", text: "a" });
  off();
  ws.dispatch({ t: "toast", text: "b" });
  assert.deepEqual(got, ["a"]);
  assert.deepEqual(Object.keys(ws.facade), ["on"]);
  assert.ok(Object.isFrozen(ws.facade));
});

test("noma'lum tur va buzilgan JSON e'tiborsiz", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  const before = store.get();
  last().msg("{not json");
  last().msg({ t: "whatever", x: 1 });
  last().msg({ noType: true });
  last().msg("null");
  assert.equal(store.get(), before);
});

test("visibilitychange: faqat proto 2+ da yuboriladi", () => {
  const v1 = setup();
  v1.ws.connect(); v1.last().open();
  v1.last().msg({ t: "hello", guest: false });   // v1 server
  v1.doc.hidden = true;
  v1.doc.fire("visibilitychange");
  assert.deepEqual(v1.last().sent, [{ t: "hello", v: 1 }]);

  const { ws, doc, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 2 });   // ko'rinib turibdi → hello'da visibility yo'q
  assert.deepEqual(last().sent, [{ t: "hello", v: 2 }]);
  doc.hidden = true;
  doc.fire("visibilitychange");
  doc.hidden = false;
  doc.fire("visibilitychange");
  assert.deepEqual(last().sent.slice(1), [{ t: "visibility", hidden: true }, { t: "visibility", hidden: false }]);
});

test("ulanishda doc.hidden bo'lsa: visibility faqat server hello v2 dan keyin", () => {
  const { ws, last } = setup({ hidden: true });
  ws.connect(); last().open();
  assert.deepEqual(last().sent, []);
  last().msg({ t: "hello", guest: false, v: 2 });
  assert.deepEqual(last().sent, [{ t: "hello", v: 2 }, { t: "visibility", hidden: true }]);
});

test("ulanishda doc.hidden, lekin v1 server: visibility yuborilmaydi", () => {
  const { ws, last } = setup({ hidden: true });
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false });
  assert.deepEqual(last().sent, [{ t: "hello", v: 1 }]);
});

test("qayta ulanish: proto 1 ga qaytadi (hello kelguncha), caps saqlanadi", () => {
  const { ws, store, last, rc } = setup();
  ws.connect(); last().open();
  last().msg({ t: "hello", v: 2 });
  last().drop();
  rc()[0].fn();
  last().open();
  assert.equal(store.get().proto, 1);
  assert.deepEqual(store.get().caps, [...CAPS]);
  // yangi ulanish hello'si caps'ni almashtiradi (birlashtirmaydi): server qisqartirsa UI ham darrov qisqaradi
  last().msg({ t: "hello", guest: false, v: 3, caps: ["view", "task"] });
  assert.deepEqual(store.get().caps, ["view", "task"]);
});

test("backoff: 1500 dan o'sadi, 10000 bilan cheklanadi, open'dan keyin qaytadi", () => {
  const { ws, last, timers, socks } = setup();
  ws.connect();
  const delays = [];
  for (let i = 0; i < 8; i++) {
    last().drop();
    const t = timers[timers.length - 1];
    delays.push(t.ms);
    t.fn();   // taymer ishladi → yangi ulanish
  }
  assert.equal(delays[0], 1500);
  for (let i = 1; i < delays.length; i++) assert.ok(delays[i] >= delays[i - 1]);
  assert.ok(delays[1] > 1500);
  assert.equal(Math.max(...delays), 10000);
  assert.equal(delays[delays.length - 1], 10000);
  assert.equal(socks.length, 9);

  last().open();
  last().drop();
  assert.equal(timers[timers.length - 1].ms, 1500);
});

test("eski soket hodisalari e'tiborsiz (sock !== ws)", () => {
  const { ws, store, socks, timers } = setup();
  ws.connect();
  const old = socks[0];
  old.drop();
  timers[0].fn();
  const n = timers.length;
  old.onclose();                       // eski soket yana yopildi
  assert.equal(timers.length, n);      // yangi taymer yo'q
  old.onmessage({ data: JSON.stringify({ t: "hello", guest: true, v: 2 }) });
  assert.equal(store.get().guest, false);
});

test("close(): taymer bekor, qayta ulanmaydi, listener olib tashlanadi", () => {
  const { ws, last, rc, socks, doc } = setup();
  ws.connect(); last().open();
  last().drop();
  assert.equal(rc().length, 1);
  ws.close();
  assert.equal(rc()[0].cleared, true);
  assert.equal(doc.listeners.has("visibilitychange"), false);
  rc()[0].fn();                        // bekor qilingan taymer baribir ishlasa ham
  assert.equal(socks.length, 1);
});

test("close(): ochiq soketni yopadi, onclose'dan keyin taymer qo'yilmaydi", () => {
  const { ws, store, last, rc } = setup();
  ws.connect(); last().open();
  ws.close();
  assert.equal(last().closed, true);
  last().drop();
  assert.equal(store.get().conn, "closed");
  assert.equal(rc().length, 0);
});

test("qayta ulanish: server hello → hello → office (joriy ofis) → watch tartibida", () => {
  const { ws, store, last } = setup({ current: { kind: "agent", role: "qa", agentId: "A3" } });
  ws.connect();
  last().open();
  last().msg({ t: "hello", guest: false, v: 2 });
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: { ...office([]), sess: "cp-b" } });
  last().drop();
  ws.connect();
  last().open();
  assert.deepEqual(last().sent, []);
  last().msg({ t: "hello", guest: false, v: 2 });
  assert.deepEqual(last().sent, [{ t: "hello", v: 2 }, { t: "office", sess: "cp-b" }, { t: "watch", pane: "A3" }]);
  // server avval offices[0] holatini yuboradi — so'ralgan ofis kelguncha e'tiborsiz
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: { ...office([]), sess: "cp-a" } });
  assert.equal(store.get().office.sess, "cp-b");
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: { ...office([{ role: "qa", state: "idle" }]), sess: "cp-b" } });
  assert.equal(store.get().office.agents.length, 1);
  // keyingi holatlar odatdagidek qabul qilinadi
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: { ...office([]), sess: "cp-a" } });
  assert.equal(store.get().office.sess, "cp-a");
});

test("so'ralgan ofis ro'yxatda yo'q bo'lsa — kelgan holat qabul qilinadi", () => {
  const { ws, store, last } = setup();
  ws.connect();
  last().open();
  ws.send({ t: "office", sess: "cp-gone" });
  last().msg({ t: "state", offices: ["cp-a"], office: office([]) });
  assert.equal(store.get().office.sess, "cp-a");
});

test("visibility takrorlanmaydi", () => {
  const { ws, last, doc } = setup({ hidden: true });
  ws.connect();
  last().open();
  last().msg({ t: "hello", guest: false, v: 2 });
  doc.fire("visibilitychange");
  doc.hidden = false;
  doc.fire("visibilitychange");
  assert.deepEqual(last().sent.filter((m) => m.t === "visibility"), [{ t: "visibility", hidden: true }, { t: "visibility", hidden: false }]);
});

// --- ruxsat rad etilishi: GET /auth/status ---
function setupAuth(statusBody, { down = 0 } = {}) {
  const socks = [], fetches = [];
  class FakeWS {
    constructor() { this.readyState = 0; this.sent = []; this.closed = false; socks.push(this); }
    send(s) { this.sent.push(JSON.parse(s)); }
    close() { this.closed = true; }
    open() { this.readyState = 1; this.onopen(); }
    fail() { this.readyState = 3; this.onclose(); }
  }
  const timers = [];
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const store = createStore(initialState());
  // down: birinchi N ta so'rov tarmoq xatosi bilan tugaydi (server o'chiq)
  const fetchImpl = async (u, o) => { fetches.push([u, o]); if (fetches.length <= down) throw new TypeError("fetch failed"); return { ok: true, json: async () => statusBody }; };
  const ws = createWs({ store, url: "ws://x/ws", WebSocketImpl: FakeWS, doc, statusUrl: "/auth/status", fetchImpl,
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearTimer: (t) => { t.cleared = true; } });
  const fire = () => { const t = timers.filter((x) => !x.cleared).pop(); t.cleared = true; t.fn(); };
  return { ws, store, socks, last: () => socks[socks.length - 1], fetches, timers, fire };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

test("auth: 1 ta muvaffaqiyatsiz ulanish — status so'ralmaydi", async () => {
  const { ws, last, fetches } = setupAuth({ mode: "owner", ok: false });
  ws.connect(); last().fail(); await flush();
  assert.equal(fetches.length, 0);
});

test("auth: 2 ta onopen'siz yopilish + ok:false → conn 'denied', qayta ulanish to'xtaydi", async () => {
  const { ws, store, last, fetches, timers, fire } = setupAuth({ mode: "owner", ok: false });
  ws.connect(); last().fail(); fire(); last().fail(); await flush();
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0][0], "/auth/status");
  assert.equal(fetches[0][1].cache, "no-store");
  assert.equal(store.get().conn, "denied");
  assert.equal(store.get().authMode, "owner");
  assert.ok(timers.every((t) => t.cleared));
});

test("auth: mehmon rejimi — authMode 'guest'", async () => {
  const { ws, store, last, fire } = setupAuth({ mode: "guest", ok: false });
  ws.connect(); last().fail(); fire(); last().fail(); await flush();
  assert.equal(store.get().authMode, "guest");
});

test("auth: ok:true — backoff davom etadi, status qayta so'ralmaydi (tsikl yo'q)", async () => {
  const { ws, store, last, fetches, fire } = setupAuth({ mode: "owner", ok: true });
  ws.connect(); last().fail(); fire(); last().fail(); await flush();
  fire(); last().fail(); fire(); last().fail(); await flush();
  assert.equal(fetches.length, 1);
  assert.equal(store.get().conn, "closed");
});

test("auth: muvaffaqiyatli ulanish hisoblagichni nolga tushiradi", async () => {
  const { ws, last, fetches, fire } = setupAuth({ mode: "owner", ok: true });
  ws.connect(); last().fail(); fire(); last().fail(); await flush();
  fire(); last().open(); last().fail();          // ochildi → hisoblagich 0, statusAsked qayta tiklanadi
  fire(); last().fail(); await flush();
  assert.equal(fetches.length, 1);               // bitta muvaffaqiyatsizlik yetarli emas
  fire(); last().fail(); await flush();
  assert.equal(fetches.length, 2);
});

test("guestShare: egasida state'dan olinadi, o'zgarmasa o'sha obyekt; mehmonda doim null", () => {
  const { ws, store, last } = setup();
  ws.connect(); last().open();
  last().msg({ t: "hello", guest: false, v: 2 });
  const gs = { enabled: true, offices: ["cp-a"], showBranch: false };
  last().msg({ t: "state", offices: ["cp-a"], office: office([]), guestShare: gs });
  const g1 = store.get().guestShare;
  assert.deepEqual(g1, gs);
  last().msg({ t: "state", offices: ["cp-a"], office: office([]), guestShare: { ...gs } });
  assert.equal(store.get().guestShare, g1);
  last().msg({ t: "state", offices: ["cp-a"], office: office([]) });
  assert.equal(store.get().guestShare, null);
  last().msg({ t: "hello", guest: true, v: 2 });
  last().msg({ t: "state", offices: ["cp-a"], office: office([]), guestShare: gs });
  assert.equal(store.get().guestShare, null);
});

test("initialOffice: ro'yxatda bo'lsa birinchi state'da so'raladi, standart ofis store'ga yozilmaydi", () => {
  const { ws, store, last } = setup({ initialOffice: "cp-b" });
  ws.connect(); last().open();
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: office([]) });
  assert.deepEqual(last().sent.at(-1), { t: "office", sess: "cp-b" });
  assert.equal(store.get().office, null);
  assert.deepEqual(store.get().offices, ["cp-a", "cp-b"]);
  last().msg({ t: "state", offices: ["cp-a", "cp-b"], office: { ...office([]), sess: "cp-b" } });
  assert.equal(store.get().office.sess, "cp-b");
});

test("initialOffice: ro'yxatda yo'q yoki allaqachon tanlangan bo'lsa server ofisi olinadi, faqat bir marta", () => {
  for (const want of ["cp-z", "cp-a"]) {
    const { ws, store, last } = setup({ initialOffice: want });
    ws.connect(); last().open();
    const n = last().sent.length;
    last().msg({ t: "state", offices: ["cp-a"], office: office([]) });
    assert.equal(last().sent.length, n);
    assert.equal(store.get().office.sess, "cp-a");
  }
});

test("initialOffice ro'yxat: ?office last-office'dan ustun, ro'yxatda yo'q nomzod o'tkazib yuboriladi", () => {
  const cases = [
    { want: ["cp-b", "cp-c"], sent: "cp-b" },     // ?office bor — u tanlanadi
    { want: ["cp-z", "cp-c"], sent: "cp-c" },     // ?office noma'lum — last-office
    { want: [null, "cp-c"], sent: "cp-c" },       // ?office yo'q — last-office
    { want: ["cp-z", "cp-y"], sent: null },       // ikkalasi noma'lum — server ofisi (cp-a)
    { want: ["cp-a", "cp-c"], sent: null },       // ?office allaqachon joriy — last-office ustidan yozmaydi
    { want: ["<img src=x onerror=1>", 5, "x".repeat(201), "cp-b"], sent: "cp-b" },   // satr emas / juda uzun — tashlanadi
  ];
  for (const { want, sent } of cases) {
    const { ws, store, last } = setup({ initialOffice: want });
    ws.connect(); last().open();
    const n = last().sent.length;
    last().msg({ t: "state", offices: ["cp-a", "cp-b", "cp-c"], office: office([]) });
    if (sent) {
      assert.deepEqual(last().sent.at(-1), { t: "office", sess: sent }, JSON.stringify(want));
      assert.equal(store.get().office, null);
    } else {
      assert.equal(last().sent.length, n, JSON.stringify(want));
      assert.equal(store.get().office.sess, "cp-a");
    }
    // faqat birinchi state'da: keyingisida qayta so'ralmaydi
    const m = last().sent.length;
    last().msg({ t: "state", offices: ["cp-a", "cp-b", "cp-c"], office: { ...office([]), sess: sent || "cp-a" } });
    assert.equal(last().sent.length, m);
  }
});

test("auth: server o'chiq (fetch xato) — yana 2 ta yopilishdan keyin qayta so'raladi, ok:false → denied", async () => {
  const { ws, store, last, fetches, fire } = setupAuth({ mode: "owner", ok: false }, { down: 1 });
  ws.connect(); last().fail(); fire(); last().fail(); await flush();
  assert.equal(fetches.length, 1);
  assert.notEqual(store.get().conn, "denied");
  fire(); last().fail(); await flush();
  assert.equal(fetches.length, 1);              // 1 ta yopilish — hali so'ralmaydi
  fire(); last().fail(); await flush();
  assert.equal(fetches.length, 2);
  assert.equal(store.get().conn, "denied");
});
