"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os");
const { EventEmitter } = require("events");
const { createActions } = require("../../server/actions");
const { fakeClient } = require("./helpers");
const { tmuxRuntime } = require("../helpers");
const { agentIdOf } = require("../../server/runtime/tmux-cpanel/ids");

// R2b: amallar runtime porti orqali — avvalgi injeksiya (runFull, tmux, run, spawn, sleep) adapterga beriladi
const actionsOf = ({ runFull, tmux, run, spawn, sleep, ...rest }) => createActions({ ...rest, runtime: tmuxRuntime({ runFull, tmux, run, spawn, sleep }) });
// F-5a: agent amallari id bilan — adapter jadvali snapshot bilan to'ldiriladi (cp-a: dev — %1, soxta serve)
const DEV = agentIdOf("cp-a", "dev");
async function primedActionsOf({ runFull, tmux, run, spawn, sleep, ...rest }) {
  const serve = { request: async () => JSON.stringify({ offices: { "cp-a": { agents: [{ role: "dev", pane: "%1" }] } } }) };
  const runtime = tmuxRuntime({ runFull, tmux, run, spawn, sleep, serve });
  await runtime.call("snapshot", { offices: ["cp-a"] });
  return createActions({ ...rest, runtime });
}

test("open: resume faqat UUID yoki yo'q, aks holda spawn qilinmaydi (L1)", () => {
  const spawned = [];
  const spawn = (cmd, args) => {
    spawned.push(args);
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    return p; // close chaqirilmaydi — poller kerak emas
  };
  const a = actionsOf({ sessions: {}, poller: {}, spawn });
  const dir = os.tmpdir();
  for (const resume of ["--dangerously-skip-permissions", "-x", "abc", "123e4567-e89b-12d3-a456-42661417400", "123e4567-e89b-12d3-a456-4266141740000", 42, ["123e4567-e89b-12d3-a456-426614174000"]]) {
    const c = fakeClient();
    a.open(c, { dir, resume });
    assert.deepStrictEqual(c.msgs("opened"), [{ t: "opened", ok: false, err: "noto'g'ri suhbat id" }], String(resume));
  }
  assert.deepStrictEqual(spawned, []);
  a.open(fakeClient(), { dir, resume: "123E4567-e89b-12d3-a456-426614174000" });
  a.open(fakeClient(), { dir });
  a.open(fakeClient(), { dir, resume: "" });
  assert.deepStrictEqual(spawned, [[dir, "-r", "123E4567-e89b-12d3-a456-426614174000"], [dir], [dir]]);
});

// tmux yo'q / ishlamaydi: runFull ok:false, tmux/run bo'sh satr (exec.js xatoda shunday qaytaradi)
function brokenTmux() {
  const calls = [];
  return {
    calls,
    runFull: async (cmd, args) => { calls.push([cmd, ...args]); return { ok: false, stdout: "", timedOut: false }; },
    tmux: async (...a) => { calls.push(["tmux", ...a]); return ""; },
    run: async (cmd, args) => { calls.push([cmd, ...args]); return ""; },
  };
}

test("model/task: tmux yo'q — throw o'rniga klientga xato natijasi, tugma yuborilmaydi", async () => {
  const b = brokenTmux();
  let kicks = 0;
  const poller = { stateOf: () => null, kick: () => { kicks++; } };
  const sessions = { liveSessions: async () => ({}) };
  const a = await primedActionsOf({ ...b, sessions, poller, models: ["opus"], sleep: async () => {} });
  const c = fakeClient();
  c.office = "cp-a";
  await a.model(c, { target: DEV, model: "opus" });
  assert.deepStrictEqual(c.msgs("model-result"), [{ t: "model-result", ok: false, role: "", err: "tmux xatosi (pane yopilgan yoki tmux yo'q)" }]);
  await a.task(c, { target: DEV, text: "salom" });
  assert.deepStrictEqual(c.msgs("toast"), [{ t: "toast", text: "✗ topshiriq yuborilmadi: tmux xatosi (pane yopilgan yoki tmux yo'q)" }]);
  assert.ok(!b.calls.some((x) => x.includes("send-keys")), "send-keys chaqirilmadi");
  assert.strictEqual(kicks, 0);
  // timeout ham xato sifatida
  const t = await primedActionsOf({ ...b, runFull: async () => ({ ok: false, stdout: "", timedOut: true }), sessions, poller, models: ["opus"], sleep: async () => {} });
  await t.task(c, { target: DEV, text: "x" });
  assert.match(c.msgs("toast").pop().text, /tmux javob bermadi/);
});

test("model/task: send-keys yarim yo'lda xato bersa yoki sessions throw qilsa — xato natijasi, throw yo'q", async () => {
  const sent = [];
  let failSend = false;
  const runFull = async (cmd, args) => {
    if (args[0] === "send-keys") { sent.push(args); return { ok: !failSend, stdout: "", timedOut: false }; }
    return { ok: true, stdout: args[0] === "display" && args.at(-1) === "#{pane_current_command}" ? "claude\n" : "%1\n", timedOut: false };
  };
  const tmux = async (...a) => (a[0] === "show" && a.at(-1) === "@role" ? "dev\n" : a[0] === "show" && a.at(-1) === "@launch" ? "claude --model __MODEL__\n" : a[0] === "display" ? "zsh\n" : "");
  const poller = { stateOf: () => null, kick: () => {} };
  const c = fakeClient();
  failSend = true;
  const a = await primedActionsOf({ runFull, tmux, run: async () => "", sessions: { liveSessions: async () => ({ "a-dev": { sessionId: "s" } }) }, poller, models: ["opus"], sleep: async () => {} });
  c.office = "cp-a";
  await a.model(c, { target: DEV, model: "opus" });
  assert.deepStrictEqual(c.msgs("model-result"), [{ t: "model-result", ok: false, role: "dev", err: "tmux xatosi (pane yopilgan yoki tmux yo'q)" }]);
  await a.task(c, { target: DEV, text: "salom" });
  assert.match(c.msgs("toast").pop().text, /^✗ topshiriq yuborilmadi/);
  const s = await primedActionsOf({ runFull, tmux, sessions: { liveSessions: async () => { throw new Error("sessions o'qilmadi"); } }, poller, models: ["opus"], sleep: async () => {} });
  await s.model(c, { target: DEV, model: "opus" });
  assert.deepStrictEqual(c.msgs("model-result").pop(), { t: "model-result", ok: false, role: "dev", err: "sessions o'qilmadi" });
});

test("open: cpanel topilmasa (spawn ENOENT) — opened ok:false, throw yo'q", async () => {
  const subs = [];
  const poller = { subscribe: (c, s) => subs.push(s), kick: () => {}, activity: () => {} };
  const spawn = () => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    setImmediate(() => { p.emit("error", new Error("spawn cpanel ENOENT")); p.emit("close", -2); });
    return p;
  };
  const a = actionsOf({ sessions: {}, poller, spawn });
  const c = fakeClient();
  a.open(c, { dir: os.tmpdir() });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(c.msgs("opened"), [{ t: "opened", ok: false, err: "spawn cpanel ENOENT" }]);
});

test("model: noma'lum model nomi — model-result ok:false, tmux chaqirilmaydi", async () => {
  const sent = [];
  let tmuxCalls = 0;
  const poller = { stateOf: () => ({ agents: [{ agentId: DEV, role: "dev" }] }), kick: async () => {} };
  const a = actionsOf({ runFull: async () => { tmuxCalls++; return { ok: true, stdout: "" }; }, tmux: async () => { tmuxCalls++; return ""; },
    sessions: {}, poller, models: ["opus"], sleep: async () => {} });
  const client = { office: "cp-a", send: (m) => sent.push(m) };
  await a.model(client, { target: DEV, model: "gpt-9" });
  await a.model(client, { target: DEV, model: 42 });
  assert.deepStrictEqual(sent, [
    { t: "model-result", ok: false, role: "dev", err: "noma'lum model" },
    { t: "model-result", ok: false, role: "dev", err: "noma'lum model" },
  ]);
  assert.strictEqual(tmuxCalls, 0);
});

test("task: yuborilgach (va uyg'onish tugagach) ofis poller.activity bilan darhol yangilanadi; model ham", async () => {
  const log = [];
  let cmd = "zsh";
  const runFull = async (c, args) => {
    log.push(args[0] === "send-keys" ? "send-keys" : args[0]);
    return { ok: true, stdout: args[0] === "display" ? (args.at(-1) === "#{pane_current_command}" ? `${cmd}\n` : "%1\n") : "", timedOut: false };
  };
  const tmux = async (...a) => (a[0] === "show" && a.at(-1) === "@launch" ? "claude --model __MODEL__\n" : a[0] === "show" && a.at(-1) === "@role" ? "dev\n" : a[0] === "display" ? "zsh\n" : "");
  const run = async (c) => { log.push(c); return ""; };
  const poller = { stateOf: () => null, kick: () => log.push("kick"), activity: (s) => log.push(`activity ${s}`) };
  const a = await primedActionsOf({ runFull, tmux, run, sessions: { liveSessions: async () => ({ "a-dev": { sessionId: "s" } }) }, poller, models: ["opus"], sleep: async () => {}, modelsFile: require("path").join(os.tmpdir(), `co-models-${process.pid}.json`) });
  const c = fakeClient();
  c.office = "cp-a";
  await a.task(c, { target: DEV, text: "salom" });
  assert.deepStrictEqual(log, ["display", "cpanel-wake", "activity cp-a", "send-keys", "send-keys", "activity cp-a"]);
  log.length = 0;
  cmd = "claude";
  await a.task(c, { target: DEV, text: "salom" });
  assert.deepStrictEqual(log, ["display", "send-keys", "send-keys", "activity cp-a"]);
  log.length = 0;
  await a.model(c, { target: DEV, model: "opus" });
  assert.strictEqual(c.msgs("model-result").pop().ok, true);
  assert.strictEqual(log.at(-1), "activity cp-a");
  assert.ok(!log.includes("kick"));
  require("fs").rmSync(require("path").join(os.tmpdir(), `co-models-${process.pid}.json`), { force: true });
});

test("saveModelFile: buzilgan models.json — warn, .bak zaxira, keyin yangidan yoziladi; yo'q fayl — jim (S-13)", (t) => {
  const fs = require("fs");
  const path = require("path");
  const { saveModelFile } = require("../../server/actions");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-models-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const errs = [];
  const orig = process.stderr.write;
  process.stderr.write = (s, ...rest) => (String(s).includes("buzilgan") ? (errs.push(String(s)), true) : orig.call(process.stderr, s, ...rest));
  t.after(() => { process.stderr.write = orig; });

  // yo'q fayl: warn yo'q, .bak yo'q
  const f = path.join(dir, "sub", "models.json");
  saveModelFile(f, "dev", "opus");
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, "utf8")), { dev: "opus" });
  assert.ok(!fs.existsSync(f + ".bak"));
  // yaroqli fayl: qo'shiladi, warn yo'q
  saveModelFile(f, "qa", "sonnet");
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, "utf8")), { dev: "opus", qa: "sonnet" });
  assert.strictEqual(errs.length, 0);

  // buzilgan (JSON emas, massiv, null) — asl matn .bak da, fayl yangidan
  for (const bad of ["{ dev: opus", "[1,2]", "null"]) {
    fs.writeFileSync(f, bad);
    errs.length = 0;
    saveModelFile(f, "pm", "opus");
    assert.strictEqual(fs.readFileSync(f + ".bak", "utf8"), bad);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, "utf8")), { pm: "opus" });
    assert.strictEqual(errs.length, 1, bad);
    assert.match(errs[0], /buzilgan/);
  }
});

test("saveModelFile: .bak symlink — nishon o'zgarmaydi, buzilgan asl fayl ustidan yozilmaydi; oddiy .bak 0600 (S-10)", (t) => {
  const fs = require("fs");
  const path = require("path");
  const { saveModelFile } = require("../../server/actions");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-models-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const orig = process.stderr.write;
  process.stderr.write = (s, ...rest) => (String(s).includes("buzilgan") ? true : orig.call(process.stderr, s, ...rest));
  t.after(() => { process.stderr.write = orig; });

  const f = path.join(dir, "models.json");
  const victim = path.join(dir, "victim");
  fs.writeFileSync(victim, "v");
  fs.writeFileSync(f, "{ buzilgan");
  fs.symlinkSync(victim, f + ".bak");
  assert.throws(() => saveModelFile(f, "pm", "opus"), { code: "ELOOP" });
  assert.strictEqual(fs.readFileSync(victim, "utf8"), "v");
  assert.strictEqual(fs.readFileSync(f, "utf8"), "{ buzilgan");

  // oddiy buzilgan holat: .bak yaratiladi, 0600
  fs.unlinkSync(f + ".bak");
  saveModelFile(f, "pm", "opus");
  assert.strictEqual(fs.readFileSync(f + ".bak", "utf8"), "{ buzilgan");
  assert.strictEqual(fs.statSync(f + ".bak").mode & 0o777, 0o600);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, "utf8")), { pm: "opus" });
});
