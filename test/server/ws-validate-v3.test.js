"use strict";
// v3 kadr tekshiruvi (docs/protocol-v3.md §6.3): har kadr turi v2|v3 jadvali, id chegaralari, aralash kadr rad.
const test = require("node:test");
const assert = require("node:assert");
const { validateClientFrame: v, LIMITS, ID_RE, RULES_V3, PERM_FIELD_ERR, CLIENT_TYPES } = require("../../server/ws-validate");

const check = (m, ver) => v(typeof m === "string" ? m : JSON.stringify(m), ver);
const ok = (m, ver) => {
  const r = check(m, ver);
  assert.strictEqual(r.ok, true, `v${ver} ${JSON.stringify(m).slice(0, 120)} → ${r.reason}`);
};
const bad = (m, ver, reason) => {
  const r = check(m, ver);
  assert.strictEqual(r.ok, false, `v${ver} ${JSON.stringify(m).slice(0, 120)}`);
  if (reason) assert.strictEqual(r.reason, reason, `v${ver} ${JSON.stringify(m).slice(0, 120)}`);
  return r;
};

const A = "a_0123456789abcdef"; // §6.1 shakli: a_ + 16 hex
const S = "s_fedcba9876543210";

// Har tur: [v2 shakli, v3 shakli] — v2 shakli v3 da, v3 shakli v2 da rad etiladi (pane bo'lsa)
const TABLE = {
  hello: [{ t: "hello", v: 3 }, { t: "hello", v: 3 }],
  visibility: [{ t: "visibility", hidden: true }, { t: "visibility", hidden: true }],
  office: [{ t: "office", sess: "cp-a" }, { t: "office", sess: "cp-a" }],
  convos: [{ t: "convos", dir: "~/x" }, { t: "convos", dir: "~/x" }],
  open: [{ t: "open", dir: "/x", resume: null }, { t: "open", dir: "/x", resume: null }],
  close_office: [{ t: "close_office", office: "cp-a", confirm: "close" }, { t: "close_office", office: "cp-a", confirm: "close" }],
  watch: [{ t: "watch", pane: "%1" }, { t: "watch", agentId: A }],
  fit: [{ t: "fit", pane: "%1", cols: 80, rows: 24 }, { t: "fit", agentId: A, cols: 80, rows: 24 }],
  scroll: [{ t: "scroll", pane: "%1", up: true, n: 1, x: 1, y: 1 }, { t: "scroll", serviceId: S, up: true, n: 1, x: 1, y: 1 }],
  input: [{ t: "input", pane: "%1", data: "ls\r" }, { t: "input", serviceId: S, data: "ls\r" }],
  task: [{ t: "task", pane: "%1", text: "salom" }, { t: "task", agentId: A, text: "salom" }],
  model: [{ t: "model", pane: "%1", model: "opus" }, { t: "model", agentId: A, model: "opus" }],
  answer_permission: [
    { t: "answer_permission", pane: "%1", id: "abc", choice: "1", confirm: "always" },
    { t: "answer_permission", agentId: A, id: "abc", choice: "1", confirm: "always" },
  ],
};
const CHANGED = ["watch", "fit", "scroll", "input", "task", "model", "answer_permission"];

test("v3: turlar ro'yxati v2 bilan bir xil, jadval hammasini qamraydi", () => {
  assert.deepStrictEqual([...RULES_V3.keys()].sort(), [...CLIENT_TYPES].sort());
  assert.deepStrictEqual(Object.keys(TABLE).sort(), [...CLIENT_TYPES].sort());
  assert.strictEqual(LIMITS.agentId, 64);
  assert.strictEqual(String(ID_RE), String(/^[A-Za-z0-9_-]{1,64}$/));
});

test("v2|v3 jadvali: har tur o'z versiyasida o'tadi; o'zgargan turlarda boshqa versiya shakli unknown_field", () => {
  for (const [t, [m2, m3]] of Object.entries(TABLE)) {
    ok(m2, 2);
    ok(m2, undefined); // versiyasiz chaqiruv (hozirgi ws.js) — v2
    ok(m3, 3);
    if (!CHANGED.includes(t)) {
      ok(m2, 3);
      continue;
    }
    bad(m2, 3, "unknown_field:pane");
    bad(m3, 2, `unknown_field:${"agentId" in m3 ? "agentId" : "serviceId"}`);
    bad(m3, 1, `unknown_field:${"agentId" in m3 ? "agentId" : "serviceId"}`); // v1 — v2 qoidalari
  }
});

test("aralash kadr (pane + agentId) ikkala versiyada rad", () => {
  for (const t of CHANGED) {
    const mixed = { ...TABLE[t][1], pane: "%1", agentId: A };
    delete mixed.serviceId;
    bad(mixed, 3, "unknown_field:pane");
    bad(mixed, 2, "unknown_field:agentId");
  }
  bad({ t: "watch", pane: null, serviceId: null }, 3, "unknown_field:pane");
  bad({ t: "watch", pane: null, serviceId: null }, 2, "unknown_field:serviceId");
});

test("v3 id: 1–64 belgi, faqat [A-Za-z0-9_-]; chegaralar", () => {
  const max = "x".repeat(LIMITS.agentId);
  for (const id of ["a", "_", "-", max, A, S, "AZaz09_-"]) {
    ok({ t: "task", agentId: id, text: "x" }, 3);
    ok({ t: "input", serviceId: id, data: "x" }, 3);
  }
  for (const id of ["", max + "x", "%1", "a b", "a/b", "a.b", "a:1", "ы", "a\n", 1, true, [], {}, null]) {
    bad({ t: "task", agentId: id, text: "x" }, 3, "bad_field:agentId");
    bad({ t: "fit", agentId: A, serviceId: id, cols: 80, rows: 24 }, 3, "bad_field:serviceId");
  }
});

test("v3 watch: agentId/serviceId — null, \"\" yoki id (drawer yopildi)", () => {
  for (const x of [null, "", A]) {
    ok({ t: "watch", agentId: x }, 3);
    ok({ t: "watch", serviceId: x }, 3);
    ok({ t: "watch", agentId: x, serviceId: x }, 3); // xor — ws.js'da
  }
  ok({ t: "watch" }, 3);
  for (const x of [1, "%1", "x".repeat(LIMITS.agentId + 1), { a: 1 }]) bad({ t: "watch", agentId: x }, 3, "bad_field:agentId");
});

test("v3: qolgan maydonlar v2 dagi kabi tekshiriladi", () => {
  bad({ t: "fit", agentId: A, cols: "80", rows: 24 }, 3, "bad_field:cols");
  ok({ t: "fit", agentId: A, cols: null, rows: null }, 3);
  bad({ t: "scroll", agentId: A, up: "true" }, 3, "bad_field:up");
  bad({ t: "input", agentId: A, data: 5 }, 3, "bad_field:data");
  bad({ t: "task", agentId: A, text: ["x"] }, 3, "bad_field:text");
  ok({ t: "model", agentId: A, model: "o".repeat(LIMITS.model) }, 3);
  bad({ t: "model", agentId: A, model: "o".repeat(LIMITS.model + 1) }, 3, "bad_field:model");
  bad({ t: "task", serviceId: S, text: "x" }, 3, "unknown_field:serviceId"); // servisga topshiriq yo'q
  bad({ t: "model", serviceId: S, model: "opus" }, 3, "unknown_field:serviceId");
  bad({ t: "answer_permission", serviceId: S, id: "a", choice: "1" }, 3, "unknown_field:serviceId");
  bad({ t: "hello", v: 3, agentId: A }, 3, "unknown_field:agentId");
  bad({ t: "nomalum" }, 3, "unknown_t");
  bad('{"t":"hello","v":2,"__proto__":{"polluted":1}}', 3, "unknown_field:__proto__");
  assert.strictEqual({}.polluted, undefined);
});

test("v3 answer_permission: tartib agentId → id → choice, xato kodi PERM_FIELD_ERR", () => {
  assert.deepStrictEqual([...RULES_V3.get("answer_permission").keys()], ["agentId", "id", "choice", "confirm"]);
  assert.deepStrictEqual(Object.fromEntries(PERM_FIELD_ERR), { agentId: "agent", id: "stale", choice: "choice", confirm: "choice" });
  let r = bad({ choice: 5, id: 5, t: "answer_permission", agentId: "%1" }, 3, "bad_field:agentId");
  assert.deepStrictEqual([r.t, r.field, PERM_FIELD_ERR.get(r.field)], ["answer_permission", "agentId", "agent"]);
  r = bad({ choice: 5, id: 5, t: "answer_permission", agentId: A }, 3, "bad_field:id");
  assert.deepStrictEqual([r.field, r.msg.agentId, PERM_FIELD_ERR.get(r.field)], ["id", A, "stale"]);
  r = bad({ t: "answer_permission", agentId: A, id: "a", choice: "123456789" }, 3, "bad_field:choice");
  assert.strictEqual(PERM_FIELD_ERR.get(r.field), "choice");
  r = bad({ t: "answer_permission", agentId: A, id: "a", choice: "1", confirm: "yes" }, 3, "bad_field:confirm");
  assert.strictEqual(PERM_FIELD_ERR.get(r.field), "choice");
  bad({ t: "answer_permission", agentId: A, id: "a".repeat(LIMITS.id + 1), choice: "1" }, 3, "bad_field:id");
  ok({ t: "answer_permission", agentId: A, id: "a".repeat(LIMITS.id), choice: "y" }, 3);
});

test("v3: tuzilma tekshiruvi (json, obyekt, chuqurlik) v2 bilan bir xil", () => {
  bad("{buzilgan", 3, "json");
  bad("[]", 3, "not_object");
  bad({ t: 1 }, 3, "bad_t");
  bad(`{"t":"hello","v":[[[[[1]]]]]}`, 3, "too_deep");
});
