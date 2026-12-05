"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createPoller } = require("../../server/state-poller");
const { createV2 } = require("../../server/protocol/v2");
const { createSource } = require("../../server/state-source");
const { tmuxRuntime } = require("../helpers");
// R2b: manba runtime porti orqali — avvalgi injeksiya (runFull, tmux, serve, stateCmd, warn) adapterga beriladi
const sourceOf = ({ sessions, stateCmd, ...deps }) => createSource({ runtime: tmuxRuntime(deps, stateCmd ? { commands: { state: stateCmd } } : {}), sessions });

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

test("enrich hook dedupe'dan oldin; kick", async () => {
  const src = fakeSource();
  let n = 0;
  const p = mk(src, { interval: 10000, enrich: async (st, sess) => { n++; st.agents[0].permission = sess === "cp-a" ? { ask: "x" } : null; } });
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(30);
  assert.ok(n >= 1);
  assert.deepStrictEqual(c.msgs("state")[0].office.agents[0].permission, { ask: "x" });
  src.states["cp-a"].agents.push(agent("%2"));
  await p.kick("cp-a");
  assert.strictEqual(c.msgs("state").length, 2);
  p.stop();
});

test("F-5a legacy: ichki holat agentId/serviceId bilan, egasiga v2 (pane o'rnida, tartib saqlanadi); pane o'zgarsa qayta yuboriladi", async () => {
  const panes = { a_1: "%1", s_9: "%9" };
  const legacy = { localRef: (id) => panes[id] || null, idOfPane: () => null };
  const st = { sess: "cp-a", repo: "a", dir: "/x", branch: "", agents: [{ role: "dev", agentId: "a_1", state: "idle" }], services: [{ name: "app", serviceId: "s_9", running: true, code: "" }] };
  const src = { listOffices: async () => ["cp-a"], fetchStates: async (l) => new Map(l.map((s) => [s, structuredClone(st)])) };
  const p = createPoller({ source: src, interval: 10000, warn: () => {}, wires: { 2: createV2(legacy) }, guestView: (x) => require("../../server/auth").guestView(x, { showBranch: false }) });
  const c = fakeClient(), g = fakeClient({ guest: true });
  p.subscribe(c, "cp-a");
  p.subscribe(g, "cp-a");
  await sleep(30);
  const office = c.msgs("state")[0].office;
  assert.deepStrictEqual(office.agents, [{ role: "dev", pane: "%1", state: "idle" }]);
  assert.deepStrictEqual(Object.keys(office.agents[0]), ["role", "pane", "state"], "maydonlar tartibi v2 dagidek");
  assert.deepStrictEqual(office.services, [{ name: "app", pane: "%9", running: true, code: "" }]);
  assert.strictEqual(p.stateOf("cp-a").agents[0].agentId, "a_1", "ichki holat pane'siz");
  assert.ok(!c.sent.join("").includes("agentId") && !g.sent.join("").includes("_1"), "simda id yo'q");
  assert.deepStrictEqual(g.msgs("state")[0].office.agents[0].pane, "", "mehmon — v2 dagidek bo'sh pane");
  // xodim qayta ishga tushdi: id o'sha, pane boshqa — v2 klient yangi holatni oladi
  panes.a_1 = "%7";
  await p.kick("cp-a");
  assert.strictEqual(c.msgs("state").pop().office.agents[0].pane, "%7");
  p.stop();
});

test("ofis-darajali xato (--all --json) oxirgi holatni saqlaydi", async () => {
  let json = { ts: 1, offices: { "cp-a": { agents: [{ role: "dev", pane: "%1", state: "idle", since: "", what: "", tokens: { today: 1, convo: 2, ctx: 3, helpers_today: 0, split: [0, 0, 1, 0] } }] } } };
  const runFull = async (cmd, args) => {
    if (cmd === "tmux") return { ok: true, stdout: "cp-a\n", timedOut: false };
    if (args[0] === "--all") return { ok: true, stdout: JSON.stringify(json), timedOut: false };
    return { ok: true, stdout: "", timedOut: false };
  };
  const source = sourceOf({ runFull, tmux: async () => "", sessions: { liveSessions: async () => ({}), activeHelpers: async () => [] }, stateCmd: "x" });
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

// ---- manba xatolari: poller yiqilmaydi, buzilgan/bo'sh holat yuborilmaydi, tiklanadi ----

// Test davomida unhandledRejection'larni yig'adi
function trapRejections(t) {
  const got = [];
  const on = (err) => got.push(err);
  process.on("unhandledRejection", on);
  t.after(() => process.off("unhandledRejection", on));
  return got;
}

test("fetchStates throw qilsa: oxirgi holat saqlanadi, 3 xatodan keyin bitta warn, manba tuzalsa tiklanadi", async (t) => {
  const rej = trapRejections(t);
  const src = fakeSource();
  const warns = [];
  const p = mk(src, { warn: (w) => warns.push(w) });
  t.after(() => p.stop());
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(40);
  assert.strictEqual(c.msgs("state").length, 1);
  const ok = src.fetchStates;
  src.fetchStates = async () => { throw new Error("cpanel-state yiqildi"); };
  await sleep(150);
  assert.strictEqual(c.msgs("state").length, 1, "xato paytida hech narsa yuborilmadi");
  assert.strictEqual(p.stateOf("cp-a").agents.length, 1);
  assert.strictEqual(warns.length, 1, warns.join("\n"));
  assert.match(warns[0], /cp-a.*3 marta.*cpanel-state yiqildi/);
  assert.ok(p.isRunning(), "sikl to'xtamadi");
  src.fetchStates = ok;
  src.states["cp-a"].agents.push(agent("%2"));
  await sleep(60);
  assert.strictEqual(c.msgs("state").length, 2, "tiklangach yangi holat");
  assert.strictEqual(c.msgs("state")[1].office.agents.length, 2);
  // hisob nolga tushgan: yana 3 xato — yana bitta warn
  src.fetchStates = async () => { throw new Error("x"); };
  await sleep(150);
  assert.strictEqual(warns.length, 2);
  p.stop();
  assert.deepStrictEqual(rej, []);
});

test("fetchStates timeout (javob kelmaydi): oxirgi holat qoladi, kechikkan natija tashlanadi, keyin tiklanadi", async (t) => {
  const rej = trapRejections(t);
  const src = fakeSource();
  const warns = [];
  const p = mk(src, { warn: (w) => warns.push(w), sourceTimeout: 15 });
  t.after(() => p.stop());
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(40);
  const ok = src.fetchStates;
  const late = [];
  src.fetchStates = (list) => new Promise((resolve) => late.push(() => resolve(new Map(list.map((s) => [s, mkState(s, { branch: "kech" })])))));
  await sleep(200);
  assert.ok(late.length >= 3, `poll'lar navbatda qotib qolmadi (${late.length})`);
  assert.strictEqual(warns.filter((w) => /cp-a.*timeout/.test(w)).length, 1);
  assert.strictEqual(p.stateOf("cp-a").branch, "main");
  src.fetchStates = ok;
  src.states["cp-a"].branch = "dev";
  for (let i = 0; i < 100 && c.msgs("state").pop().office.branch !== "dev"; i++) await sleep(10);
  assert.strictEqual(c.msgs("state").pop().office.branch, "dev", "tiklandi");
  // poll'lar ketma-ket: keyingi poll tugagan — oldingi osilganlarning hammasi timeout bo'lgan
  late.forEach((f) => f());
  await sleep(10);
  assert.strictEqual(p.stateOf("cp-a").branch, "dev", "timeout'dan keyin kelgan natija qabul qilinmaydi");
  p.stop();
  assert.deepStrictEqual(rej, []);
});

test("buzilgan natijalar: Map emas, agents massiv emas/null element, holat null — yuborilmaydi; services yo'q bo'lsa []", async (t) => {
  const rej = trapRejections(t);
  const { guestView } = require("../../server/auth");
  const src = fakeSource();
  const warns = [];
  const p = mk(src, { warn: (w) => warns.push(w), interval: 10000, guestView });
  t.after(() => p.stop());
  const c = fakeClient(), g = fakeClient({ guest: true });
  p.subscribe(c, "cp-a");
  p.subscribe(g, "cp-a");
  await sleep(30);
  assert.strictEqual(c.msgs("state").length, 1);
  const ok = src.fetchStates;
  const bad = [
    async () => ({}),
    async () => null,
    async () => "garbage",
    async (l) => new Map(l.map((s) => [s, { agents: "x" }])),
    async (l) => new Map(l.map((s) => [s, { agents: [null] }])),
    async (l) => new Map(l.map((s) => [s, { agents: [agent("%1"), "satr"] }])),
    async (l) => new Map(l.map((s) => [s, { agents: {} }])),
    async (l) => new Map(l.map((s) => [s, 42])),
  ];
  for (const f of bad) {
    src.fetchStates = f;
    await p.kick("cp-a");
  }
  assert.strictEqual(c.msgs("state").length, 1, "buzilgan holat yuborilmadi");
  assert.strictEqual(g.msgs("state").length, 1);
  assert.strictEqual(p.stateOf("cp-a").sess, "cp-a");
  assert.strictEqual(warns.length, 1, "8 ketma-ket xato — bitta warn");
  // yarim (services'siz) holat qabul qilinadi, mehmon ham oladi
  src.fetchStates = async (l) => new Map(l.map((s) => [s, { sess: s, agents: [agent("%3")] }]));
  await p.kick("cp-a");
  assert.deepStrictEqual(c.msgs("state").pop().office.services, []);
  assert.strictEqual(g.msgs("state").pop().office.agents.length, 1);
  src.fetchStates = ok;
  p.stop();
  assert.deepStrictEqual(rej, []);
});

test("listOffices throw/timeout/yaroqsiz: oxirgi ro'yxat saqlanadi, bo'sh ro'yxat yuborilmaydi, bitta warn", async (t) => {
  const rej = trapRejections(t);
  const src = fakeSource();
  const warns = [];
  const p = mk(src, { warn: (w) => warns.push(w), sourceTimeout: 15 });
  t.after(() => p.stop());
  const c = fakeClient();
  p.subscribe(c, "cp-a");
  await sleep(40);
  const n = c.msgs("state").length;
  const ok = src.listOffices;
  let i = 0;
  src.listOffices = () => [
    () => Promise.reject(new Error("tmux yo'q")),
    () => new Promise(() => {}),
    async () => null,
    async () => "cp-a",
  ][i++ % 4]();
  await sleep(200);
  assert.ok(i >= 4);
  assert.strictEqual(c.msgs("state").length, n, "ofislar ro'yxati o'zgarmadi — yuborilmadi");
  assert.deepStrictEqual(p.offices(), ["cp-a", "cp-b"]);
  assert.strictEqual(warns.filter((w) => /ofislar ro'yxati/.test(w)).length, 1);
  src.listOffices = ok;
  src.offices = ["cp-a"];
  await sleep(60);
  assert.deepStrictEqual(c.msgs("state").pop().offices, ["cp-a"], "tiklangach yangi ro'yxat");
  p.stop();
  assert.deepStrictEqual(rej, []);
});

test("enrich throw qilsa tik buzilmaydi; bitta klientga send xatosi boshqalarni to'xtatmaydi; guestView xatosi", async (t) => {
  const rej = trapRejections(t);
  const src = fakeSource();
  const warns = [];
  let gvFail = true;
  const p = mk(src, {
    warn: (w) => warns.push(w),
    enrich: async () => { throw new Error("capture yo'q"); },
    guestView: (s) => { if (gvFail) throw new Error("gv"); return s; },
    send: (client, str) => { if (client.boom) throw new Error("socket"); client.ws.send(str); },
  });
  t.after(() => p.stop());
  const bad = fakeClient(), c = fakeClient(), g = fakeClient({ guest: true });
  bad.boom = true;
  p.subscribe(bad, "cp-a");
  p.subscribe(c, "cp-a");
  p.subscribe(g, "cp-a");
  await sleep(80);
  assert.strictEqual(c.msgs("state").length, 1, "enrich xatosiga qaramay holat yuborildi");
  assert.strictEqual(g.msgs("state").length, 0, "guestView xatosida mehmonga hech narsa");
  const polls = p.stats().polls;
  await sleep(60);
  assert.ok(p.stats().polls > polls, "tik davom etyapti");
  gvFail = false;
  src.states["cp-a"].agents.push(agent("%2"));
  await sleep(60);
  assert.strictEqual(c.msgs("state").length, 2);
  assert.strictEqual(g.msgs("state").length, 1, "guestView tuzalgach mehmon oldi");
  assert.ok(warns.some((w) => /enrich cp-a: capture yo'q/.test(w)));
  assert.ok(warns.some((w) => /send: socket/.test(w)));
  p.stop();
  assert.deepStrictEqual(rej, []);
});

test("tik ichidagi kutilmagan xato (now throw) — unhandled rejection yo'q, sikl davom etadi", async (t) => {
  const rej = trapRejections(t);
  const src = fakeSource();
  const warns = [];
  let n = 0;
  const p = mk(src, { warn: (w) => warns.push(w), now: () => { if (++n % 3 === 0) throw new Error("soat"); return Date.now(); } });
  t.after(() => p.stop());
  p.subscribe(fakeClient(), "cp-a");
  await sleep(150);
  const polls = p.stats().polls;
  await sleep(80);
  assert.ok(p.stats().polls > polls, "sikl to'xtamadi");
  assert.ok(warns.some((w) => /soat/.test(w)));
  p.stop();
  assert.deepStrictEqual(rej, []);
});
