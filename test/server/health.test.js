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
  assert.deepStrictEqual(h.poller, { running: false, subscribers: 0, lastOkAgoMs: null, consecutiveFails: 0, intervalMs: 1000 });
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
  assert.deepStrictEqual(Object.keys(h), ["status", "uptimeS", "poller", "serve"]);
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
