"use strict";
// AgentRuntime kontrakt testi (R2b, docs/architecture-review.md §7.2, §7.6): bitta umumiy to'plam ikki runtime'da —
// (a) xotiradagi soxta runtime (terminal:false) va (b) haqiqiy tmux-cpanel adapteri soxta exec/spawn bilan.
// Tekshiriladi: op nomlari, faqat JSON natija (JSON aylanishidan keyin aynan o'zi), xato shakli, capabilities shakli.
// R2c: ruxsat op'lari (detectPermission/answerPermission) — soxta runtime'da permissions:false ("unsupported") va true.
// F-5a: agent/servis — barqaror id (agentId/serviceId), `resolve`, id op'lari va adapter ichidagi egalik tekshiruvi.
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const { OPS, TERMINAL_OPS, PERMISSION_OPS, EVENTS, CAPABILITIES, RuntimeError } = require("../../server/runtime/port");
const { tmuxRuntime } = require("../helpers");
const { createFakeRuntime } = require("../helpers/fake-runtime");
const { agentIdOf, serviceIdOf, createIdRegistry } = require("../../server/runtime/tmux-cpanel/ids");

// ikkala dunyoda: cp-a ofisi, dev agenti (%1), app servisi (%9)
const A1 = agentIdOf("cp-a", "dev");
const S9 = serviceIdOf("cp-a", "app");
const NOID = "a_" + "0".repeat(16);

const json = (v) => JSON.parse(JSON.stringify(v));
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// Har op uchun bir xil argumentlar (ikkala dunyoda ham cp-a ofisi, dev agenti, /w/a papkasi bor). id op'lari
// snapshot'dan keyin (OPS tartibida listOffices, snapshot birinchi) — adapter id jadvali shundan to'ladi
const ARGS = {
  listOffices: {},
  snapshot: { offices: ["cp-a", "cp-yoq"] },
  resolve: { id: A1 },
  capture: { office: "cp-a", id: A1, back: 0, knownRows: 0, urgent: false },
  sendInput: { office: "cp-a", id: A1, data: "a" },
  scroll: { office: "cp-a", id: A1, up: true, n: 1, x: 1, y: 1, back: 0 },
  fit: { office: "cp-a", id: A1, cols: 100, rows: 30, prev: null },
  restore: { fitted: { win: "@1", w: "120", h: "40", mode: "latest" } },
  agentStatus: { office: "cp-a", id: A1 },
  agentInfo: { office: "cp-a", id: A1 },
  wake: { office: "cp-a", id: A1 },
  sendTask: { office: "cp-a", id: A1, text: "salom" },
  setModel: { office: "cp-a", id: A1, model: "opus", sessionId: "11111111-2222-4333-8444-555555555555" },
  openOffice: { dir: "/w/a", resume: null },
  closeOffice: { office: "cp-yoq", force: false, timeoutMs: 1000 },
  listConversations: { dir: "/w/a" },
  detectPermission: { office: "cp-a", agentIds: [A1] },
  answerPermission: { office: "cp-a", agentId: A1, id: "000000000000", choice: "1" },
};
const ID_OPS = ["capture", "sendInput", "scroll", "fit", "agentStatus", "agentInfo", "wake", "sendTask", "setModel"];

// Op natijasining shakli (ikkala runtime uchun bir xil)
const SHAPES = {
  listOffices: (r) => Array.isArray(r.offices) && r.offices.includes("cp-a") && r.offices.every((s) => typeof s === "string"),
  snapshot: (r) => isPlain(r.offices) && r.offices["cp-yoq"] === null && Array.isArray(r.offices["cp-a"].agents)
    && typeof r.offices["cp-a"].dir === "string" && Array.isArray(r.offices["cp-a"].services)
    && r.offices["cp-a"].agents.every((a) => typeof a.role === "string" && /^a_[0-9a-f]{16}$/.test(a.agentId) && typeof a.state === "string" && !("pane" in a))
    && r.offices["cp-a"].agents[0].agentId === A1
    && r.offices["cp-a"].services.every((x) => /^s_[0-9a-f]{16}$/.test(x.serviceId) && !("pane" in x)) && r.offices["cp-a"].services[0].serviceId === S9,
  resolve: (r) => r.office === "cp-a" && r.kind === "agent" && Object.keys(r).length === 2,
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
  const serve = { request: async () => JSON.stringify({ offices: { "cp-a": { agents: [{ role: "dev", pane: "%1" }] } } }) };
  const rt = tmuxRuntime({ runFull: async () => ({ ok: false, stdout: "", stderr: "", timedOut: false, code: null }), tmux: async () => "", serve });
  await rt.call("snapshot", { offices: ["cp-a"] });
  let err = null;
  try { await rt.call("sendTask", { office: "cp-a", id: A1, text: "x" }); } catch (e) { err = e; }
  assert.ok(err instanceof RuntimeError);
  assert.deepStrictEqual(json(err), { code: "runtime", message: "tmux xatosi (pane yopilgan yoki tmux yo'q)" });
});

test("soxta runtime: amallar xotiradagi dunyoni o'zgartiradi (ofis ochish/yopish, topshiriq)", async () => {
  const rt = fakeRuntime();
  assert.deepStrictEqual(await rt.call("openOffice", { dir: "/w/b", resume: null }), { ok: true, err: "", office: "cp-b" });
  assert.deepStrictEqual((await rt.call("listOffices", {})).offices, ["cp-a", "cp-b"]);
  assert.deepStrictEqual(await rt.call("closeOffice", { office: "cp-b", force: false, timeoutMs: 1 }), { ok: true });
  await rt.call("sendTask", { office: "cp-a", id: A1, text: "salom" });
  assert.deepStrictEqual(rt.sent, [{ id: A1, text: "salom" }]);
  await rejectsWith(rt.call("sendTask", { office: "cp-a", id: S9, text: "x" }), "bad_args"); // servis — agent op'i emas
  await rejectsWith(rt.call("sendTask", { office: "cp-b", id: A1, text: "x" }), "bad_args"); // boshqa ofis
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
  const B2 = agentIdOf("cp-b", "qa");
  const det = await rt.call("detectPermission", { office: "cp-a", agentIds: [A1, B2] });
  assert.deepStrictEqual(json(det), det);
  assert.deepStrictEqual(det, { permissions: { [A1]: dialog } }, "begona ofis agenti ko'rinmaydi");
  const ans = (a) => rt.call("answerPermission", { office: "cp-a", agentId: A1, id: dialog.id, choice: "1", ...a });
  assert.strictEqual((await ans({ agentId: B2, id: "bbbbbbbbbbbb" })).err, "pane");
  assert.strictEqual((await ans({ id: "000000000000" })).err, "stale");
  assert.strictEqual((await ans({ choice: "9" })).err, "choice");
  assert.strictEqual((await ans({ choice: "2" })).err, "choice", "allow_always confirm'siz");
  assert.deepStrictEqual(await ans({ choice: "2", confirm: "always" }), { ok: true, type: "tool", kind: "allow_always" });
  assert.deepStrictEqual(rt.answered, [{ office: "cp-a", agentId: A1, id: dialog.id, choice: "2" }]);
  assert.strictEqual((await ans({})).err, "stale", "dialog yopildi");
});

// tmux-cpanel: cp-a (%1 dev, %2 qa agentlar), cp-b (%5 dev); %1 da bash-curl dialogi. calls — har tmux chaqiruvi
const B_DEV = agentIdOf("cp-b", "dev");
const A_QA = agentIdOf("cp-a", "qa");
function permissionRuntime({ screens = { "%1": FX("bash-curl.txt") }, warn } = {}) {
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
  const rt = tmuxRuntime({ tmux, runFull, answerExec, ...(warn ? { warn } : {}), serve: { request: async () => JSON.stringify({ offices: Object.fromEntries(Object.entries(offices).map(([k, v]) => [k, { agents: v }])) }) } });
  return { rt, calls, sessions, offices };
}

test("tmux-cpanel: detectPermission — faqat JSON, id bilan; ofis tarkibi adapter snapshot'idan, begona pane o'qilmaydi", async () => {
  const { rt, calls } = permissionRuntime();
  // snapshot'gacha ofis tarkibi noma'lum — hech narsa o'qilmaydi
  assert.deepStrictEqual(await rt.call("detectPermission", { office: "cp-a", agentIds: [A1] }), { permissions: {} });
  assert.strictEqual(calls.length, 0);
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  calls.length = 0;
  const r = await rt.call("detectPermission", { office: "cp-a", agentIds: [A1, A_QA, B_DEV, NOID] });
  assert.deepStrictEqual(json(r), r);
  assert.deepStrictEqual(Object.keys(r.permissions), [A1]);
  const p = r.permissions[A1];
  assert.match(p.id, /^[0-9a-f]{12}$/);
  assert.strictEqual(p.type, "tool");
  assert.deepStrictEqual(p.options.map((o) => o.key), ["1", "2", "4"]);
  const captured = calls.filter((c) => c[1] === "capture-pane").map((c) => c[c.indexOf("-t") + 1]).sort();
  assert.deepStrictEqual(captured, ["%1", "%2"], "boshqa ofis (%5) va noma'lum id o'qilmaydi");
  assert.ok(calls.every((c) => c.includes("-80")), "80 qator (parser oynasi)");
});

test("tmux-cpanel: answerPermission — server faqat id+javob yuboradi; stale-guard va pane egaligi adapterda", async () => {
  const { rt, calls } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  const { permissions } = await rt.call("detectPermission", { office: "cp-a", agentIds: [A1] });
  const id = permissions[A1].id;
  calls.length = 0;
  const ans = (a) => rt.call("answerPermission", { office: "cp-a", agentId: A1, id, choice: "1", ...a });
  // begona ofis agenti / boshqa ofis nomi bilan / noma'lum id — rad, tmux chaqirilmaydi
  assert.deepStrictEqual(await ans({ agentId: B_DEV }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await ans({ agentId: NOID }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await ans({ office: "cp-b" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await ans({ office: "cp-yoq" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(calls, [], "begona pane — tmux chaqirilmaydi");
  // eskirgan id, kesh yo'q (%2), variant
  assert.strictEqual((await ans({ id: "000000000000" })).err, "stale");
  assert.strictEqual((await ans({ agentId: A_QA })).err, "stale");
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

test("tmux-cpanel: noto'g'ri args — bad_args, tmux chaqirilmaydi (id, ofis, id/choice/confirm)", async () => {
  const { rt, calls } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a"] });
  calls.length = 0;
  const badIds = [undefined, "", "1", "%1", "a_1", `a_${"g".repeat(16)}`, `${A1}\n`, 1, { id: A1 }];
  for (const op of ID_OPS) {
    for (const id of badIds) await rejectsWith(rt.call(op, { ...ARGS[op], id }), "bad_args");
  }
  for (const agentId of badIds) await rejectsWith(rt.call("answerPermission", { ...ARGS.answerPermission, agentId }), "bad_args");
  for (const office of [undefined, "", "boshqa", "cp-", "cp-a b", "cp-a;x", 5, `cp-${"x".repeat(200)}`]) {
    for (const op of ID_OPS) await rejectsWith(rt.call(op, { ...ARGS[op], office }), "bad_args");
    await rejectsWith(rt.call("detectPermission", { office, agentIds: [A1] }), "bad_args");
    await rejectsWith(rt.call("answerPermission", { ...ARGS.answerPermission, office }), "bad_args");
  }
  for (const agentIds of [undefined, A1, ["%1"], [1], Array(257).fill(A1)]) {
    await rejectsWith(rt.call("detectPermission", { office: "cp-a", agentIds }), "bad_args");
  }
  for (const over of [{ id: "" }, { id: 5 }, { id: "x".repeat(65) }, { choice: "" }, { choice: 1 }, { choice: "123456789" }, { confirm: "yes" }, { confirm: true }]) {
    await rejectsWith(rt.call("answerPermission", { ...ARGS.answerPermission, ...over }), "bad_args");
  }
  assert.deepStrictEqual(calls, []);
});

test("tmux-cpanel: yopilgan ofis unutiladi — listOffices'da yo'q ofisning eski pane'iga answerPermission → pane, tmux chaqirilmaydi", async () => {
  const { rt, calls, sessions } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  const { permissions } = await rt.call("detectPermission", { office: "cp-a", agentIds: [A1] });
  const id = permissions[A1].id;
  // listOffices xatosi (null) — tarkib saqlanadi; cp-b yo'qolishi cp-a ga ta'sir qilmaydi
  sessions.splice(sessions.indexOf("cp-b"), 1);
  assert.deepStrictEqual((await rt.call("listOffices", {})).offices, ["cp-a"]);
  assert.deepStrictEqual(await rt.call("answerPermission", { office: "cp-b", agentId: B_DEV, id, choice: "1" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await rt.call("resolve", { id: B_DEV }), { office: null, kind: null }, "yopilgan ofis id'si unutildi");
  // cp-a yopildi (tmux qayta ishga tushdi, %1 boshqa sessiyada qayta ishlatilishi mumkin)
  sessions.length = 0;
  assert.deepStrictEqual((await rt.call("listOffices", {})).offices, []);
  calls.length = 0;
  assert.deepStrictEqual(await rt.call("answerPermission", { office: "cp-a", agentId: A1, id, choice: "1" }), { ok: false, err: "pane", type: "-", kind: "-" });
  assert.deepStrictEqual(await rt.call("detectPermission", { office: "cp-a", agentIds: [A1] }), { permissions: {} });
  await rejectsWith(rt.call("capture", { office: "cp-a", id: A1 }), "bad_args");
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

// --- F-5a: barqaror id'lar, resolve, egalik, legacyPaneMap ---

test("tmux-cpanel: resolve — snapshot'dan keyin id -> {office, kind}, pane yo'q; noma'lum id — null qiymatlar", async () => {
  const rt = tmuxCpanelRuntime();
  assert.deepStrictEqual(await rt.call("resolve", { id: A1 }), { office: null, kind: null }, "snapshot'gacha jadval bo'sh");
  await rt.call("snapshot", { offices: ["cp-a"] });
  assert.deepStrictEqual(await rt.call("resolve", { id: A1 }), { office: "cp-a", kind: "agent" });
  assert.deepStrictEqual(await rt.call("resolve", { id: S9 }), { office: "cp-a", kind: "service" });
  for (const id of [NOID, "%1", "", 5, null]) assert.deepStrictEqual(await rt.call("resolve", { id }), { office: null, kind: null });
  assert.strictEqual(A1, agentIdOf("cp-a", "dev"));
  assert.match(A1, /^a_[0-9a-f]{16}$/);
  assert.notStrictEqual(agentIdOf("cp-b", "dev"), A1, "ofis id manbasida");
});

test("tmux-cpanel egalik: begona ofis yoki noma'lum id — bad_args, tmux chaqirilmaydi; servis id — terminal op'iga ha, agent op'iga yo'q", async () => {
  const { rt, calls } = permissionRuntime();
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  calls.length = 0;
  for (const op of ID_OPS) {
    await rejectsWith(rt.call(op, { ...ARGS[op], id: B_DEV }), "bad_args"); // cp-b agenti, chaqiruvchi cp-a
    await rejectsWith(rt.call(op, { ...ARGS[op], office: "cp-b" }), "bad_args"); // cp-a agenti, chaqiruvchi cp-b
    await rejectsWith(rt.call(op, { ...ARGS[op], id: NOID }), "bad_args");
  }
  assert.deepStrictEqual(calls, [], "rad etilgan op tmux'ga yetmadi");
  // o'z ofisi — o'tadi (pane'ni adapter o'zi topadi)
  await rt.call("capture", { office: "cp-b", id: B_DEV });
  assert.ok(calls.some((c) => c.includes("%5")), "cp-b agenti %5 pane'i bilan");
  const t = tmuxCpanelRuntime();
  await t.call("snapshot", { offices: ["cp-a"] });
  await t.call("capture", { office: "cp-a", id: S9 });
  for (const op of ["agentStatus", "agentInfo", "wake", "sendTask", "setModel"]) await rejectsWith(t.call(op, { ...ARGS[op], id: S9 }), "bad_args");
  assert.strictEqual((await t.call("answerPermission", { ...ARGS.answerPermission, agentId: S9 })).err, "pane");
});

test("tmux-cpanel kolliziya: bir xil id ikkinchi marta — tashlanadi, warn bir marta; birinchisi qoladi", async () => {
  const warns = [];
  const { rt, offices } = permissionRuntime({ warn: (w) => warns.push(w) });
  offices["cp-a"].push({ role: "dev", pane: "%3", state: "idle" }); // takror rol — xuddi shu agentId
  const snap = await rt.call("snapshot", { offices: ["cp-a"] });
  assert.deepStrictEqual(snap.offices["cp-a"].agents.map((a) => [a.role, a.agentId]), [["dev", A1], ["qa", A_QA]]);
  await rt.call("snapshot", { offices: ["cp-a"] });
  assert.strictEqual(warns.filter((w) => w.includes("kolliziya")).length, 1);
  assert.ok(warns[0].includes(A1) && !warns[0].includes("%3"));
  assert.strictEqual(rt.legacyPaneMap.localRef(A1), "%1", "birinchisi qoldi");
  assert.strictEqual(rt.legacyPaneMap.idOfPane("cp-a", "%3"), null);
});

test("tmux-cpanel keshi: kech kelgan listOffices yangi ofisni unutmaydi; kech kelgan snapshot yopilgan ofisni tiriltirmaydi", async () => {
  let gate = null;
  let list = ["cp-a"];
  const ok = (stdout) => ({ ok: true, stdout, stderr: "", timedOut: false, code: null });
  const runFull = async (cmd, args = []) => {
    if (args[0] !== "list-sessions") return { ok: false, stdout: "", stderr: "", timedOut: false, code: null };
    const out = list.join("\n") + "\n";
    if (gate) await gate;
    return ok(out);
  };
  let snapGate = null;
  const serve = { request: async () => {
    const out = JSON.stringify({ offices: { "cp-a": { agents: [{ role: "dev", pane: "%1" }] }, "cp-b": { agents: [{ role: "dev", pane: "%5" }] } } });
    if (snapGate) await snapGate;
    return out;
  } };
  const rt = tmuxRuntime({ runFull, tmux: async () => "", serve });
  // 1) listOffices (cp-b hali yo'q) boshlandi va osildi; shu orada cp-b ochildi va snapshot ko'rdi
  let release;
  gate = new Promise((r) => (release = r));
  const slowList = rt.call("listOffices", {});
  gate = null;
  list = ["cp-a", "cp-b"];
  await rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  release();
  assert.deepStrictEqual((await slowList).offices, ["cp-a"]);
  assert.deepStrictEqual(await rt.call("resolve", { id: B_DEV }), { office: "cp-b", kind: "agent" }, "yangi ofis keshdan tushmadi");
  // 2) snapshot boshlandi va osildi; shu orada cp-b yopildi (listOffices uni unutdi) — kech snapshot uni qaytarmaydi
  let releaseSnap;
  snapGate = new Promise((r) => (releaseSnap = r));
  const slowSnap = rt.call("snapshot", { offices: ["cp-a", "cp-b"] });
  snapGate = null;
  list = ["cp-a"];
  await rt.call("listOffices", {});
  assert.deepStrictEqual(await rt.call("resolve", { id: B_DEV }), { office: null, kind: null });
  releaseSnap();
  const late = await slowSnap;
  assert.strictEqual(late.offices["cp-b"], null, "yopilgan ofis holati qaytmaydi");
  assert.deepStrictEqual(await rt.call("resolve", { id: B_DEV }), { office: null, kind: null });
  assert.deepStrictEqual(await rt.call("resolve", { id: A1 }), { office: "cp-a", kind: "agent" });
});

test("legacyPaneMap: port kontraktidan tashqari (OPS'da yo'q), faqat tmux adapterida; localRef/idOfPane", async () => {
  assert.ok(!OPS.includes("localRef") && !OPS.includes("idOfPane"));
  const rt = tmuxCpanelRuntime();
  await rejectsWith(rt.call("localRef", { id: A1 }), "unknown_op");
  assert.strictEqual(rt.legacyPaneMap.localRef(A1), null, "snapshot'gacha");
  await rt.call("snapshot", { offices: ["cp-a"] });
  assert.strictEqual(rt.legacyPaneMap.localRef(A1), "%1");
  assert.strictEqual(rt.legacyPaneMap.localRef(S9), "%9");
  assert.strictEqual(rt.legacyPaneMap.idOfPane("cp-a", "%1"), A1);
  assert.strictEqual(rt.legacyPaneMap.idOfPane("cp-a", "%9"), S9);
  assert.strictEqual(rt.legacyPaneMap.idOfPane("cp-b", "%1"), null, "boshqa ofis");
  assert.strictEqual(rt.legacyPaneMap.localRef(NOID), null);
  assert.strictEqual(fakeRuntime().legacyPaneMap, undefined, "soxta (masofaviy o'rnidagi) runtime'da yo'q");
});

test("id registry: kech kelgan listOffices yangiroq tombstone'ni o'chirmaydi (security F-5a nit)", () => {
  const reg = createIdRegistry();
  const snap = { "cp-x": { agents: [{ role: "dev", pane: "%1" }], services: [], dir: "/x" } };
  reg.observe(snap, 1);
  reg.forget([], 4); // ofis yopildi (yangi ro'yxat)
  reg.forget(["cp-x"], 2); // eski ro'yxat kech keldi
  assert.strictEqual(reg.observe(snap, 3).offices["cp-x"], null, "seq 4 dan eski snapshot qabul qilinmaydi");
  assert.deepStrictEqual(reg.known(), [], "yopilgan ofis qaytmadi");
  assert.strictEqual(reg.resolve(agentIdOf("cp-x", "dev")), null);
  // yangiroq ro'yxat va snapshot ofisni qaytara oladi
  reg.forget(["cp-x"], 5);
  reg.observe(snap, 6);
  assert.deepStrictEqual(reg.known(), ["cp-x"]);
});
