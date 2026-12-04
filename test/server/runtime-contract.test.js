"use strict";
// AgentRuntime kontrakt testi (R2b, docs/architecture-review.md §7.2, §7.6): bitta umumiy to'plam ikki runtime'da —
// (a) xotiradagi soxta runtime (terminal:false) va (b) haqiqiy tmux-cpanel adapteri soxta exec/spawn bilan.
// Tekshiriladi: op nomlari, faqat JSON natija (JSON aylanishidan keyin aynan o'zi), xato shakli, capabilities shakli.
// R2c: ruxsat op'lari (detectPermission/answerPermission) — soxta runtime'da permissions:false ("unsupported") va true.
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const { OPS, TERMINAL_OPS, PERMISSION_OPS, EVENTS, CAPABILITIES, RuntimeError } = require("../../server/runtime/port");
const { tmuxRuntime } = require("../helpers");
const { createFakeRuntime } = require("../helpers/fake-runtime");

const json = (v) => JSON.parse(JSON.stringify(v));
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// Har op uchun bir xil argumentlar (ikkala dunyoda ham cp-a ofisi, %1 agenti, /w/a papkasi bor)
const ARGS = {
  listOffices: {},
  snapshot: { offices: ["cp-a", "cp-yoq"] },
  capture: { pane: "%1", back: 0, knownRows: 0, urgent: false },
  sendInput: { pane: "%1", data: "a" },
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
  detectPermission: { office: "cp-a", panes: ["%1"] },
  answerPermission: { office: "cp-a", pane: "%1", id: "000000000000", choice: "1" },
};

// Op natijasining shakli (ikkala runtime uchun bir xil)
const SHAPES = {
  listOffices: (r) => Array.isArray(r.offices) && r.offices.includes("cp-a") && r.offices.every((s) => typeof s === "string"),
  snapshot: (r) => isPlain(r.offices) && r.offices["cp-yoq"] === null && Array.isArray(r.offices["cp-a"].agents)
    && typeof r.offices["cp-a"].dir === "string" && Array.isArray(r.offices["cp-a"].services)
    && r.offices["cp-a"].agents.every((a) => typeof a.role === "string" && typeof a.pane === "string" && typeof a.state === "string"),
  capture: (r) => typeof r.screen === "string" && ["cols", "rows", "cx", "cy", "cursor", "dead", "back"].every((k) => k in r),
  sendInput: (r) => isPlain(r),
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
  detectPermission: (r) => isPlain(r.permissions),
  answerPermission: (r) => r.ok === false && r.err === "stale" && typeof r.type === "string" && typeof r.kind === "string",
};

function fakeRuntime(opts = {}) {
  return createFakeRuntime({
    ...opts,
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

  test(`${name}: har op — JSON natija (aylanishdan keyin aynan o'zi) va bir xil shakl; terminalsiz runtime'da terminal op'lari, ruxsatsizda ruxsat op'lari "unsupported"`, async () => {
    assert.deepStrictEqual(Object.keys(ARGS).sort(), [...OPS].sort(), "to'plam barcha op'larni qamraydi");
    const rt = make();
    for (const op of OPS) {
      if ((TERMINAL_OPS.includes(op) && !rt.capabilities.terminal) || (PERMISSION_OPS.includes(op) && !rt.capabilities.permissions)) {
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
contract("soxta runtime (permissions)", () => fakeRuntime({ permissions: true }));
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

// --- R2c: ruxsat op'lari ---

const FX = (name) => fs.readFileSync(path.join(__dirname, "..", "fixtures", "permission", name), "utf8");

test("capabilities.permissions: tmux adapteri true, soxta runtime standart false (op'lar unsupported)", async () => {
  assert.strictEqual(tmuxCpanelRuntime().capabilities.permissions, true);
  const rt = fakeRuntime();
  assert.strictEqual(rt.capabilities.permissions, false);
  await rejectsWith(rt.call("detectPermission", ARGS.detectPermission), "unsupported");
  await rejectsWith(rt.call("answerPermission", ARGS.answerPermission), "unsupported");
});

test("soxta runtime (permissions): dialog aniqlanadi, javob xato kodlari tmux adapteri bilan bir xil", async () => {
  const dialog = { id: "abcabcabcabc", type: "tool", prompt: "Do you want to proceed?", detail: "",
    options: [{ key: "1", label: "Yes", kind: "allow" }, { key: "2", label: "Yes, always", kind: "allow_always" }, { key: "3", label: "No", kind: "deny" }] };
  const rt = createFakeRuntime({ permissions: true, offices: {
    "cp-a": { agents: [{ role: "dev", pane: "%1", state: "waiting", dialog }] },
    "cp-b": { agents: [{ role: "qa", pane: "%2", state: "waiting", dialog: { ...dialog, id: "bbbbbbbbbbbb" } }] },
  } });
  const det = await rt.call("detectPermission", { office: "cp-a", panes: ["%1", "%2"] });
  assert.deepStrictEqual(json(det), det);
  assert.deepStrictEqual(det, { permissions: { "%1": dialog } }, "begona ofis pane'i (%2) ko'rinmaydi");
  const ans = (a) => rt.call("answerPermission", { office: "cp-a", pane: "%1", id: dialog.id, choice: "1", ...a });
  assert.strictEqual((await ans({ pane: "%2", id: "bbbbbbbbbbbb" })).err, "pane");
  assert.strictEqual((await ans({ id: "000000000000" })).err, "stale");
  assert.strictEqual((await ans({ choice: "9" })).err, "choice");
  assert.strictEqual((await ans({ choice: "2" })).err, "choice", "allow_always confirm'siz");
  assert.deepStrictEqual(await ans({ choice: "2", confirm: "always" }), { ok: true, type: "tool", kind: "allow_always" });
  assert.deepStrictEqual(rt.answered, [{ office: "cp-a", pane: "%1", id: dialog.id, choice: "2" }]);
  assert.strictEqual((await ans({})).err, "stale", "dialog yopildi");
});

// tmux-cpanel: cp-a (%1, %2 agentlar), cp-b (%5); %1 da bash-curl dialogi. calls — har tmux chaqiruvi
function permissionRuntime({ screens = { "%1": FX("bash-curl.txt") } } = {}) {
  const calls = [];
  const offices = { "cp-a": [{ role: "dev", pane: "%1", state: "waiting" }, { role: "qa", pane: "%2", state: "waiting" }], "cp-b": [{ role: "dev", pane: "%5", state: "waiting" }] };
  const tmux = async (...a) => {
    calls.push(["tmux", ...a]);
    return a[0] === "capture-pane" ? screens[a[a.indexOf("-t") + 1]] || "" : "";
  };
  const answerExec = { tmuxNow: async (...a) => {
    calls.push(["now", ...a]);
    return a[0] === "capture-pane" ? screens[a[a.indexOf("-t") + 1]] || "" : "";
  } };
  // tmux sessiyalari (listOffices) — testda o'zgartiriladi
  const sessions = ["cp-a", "cp-b"];
  const runFull = async (cmd, args = []) => {
    calls.push([cmd, ...args]);
    return cmd === "tmux" && args[0] === "list-sessions"
      ? { ok: true, stdout: sessions.join("\n") + "\n", stderr: "", timedOut: false, code: null }
      : { ok: false, stdout: "", stderr: "", timedOut: false, code: null };
  };
  const rt = tmuxRuntime({ tmux, runFull, answerExec, serve: { request: async () => JSON.stringify({ offices: Object.fromEntries(Object.entries(offices).map(([k, v]) => [k, { agents: v }])) }) } });
  return { rt, calls, sessions };
}

test("tmux-cpanel: detectPermission — faqat JSON, id bilan; ofis tarkibi adapter snapshot'idan, begona pane o'qilmaydi", async () => {
  const { rt, calls } = permissionRuntime();
  // snapshot'gacha ofis tarkibi noma'lum — hech narsa o'qilmaydi
  assert.deepStrictEqual(await rt.call("detectPermission", { office: "cp-a", panes: ["%1"] }), { permissions: {} });
  assert.strictEqual(calls.length, 0);
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  calls.length = 0;
  const r = await rt.call("detectPermission", { office: "cp-a", panes: ["%1", "%2", "%5", "%9"] });
  assert.deepStrictEqual(json(r), r);
  assert.deepStrictEqual(Object.keys(r.permissions), ["%1"]);
  const p = r.permissions["%1"];
  assert.match(p.id, /^[0-9a-f]{12}$/);
  assert.strictEqual(p.type, "tool");
  assert.deepStrictEqual(p.options.map((o) => o.key), ["1", "2", "4"]);
  const captured = calls.filter((c) => c[1] === "capture-pane").map((c) => c[c.indexOf("-t") + 1]).sort();
  assert.deepStrictEqual(captured, ["%1", "%2"], "boshqa ofis (%5) va noma'lum (%9) pane'lar o'qilmaydi");
  assert.ok(calls.every((c) => c.includes("-80")), "80 qator (parser oynasi)");
});

test("tmux-cpanel: answerPermission — server faqat id+javob yuboradi; stale-guard va pane egaligi adapterda", async () => {
  const { rt, calls } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  const { permissions } = await rt.call("detectPermission", { office: "cp-a", panes: ["%1"] });
  const id = permissions["%1"].id;
  calls.length = 0;
  const ans = (a) => rt.call("answerPermission", { office: "cp-a", pane: "%1", id, choice: "1", ...a });
  // begona ofis pane'i / boshqa ofis nomi bilan — rad, tmux chaqirilmaydi
  assert.deepStrictEqual(await ans({ pane: "%5" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await ans({ office: "cp-b" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await ans({ office: "cp-yoq" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(calls, [], "begona pane — tmux chaqirilmaydi");
  // eskirgan id, kesh yo'q (%2), variant
  assert.strictEqual((await ans({ id: "000000000000" })).err, "stale");
  assert.strictEqual((await ans({ pane: "%2" })).err, "stale");
  assert.strictEqual((await ans({ choice: "3" })).err, "choice", "terminal-only (auto mode)");
  assert.deepStrictEqual(await ans({ choice: "2" }), { ok: false, err: "choice", type: "tool", kind: "allow_always" });
  assert.deepStrictEqual(calls, []);
  const ok = await ans({ choice: "4" });
  assert.deepStrictEqual(json(ok), ok);
  assert.deepStrictEqual(ok, { ok: true, type: "tool", kind: "deny" });
  assert.deepStrictEqual(calls, [
    ["now", "capture-pane", "-p", "-e", "-t", "%1", "-S", "-80"],
    ["now", "send-keys", "-t", "%1", "-l", "--", "4"],
  ]);
});

test("tmux-cpanel: noto'g'ri args — bad_args, tmux chaqirilmaydi (pane, ofis, id/choice/confirm)", async () => {
  const { rt, calls } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a"] });
  calls.length = 0;
  const badPanes = [undefined, "", "1", "%1;x", "%", "% 1", 1, "%1\n"];
  for (const op of ["capture", "sendInput", "scroll", "fit", "agentStatus", "agentInfo", "wake", "sendTask", "setModel", "answerPermission"]) {
    for (const pane of badPanes) await rejectsWith(rt.call(op, { ...ARGS[op], pane }), "bad_args");
  }
  for (const office of [undefined, "", "boshqa", "cp-", "cp-a b", "cp-a;x", 5, `cp-${"x".repeat(200)}`]) {
    await rejectsWith(rt.call("detectPermission", { office, panes: ["%1"] }), "bad_args");
    await rejectsWith(rt.call("answerPermission", { ...ARGS.answerPermission, office }), "bad_args");
  }
  for (const panes of [undefined, "%1", ["%1;x"], [1], Array(257).fill("%1")]) {
    await rejectsWith(rt.call("detectPermission", { office: "cp-a", panes }), "bad_args");
  }
  for (const over of [{ id: "" }, { id: 5 }, { id: "x".repeat(65) }, { choice: "" }, { choice: 1 }, { choice: "123456789" }, { confirm: "yes" }, { confirm: true }]) {
    await rejectsWith(rt.call("answerPermission", { ...ARGS.answerPermission, ...over }), "bad_args");
  }
  assert.deepStrictEqual(calls, []);
});

test("tmux-cpanel: yopilgan ofis unutiladi — listOffices'da yo'q ofisning eski pane'iga answerPermission → pane, tmux chaqirilmaydi", async () => {
  const { rt, calls, sessions } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  const { permissions } = await rt.call("detectPermission", { office: "cp-a", panes: ["%1"] });
  const id = permissions["%1"].id;
  // listOffices xatosi (null) — tarkib saqlanadi; cp-b yo'qolishi cp-a ga ta'sir qilmaydi
  sessions.splice(sessions.indexOf("cp-b"), 1);
  assert.deepStrictEqual((await rt.call("listOffices", {})).offices, ["cp-a"]);
  assert.deepStrictEqual(await rt.call("answerPermission", { office: "cp-b", pane: "%5", id, choice: "1" }), { ok: false, err: "pane", type: "-", kind: "-" });
  // cp-a yopildi (tmux qayta ishga tushdi, %1 boshqa sessiyada qayta ishlatilishi mumkin)
  sessions.length = 0;
  assert.deepStrictEqual((await rt.call("listOffices", {})).offices, []);
  calls.length = 0;
  assert.deepStrictEqual(await rt.call("answerPermission", { office: "cp-a", pane: "%1", id, choice: "1" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await rt.call("detectPermission", { office: "cp-a", panes: ["%1"] }), { permissions: {} });
  assert.deepStrictEqual(calls, [], "unutilgan ofis — tmux chaqirilmaydi");
});

test("tmux-cpanel permission keshi: snapshot null — tarkib saqlanadi, aniq agents: [] — bo'sh; listOffices null — o'zgarmaydi", async () => {
  const { createPermissionOps } = require("../../server/runtime/tmux-cpanel/permission");
  const calls = [];
  const ops = createPermissionOps({ pollCapture: async (p) => { calls.push(p); return FX("bash-curl.txt"); } });
  ops.observe({ "cp-a": { agents: [{ pane: "%1" }], services: [] } });
  ops.observe({ "cp-a": null });
  ops.forgetMissing(null);
  assert.deepStrictEqual(Object.keys((await ops.detectPermission({ office: "cp-a", panes: ["%1"] })).permissions), ["%1"]);
  ops.observe({ "cp-a": { agents: [], services: [] } });
  assert.deepStrictEqual(await ops.detectPermission({ office: "cp-a", panes: ["%1"] }), { permissions: {} });
  const r = await ops.answerPermission({ office: "cp-a", pane: "%1", id: "000000000000", choice: "1" });
  assert.strictEqual(r.err, "pane");
  assert.deepStrictEqual(calls, ["%1"], "bo'sh tarkibdan keyin pane o'qilmaydi");
});
