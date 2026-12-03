"use strict";
// Moslashuvchan tik (Reliz B): soxta soat bilan — real kutish yo'q
const test = require("node:test");
const assert = require("node:assert");
const { createPoller } = require("../../server/state-poller");
const { fakeClient } = require("./helpers");

const agent = (pane, state = "idle") => ({ role: "dev" + pane, pane, state, when: "", what: "", tokens: {} });

// Soxta soat: setTimeout va Date soxta, setImmediate haqiqiy — microtask'lar (poll zanjiri) shu bilan tugaydi
function clock(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const flush = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };
  const advance = async (ms, step = 50) => {
    t.mock.timers.tick(0); // 0 ms li taymerlar (birinchi tik)
    await flush();
    for (let x = 0; x < ms; x += step) {
      t.mock.timers.tick(step);
      await flush();
    }
  };
  return { flush, advance };
}

function setup(t, { offices = ["cp-a", "cp-b"] } = {}) {
  const c = clock(t);
  const states = Object.fromEntries(offices.map((s) => [s, "idle"]));
  const fetches = []; // [vaqt, ofislar]
  const source = {
    listOffices: async () => [...offices],
    fetchStates: async (list) => {
      fetches.push([Date.now(), [...list]]);
      return new Map(list.map((s) => [s, { sess: s, agents: [agent("%1", states[s])], services: [] }]));
    },
  };
  const sent = []; // [vaqt, agent holati]
  const p = createPoller({
    source, interval: 1000, idleInterval: 2000, warn: () => {}, now: () => Date.now(),
    send: (client, str) => { sent.push([Date.now(), JSON.parse(str).office.agents[0].state]); client.ws.send(str); },
  });
  t.after(() => p.stop());
  const gaps = (from = 0) => {
    const ts = fetches.map((f) => f[0]).filter((x) => x >= from);
    return ts.slice(1).map((x, i) => x - ts[i]);
  };
  return { ...c, p, states, fetches, sent, gaps, t0: Date.now() };
}

test("bo'sh ofis — tik har 2 s, band/kutmoqda — har 1 s, bo'shasa yana 2 s", async (t) => {
  const s = setup(t);
  s.p.subscribe(fakeClient(), "cp-a");
  await s.advance(10_000);
  assert.deepStrictEqual(s.gaps(), [2000, 2000, 2000, 2000, 2000]);
  assert.strictEqual(s.p.stats().delay, 2000);
  assert.ok(s.fetches.every((f) => f[1].length === 1 && f[1][0] === "cp-a"), "faqat kuzatilayotgan ofis");

  s.states["cp-a"] = "busy";
  let from = Date.now();
  await s.advance(6000);
  assert.deepStrictEqual(s.gaps(from).slice(1), [1000, 1000, 1000, 1000], "busy ko'ringandan keyin har 1 s");
  assert.strictEqual(s.p.stats().delay, 1000);

  s.states["cp-a"] = "waiting";
  from = Date.now();
  await s.advance(4000);
  assert.deepStrictEqual(s.gaps(from), [1000, 1000, 1000, 1000]);

  s.states["cp-a"] = "off";
  from = Date.now();
  await s.advance(8000);
  assert.deepStrictEqual(s.gaps(from).slice(1), [2000, 2000, 2000]);
});

test("boshqa (kuzatilmayotgan yoki yashirin klientli) ofisdagi band agent tikni tezlatmaydi", async (t) => {
  const s = setup(t);
  s.states["cp-b"] = "busy";
  const a = fakeClient(), b = fakeClient();
  s.p.subscribe(a, "cp-a");
  s.p.subscribe(b, "cp-b");
  await s.advance(3000);
  assert.strictEqual(s.p.stats().delay, 1000, "cp-b ko'rinadi va band — tez");
  s.p.setVisible(b, false);
  const from = Date.now();
  await s.advance(8000);
  assert.deepStrictEqual(s.gaps(from).slice(1), [2000, 2000, 2000]);
});

test("klient amali (activity): shu tikning o'zida poll, tez rejim 5 s, keyin yana 2 s", async (t) => {
  const s = setup(t);
  const c = fakeClient();
  s.p.subscribe(c, "cp-a");
  await s.advance(4000); // tiklar: 0, 2000, 4000
  await s.advance(300);
  const n = s.fetches.length;
  const at = Date.now();
  s.p.activity("cp-a");
  await s.flush();
  assert.strictEqual(s.fetches.length, n + 1, "vaqt o'tmasdan poll bo'ldi");
  assert.strictEqual(s.fetches[n][0], at);
  // agent holati hook kechikishi bilan o'zgaradi — klientga 1.2 s ichida yetadi
  await s.advance(400);
  s.states["cp-a"] = "busy";
  const changed = Date.now();
  await s.advance(1500);
  const got = s.sent.find((x) => x[1] === "busy");
  assert.ok(got && got[0] - changed <= 1200, `busy ${got && got[0] - changed} ms da yetdi`);
  // tez rejim: sekin taymer qayta rejalangan — 4000 dan keyingi tik 5000 da (6000 emas)
  assert.ok(s.fetches.some((f) => f[0] === s.t0 + 5000));
  // bo'shadi: band holat ketgach, tez rejim (5 s) tugagach yana 2 s
  s.states["cp-a"] = "idle";
  await s.advance(8000);
  assert.deepStrictEqual(s.gaps(Date.now() - 4500), [2000, 2000]);
  assert.strictEqual(s.p.stats().delay, 2000);
});

test("kiritish (input) seriyasi: kick sekundiga ko'pi bilan bitta, tez rejim, 5 s dan keyin yana 2 s", async (t) => {
  const s = setup(t);
  s.p.subscribe(fakeClient(), "cp-a");
  await s.advance(4100);
  const k0 = s.p.stats().kicks;
  const start = Date.now();
  // 2.5 s davomida har 100 ms da tugma
  for (let i = 0; i < 25; i++) {
    s.p.input("cp-a");
    await s.advance(100);
  }
  assert.strictEqual(s.p.stats().kicks - k0, 3, "25 tugma — 3 kick (0, 1000, 2000 ms)");
  assert.strictEqual(s.p.stats().delay, 1000, "tez rejim");
  const burst = s.fetches.filter((f) => f[0] >= start).map((f) => f[0] - start);
  for (let i = 1; i < burst.length; i++) assert.ok(burst[i] - burst[i - 1] <= 1000, `oraliq ${burst.join(",")}`);
  // oxirgi tugmadan 5 s keyin tez rejim tugaydi
  const last = Date.now() - 100;
  await s.advance(5000);
  assert.strictEqual(s.p.stats().delay, 1000, "5 s hali to'lmadi (oxirgi tikda)");
  await s.advance(2000);
  assert.strictEqual(s.p.stats().delay, 2000);
  const from = last + 6000;
  await s.advance(6000);
  assert.deepStrictEqual(s.gaps(from), [2000, 2000]);
  // boshqa ofis kiritishi alohida hisoblanadi; ofissiz — hech narsa
  const k1 = s.p.stats().kicks;
  s.p.input("cp-a");
  s.p.input("cp-b");
  s.p.input(null);
  s.p.input("cp-a");
  assert.strictEqual(s.p.stats().kicks - k1, 2);
});
