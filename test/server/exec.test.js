"use strict";
const test = require("node:test");
const assert = require("node:assert");
const exec = require("../../server/runtime/tmux-cpanel/exec");

test("sendKeys: ruxsat etilmagan tugma — tmux chaqirilmaydi", async () => {
  const calls = [];
  const tmuxFn = async (...a) => { calls.push(a); return ""; };
  assert.strictEqual(await exec.sendKeys("%1", ["C-c"], { tmuxFn }), false);
  assert.strictEqual(await exec.sendKeys("%1", ["Enter", "rm"], { tmuxFn }), false);
  assert.strictEqual(await exec.sendKeys("%1", [], { tmuxFn }), false);
  assert.strictEqual(await exec.sendKeys("%1", "Enter", { tmuxFn }), false);
  assert.deepStrictEqual(calls, []);
  assert.strictEqual(await exec.sendKeys("%1", ["Down", "Enter", "2"], { tmuxFn }), true);
  assert.deepStrictEqual(calls, [["send-keys", "-t", "%1", "Down", "Enter", "2"]]);
});

test("run: parallellik ≤ 4, xatoda bo'sh satr, runFull timeout'ni ajratadi", async () => {
  let peak = 0;
  const poll = setInterval(() => { peak = Math.max(peak, exec.stats().active); }, 5);
  const outs = await Promise.all(Array.from({ length: 7 }, (_, i) => exec.run("sh", ["-c", `sleep 0.1; echo ${i}`])));
  clearInterval(poll);
  assert.deepStrictEqual(outs.map((o) => o.trim()), ["0", "1", "2", "3", "4", "5", "6"]);
  assert.ok(peak <= exec.LIMIT && peak >= 2, `peak=${peak}`);
  assert.strictEqual(await exec.run("sh", ["-c", "echo x; exit 3"]), "");
  const r = await exec.runFull("sleep", ["2"], { timeout: 100 });
  assert.deepStrictEqual({ ok: r.ok, stdout: r.stdout, timedOut: r.timedOut }, { ok: false, stdout: "", timedOut: true });
  const u = await exec.runFull("true", [], { unlimited: true });
  assert.strictEqual(u.ok, true);
  assert.deepStrictEqual(exec.stats(), { active: 0, queued: 0 });
});

test("runFull: buyruq topilmasa (ENOENT) yoki argument noto'g'ri (sinxron xato) — ok:false, throw yo'q, slot bo'shaydi", async () => {
  assert.deepStrictEqual(await exec.runFull("/yo'q/tmux-co-test", ["list-sessions"]), { ok: false, stdout: "", stderr: "", timedOut: false, code: "ENOENT" });
  assert.deepStrictEqual(await exec.runFull("true", ["a\0b"]), { ok: false, stdout: "", stderr: "", timedOut: false, code: null });
  assert.deepStrictEqual(await exec.runFull("true", ["a\0b"], { unlimited: true }), { ok: false, stdout: "", stderr: "", timedOut: false, code: null });
  assert.strictEqual(await exec.run("true", ["\0"]), "");
  assert.strictEqual(await exec.createTmux("tmux").capture("%1\0", 10), "");
  assert.deepStrictEqual(exec.stats(), { active: 0, queued: 0 });
});

test("runFull: topilmagan buyruq — ok:false, code ENOENT", async () => {
  const { runFull } = require("../../server/runtime/tmux-cpanel/exec");
  const r = await runFull("co-no-such-binary-xyz", []);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "ENOENT");
});
