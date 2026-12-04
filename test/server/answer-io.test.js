"use strict";
// Ruxsat javobi uchun tmux amallari (tmux-cpanel/answer-io.js): R2c gacha permission-wire answerDeps orqali tekshirilardi
// (endi capture va tugmalar adapter ichida, answerPermission op'idan tashqariga chiqmaydi).
const test = require("node:test");
const assert = require("node:assert");
const exec = require("../../server/runtime/tmux-cpanel/exec");
const { createAnswerIo } = require("../../server/runtime/tmux-cpanel/answer-io");

const io = (x) => createAnswerIo(x, { tmuxCmd: "tmux", sendKeys: exec.sendKeys });

function fakeExec(text, { now = true, named = true } = {}) {
  const calls = [];
  const x = {
    capture: async (p, n) => { calls.push(["capture", p, n]); return text; },
    sendKeysLiteral: async (p, k) => { calls.push(["literal", p, k]); return ""; },
  };
  if (named) {
    x.sendKeys = async (p, keys, { tmuxFn } = {}) => {
      calls.push(["sendKeys", p, keys, !!tmuxFn]);
      if (tmuxFn) await tmuxFn("send-keys", "-t", p, ...keys);
      return true;
    };
  }
  if (now) x.tmuxNow = async (...args) => { calls.push(["now", ...args]); return args[0] === "capture-pane" ? text : ""; };
  return { x, calls };
}

test("answer-io: bo'sh capture — xato; literal faqat 1-9/y/n; nomli tugmalar tmuxNow orqali", async () => {
  const { x, calls } = fakeExec("");
  const d = io(x);
  await assert.rejects(d.capture("%1", 80));
  assert.strictEqual(await d.sendKeys("%1", ["rm -rf ~"], { literal: true }), false);
  assert.strictEqual(await d.sendKeys("%1", [], { literal: true }), false);
  assert.strictEqual(calls.filter((c) => c[1] === "send-keys").length, 0);
  assert.strictEqual(await d.sendKeys("%1", ["Down", "Enter"], { literal: false }), true);
  assert.deepStrictEqual(calls.at(-1), ["now", "send-keys", "-t", "%1", "Down", "Enter"]);
});

test("answer-io: runFull xatosi send-keys'da tashlanadi (err tmux bo'ladi)", async () => {
  const calls = [];
  const x = { runFull: async (cmd, args) => { calls.push(args); return args[0] === "send-keys" ? { ok: false, stdout: "" } : { ok: true, stdout: "screen" }; },
    sendKeys: exec.sendKeys };
  const d = io(x);
  assert.strictEqual(await d.capture("%1", 80), "screen");
  await assert.rejects(d.sendKeys("%1", ["1"], { literal: true }));
  await assert.rejects(d.sendKeys("%1", ["Down", "Enter"], { literal: false }));
  assert.ok(calls.every((a) => a.includes("%1")));
});

test("answer-io: tmuxNow/runFull yo'q — nomli tugmalar x.sendKeys orqali, u ham yo'q bo'lsa yuborilmaydi (TypeError emas)", async () => {
  const a = fakeExec("", { now: false });
  assert.strictEqual(await io(a.x).sendKeys("%1", ["Down", "Enter"], { literal: false }), true);
  assert.deepStrictEqual(a.calls, [["sendKeys", "%1", ["Down", "Enter"], false]]);
  const b = fakeExec("", { now: false, named: false });
  assert.strictEqual(await io(b.x).sendKeys("%1", ["Down", "Enter"], { literal: false }), false);
  assert.deepStrictEqual(b.calls, []);
  // exec.sendKeys: tmuxFn'siz — false (oldin destructure TypeError edi)
  assert.strictEqual(await exec.sendKeys("%1", ["Enter"]), false);
});
