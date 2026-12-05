"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createMirror } = require("../../server/pane-mirror");
const { createPaneOps } = require("../../server/runtime/tmux-cpanel/pane-ops");
const { sleep } = require("./helpers");

test("capture: bitta tmux chaqiruvi (display ; capture-pane), back uchun oxirgi rows", async () => {
  const calls = [];
  const tmux = async (...a) => { calls.push(a); return "80 24 3 4 1 0\nline1\nline2\n"; };
  const ops = createPaneOps({ tmux, run: async () => "" });
  const c = await ops.capture("%1");
  assert.strictEqual(calls.length, 1);
  assert.ok(calls[0].includes(";") && calls[0].includes("capture-pane"));
  assert.deepStrictEqual(c, { screen: "line1\nline2\n", cols: 80, rows: 24, cx: 3, cy: 4, cursor: 1, dead: 0, back: 0 });
  calls.length = 0;
  const b = await ops.capture("%1", 5, 24);
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(calls[0].slice(-4), ["-S", "-5", "-E", "18"]);
  assert.strictEqual(b.cursor, 0);
  calls.length = 0;
  await ops.capture("%1", 5, 0);
  assert.strictEqual(calls.length, 2, "rows noma'lum — ikki chaqiruv");
});

test("mirror: dedupe, adaptiv interval, pause/resume, close'da restore", async () => {
  let screen = "a";
  let captures = 0;
  const restored = [];
  const ops = {
    capture: async (pane, back) => { captures++; return { screen, cols: 80, rows: 24, cx: 0, cy: 0, cursor: 1, dead: 0, back }; },
    fitWindow: async (pane, cols, rows) => ({ win: "@1", w: "100", h: "30", mode: "latest" }),
    restoreWindow: async (o) => o && restored.push(o.win),
    scroll: async () => 3,
    sendHex: async () => {},
  };
  const sent = [];
  const m = createMirror({ send: (o) => sent.push(o), ops, intervals: { fast: 5, active: 15, idle: 60, boost: 40, change: 100 } });
  await m.watch("%1");
  await sleep(30);
  assert.strictEqual(sent.length, 1, "o'zgarmagan ekran qayta yuborilmaydi");
  assert.ok(captures >= 3, "kiritishdan keyin tez");
  assert.strictEqual(sent[0].target, "%1", "ichki kadr: target (v2 pane — ws chekkasida)");
  screen = "b";
  await sleep(30);
  assert.strictEqual(sent.length, 2);
  m.pause();
  const n = captures;
  await sleep(80);
  assert.strictEqual(captures, n, "pauzada capture yo'q");
  assert.strictEqual(m.timerActive, false);
  m.resume();
  await sleep(20);
  assert.ok(captures > n);
  await m.fit("%1", 100, 30);
  await m.close();
  assert.deepStrictEqual(restored, ["@1"]);
  const c = captures;
  await sleep(80);
  assert.strictEqual(captures, c, "yopilgandan keyin capture yo'q");
});

test("interaktiv amallar navbatsiz: sendHex, scroll so'rovi va kiritishdan keyingi birinchi capture", async () => {
  const queued = [], now = [];
  const ops = createPaneOps({
    tmux: async (...a) => { queued.push(a[0]); return "80 24 0 0 1 0\nx\n"; },
    tmuxNow: async (...a) => { now.push(a[0]); return a[0] === "display" && a.length === 5 ? "0 0" : "80 24 0 0 1 0\nx\n"; },
    run: async () => "",
  });
  await ops.sendHex("%1", "a");
  await ops.scroll("%1", true, 1, 1, 1, 0);
  await ops.capture("%1", 0, 0, true);
  await ops.capture("%1", 0, 0, false);
  assert.deepStrictEqual(now, ["send-keys", "display", "display"]);
  assert.deepStrictEqual(queued, ["display"], "taymer capture'i navbat bilan");

  const flags = [];
  const m = createMirror({
    send: () => {},
    ops: { capture: async (p, b, r, urgent) => { flags.push(!!urgent); return { screen: String(flags.length), cols: 80, rows: 24, cx: 0, cy: 0, cursor: 1, dead: 0, back: 0 }; },
      sendHex: async () => {}, restoreWindow: async () => {}, scroll: async () => 0, fitWindow: async () => null },
    intervals: { fast: 5, active: 5, idle: 5, boost: 50, change: 50 },
  });
  await m.watch("%1");
  await sleep(20);
  await m.input("%1", "x");
  await sleep(60);
  await m.close();
  assert.strictEqual(flags.filter(Boolean).length, 1, "faqat kiritishdan keyingi bitta capture navbatsiz");
  assert.strictEqual(flags[0], false);
});
