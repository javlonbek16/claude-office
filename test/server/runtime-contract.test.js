"use strict";
// AgentRuntime kontrakt testi (R2b, docs/architecture-review.md §7.2, §7.6): bitta umumiy to'plam ikki runtime'da —
// (a) xotiradagi soxta runtime (terminal:false) va (b) haqiqiy tmux-cpanel adapteri soxta exec/spawn bilan.
// Tekshiriladi: op nomlari, faqat JSON natija (JSON aylanishidan keyin aynan o'zi), xato shakli, capabilities shakli.
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const { OPS, TERMINAL_OPS, EVENTS, CAPABILITIES, RuntimeError } = require("../../server/runtime/port");
const { tmuxRuntime } = require("../helpers");
const { createFakeRuntime } = require("../helpers/fake-runtime");

const json = (v) => JSON.parse(JSON.stringify(v));
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// Har op uchun bir xil argumentlar (ikkala dunyoda ham cp-a ofisi, %1 agenti, /w/a papkasi bor)
const ARGS = {
  listOffices: {},
  snapshot: { offices: ["cp-a", "cp-yoq"] },
  capture: { pane: "%1", back: 0, knownRows: 0, urgent: false },
  captureText: { pane: "%1", lines: 80 },
  sendInput: { pane: "%1", data: "a" },
  sendKeys: { pane: "%1", keys: ["1"], literal: true },
  scroll: { pane: "%1", up: true, n: 1, x: 1, y: 1, back: 0 },
  fit: { pane: "%1", cols: 100, rows: 30, prev: null },
  restore: { fitted: { win: "@1", w: "120", h: "40", mode: "latest" } },
  agentStatus: { pane: "%1" },
  agentInfo: { pane: "%1" },
  wake: { pane: "%1" },
  sendTask: { pane: "%1", text: "salom" },
  setModel: { pane: "%1", model: "opus", sessionId: "11111111-2222-4333-8444-555555555555" },
  openOffice: { dir: "/w/a", resume: null },
  closeOffice: { office: "cp-yoq", force: false, timeoutMs: 1000 },
  listConversations: { dir: "/w/a" },
};

// Op natijasining shakli (ikkala runtime uchun bir xil)
const SHAPES = {
  listOffices: (r) => Array.isArray(r.offices) && r.offices.includes("cp-a") && r.offices.every((s) => typeof s === "string"),
  snapshot: (r) => isPlain(r.offices) && r.offices["cp-yoq"] === null && Array.isArray(r.offices["cp-a"].agents)
    && typeof r.offices["cp-a"].dir === "string" && Array.isArray(r.offices["cp-a"].services)
    && r.offices["cp-a"].agents.every((a) => typeof a.role === "string" && typeof a.pane === "string" && typeof a.state === "string"),
  capture: (r) => typeof r.screen === "string" && ["cols", "rows", "cx", "cy", "cursor", "dead", "back"].every((k) => k in r),
  captureText: (r) => typeof r.text === "string",
  sendInput: (r) => isPlain(r),
  sendKeys: (r) => typeof r.sent === "boolean",
  scroll: (r) => typeof r.back === "number",
  fit: (r) => r.fitted === null || isPlain(r.fitted),
  restore: (r) => isPlain(r),
  agentStatus: (r) => typeof r.running === "boolean" && typeof r.launchable === "boolean",
  agentInfo: (r) => r.role === "dev" && typeof r.launch === "boolean",
  wake: (r) => isPlain(r),
  sendTask: (r) => isPlain(r),
  setModel: (r) => typeof r.ok === "boolean",
  openOffice: (r) => typeof r.ok === "boolean" && typeof r.err === "string" && (r.office === null || typeof r.office === "string"),
  closeOffice: (r) => r.ok === false && r.err === "unknown",
  listConversations: (r) => Array.isArray(r.list) && r.list.every((c) => ["id", "when", "title"].every((k) => typeof c[k] === "string")),
};

function fakeRuntime() {
  return createFakeRuntime({
    offices: { "cp-a": { dir: "/w/a", agents: [{ role: "dev", pane: "%1", state: "idle", model: "opus" }], services: [{ name: "app", pane: "%9", running: true, code: "" }] } },
    conversations: { "/w/a": [{ id: "11111111-2222-4333-8444-555555555555", when: "2h", title: "Birinchi" }] },
  });
}

// tmux + cpanel-* dunyosi: exec.runFull/run/tmux soxtalari (haqiqiy buyruq chaqirilmaydi), spawn soxtasi
function tmuxCpanelRuntime() {
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", timedOut: false, code: null });
  let current = "claude";
  async function tmux(...a) {
    const [c] = a;
    const opt = a[a.length - 1];
    if (c === "list-panes") return "cp-a\t1\t0\t1\t%1\t#fff\topus\t/w/a\tdev (opus)\n";
    if (c === "list-windows") return "cp-a\t@1\t0\t\t%1\tdev\ncp-a\t@9\t0\t\t%9\tsrv:app\n";
    if (c === "show") return { "@role": "dev\n", "@launch": "claude --model __MODEL__\n", "@label": "dev (opus)\n", "@grid": "0\n", "window-size": "latest\n" }[opt] || "";
    if (c === "display") {
      if (a.includes(";")) return "80 24 0 0 1 0\n$ salom";
      if (opt === "#{pane_current_command}") return `${current}\n`;
      if (opt.startsWith("#{window_id}")) return "@1 1 120 40 cp-a\n";
      if (opt.startsWith("#{mouse_any_flag}")) return "0 500\n";
      return "%1\n";
    }
    if (c === "capture-pane") return "$ salom\n";
    return "";
  }
  async function runFull(cmd, args = [], opts = {}) {
    if (cmd === "tmux") {
      if (args[0] === "list-sessions") return ok("cp-a\nboshqa\n");
      if (args.includes("/exit")) current = "zsh";
      if (args.some((x) => /^clear; /.test(x))) current = "claude";
      return ok(await tmux(...args));
    }
    if (cmd === "cpanel-state") return ok(JSON.stringify({ offices: { "cp-a": { agents: [{ role: "dev", pane: "%1", state: "idle", since: "", what: "", tokens: {} }] } } }));
    if (cmd === "cpanel-sessions") return ok("11111111-2222-4333-8444-555555555555\t2h\tBirinchi\n");
    if (cmd === "cpanel-office") return { ok: false, stdout: '{"ok":false,"err":"unknown"}\n', stderr: "", timedOut: false, code: null, ...(opts.keepOutput ? { exit: 2 } : {}) };
    return ok();
  }
  const run = (cmd, args, opts) => runFull(cmd, args, opts).then((r) => r.stdout);
  function spawn() {
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    setImmediate(() => { p.stdout.emit("data", "OFFICE=cp-a\n"); p.emit("close", 0); });
    return p;
  }
  return tmuxRuntime({ runFull, run, tmux, tmuxNow: tmux, spawn, sleep: async () => {} }, {
    commands: { tmux: "tmux", state: "cpanel-state", sessions: "cpanel-sessions", close: "cpanel-office", wake: "cpanel-wake", open: "cpanel", view: "cpanel-view" },
  });
}

async function rejectsWith(p, code) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err instanceof RuntimeError, `RuntimeError kutilgan (${code})`);
  assert.strictEqual(err.code, code);
  assert.strictEqual(typeof err.message, "string");
  assert.deepStrictEqual(json(err), { code, message: err.message }, "xato JSON shakli: {code, message}");
}

function contract(name, make) {
  test(`${name}: capabilities shakli — aynan ${CAPABILITIES.length} ta boolean, o'zgarmaydi`, () => {
    const rt = make();
    assert.deepStrictEqual(Object.keys(rt.capabilities).sort(), [...CAPABILITIES].sort());
    assert.ok(Object.values(rt.capabilities).every((v) => typeof v === "boolean"));
    assert.ok(Object.isFrozen(rt.capabilities));
    assert.deepStrictEqual(json(rt.capabilities), rt.capabilities);
  });

  test(`${name}: call — Promise; noma'lum op va JSON bo'lmagan args — xato shakli`, async () => {
    const rt = make();
    const p = rt.call("listOffices", {});
    assert.ok(p instanceof Promise);
    await p;
    await rejectsWith(rt.call("yoq", {}), "unknown_op");
    await rejectsWith(rt.call("toString", {}), "unknown_op");
    await rejectsWith(rt.call(42, {}), "unknown_op");
    for (const bad of [null, [], "x", { cb: () => {} }, { b: Buffer.from("x") }, { d: new Date() }, { n: { m: new Map() } }]) {
      await rejectsWith(rt.call("listOffices", bad), "bad_args");
    }
  });

  test(`${name}: har op — JSON natija (aylanishdan keyin aynan o'zi) va bir xil shakl; terminalsiz runtime'da terminal op'lari "unsupported"`, async () => {
    assert.deepStrictEqual(Object.keys(ARGS).sort(), [...OPS].sort(), "to'plam barcha op'larni qamraydi");
    const rt = make();
    for (const op of OPS) {
      if (TERMINAL_OPS.includes(op) && !rt.capabilities.terminal) {
        await rejectsWith(rt.call(op, ARGS[op]), "unsupported");
        continue;
      }
      const r = await rt.call(op, ARGS[op]);
      assert.ok(isPlain(r), `${op}: natija oddiy obyekt`);
      assert.deepStrictEqual(json(r), r, `${op}: natija faqat JSON`);
      assert.ok(SHAPES[op](r), `${op}: natija shakli ${JSON.stringify(r)}`);
    }
  });

  test(`${name}: on(event) — off funksiyasi; noma'lum hodisa — TypeError`, () => {
    const rt = make();
    for (const e of EVENTS) {
      const off = rt.on(e, () => {});
      assert.strictEqual(typeof off, "function");
      off();
    }
    assert.throws(() => rt.on("yoq", () => {}), TypeError);
    assert.throws(() => rt.on("snapshot", "fn emas"), TypeError);
  });
}

contract("soxta runtime", fakeRuntime);
contract("tmux-cpanel adapteri", tmuxCpanelRuntime);

test("tmux-cpanel adapteri: terminal op'lari bor, tashqi buyruq xatosi — RuntimeError runtime (xabar o'zgarmaydi)", async () => {
  assert.strictEqual(tmuxCpanelRuntime().capabilities.terminal, true);
  const rt = tmuxRuntime({ runFull: async () => ({ ok: false, stdout: "", stderr: "", timedOut: false, code: null }), tmux: async () => "" });
  let err = null;
  try { await rt.call("sendTask", { pane: "%1", text: "x" }); } catch (e) { err = e; }
  assert.ok(err instanceof RuntimeError);
  assert.deepStrictEqual(json(err), { code: "runtime", message: "tmux xatosi (pane yopilgan yoki tmux yo'q)" });
});

test("soxta runtime: amallar xotiradagi dunyoni o'zgartiradi (ofis ochish/yopish, topshiriq)", async () => {
  const rt = fakeRuntime();
  assert.deepStrictEqual(await rt.call("openOffice", { dir: "/w/b", resume: null }), { ok: true, err: "", office: "cp-b" });
  assert.deepStrictEqual((await rt.call("listOffices", {})).offices, ["cp-a", "cp-b"]);
  assert.deepStrictEqual(await rt.call("closeOffice", { office: "cp-b", force: false, timeoutMs: 1 }), { ok: true });
  await rt.call("sendTask", { pane: "%1", text: "salom" });
  assert.deepStrictEqual(rt.sent, [{ pane: "%1", text: "salom" }]);
  assert.strictEqual((await rt.call("snapshot", { offices: ["cp-a"] })).offices["cp-a"].agents[0].state, "busy");
});
