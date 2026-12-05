"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { validateClientFrame: v, MAX_DEPTH, MAX_KEYS, LIMITS, CLIENT_TYPES } = require("../../server/ws-validate");
const { createRouter } = require("../../server/ws");
const { fakeClient, fakeRefs } = require("./helpers");

const raw = (m) => (typeof m === "string" || Buffer.isBuffer(m) ? m : JSON.stringify(m));
const ok = (m) => {
  const r = v(raw(m));
  assert.strictEqual(r.ok, true, `${JSON.stringify(m).slice(0, 120)} → ${r.reason}`);
  return r.msg;
};
const bad = (m, reason) => {
  const r = v(raw(m));
  assert.strictEqual(r.ok, false, JSON.stringify(m).slice(0, 120));
  if (reason) assert.strictEqual(r.reason, reason, JSON.stringify(m).slice(0, 120));
  return r;
};

test("turlar ro'yxati ws.js switch bilan bir xil", () => {
  assert.deepStrictEqual([...CLIENT_TYPES].sort(), [
    "answer_permission", "close_office", "convos", "fit", "hello", "input", "model", "office", "open", "scroll", "task", "visibility", "watch",
  ]);
});

test("close_office: office — cp-* nomi (≤ 64), confirm — aynan \"close\", force — boolean", () => {
  ok({ t: "close_office", office: "cp-a", confirm: "close" });
  ok({ t: "close_office", office: "cp-" + "x".repeat(64), confirm: "close", force: true });
  ok({ t: "close_office", office: "cp-a.b_c-d", confirm: "close", force: false });
  bad({ t: "close_office", office: "cp-a", confirm: "yes" }, "bad_field:confirm");
  bad({ t: "close_office", office: "cp-a", confirm: "CLOSE" }, "bad_field:confirm");
  bad({ t: "close_office", office: "cp-a", confirm: "close", force: "true" }, "bad_field:force");
  for (const office of ["a", "cp-", "cp-a b", "cp-a;rm", "../cp-a", "cp-" + "x".repeat(65), "--force", 1, null]) {
    bad({ t: "close_office", office, confirm: "close" }, "bad_field:office");
  }
  bad({ t: "close_office", office: "cp-a", confirm: "close", dir: "/" }, "unknown_field:dir");
});

test("har tur: haqiqiy klientlar (ui3, core, eski office.js) yuboradigan shakllar o'tadi", () => {
  ok({ t: "hello", v: 2 });
  ok({ t: "hello", v: "2" });
  ok({ t: "visibility", hidden: true });
  ok({ t: "office", sess: "cp-a" });
  ok({ t: "office", sess: null });
  ok({ t: "office" }); // notif.sess yo'q — maydon tushib qoladi
  ok({ t: "watch", pane: "%1" });
  ok({ t: "watch", pane: null });
  ok({ t: "watch", pane: "" }); // mehmon guestView'da pane ""
  ok({ t: "fit", pane: "%1", cols: 80, rows: 24 });
  ok({ t: "fit", pane: "%1", cols: 2, rows: 2 }); // oraliq ws.js'da (jim)
  ok({ t: "fit", pane: "%1", cols: null, rows: null }); // Infinity → null
  ok({ t: "scroll", pane: "%1", up: true, n: 3, x: 10, y: 400 });
  ok({ t: "scroll", pane: "%1", up: false, n: 1, x: 0, y: -2 }); // sichqoncha ekran chetida
  ok({ t: "scroll", pane: "%1", up: true, n: 1, x: null, y: null }); // NaN → null
  ok({ t: "scroll", pane: "%1", up: true });
  ok({ t: "input", pane: "%1", data: "ls\r" });
  ok({ t: "input", pane: "%1", data: "x".repeat(60000) }); // faqat kadr chegarasi
  ok({ t: "task", pane: "%12", text: "salom" });
  ok({ t: "task", pane: "%1", text: "" }); // bo'sh matn — ws.js e'tiborsiz qoldiradi
  ok({ t: "model", pane: "%1", model: "opus" });
  ok({ t: "model", pane: "%1", model: "gpt-9" }); // noma'lum model — actions model-result err qaytaradi
  ok({ t: "convos", dir: "~/x" });
  ok({ t: "convos", dir: "" });
  ok({ t: "convos" });
  ok({ t: "open", dir: "/x", resume: null });
  ok({ t: "open", dir: "/x", resume: "11111111-2222-4333-8444-555555555555" });
  ok({ t: "open", dir: "/x", resume: "-rf" }); // UUID tekshiruvi actions.open'da (opened err)
  ok({ t: "answer_permission", pane: "%1", id: "a".repeat(64), choice: "y" });
  ok({ t: "answer_permission", pane: "%1", id: "abc", choice: "1", confirm: "always" });
});

test("har tur: noto'g'ri tur yoki chegaradan tashqari maydon — bad_field:<nom>", () => {
  bad({ t: "hello", v: [2] }, "bad_field:v");
  bad({ t: "hello", v: { valueOf: 2 } }, "bad_field:v");
  bad({ t: "hello", v: "2".repeat(LIMITS.helloV + 1) }, "bad_field:v");
  bad({ t: "visibility", hidden: "ha" }, "bad_field:hidden");
  bad({ t: "visibility", hidden: 1 }, "bad_field:hidden");
  bad({ t: "office", sess: 42 }, "bad_field:sess");
  bad({ t: "office", sess: { s: 1 } }, "bad_field:sess");
  bad({ t: "office", sess: "x".repeat(LIMITS.sess + 1) }, "bad_field:sess");
  bad({ t: "watch", pane: 1 }, "bad_field:pane");
  bad({ t: "watch", pane: { x: 1 } }, "bad_field:pane");
  bad({ t: "watch", pane: "../../etc/passwd" }, "bad_field:pane");
  bad({ t: "watch", pane: "%" + "9".repeat(LIMITS.pane) }, "bad_field:pane");
  bad({ t: "fit", pane: "%1", cols: "80", rows: 24 }, "bad_field:cols");
  bad({ t: "fit", pane: null, cols: 80, rows: 24 }, "bad_field:pane");
  bad({ t: "scroll", pane: "%1", up: "true" }, "bad_field:up");
  bad({ t: "scroll", pane: "%1", up: true, n: "5" }, "bad_field:n");
  bad({ t: "scroll", pane: [], up: true }, "bad_field:pane");
  bad({ t: "input", pane: "%1", data: 5 }, "bad_field:data");
  bad({ t: "input", pane: "cp-a:1", data: "x" }, "bad_field:pane");
  bad({ t: "task", pane: "%1", text: ["x"] }, "bad_field:text");
  bad({ t: "model", pane: "%1", model: 1 }, "bad_field:model");
  bad({ t: "model", pane: "%1", model: "o".repeat(LIMITS.model + 1) }, "bad_field:model");
  bad({ t: "convos", dir: 42 }, "bad_field:dir");
  bad({ t: "open", dir: "/x", resume: 1 }, "bad_field:resume");
  bad({ t: "open", dir: "/x", resume: "r".repeat(LIMITS.resume + 1) }, "bad_field:resume");
  bad({ t: "answer_permission", pane: "%1", id: "", choice: "1" }, "bad_field:id");
  bad({ t: "answer_permission", pane: "%1", id: "a".repeat(65), choice: "1" }, "bad_field:id");
  bad({ t: "answer_permission", pane: "%1", id: "a", choice: "123456789" }, "bad_field:choice");
  bad({ t: "answer_permission", pane: "%1", id: "a", choice: "1", confirm: "yes" }, "bad_field:confirm");
  // maydon tartibi: pane → id → choice (answer_permission xato kodi shunga tayanadi)
  const r = bad({ choice: 5, id: 5, t: "answer_permission", pane: "%1" }, "bad_field:id");
  assert.deepStrictEqual([r.t, r.field, r.msg.pane], ["answer_permission", "id", "%1"]);
});

test("noma'lum maydon — unknown_field:<nom>; nom qisqartiriladi, qiymat sababda yo'q", () => {
  bad({ t: "hello", v: 2, pad: "x" }, "unknown_field:pad");
  bad({ t: "watch", pane: "%1", data: "x" }, "unknown_field:data");
  bad({ t: "open", dir: "/x", sess: "cp-a" }, "unknown_field:sess");
  const r = bad({ t: "hello", v: 2, ["k\n\u001b[31m" + "z".repeat(100)]: "maxfiy-qiymat" });
  assert.match(r.reason, /^unknown_field:k\?\?\?31mz+…$/);
  assert.ok(r.reason.length < 64 && !r.reason.includes("maxfiy"));
});

test("__proto__ / constructor kalitlari: prototip o'zgarmaydi, noma'lum maydon yoki noma'lum tur", () => {
  bad('{"t":"hello","v":2,"__proto__":{"polluted":1}}', "unknown_field:__proto__");
  assert.strictEqual({}.polluted, undefined);
  bad('{"__proto__":{"t":"watch","pane":"%1"}}', "bad_t");
  bad({ t: "hello", v: 2, constructor: { prototype: 1 } }, "unknown_field:constructor");
  for (const t of ["__proto__", "constructor", "toString", "hasOwnProperty"]) bad({ t }, "unknown_t");
});

test("t: satr emas yoki noma'lum; JSON/obyekt emas", () => {
  for (const t of [null, 1, true, {}, ["watch"]]) bad({ t }, "bad_t");
  bad({}, "bad_t");
  bad({ v: 2 }, "bad_t");
  bad({ t: "nomalum" }, "unknown_t");
  bad({ t: "notif-add" }, "unknown_t"); // server → klient turi
  for (const s of ["", "{", "{\"t\":", "x".repeat(70000), "\u0000"]) bad(s, "json");
  for (const s of ["null", "[]", "[1,2]", "42", "\"satr\"", "true"]) bad(s, "not_object");
  bad(Buffer.from([0xff, 0xfe, 0x00, 0x7b]), "json");
  ok(Buffer.from(JSON.stringify({ t: "hello", v: 2 }))); // ws Buffer beradi
});

test("chuqurlik bombasi (30000 daraja, xom satr): throw yo'q, tez rad", () => {
  for (const [open, close] of [["[", "]"], ['{"a":', "}"]]) {
    const raw = `{"t":"hello","v":${open.repeat(30000)}2${close.repeat(30000)}}`;
    const t0 = process.hrtime.bigint();
    const r = v(raw);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.strictEqual(r.reason, "too_deep");
    assert.ok(ms < 50, `${ms} ms`);
  }
  // chegarada: MAX_DEPTH darajagacha tuzilma o'tadi, keyin maydon turi rad etadi
  let x = "1";
  for (let i = 1; i < MAX_DEPTH; i++) x = `[${x}]`;
  bad(`{"t":"hello","v":${x}}`, "bad_field:v");
  bad(`{"t":"hello","v":[${x}]}`, "too_deep");
});

test("kalitlar soni bombasi: ko'p kalit yoki ko'p element — too_many_keys", () => {
  const many = {};
  for (let i = 0; i < 5000; i++) many["k" + i] = 1;
  bad({ t: "hello", v: 2, ...many }, "too_many_keys");
  bad({ t: "hello", v: new Array(MAX_KEYS).fill(0) }, "too_many_keys");
  bad({ t: "hello", v: [[...new Array(40).fill(0)], [...new Array(40).fill(0)]] }, "too_many_keys");
  const t0 = Date.now();
  bad(`{"t":"hello","v":[${new Array(20000).fill("[]").join(",")}]}`, "too_many_keys");
  assert.ok(Date.now() - t0 < 50);
});

test("router: rad etilgan kadr jim tashlanadi, log klient boshiga 10 s da bitta va har sabab bir marta", async () => {
  let t = 1000;
  const warns = [], calls = [];
  const poller = { stateOf: () => null, kick: async () => {}, setVisible: async (c, x) => calls.push(x), subscribe: async () => calls.push("sub") };
  const router = createRouter({ home: "/h", poller, actions: {}, warn: (w) => warns.push(w), now: () => t });
  const a = fakeClient(), b = fakeClient();
  await router.handle(a, JSON.stringify({ t: "hello", v: 2, pad: "maxfiy" }));
  await router.handle(a, JSON.stringify({ t: "hello", v: 2, pad: "maxfiy" }));
  await router.handle(a, "{buzilgan");
  await router.handle(b, "{buzilgan");
  assert.deepStrictEqual(warns, ["ws: kadr rad etildi: unknown_field:pad", "ws: kadr rad etildi: json"]);
  t += 10000;
  await router.handle(a, "{buzilgan");
  await router.handle(a, JSON.stringify({ t: "hello", v: 2, pad: 1 }));
  assert.strictEqual(warns.length, 3);
  assert.strictEqual(warns[2], "ws: kadr rad etildi: json");
  assert.ok(warns.every((w) => !w.includes("maxfiy")));
  assert.deepStrictEqual([a.v, a.sent.length, b.sent.length, calls], [1, 0, 0, []], "javob va amal yo'q");
});

test("router: answer_permission rad etilsa ham permission-result (mehmonga err guest)", async () => {
  const STATE = { sess: "cp-a", agents: [{ pane: "%1" }], services: [] };
  const poller = { stateOf: () => STATE, kick: async () => {} };
  const warns = [];
  const refs = fakeRefs({ "cp-a": STATE }); // F-5a: v2 pane -> ichki id
  const owner = createRouter({ home: "/h", poller, actions: {}, warn: (w) => warns.push(w), answerPermission: async () => ({ ok: true }), runtime: refs.runtime, legacy: refs.legacy });
  const c = fakeClient();
  c.office = "cp-a";
  for (const m of [
    { pane: "%1", id: "abc", choice: "1", extra: 1 }, { pane: "%2", id: { x: 1 }, choice: "1" },
    { pane: "%1", id: { x: 1 }, choice: "1" }, { pane: "%1", id: "abc", choice: ["1"] }, { pane: 1, id: "abc", choice: "1" },
  ]) await owner.handle(c, JSON.stringify({ t: "answer_permission", ...m }));
  assert.deepStrictEqual(c.msgs("permission-result").map((r) => r.err), ["choice", "pane", "stale", "choice", "pane"]);
  assert.ok(!warns.some((w) => w.startsWith("ws: kadr")), "answer_permission o'z logini yozadi");
  const g = fakeClient({ guest: true });
  const guest = createRouter({ guest: true, home: "/h", poller, actions: {}, warn: () => {} });
  await guest.handle(g, JSON.stringify({ t: "answer_permission", pane: "%1", id: { x: 1 }, choice: "1", z: 1 }));
  await guest.handle(g, JSON.stringify({ t: "answer_permission", pane: "%1", id: "abc", choice: "1" }));
  assert.deepStrictEqual(g.msgs("permission-result").map((r) => [r.err, r.id]), [["guest", null], ["guest", "abc"]]);
});
