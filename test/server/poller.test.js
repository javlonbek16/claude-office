"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createPoller, panesOf } = require("../../server/state-poller");
const { createSource } = require("../../server/state-source");
const { sleep, fakeClient } = require("./helpers");

const agent = (pane, state = "idle") => ({ role: "dev" + pane, pane, state, when: "", what: "", tokens: {} });
const mkState = (sess, extra = {}) => ({ sess, repo: sess.slice(3), dir: "/x", branch: "main", agents: [agent("%1")], services: [{ name: "app", pane: "%9", running: true }], ...extra });

function fakeSource() {
  const src = {
    offices: ["cp-a", "cp-b"],
    states: { "cp-a": mkState("cp-a"), "cp-b": mkState("cp-b") },
    listCalls: 0,
    fetchCalls: [],
    listOffices: async () => { src.listCalls++; return [...src.offices]; },
    fetchStates: async (list) => {
      src.fetchCalls.push([...list]);
      return new Map(list.map((s) => [s, src.states[s] === undefined ? null : JSON.parse(JSON.stringify(src.states[s]))]));
    },
  };
  return src;
}

const mk = (source, opts = {}) => createPoller({ source, interval: 20, warn: () => {}, ...opts });

test("dedupe: o'zgarmagan holat bir marta yuboriladi", async () => {
  const src = fakeSource();
  const p = mk(src);
  const c = fakeClient();
  p.subscribe(c, null);
  await sleep(150);
  assert.ok(src.listCalls >= 3, "bir necha tik bo'ldi");
  assert.strictEqual(c.msgs("state").length, 1);
  assert.strictEqual(c.office, "cp-a");
  src.states["cp-a"].agents[0].state = "busy";
  await sleep(60);
  const st = c.msgs("state");
  assert.strictEqual(st.length, 2);
  assert.strictEqual(st[1].office.agents[0].state, "busy");
  assert.deepStrictEqual(st[1].offices, ["cp-a", "cp-b"]);
  p.stop();
});

test("bitta tik: listOffices bir marta, faqat ko'rinadigan obunachisi bor ofislar so'raladi", async () => {
  const src = fakeSource();
  src.offices = ["cp-a", "cp-b", "cp-c"];
  src.states["cp-c"] = mkState("cp-c");
  const p = mk(src);
  const a1 = fakeClient(), a2 = fakeClient(), b = fakeClient();
  p.subscribe(a1, "cp-a");
  await sleep(30);
  p.subscribe(a2, "cp-a");
  p.subscribe(b, "cp-b");
  await sleep(100);
  const last = src.fetchCalls[src.fetchCalls.length - 1].sort();
  assert.deepStrictEqual(last, ["cp-a", "cp-b"]);
  assert.ok(src.fetchCalls.every((l) => !l.includes("cp-c")));
  assert.ok(src.fetchCalls.every((l) => new Set(l).size === l.length), "har ofis bir marta");
  assert.strictEqual(p.subscribers("cp-a"), 2);
  assert.strictEqual(p.subscribers("cp-b"), 1);
  assert.strictEqual(a2.msgs("state").length, 1, "yangi obunachi oxirgi holatni darhol oladi");
  p.stop();
});

test("ko'rinadigan obunachi qolmasa taymer to'xtaydi, qaytsa darhol holat", async () => {
  const src = fakeSource();
  const p = mk(src);
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(60);
  assert.strictEqual(p.isRunning(), true);
  p.setVisible(c, false);
  assert.strictEqual(p.isRunning(), false);
  await sleep(30);
  const n = src.listCalls;
  await sleep(100);
  assert.strictEqual(src.listCalls, n, "yashirin klient uchun poll yo'q");
  const before = c.msgs("state").length;
  p.setVisible(c, true);
  assert.strictEqual(c.msgs("state").length, before + 1, "oxirgi holat darhol");
  assert.strictEqual(p.isRunning(), true);
  p.unsubscribe(c);
  assert.strictEqual(p.isRunning(), false);
  assert.strictEqual(p.subscribers("cp-a"), 0);
  await sleep(30);
  const m = src.listCalls;
  await sleep(80);
  assert.strictEqual(src.listCalls, m, "klient yo'q — poll yo'q");
});

test("ofislar ro'yxati o'zgarsa hammaga yangi holat; yo'qolgan ofis obunachilari offices[0] ga", async () => {
  const src = fakeSource();
  const p = mk(src);
  const a = fakeClient(), b = fakeClient();
  p.subscribe(a, "cp-a");
  p.subscribe(b, "cp-b");
  await sleep(80);
  assert.strictEqual(a.msgs("state").length, 1);
  assert.strictEqual(b.msgs("state").length, 1);
  src.offices = ["cp-a", "cp-b", "cp-new"];
  await sleep(60);
  assert.strictEqual(a.msgs("state").length, 2);
  assert.deepStrictEqual(a.msgs("state")[1].offices, ["cp-a", "cp-b", "cp-new"]);
  assert.strictEqual(b.msgs("state").length, 2);
  src.offices = ["cp-a"];
  await sleep(60);
  assert.strictEqual(b.office, "cp-a");
  assert.strictEqual(b.msgs("state").pop().office.sess, "cp-a");
  p.stop();
});

test("xato qoidasi: bo'sh/yo'q holat yuborilmaydi, oxirgi holat qoladi, 3 xatodan keyin bitta warn", async () => {
  const src = fakeSource();
  const warns = [];
  const p = mk(src, { warn: (w) => warns.push(w) });
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(60);
  assert.strictEqual(c.msgs("state").length, 1);
  src.states["cp-a"] = { ...mkState("cp-a"), agents: [] };
  await sleep(60);
  src.states["cp-a"] = null;
  await sleep(100);
  assert.strictEqual(c.msgs("state").length, 1, "yarim holat yuborilmadi");
  assert.strictEqual(p.stateOf("cp-a").agents.length, 1, "oxirgi holat saqlandi");
  assert.strictEqual(warns.length, 1);
  p.stop();
});

test("mehmonga guestView, oddiy klientga to'liq holat", async () => {
  const src = fakeSource();
  let calls = 0;
  const p = mk(src, { guestView: (s) => { calls++; return { ...s, dir: "" }; } });
  const g1 = fakeClient({ guest: true }), g2 = fakeClient({ guest: true }), u = fakeClient();
  p.subscribe(g1, "cp-a");
  p.subscribe(g2, "cp-a");
  p.subscribe(u, "cp-a");
  await sleep(60);
  assert.strictEqual(g1.msgs("state")[0].office.dir, "");
  assert.strictEqual(u.msgs("state")[0].office.dir, "/x");
  assert.strictEqual(calls, 1, "guestView bir marta hisoblanadi");
  p.stop();
});

test("enrich hook dedupe'dan oldin; kick va allowedPanes", async () => {
  const src = fakeSource();
  let n = 0;
  const p = mk(src, { interval: 10000, enrich: async (st, sess) => { n++; st.agents[0].permission = sess === "cp-a" ? { ask: "x" } : null; } });
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(30);
  assert.ok(n >= 1);
  assert.deepStrictEqual(c.msgs("state")[0].office.agents[0].permission, { ask: "x" });
  assert.deepStrictEqual([...p.allowedPanes("cp-a")].sort(), ["%1", "%9"]);
  assert.strictEqual(p.allowedPanes("cp-zzz").size, 0);
  src.states["cp-a"].agents.push(agent("%2"));
  await p.kick("cp-a");
  assert.ok(p.allowedPanes("cp-a").has("%2"));
  assert.strictEqual(c.msgs("state").length, 2);
  assert.deepStrictEqual([...panesOf(null)], []);
  assert.strictEqual(p.findOffice("%9"), "cp-a");
  assert.strictEqual(p.findOffice("%404"), null);
  p.stop();
});

test("ofis-darajali xato (--all --json) oxirgi holatni saqlaydi", async () => {
  let json = { ts: 1, offices: { "cp-a": { agents: [{ role: "dev", pane: "%1", state: "idle", since: "", what: "", tokens: { today: 1, convo: 2, ctx: 3, helpers_today: 0, split: [0, 0, 1, 0] } }] } } };
  const runFull = async (cmd, args) => {
    if (cmd === "tmux") return { ok: true, stdout: "cp-a\n", timedOut: false };
    if (args[0] === "--all") return { ok: true, stdout: JSON.stringify(json), timedOut: false };
    return { ok: true, stdout: "", timedOut: false };
  };
  const source = createSource({ runFull, tmux: async () => "", sessions: { liveSessions: async () => ({}), activeHelpers: async () => [] }, stateCmd: "x" });
  const p = mk(source, { interval: 10000 });
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(30);
  assert.strictEqual(c.msgs("state").length, 1);
  json = { ts: 2, offices: { "cp-a": { error: "boom" } } };
  await p.kick("cp-a");
  assert.strictEqual(c.msgs("state").length, 1);
  assert.strictEqual(p.stateOf("cp-a").agents[0].tokens.total, 2);
  p.stop();
});

test("vaqtinchalik bo'sh ofislar ro'yxati yuborilmaydi (3 marta ketma-ket bo'lsagina)", async () => {
  const src = fakeSource();
  const p = mk(src);
  const c = fakeClient();
  p.subscribe(c, null);
  await sleep(60);
  let n = 0;
  src.listOffices = async () => { src.listCalls++; n++; return n <= 2 ? [] : ["cp-a", "cp-b"]; };
  await sleep(120);
  assert.ok(c.msgs("state").every((m) => m.offices.length === 2), "bo'sh ro'yxat ketmadi");
  // haqiqatan yopilgan: 3+ marta bo'sh
  src.listOffices = async () => [];
  await sleep(150);
  assert.deepStrictEqual(c.msgs("state").pop().offices, []);
  p.stop();
});

test("birinchi ofis holati olinmasa: ro'yxat keladi va klient holati bor ofisga o'tadi", async () => {
  const src = fakeSource();
  src.offices = ["cp-aaa", "cp-a", "cp-b"];
  src.states["cp-aaa"] = null; // buzilgan sessiya
  const p = mk(src);
  const c = fakeClient();
  p.subscribe(c, null);
  await sleep(200);
  const st = c.msgs("state");
  assert.ok(st.length >= 1, "state keldi");
  assert.deepStrictEqual(st[0].offices, ["cp-aaa", "cp-a", "cp-b"]);
  assert.strictEqual(c.office, "cp-a");
  assert.strictEqual(st.pop().office.sess, "cp-a");
  p.stop();
});

test("o'zi tanlagan ofis holati olinmasa: ro'yxat office:null bilan, boshqa ofisga o'tkazilmaydi", async () => {
  const src = fakeSource();
  src.states["cp-b"] = null;
  const p = mk(src);
  const c = fakeClient();
  p.subscribe(c, "cp-b");
  await sleep(150);
  const st = c.msgs("state");
  assert.ok(st.length >= 1);
  assert.strictEqual(st.pop().office, null);
  assert.strictEqual(c.office, "cp-b");
  p.stop();
});
