"use strict";
// caps siyosati (server/policy.js, docs/protocol-v3.md §4, §6.5) va port `capabilities` kontrakti (task/model/open/close/convos).
const test = require("node:test");
const assert = require("node:assert");
const { CAPS, CAP_OF, RUNTIME_CAP, can, capsFor } = require("../../server/policy");
const { CLIENT_TYPES } = require("../../server/ws-validate");
const { CAPABILITIES } = require("../../server/runtime/port");
const { GUEST_OK } = require("../../server/ws");
const { tmuxRuntime } = require("../helpers");
const { createFakeRuntime } = require("../helpers/fake-runtime");

const OWNER = { role: "owner" }, GUEST = { role: "guest" };
const ALL_RT = Object.fromEntries(CAPABILITIES.map((k) => [k, true]));

test("CAPS — §4 jadvali tartibida, o'zgarmaydi", () => {
  assert.deepStrictEqual([...CAPS], ["view", "watch", "input", "task", "model", "permit", "open", "close", "convos"]);
  assert.ok(Object.isFrozen(CAPS) && Object.isFrozen(CAP_OF) && Object.isFrozen(RUNTIME_CAP));
});

test("CAP_OF: har klient turi aynan bitta cap'ga (§4 jadvali), boshqa kalit yo'q", () => {
  assert.deepStrictEqual(Object.keys(CAP_OF).sort(), [...CLIENT_TYPES].sort());
  assert.deepStrictEqual({ ...CAP_OF }, {
    hello: "view", visibility: "view", office: "view",
    watch: "watch", fit: "watch", scroll: "watch",
    input: "input", task: "task", model: "model", answer_permission: "permit",
    open: "open", close_office: "close", convos: "convos",
  });
  for (const c of Object.values(CAP_OF)) assert.ok(CAPS.includes(c), c);
  for (const t of ["toString", "__proto__", "constructor", "hasOwnProperty"]) assert.strictEqual(CAP_OF[t], undefined, t);
});

test("RUNTIME_CAP: view'dan boshqa har cap port capabilities kalitiga bog'langan", () => {
  assert.deepStrictEqual(Object.keys(RUNTIME_CAP).sort(), CAPS.filter((c) => c !== "view").sort());
  assert.deepStrictEqual([RUNTIME_CAP.watch, RUNTIME_CAP.input, RUNTIME_CAP.permit], ["mirror", "input", "permissions"]);
  for (const k of Object.values(RUNTIME_CAP)) assert.ok(CAPABILITIES.includes(k), `port capabilities: ${k}`);
});

test("capsFor: egasi — runtime bergan hammasi; mehmon — faqat view", () => {
  assert.deepStrictEqual(capsFor({ runtimeCaps: ALL_RT, principal: OWNER, office: "cp-a" }), [...CAPS]);
  assert.deepStrictEqual(capsFor({ runtimeCaps: ALL_RT, principal: GUEST, office: "cp-a" }), ["view"]);
  assert.deepStrictEqual(capsFor({ runtimeCaps: ALL_RT, principal: GUEST, office: null }), ["view"]);
});

test("capsFor: runtime xaritasi — mirror→watch, input→input, permissions→permit; qolganlari o'z nomi bilan", () => {
  const without = (k) => ({ ...ALL_RT, [k]: false });
  const caps = (rt) => capsFor({ runtimeCaps: rt, principal: OWNER, office: "cp-a" });
  assert.deepStrictEqual(caps(without("mirror")), CAPS.filter((c) => c !== "watch"));
  assert.deepStrictEqual(caps(without("input")), CAPS.filter((c) => c !== "input"));
  assert.deepStrictEqual(caps(without("permissions")), CAPS.filter((c) => c !== "permit"));
  for (const k of ["task", "model", "open", "close", "convos"]) assert.deepStrictEqual(caps(without(k)), CAPS.filter((c) => c !== k), k);
  // services, branch, terminal — caps'ga ta'sir qilmaydi (terminal — mirror/input orqali)
  for (const k of ["services", "branch", "terminal"]) assert.deepStrictEqual(caps(without(k)), [...CAPS], k);
});

test("capsFor: view doim bor; noma'lum principal va runtime — yopiq standart", () => {
  const none = Object.fromEntries(CAPABILITIES.map((k) => [k, false]));
  assert.deepStrictEqual(capsFor({ runtimeCaps: none, principal: OWNER }), ["view"]);
  assert.deepStrictEqual(capsFor({ runtimeCaps: {}, principal: OWNER }), ["view"]);
  assert.deepStrictEqual(capsFor({ runtimeCaps: null, principal: OWNER }), ["view"]);
  assert.deepStrictEqual(capsFor({ principal: OWNER }), ["view"]);
  assert.deepStrictEqual(capsFor(), ["view"]);
  for (const principal of [undefined, null, {}, "owner", { role: "Owner" }, { role: "admin" }, { guest: false }]) {
    assert.deepStrictEqual(capsFor({ runtimeCaps: ALL_RT, principal }), ["view"], JSON.stringify(principal));
  }
  // faqat aynan true; meros qilingan kalit hisobga olinmaydi
  assert.deepStrictEqual(capsFor({ runtimeCaps: { ...ALL_RT, mirror: 1, task: "true" }, principal: OWNER }), CAPS.filter((c) => c !== "watch" && c !== "task"));
  assert.deepStrictEqual(capsFor({ runtimeCaps: Object.create(ALL_RT), principal: OWNER }), ["view"]);
});

test("can: mehmon cap'lari ws.js GUEST_OK bilan bir xil (xususiy holi)", () => {
  const guestTypes = Object.keys(CAP_OF).filter((t) => can(GUEST, CAP_OF[t], "cp-a"));
  assert.deepStrictEqual(guestTypes.sort(), [...GUEST_OK].sort());
  for (const c of CAPS) assert.strictEqual(can(OWNER, c, "cp-a"), true, c);
  assert.strictEqual(can(OWNER, "yoq", "cp-a"), false);
});

test("port capabilities: task, model, open, close, convos kontraktda; tmux-cpanel va soxta runtime'da true", () => {
  for (const k of ["task", "model", "open", "close", "convos"]) assert.ok(CAPABILITIES.includes(k), k);
  const tmux = tmuxRuntime({ runFull: async () => ({ ok: true, stdout: "", stderr: "", timedOut: false, code: 0 }), tmux: async () => "" });
  assert.deepStrictEqual({ ...tmux.capabilities }, ALL_RT, "tmux-cpanel: hamma imkoniyat bor");
  assert.deepStrictEqual(capsFor({ runtimeCaps: tmux.capabilities, principal: OWNER }), [...CAPS]);
  const fake = createFakeRuntime();
  for (const k of ["task", "model", "open", "close", "convos"]) assert.strictEqual(fake.capabilities[k], true, k);
  // soxta runtime standart: terminalsiz va ruxsatsiz — watch/input/permit yo'q
  assert.deepStrictEqual(capsFor({ runtimeCaps: fake.capabilities, principal: OWNER }), ["view", "task", "model", "open", "close", "convos"]);
});

test("can/capsFor: role faqat o'z xossasidan o'qiladi (prototipdan emas)", () => {
  const proto = Object.create({ role: "owner" });
  assert.strictEqual(can(proto, "input", "cp-a"), false);
  assert.strictEqual(can({ role: "owner" }, "input", "cp-a"), true);
  assert.deepStrictEqual(capsFor({ runtimeCaps: ALL_RT, principal: proto, office: "cp-a" }), ["view"]);
});
