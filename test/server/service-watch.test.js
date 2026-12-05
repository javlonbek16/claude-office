"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createServiceWatcher, composeEnrich } = require("../../server/service-watch");
const { createPermissionEnricher } = require("../../server/permission-wire");

const st = (svcs) => ({ agents: [], services: Object.entries(svcs).map(([name, running]) => ({ name, pane: "%9", running, code: running ? "" : "1" })) });

function watcher(t0 = 1764000000123) {
  const got = [];
  let t = t0;
  const w = createServiceWatcher({ onEvents: (items) => got.push(...items), now: () => t });
  return { w, got, tick: (ms) => (t += ms) };
}

test("service watcher: true -> false bir marta; to'xtab turgani takrorlanmaydi; false -> true -> false yana", () => {
  const { w, got } = watcher();
  w.observe(st({ web: true, db: true }), "cp-a");
  assert.deepStrictEqual(got, []);
  w.observe(st({ web: false, db: true }), "cp-a");
  assert.strictEqual(got.length, 1);
  assert.deepStrictEqual(got[0], {
    id: got[0].id, ts: 1764000000.123, sess: "cp-a", office: "cp-a", role: "", service: "web",
    kind: "error", msg: "web to'xtadi", warn: false, key: "cp-a:web:error",
  });
  w.observe(st({ web: false, db: true }), "cp-a");
  w.observe(st({ web: false, db: true }), "cp-a");
  assert.strictEqual(got.length, 1, "to'xtab turgan servis — qayta hodisa yo'q");
  w.observe(st({ web: true, db: true }), "cp-a");
  w.observe(st({ web: false, db: true }), "cp-a");
  assert.strictEqual(got.length, 2);
  assert.notStrictEqual(got[0].id, got[1].id);
});

test("service watcher: birinchi ko'rishda to'xtagan va yo'qolgan servis — hodisa emas", () => {
  const { w, got } = watcher();
  w.observe(st({ web: false }), "cp-a");
  w.observe(st({ web: false }), "cp-a");
  assert.deepStrictEqual(got, []);
  w.observe(st({ web: true, db: true }), "cp-a");
  w.observe(st({ web: true }), "cp-a"); // db butunlay yo'qoldi
  assert.deepStrictEqual(got, []);
  w.observe(st({ web: true, db: false }), "cp-a"); // qayta paydo bo'ldi, to'xtagan — birinchi ko'rish
  assert.deepStrictEqual(got, []);
  w.observe({ agents: [] }, "cp-a"); // services yo'q
  w.observe(null, "cp-a");
  assert.deepStrictEqual(got, []);
});

test("service watcher: ofislar alohida; bir tikda bir nechta servis — bitta onEvents", () => {
  const calls = [];
  const w = createServiceWatcher({ onEvents: (items) => calls.push(items), now: () => 5000 });
  w.observe(st({ web: true, db: true }), "cp-a");
  w.observe(st({ web: false }), "cp-b");
  w.observe(st({ web: true }), "cp-b");
  assert.deepStrictEqual(calls, []);
  w.observe(st({ web: false, db: false }), "cp-a");
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(calls[0].map((e) => e.key), ["cp-a:web:error", "cp-a:db:error"]);
  w.observe(st({ web: false }), "cp-b");
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[1].map((e) => [e.office, e.service, e.ts]), [["cp-b", "web", 5]]);
});

test("composeEnrich: watcher throw qilsa ham permission o'rnatiladi; xato warn'ga", async () => {
  const PERM = { id: "abc123abc123", type: "tool", prompt: "p", detail: "", options: [] };
  // R2c: aniqlash adapterda — enricher detect(office, agentIds) bilan (soxta)
  const perm = createPermissionEnricher({ detect: async (office, ids) => Object.fromEntries(ids.map((id) => [id, PERM])), now: () => 7 });
  const warns = [];
  const bad = () => { throw new Error("watcher yiqildi"); };
  for (const order of [[bad, perm], [perm, bad]]) {
    const s = { agents: [{ agentId: "a_1", state: "waiting" }], services: [] };
    await composeEnrich(order, { warn: (w) => warns.push(w) })(s, "cp-a");
    assert.deepStrictEqual(s.agents[0].permission, { ...PERM, since: 7 });
  }
  assert.strictEqual(warns.length, 2);
  assert.match(warns[0], /cp-a: watcher yiqildi/);
  // onEvents (notifs.add) xatosi ham enrich'dan tashqariga chiqmaydi, holat esa yangilanadi
  const w = createServiceWatcher({ onEvents: () => { throw new Error("add yiqildi"); } });
  const e = composeEnrich([perm, w.observe], { warn: (m) => warns.push(m) });
  await e(st({ web: true }), "cp-a");
  await e(st({ web: false }), "cp-a");
  await e(st({ web: false }), "cp-a");
  assert.deepStrictEqual(warns.slice(2).map((m) => /add yiqildi/.test(m)), [true]);
});
