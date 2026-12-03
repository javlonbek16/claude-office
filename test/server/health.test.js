"use strict";
// /health: poller holati (soxta soat — real kutish yo'q) va HTTP shartnomasi
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { createPoller } = require("../../server/state-poller");
const { createHealth } = require("../../server/health");
const { createHttpHandler } = require("../../server/http");
const { createAuth } = require("../../server/auth");
const { fakeClient } = require("./helpers");

const agent = (pane) => ({ role: "dev", pane, state: "idle", when: "", what: "", tokens: {} });

// Soxta soat: setTimeout va Date soxta, setImmediate haqiqiy (poll zanjiri shu bilan tugaydi)
function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const flush = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };
  const advance = async (ms, step = 500) => {
    t.mock.timers.tick(0);
    await flush();
    for (let x = 0; x < ms; x += step) {
      t.mock.timers.tick(step);
      await flush();
    }
  };
  const src = { down: false, empty: false };
  const source = {
    listOffices: async () => ["cp-a"],
    fetchStates: async (list) => new Map(list.map((s) => [s, src.down ? null : { sess: s, agents: src.empty ? [] : [agent("%1")], services: [] }])),
  };
  const sent = [];
  const p = createPoller({
    source, interval: 1000, idleInterval: 2000, warn: () => {}, now: () => Date.now(),
    send: (client, str) => sent.push(JSON.parse(str)),
  });
  t.after(() => p.stop());
  const health = createHealth({ poller: p, now: () => Date.now() });
  return { src, p, health, advance, sent };
}

test("health: obunachi yo'q — ok, poller ishlamaydi", async (t) => {
  const { health, advance } = setup(t);
  await advance(5000);
  const h = health();
  assert.strictEqual(h.status, "ok");
  assert.strictEqual(h.uptimeS, 5);
  assert.deepStrictEqual(h.poller, { running: false, subscribers: 0, lastOkAgoMs: null, consecutiveFails: 0, intervalMs: 1000, lastPollMs: null, pollMsP95: null });
  assert.deepStrictEqual(h.serve, { enabled: false, alive: false, unsupported: false, restarts: 0 });
});

test("health: obuna + muvaffaqiyatli poll'lar — ok, lastOkAgoMs kichik", async (t) => {
  const { p, health, advance } = setup(t);
  p.subscribe(fakeClient(), "cp-a");
  await advance(60000);
  const h = health();
  assert.strictEqual(h.status, "ok");
  assert.strictEqual(h.poller.running, true);
  assert.strictEqual(h.poller.subscribers, 1);
  assert.strictEqual(h.poller.consecutiveFails, 0);
  assert.strictEqual(h.poller.intervalMs, 2000, "hamma bo'sh — sekin tik");
  assert.ok(h.poller.lastOkAgoMs >= 0 && h.poller.lastOkAgoMs <= 2000, String(h.poller.lastOkAgoMs));
});

test("health: poll'lar 31 s xato — degraded, >120 s — fail; tiklansa ok; obunachi ketsa ok", async (t) => {
  const { src, p, health, advance } = setup(t);
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await advance(3000);
  src.down = true;
  await advance(29000);
  assert.strictEqual(health().status, "ok", "30 s gacha ok");
  await advance(2000);
  let h = health();
  assert.strictEqual(h.status, "degraded");
  assert.ok(h.poller.lastOkAgoMs > 30000);
  assert.ok(h.poller.consecutiveFails >= 10);
  await advance(90000);
  h = health();
  assert.strictEqual(h.status, "fail");
  assert.ok(h.poller.lastOkAgoMs > 120000);
  src.down = false;
  await advance(3000);
  assert.strictEqual(health().status, "ok");
  assert.strictEqual(health().poller.consecutiveFails, 0);
  src.down = true;
  await advance(40000);
  assert.strictEqual(health().status, "degraded");
  p.unsubscribe(c);
  h = health();
  assert.strictEqual(h.status, "ok", "obunachi yo'q — poller atayin to'xtagan");
  assert.strictEqual(h.poller.running, false);
});

test("health: 0 agentli holat olinsa — ok (yuborilmaydi), null — degraded", async (t) => {
  const { src, p, health, advance, sent } = setup(t);
  p.subscribe(fakeClient(), "cp-a");
  await advance(3000);
  const before = sent.length;
  assert.strictEqual(sent[before - 1].office.agents.length, 1);
  src.empty = true;
  await advance(40000);
  let h = health();
  assert.strictEqual(h.status, "ok");
  assert.strictEqual(h.poller.consecutiveFails, 0);
  assert.ok(h.poller.lastOkAgoMs <= 2000, String(h.poller.lastOkAgoMs));
  assert.strictEqual(sent.length, before, "0 agentli holat klientga yuborilmaydi");
  assert.strictEqual(p.stateOf("cp-a").agents.length, 1, "oxirgi holat saqlanadi");
  src.empty = false;
  src.down = true;
  await advance(40000);
  h = health();
  assert.strictEqual(h.status, "degraded");
  assert.ok(h.poller.consecutiveFails >= 10);
});

test("health: uzoq to'xtab turgandan keyin yangi obuna — eskirish sikl boshidan hisoblanadi", async (t) => {
  const { src, p, health, advance } = setup(t);
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await advance(2000);
  p.unsubscribe(c);
  await advance(600000);
  src.down = true;
  p.subscribe(fakeClient(), "cp-a");
  await advance(20000);
  assert.strictEqual(health().status, "ok", "sikl 20 s oldin boshlangan");
  assert.ok(health().poller.lastOkAgoMs > 600000);
  await advance(11000);
  assert.strictEqual(health().status, "degraded");
});

test("health: serve getter'i JSON'ga o'tadi", () => {
  const poller = { health: () => ({ running: false, subscribers: 0, lastOkAgoMs: null, consecutiveFails: 0, intervalMs: 1000, staleMs: 0 }) };
  const serve = { health: () => ({ enabled: true, alive: true, unsupported: false, restarts: 2 }) };
  const h = createHealth({ poller, serve })();
  assert.deepStrictEqual(h.serve, { enabled: true, alive: true, unsupported: false, restarts: 2 });
  assert.deepStrictEqual(Object.keys(h), ["status", "uptimeS", "poller", "serve", "ws", "mem", "eventLoopLagMs"]);
});

async function serve(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const req = (p) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: p }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, type: res.headers["content-type"], body: data }));
    }).on("error", reject);
  });
  try { await fn(req); } finally { server.close(); }
}

const stub = (status) => () => ({
  status, uptimeS: 7,
  poller: { running: status !== "ok", subscribers: 1, lastOkAgoMs: 500, consecutiveFails: 0, intervalMs: 1000 },
  serve: { enabled: true, alive: true, unsupported: false, restarts: 0 },
});
const base = { publicDir: __dirname, xtermDir: __dirname, threeDir: __dirname, threeFiles: {} };

test("HTTP /health: tana ok|degraded|fail (doim 200), JSON — fail da 503", async () => {
  let status = "ok";
  const h = stub("ok");
  await serve(createHttpHandler({ ...base, owner: false, health: () => ({ ...h(), status }) }), async (req) => {
    for (const s of ["ok", "degraded", "fail"]) {
      status = s;
      const r = await req("/health");
      assert.deepStrictEqual([r.status, r.body], [200, s]);
      for (const p of ["/health?full=1", "/health.json"]) {
        const j = await req(p);
        assert.strictEqual(j.status, s === "fail" ? 503 : 200, p);
        assert.strictEqual(j.type, "application/json");
        const body = JSON.parse(j.body);
        assert.strictEqual(body.status, s);
        assert.deepStrictEqual(Object.keys(body.poller), ["running", "subscribers", "lastOkAgoMs", "consecutiveFails", "intervalMs"]);
        assert.deepStrictEqual(Object.keys(body.serve), ["enabled", "alive", "unsupported", "restarts"]);
      }
    }
    status = "ok";
    assert.strictEqual((await req("/health?full=0")).body, "ok");
  });
  // health berilmagan — eski xatti-harakat
  await serve(createHttpHandler({ ...base, owner: false }), async (req) => {
    assert.strictEqual((await req("/health")).body, "ok");
    assert.strictEqual((await req("/health?full=1")).status, 404);
  });
});

test("HTTP /health mehmon rejimida: oddiy — doim ok, JSON — 404", async () => {
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: "/nonexistent", log: () => {}, delayMs: 0 });
  await serve(createHttpHandler({ ...base, guest: true, auth, health: stub("fail") }), async (req) => {
    assert.deepStrictEqual(await req("/health").then((r) => [r.status, r.body]), [200, "ok"]);
    for (const p of ["/health?full=1", "/health.json"]) {
      const r = await req(p);
      assert.strictEqual(r.status, 404, p);
      assert.strictEqual(r.body, "", p);
    }
  });
});

// --- ?full=1 qo'shimchalari: poll davomiyligi, ws, mem, eventLoopLagMs ---

test("health: lastPollMs — oxirgi muvaffaqiyatli poll davomiyligi, pollMsP95 — oxirgi 60 tasidan", async (t) => {
  let clock = 0;
  const durations = [];
  let fail = false;
  const source = {
    listOffices: async () => ["cp-a"],
    fetchStates: async (list) => {
      clock += durations.shift() ?? 5;
      return new Map(list.map((s) => [s, fail ? null : { sess: s, agents: [agent("%1")], services: [] }]));
    },
  };
  const p = createPoller({ source, warn: () => {}, now: () => clock, send: () => {} });
  t.after(() => p.stop());
  const c = fakeClient();
  c.visible = false; // sikl ishlamaydi — poll'lar faqat kick bilan
  p.subscribe(c, "cp-a");
  await p.kick("cp-a");
  assert.strictEqual(p.health().lastPollMs, 5);
  assert.strictEqual(p.health().pollMsP95, 5);
  // 1..100 ms: oynada oxirgi 60 tasi (41..100) qoladi, p95 = 97
  for (let i = 1; i <= 100; i++) {
    durations.push(i);
    await p.kick("cp-a");
  }
  assert.strictEqual(p.health().lastPollMs, 100);
  assert.strictEqual(p.health().pollMsP95, 97);
  // muvaffaqiyatsiz poll qiymatlarni o'zgartirmaydi
  fail = true;
  durations.push(1000);
  await p.kick("cp-a");
  assert.strictEqual(p.health().lastPollMs, 100);
  assert.strictEqual(p.health().pollMsP95, 97);
  const h = createHealth({ poller: p, ws: () => ({ clients: 3, guests: 1, v2: 2 }), mem: () => ({ rssMB: 50.5, heapUsedMB: 10.2 }), lag: () => 7 })();
  assert.strictEqual(h.poller.lastPollMs, 100);
  assert.strictEqual(h.poller.pollMsP95, 97);
  assert.deepStrictEqual(h.ws, { clients: 3, guests: 1, v2: 2 });
  assert.deepStrictEqual(h.mem, { rssMB: 50.5, heapUsedMB: 10.2 });
  assert.strictEqual(h.eventLoopLagMs, 7);
});

test("health: standart mem va eventLoopLagMs — sonlar; ws berilmasa nollar", () => {
  const poller = { health: () => ({ running: false, subscribers: 0, lastOkAgoMs: null, consecutiveFails: 0, intervalMs: 1000, staleMs: 0 }) };
  const h = createHealth({ poller })();
  assert.deepStrictEqual(h.ws, { clients: 0, guests: 0, v2: 0 });
  assert.deepStrictEqual(Object.keys(h.mem), ["rssMB", "heapUsedMB"]);
  assert.ok(h.mem.rssMB > 0 && h.mem.heapUsedMB > 0 && h.mem.rssMB >= h.mem.heapUsedMB, JSON.stringify(h.mem));
  assert.ok(Number.isInteger(h.eventLoopLagMs) && h.eventLoopLagMs >= 0, String(h.eventLoopLagMs));
  assert.strictEqual(h.poller.lastPollMs, null);
  assert.strictEqual(h.poller.pollMsP95, null);
});

test("createLagMonitor: bloklangan event loop p99 da ko'rinadi; oyna o'tgach tozalanadi", async () => {
  const { createLagMonitor } = require("../../server/health");
  let t = 0;
  const lag = createLagMonitor({ resolution: 10, now: () => t });
  await new Promise((r) => setTimeout(r, 30));
  const end = Date.now() + 80;
  while (Date.now() < end) { /* event loop'ni bloklash */ }
  await new Promise((r) => setTimeout(r, 30));
  const v = lag();
  assert.ok(v >= 40, String(v));
  t = 60000; // oyna o'tdi: shu o'qishdan keyin tozalanadi
  assert.ok(lag() >= 40);
  assert.strictEqual(lag(), 0, "tozalangandan keyin namuna yo'q");
});

test("HTTP /health?full=1: ws klientlari (v2), mem, eventLoopLagMs, poll davomiyligi — egasi rejimida", async (t) => {
  const { attachWs } = require("../../server/ws");
  const WebSocket = require("ws");
  const poller = {
    subscribe() {}, unsubscribe() {},
    health: () => ({ running: true, subscribers: 2, lastOkAgoMs: 100, consecutiveFails: 0, intervalMs: 1000, lastPollMs: 12, pollMsP95: 40, staleMs: 100 }),
  };
  let ws;
  const server = http.createServer(createHttpHandler({ ...base, owner: false, health: createHealth({ poller, ws: () => ws.stats() }) }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  ws = attachWs({
    server, guest: false, guestAuthed: () => false, owner: false, home: "/home/u", poller, actions: {}, notifs: { items: () => [] },
    makeMirror: () => ({ close: async () => {} }), warn: () => {}, port,
  });
  const socks = [];
  t.after(() => {
    for (const s of socks) s.terminate();
    ws.wss.close();
    server.close();
  });
  const open = async (hello) => {
    const s = new WebSocket(`ws://127.0.0.1:${port}/`, { origin: `http://127.0.0.1:${port}` });
    socks.push(s);
    await new Promise((resolve, reject) => { s.once("open", resolve); s.once("error", reject); });
    if (hello) s.send(JSON.stringify({ t: "hello", v: 2 }));
  };
  await open(true);
  await open(false);
  const get = (p) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: p }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    }).on("error", reject);
  });
  let body;
  for (let i = 0; i < 50; i++) { // hello xabari serverda ishlanguncha
    body = JSON.parse((await get("/health?full=1")).body);
    if (body.ws.v2 === 1) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.deepStrictEqual(body.ws, { clients: 2, guests: 0, v2: 1 });
  assert.strictEqual(body.poller.lastPollMs, 12);
  assert.strictEqual(body.poller.pollMsP95, 40);
  assert.deepStrictEqual(Object.keys(body.poller), ["running", "subscribers", "lastOkAgoMs", "consecutiveFails", "intervalMs", "lastPollMs", "pollMsP95"]);
  assert.ok(body.mem.rssMB > 0 && body.mem.heapUsedMB > 0);
  assert.ok(Number.isInteger(body.eventLoopLagMs));
  assert.strictEqual((await get("/health")).body, "ok", "oddiy /health o'zgarmagan");
});
