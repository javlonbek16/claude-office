"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createRouter, broadcastNotifs, normalizeDir } = require("../../server/ws");
const { isOfficePane } = require("../../server/security");
const { fakeClient, fakeRefs } = require("./helpers");

const STATE = { sess: "cp-a", agents: [{ pane: "%1", state: "idle" }], services: [{ name: "app", pane: "%9" }] };
const STATE_B = { sess: "cp-b", agents: [{ pane: "%5", state: "idle" }], services: [] };
// F-5a: ichki id'lar (runtime resolve) — v2 pane'lar chekkada shu jadval bilan tarjima qilinadi
const REFS = fakeRefs({ "cp-a": STATE, "cp-b": STATE_B });
const A1 = REFS.id("%1"), S9 = REFS.id("%9"), A5 = REFS.id("%5");

function setup({ guest = false, answerPermission } = {}) {
  const calls = [];
  const warns = [];
  const kicks = [];
  const inputs = [];
  const poller = {
    stateOf: (s) => (s === "cp-a" ? STATE : s === "cp-b" ? STATE_B : null),
    offices: () => ["cp-a", "cp-b"],
    kick: async (s) => { kicks.push(s); },
    activity: async (s) => { kicks.push(s); },
    input: async (s) => { inputs.push(s); },
    subscribe: async (c, s) => { calls.push(["subscribe", s]); c.office = s; },
    setVisible: async (c, v) => { calls.push(["visible", v]); c.visible = v; },
  };
  const mirror = {
    watch: async (p) => calls.push(["watch", p]),
    fit: async (p) => calls.push(["fit", p]),
    scroll: (p) => calls.push(["scroll", p]),
    input: async (p, d) => calls.push(["input", p, d]),
    pause: () => calls.push(["pause"]),
    resume: () => calls.push(["resume"]),
  };
  const actions = {
    task: async (c, m) => calls.push(["task", m.target]),
    model: async (c, m) => calls.push(["model", m.target]),
    convos: async (c, m) => calls.push(["convos", m.dir]),
    open: (c, m) => calls.push(["open", m.dir]),
  };
  const router = createRouter({ guest, home: "/home/u", poller, actions, answerPermission, warn: (w) => warns.push(w), runtime: REFS.runtime, legacy: REFS.legacy });
  const client = fakeClient({ guest });
  client.office = "cp-a";
  client.mirror = guest ? null : mirror;
  const send = (m) => router.handle(client, JSON.stringify(m));
  return { calls, warns, kicks, inputs, client, send, router };
}

test("isOfficePane: faqat ofis agentlari va servislari", () => {
  assert.strictEqual(isOfficePane(STATE, "%1"), true);
  assert.strictEqual(isOfficePane(STATE, "%9"), true);
  assert.strictEqual(isOfficePane(STATE, "%2"), false);
  assert.strictEqual(isOfficePane(STATE, ""), false);
  assert.strictEqual(isOfficePane(null, "%1"), false);
  assert.strictEqual(isOfficePane(STATE, { toString: () => "%1" }), false);
});

test("ofisga tegishli bo'lmagan pane'ga input/watch/fit/scroll/task/model rad etiladi", async () => {
  const { calls, warns, send } = setup();
  await send({ t: "input", pane: "%77", data: "rm -rf ~\r" });
  await send({ t: "watch", pane: "%77" });
  await send({ t: "fit", pane: "%77", cols: 80, rows: 24 });
  await send({ t: "scroll", pane: "%77", up: true });
  await send({ t: "task", pane: "%77", text: "x" });
  await send({ t: "model", pane: "%77", model: "opus" });
  assert.deepStrictEqual(calls, [], "hech narsa yuborilmadi");
  assert.strictEqual(warns.length, 6);
  assert.match(warns[0], /%77/);
});

test("o'z ofisidagi pane'ga amallar o'tadi; watch null tekshiruvsiz", async () => {
  const { calls, warns, inputs, send } = setup();
  await send({ t: "input", pane: "%1", data: "ls\r" });
  await send({ t: "watch", pane: "%9" });
  await send({ t: "watch", pane: null });
  await send({ t: "task", pane: "%1", text: "salom" });
  assert.deepStrictEqual(calls, [["input", A1, "ls\r"], ["watch", S9], ["watch", null], ["task", A1]]);
  assert.deepStrictEqual(inputs, ["cp-a"], "kiritish poller'ga ofis bilan uzatiladi (tez rejim)");
  await send({ t: "input", pane: "%77", data: "x" });
  assert.deepStrictEqual(inputs, ["cp-a"], "rad etilgan kiritish poller'ga yetmaydi");
  assert.strictEqual(warns.length, 1);
});

test("hello v2, visibility, office; papka yo'li normallashadi", async () => {
  const { calls, client, send } = setup();
  assert.strictEqual(client.v, 1);
  await send({ t: "hello", v: 2 });
  assert.strictEqual(client.v, 2);
  await send({ t: "visibility", hidden: true });
  await send({ t: "visibility", hidden: false });
  await send({ t: "office", sess: "cp-b" });
  await send({ t: "convos", dir: "~/Desktop/x" });
  assert.deepStrictEqual(calls, [["pause"], ["visible", false], ["resume"], ["visible", true], ["subscribe", "cp-b"], ["convos", "/home/u/Desktop/x"]]);
  assert.strictEqual(normalizeDir("Desktop/y", "/h"), "/h/Desktop/y");
  assert.strictEqual(normalizeDir("/abs", "/h"), "/abs");
});

test("mehmon: faqat office, hello, visibility", async () => {
  const { calls, send } = setup({ guest: true });
  await send({ t: "hello", v: 2 });
  await send({ t: "visibility", hidden: true });
  await send({ t: "office", sess: "cp-a" });
  for (const t of ["watch", "input", "task", "model", "convos", "open", "fit", "scroll"]) await send({ t, pane: "%1", data: "x", text: "x", dir: "/tmp" });
  assert.deepStrictEqual(calls, [["visible", false], ["subscribe", "cp-a"]]);
});

test("bildirishnomalar: v2 ga notif-add (faqat yangilari), v1 ga to'liq notifs, mehmonga hech narsa", () => {
  const v1 = fakeClient(), v2 = fakeClient({ v: 2 }), g = fakeClient({ guest: true });
  const items = [{ id: 1 }, { id: 2 }, { id: 3 }];
  broadcastNotifs([v1, v2, g], { added: [{ id: 3 }], reset: false }, items);
  assert.deepStrictEqual(v1.msgs(), [{ t: "notifs", items }]);
  assert.deepStrictEqual(v2.msgs(), [{ t: "notif-add", items: [{ id: 3 }] }]);
  assert.deepStrictEqual(g.msgs(), []);
  broadcastNotifs([v1, v2], { added: items, reset: true }, items);
  assert.deepStrictEqual(v2.msgs().pop(), { t: "notifs", items }, "rotate — to'liq ro'yxat");
});

test("qayta ulanish: ofis tanlanmagan klient boshqa ofis pane'ini watch qilsa o'sha ofisga o'tadi", async () => {
  const { calls, warns, client, send } = setup();
  await send({ t: "watch", pane: "%5" });
  assert.deepStrictEqual(calls, [["subscribe", "cp-b"], ["watch", A5]]);
  assert.strictEqual(client.office, "cp-b");
  assert.strictEqual(warns.length, 0);
  // bir marta: endi ofis tanlangan — boshqa ofis pane'i rad etiladi
  await send({ t: "watch", pane: "%1" });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(warns.length, 1);
});

test("qayta ulanish: hech bir ofisda yo'q pane rad etiladi; office tanlangandan keyin o'tish yo'q", async () => {
  const a = setup();
  await a.send({ t: "watch", pane: "%404" });
  assert.deepStrictEqual(a.calls, []);
  assert.strictEqual(a.client.office, "cp-a");
  assert.strictEqual(a.warns.length, 1);
  const b = setup();
  await b.send({ t: "office", sess: "cp-a" });
  await b.send({ t: "watch", pane: "%5" });
  assert.deepStrictEqual(b.calls, [["subscribe", "cp-a"]]);
  assert.strictEqual(b.client.office, "cp-a");
});

test("task/model faqat agent pane'iga; servis pane'iga rad, watch/input servisga ham o'tadi", async () => {
  const { calls, warns, send, router, client } = setup();
  await send({ t: "task", pane: "%9", text: "x" });
  await send({ t: "model", pane: "%9", model: "opus" });
  assert.deepStrictEqual(calls, []);
  assert.strictEqual(warns.length, 2);
  await send({ t: "task", pane: "%1", text: "x" });
  await send({ t: "model", pane: "%1", model: "opus" });
  await send({ t: "input", pane: "%9", data: "q" });
  assert.deepStrictEqual(calls, [["task", A1], ["model", A1], ["input", S9, "q"]]);
  assert.strictEqual(await router.authorizeAgent(client, S9), true);
  assert.strictEqual(await router.authorizeAgent(client, S9, { agentsOnly: true }), false);
  assert.strictEqual(await router.authorizeAgent(client, A5), false, "boshqa ofis id'si");
  assert.strictEqual(await router.authorizeAgent(client, "a_404"), false, "noma'lum id");
});

test("answer_permission: muvaffaqiyat — permission-result ok, holat va kick uzatiladi", async () => {
  const got = [];
  const answerPermission = async (msg, deps) => {
    got.push({ msg, guest: deps.guest, state: deps.state });
    deps.kick();
    return { ok: true };
  };
  const { client, kicks, warns, send } = setup({ answerPermission });
  await send({ t: "answer_permission", pane: "%1", id: "abc123abc123", choice: "1" });
  assert.deepStrictEqual(got, [{ msg: { agentId: A1, id: "abc123abc123", choice: "1" }, guest: false, state: STATE }]);
  assert.deepStrictEqual(kicks, ["cp-a"]);
  assert.deepStrictEqual(client.msgs("permission-result"), [{ t: "permission-result", ok: true, pane: "%1", id: "abc123abc123", choice: "1" }]);
  assert.strictEqual(warns.length, 0);
});

test("answer_permission: xatolar — begona pane, noto'g'ri id/choice, answer xatosi", async () => {
  let n = 0;
  const { client, warns, send } = setup({ answerPermission: async () => (n++, { ok: false, err: "stale" }) });
  await send({ t: "answer_permission", pane: "%5", id: "abc", choice: "1" });
  await send({ t: "answer_permission", pane: "%1", id: { x: 1 }, choice: "1" });
  await send({ t: "answer_permission", pane: "%1", id: "abc", choice: "12345678901" });
  await send({ t: "answer_permission", pane: "%1", id: "abc", choice: "2" });
  const res = client.msgs("permission-result");
  assert.deepStrictEqual(res.map((r) => [r.ok, r.err]), [[false, "pane"], [false, "stale"], [false, "choice"], [false, "stale"]]);
  assert.deepStrictEqual(res[0], { t: "permission-result", ok: false, pane: "%5", id: "abc", choice: "1", err: "pane" });
  assert.strictEqual(res[1].id, null, "obyekt qaytarilmaydi");
  assert.strictEqual(n, 1, "faqat tekshiruvdan o'tgani answerPermission'ga yetadi");
  assert.ok(warns.includes("answer_permission pane pane=%5 type=- kind=- id=-"));
  assert.ok(warns.includes("answer_permission choice pane=%1 type=- kind=- id=-"));
  // stale ikki marta: id shakli (ws logi) va answerPermission (o'zi logga yozadi — ws takrorlamaydi)
  assert.deepStrictEqual(warns.filter((w) => w.startsWith("answer_permission stale")), ["answer_permission stale pane=%1 type=- kind=- id=-"]);
});

test("answer_permission: confirm faqat \"always\"; boshqa qiymat — kadr tekshiruvida err choice", async () => {
  const got = [];
  const { client, send } = setup({ answerPermission: async (msg) => (got.push(msg), { ok: true }) });
  await send({ t: "answer_permission", pane: "%1", id: "abc123abc123", choice: "2", confirm: "always" });
  await send({ t: "answer_permission", pane: "%1", id: "abc123abc123", choice: "2" });
  await send({ t: "answer_permission", pane: "%1", id: "abc123abc123", choice: "2", confirm: "yes" });
  await send({ t: "answer_permission", pane: "%1", id: "abc123abc123", choice: "2", confirm: { x: 1 } });
  assert.deepStrictEqual(got, [
    { agentId: A1, id: "abc123abc123", choice: "2", confirm: "always" },
    { agentId: A1, id: "abc123abc123", choice: "2" },
  ]);
  assert.deepStrictEqual(client.msgs("permission-result").map((r) => [r.ok, r.err]), [[true, undefined], [true, undefined], [false, "choice"], [false, "choice"]]);
});

test("answer_permission: mehmonga err guest; answerPermission yo'q — err tmux", async () => {
  let called = 0;
  const g = setup({ guest: true, answerPermission: async () => (called++, { ok: true }) });
  await g.send({ t: "answer_permission", pane: "%1", id: "abc", choice: "1" });
  assert.deepStrictEqual(g.client.msgs("permission-result"), [{ t: "permission-result", ok: false, pane: "%1", id: "abc", choice: "1", err: "guest" }]);
  assert.strictEqual(called, 0);
  const a = setup();
  await a.send({ t: "answer_permission", pane: "%1", id: "abc", choice: "1" });
  assert.deepStrictEqual(a.client.msgs("permission-result").map((r) => r.err), ["tmux"]);
  const t = setup({ answerPermission: async () => { throw new Error("x"); } });
  await t.send({ t: "answer_permission", pane: "%1", id: "abc", choice: "1" });
  assert.deepStrictEqual(t.client.msgs("permission-result").map((r) => r.err), ["tmux"]);
});

test("input: begona yoki noto'g'ri shakldagi pane isOfficePane orqali rad etiladi", async () => {
  const { calls, warns, send } = setup();
  await send({ t: "input", pane: "%5", data: "x" }); // boshqa ofis
  await send({ t: "input", pane: "1", data: "x" });  // % siz
  await send({ t: "input", pane: "cp-a:1", data: "x" });
  assert.deepStrictEqual(calls, []);
  // %5 — authorizeAgent; "1" va "cp-a:1" — kadr tekshiruvi (bir sabab — bitta log)
  assert.deepStrictEqual(warns.slice(1), ["ws: kadr rad etildi: bad_field:pane"]);
});

test("answer_permission: servis pane'iga rad (faqat agentlar)", async () => {
  let called = 0;
  const { client, send } = setup({ answerPermission: async () => { called++; return { ok: true }; } });
  await send({ t: "answer_permission", pane: "%9", id: "abc123abc123", choice: "1" });
  assert.strictEqual(called, 0);
  assert.strictEqual(client.msgs("permission-result")[0].err, "pane");
});

test("router.handle: buzilgan JSON, obyekt bo'lmagan xabarlar va noto'g'ri turdagi maydonlar — throw yo'q, e'tiborsiz", async () => {
  const { calls, warns, client, router } = setup();
  const raws = [
    "", "{", "}", "null", "[]", "[1,2]", "42", "\"satr\"", "true", "{\"t\":", "\u0000\u0001", "x".repeat(70000),
    Buffer.from([0xff, 0xfe, 0x00, 0x7b]), Buffer.alloc(0),
  ];
  for (const raw of raws) await router.handle(client, raw);
  const msgs = [
    {}, { t: null }, { t: {} }, { t: ["watch"] }, { t: "nomalum" }, { t: "__proto__" }, JSON.parse('{"__proto__":{"t":"watch","pane":"%1"}}'),
    { t: "input", pane: "%1", data: 5 }, { t: "input", pane: "%1", data: { a: 1 } }, { t: "input", pane: ["%1"], data: "x" },
    { t: "watch", pane: { x: 1 } }, { t: "watch", pane: 1 }, { t: "fit", pane: null }, { t: "scroll", pane: [] },
    { t: "task", pane: "%1" }, { t: "model", pane: { p: "%1" }, model: "opus" },
    { t: "office", sess: { s: 1 } }, { t: "office", sess: 42 }, { t: "hello", v: { valueOf: 1 } }, { t: "visibility", hidden: "ha" },
    { t: "convos", dir: 42 }, { t: "convos", dir: "   " },
  ];
  for (const m of msgs) await router.handle(client, JSON.stringify(m));
  // noto'g'ri turdagi maydonlar kadr tekshiruvida tashlanadi (sess obyekt/son, hidden satr) — faqat bo'sh dir "." bo'ladi
  assert.deepStrictEqual(calls, [["convos", "."]]);
  assert.strictEqual(client.v, 1);
  assert.ok(warns.every((w) => w.length < 200), "log qisqa");
});

test("router.handle: ulkan satrli maydonlar (64 KiB gacha) — throw yo'q, log qisqartiriladi", async () => {
  const { calls, warns, client, router } = setup();
  const big = "%" + "9".repeat(60000);
  await router.handle(client, JSON.stringify({ t: "watch", pane: big }));
  await router.handle(client, JSON.stringify({ t: "input", pane: big + "\n\u001b[31m", data: "x" }));
  await router.handle(client, JSON.stringify({ t: "task", pane: "%1", text: "a".repeat(60000) }));
  await router.handle(client, JSON.stringify({ t: "convos", dir: "d/".repeat(30000) }));
  await router.handle(client, JSON.stringify({ t: "answer_permission", pane: big, id: big, choice: big }));
  assert.deepStrictEqual(calls.map((c) => c[0]), ["task", "convos"]);
  // pane > 16 belgi — kadr tekshiruvi (bir sabab — bitta log); answer_permission — permission-result va o'z logi
  assert.deepStrictEqual(warns, ["ws: kadr rad etildi: bad_field:pane", "answer_permission pane pane=- type=- kind=- id=-"]);
  const r = client.msgs("permission-result").pop();
  assert.deepStrictEqual([r.ok, r.err, r.pane, r.id], [false, "pane", null, null], "ulkan satr klientga qaytarilmaydi");
});

test("hello: chuqur ichma-ich v (massiv) — xato tashlamaydi, v1 qoladi; son/satr 2 — v2", async () => {
  const { client, send, router, warns } = setup();
  let deep = "2";
  for (let i = 0; i < 30000; i++) deep = `[${deep}]`;
  await router.handle(client, `{"t":"hello","v":${deep}}`);
  assert.deepStrictEqual(warns, ["ws: kadr rad etildi: too_deep"], "xato yo'q, faqat kadr tekshiruvi logi");
  assert.strictEqual(client.v, 1);
  await send({ t: "hello", v: "2" });
  assert.strictEqual(client.v, 2);
  const b = setup();
  await b.send({ t: "hello", v: 2 });
  assert.strictEqual(b.client.v, 2);
});

test("hello'siz klient: birinchi boshqa kadrdan keyin versiya qotadi, kech hello {v:3} — jim", async () => {
  const { client, send } = setup();
  await send({ t: "visibility", hidden: false });
  await send({ t: "hello", v: 3 });
  assert.strictEqual(client.v, 1);
  const b = setup();
  await b.send({ t: "hello", v: 2 });
  await b.send({ t: "hello", v: 3 });
  assert.strictEqual(b.client.v, 2);
});

// --- F-5a(2): caps (docs/protocol-v3.md §6.5) va v3 kadrlari ---

test("caps: runtime'da close/permissions yo'q egasi — close_office va answer_permission err cap, task jim; mehmon — err guest", async () => {
  const runtime = { ...REFS.runtime, capabilities: { ...REFS.runtime.capabilities, close: false, permissions: false, task: false } };
  const calls = [], warns = [], debugs = [], audits = [];
  const poller = { stateOf: () => STATE, offices: () => ["cp-a"], kick: async () => {}, activity: async () => {}, input: async () => {} };
  const actions = { task: async (c, m) => calls.push(["task", m.target]), model: async (c, m) => calls.push(["model", m.target]) };
  const mk = (guest) => createRouter({
    guest, home: "/h", poller, actions, runtime, legacy: REFS.legacy, warn: (w) => warns.push(w), debug: (d) => debugs.push(d),
    info: () => {}, closeOffice: async () => (calls.push(["close"]), { ok: true }), answerPermission: async () => (calls.push(["answer"]), { ok: true }),
    audit: { record: (k) => audits.push(k) },
  });
  const owner = mk(false);
  const c = fakeClient();
  c.office = "cp-a";
  assert.deepStrictEqual(owner.capsOf(c), ["view", "watch", "input", "model", "open", "convos"]);
  await owner.handle(c, JSON.stringify({ t: "close_office", office: "cp-a", confirm: "close" }));
  await owner.handle(c, JSON.stringify({ t: "answer_permission", pane: "%1", id: "abc123abc123", choice: "1" }));
  await owner.handle(c, JSON.stringify({ t: "answer_permission", pane: "%1", id: { x: 1 }, choice: "1" })); // buzilgan kadr ham
  await owner.handle(c, JSON.stringify({ t: "task", pane: "%1", text: "x" }));
  await owner.handle(c, JSON.stringify({ t: "model", pane: "%1", model: "opus" }));
  assert.deepStrictEqual(c.msgs("close-result"), [{ t: "close-result", ok: false, office: "cp-a", err: "cap" }]);
  assert.deepStrictEqual(c.msgs("permission-result").map((r) => r.err), ["cap", "cap"]);
  assert.deepStrictEqual(calls, [["model", A1]], "cap'i bor amal o'tdi, qolganlari bajarilmadi");
  assert.ok(debugs.some((d) => d.includes("task")), "jim tashlangani debug logda");
  assert.deepStrictEqual(audits, [], "egasi — close_denied emas");
  const guest = mk(true);
  const g = fakeClient({ guest: true });
  assert.deepStrictEqual(guest.capsOf(g), ["view"]);
  await guest.handle(g, JSON.stringify({ t: "close_office", office: "cp-a", confirm: "close" }));
  assert.deepStrictEqual(g.msgs("close-result"), [{ t: "close-result", ok: false, office: "cp-a", err: "guest" }]);
  assert.deepStrictEqual(audits, ["close_denied"]);
});

test("v3 klient: agentId/serviceId — aynan bittasi, tur mos bo'lishi shart; err agent; screen echo kaliti", async () => {
  const { calls, warns, client, send, router } = setup({ answerPermission: async () => ({ ok: true }) });
  client.v = 3;
  await send({ t: "watch", serviceId: S9 });
  await send({ t: "watch", agentId: A1, serviceId: S9 }); // ikkalasi — jim
  await send({ t: "watch", serviceId: A1 });              // servis maydonida agent — rad
  await send({ t: "input", agentId: A1, data: "x" });
  await send({ t: "task", agentId: A1, text: "x" });
  await send({ t: "task", agentId: S9, text: "x" });      // servis — agentsOnly
  await send({ t: "watch", agentId: "", serviceId: null }); // drawer yopildi
  assert.deepStrictEqual(calls, [["watch", S9], ["input", A1, "x"], ["task", A1], ["watch", null]]);
  assert.strictEqual(warns.filter((w) => w.startsWith("agent rad etildi")).length, 2);
  await send({ t: "answer_permission", agentId: A5, id: "abc123abc123", choice: "1" });
  assert.deepStrictEqual(client.msgs("permission-result").pop(), { t: "permission-result", ok: false, agentId: A5, id: "abc123abc123", choice: "1", err: "agent" });
  assert.deepStrictEqual(router.wireOf(client).screen({ t: "screen", target: S9, screen: "" }, client), { t: "screen", serviceId: S9, screen: "" });
  assert.deepStrictEqual(router.wireOf({ v: 2 }).screen({ t: "screen", target: S9, screen: "" }), { t: "screen", pane: "%9", screen: "" });
});
