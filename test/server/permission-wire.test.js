"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { createPermissionEnricher: createEnricher, createAnswerHandler: createHandler } = require("../../server/permission-wire");
const { tmuxRuntime } = require("../helpers");
const { detectWithId, createPermissionOps } = require("../../server/runtime/tmux-cpanel/permission");
const { agentIdOf } = require("../../server/runtime/tmux-cpanel/ids");
const { guestView } = require("../../server/auth");

// R2c: aniqlash adapterda (detectPermission) — enricher'ga haqiqiy adapter op'i soxta capture/parser bilan ulanadi.
// Ofis tarkibi (adapter uni o'z snapshot'idan oladi) — so'ralgan agentlardan. F-5a: enricher agentId bilan ishlaydi;
// bu yerda id'ning o'zi adapter keshida "pane" o'rnida (createPermissionOps pane shaklini tekshirmaydi)
function createPermissionEnricher({ capture, detect, ...rest } = {}) {
  const ops = createPermissionOps({ pollCapture: capture, ...(detect ? { detect } : {}) });
  return createEnricher({
    ...rest,
    detect: async (office, ids) => {
      ops.observe({ [office]: { agents: ids.map((pane) => ({ pane })) } });
      return (await ops.detectPermission({ office, panes: ids })).permissions;
    },
  });
}

// R2c: javob adapterda (answerPermission) — avvalgi exec soxtasi (x) adapterga answerExec sifatida beriladi; adapter
// ofis tarkibini o'z snapshot'idan (soxta serve), dialog keshini detectPermission'dan oladi
async function primedRuntime(x, text, { office = "cp-a", panes = ["%3"] } = {}) {
  const rt = tmuxRuntime({
    answerExec: x,
    serve: { request: async () => JSON.stringify({ offices: { [office]: { agents: panes.map((pane) => ({ role: "dev", pane, state: "waiting" })) } } }) },
    tmux: async (...a) => (a[0] === "capture-pane" ? text : ""),
  });
  const snap = await rt.call("snapshot", { offices: [office] });
  await rt.call("detectPermission", { office, agentIds: snap.offices[office].agents.map((a) => a.agentId) });
  return rt;
}
// F-5a: adapter id'lari (ofis + rol)
const DEV = agentIdOf("cp-a", "dev");
const QA = agentIdOf("cp-a", "qa");
const createAnswerHandler = async ({ exec: x, text, ...rest }) => createHandler({ ...rest, runtime: await primedRuntime(x, text) });

const fx = (name) => fs.readFileSync(path.join(__dirname, "..", "fixtures", "permission", name), "utf8");
const PERM = { id: "abc123abc123", type: "tool", prompt: "Do you want to proceed?", detail: "", options: [{ key: "1", label: "Yes", kind: "allow" }] };

test("enricher: permission faqat dialogi bor waiting agentga; qolganlar o'zgarmaydi", async () => {
  const captured = [];
  const enrich = createPermissionEnricher({
    capture: async (p) => { captured.push(p); return p === "a_1" ? "DIALOG" : "oddiy matn"; },
    detect: (p, text) => (text === "DIALOG" ? { ...PERM, at: p } : null),
    now: () => 1000,
  });
  const busy = { role: "dev", agentId: "a_3", state: "busy", what: "x", tokens: { today: 1 } };
  const st = {
    agents: [
      { role: "lead", agentId: "a_1", state: "waiting", what: "w" },
      { role: "qa", agentId: "a_2", state: "waiting", what: "w", permission: PERM }, // eski dialog yopilgan
      busy,
      { role: "bad", agentId: "x; rm", state: "waiting" },
    ],
    services: [{ name: "app", serviceId: "s_9" }],
  };
  const busyCopy = structuredClone(busy);
  await enrich(st, "cp-a");
  assert.deepStrictEqual(captured.sort(), ["a_1", "a_2"], "faqat to'g'ri agentId'li waiting agentlar");
  assert.deepStrictEqual(st.agents[0].permission, { ...PERM, at: "a_1", since: 1000 });
  assert.strictEqual(st.agents[0].what, "w");
  assert.ok(!("permission" in st.agents[1]), "dialog yo'q — maydon ham yo'q");
  assert.deepStrictEqual(st.agents[2], busyCopy);
  assert.ok(!("permission" in st.agents[3]));
  assert.deepStrictEqual(st.services, [{ name: "app", serviceId: "s_9" }]);
});

test("enricher: capture'lar parallel; capture xatosi — permission yo'q", async () => {
  const started = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const enrich = createPermissionEnricher({
    capture: async (p) => {
      started.push(p);
      await gate;
      if (p === "a_2") throw new Error("tmux");
      return "D";
    },
    detect: () => PERM,
    now: () => 5,
  });
  const st = { agents: [{ agentId: "a_1", state: "waiting" }, { agentId: "a_2", state: "waiting" }] };
  const done = enrich(st, "cp-a");
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(started, ["a_1", "a_2"], "ikkalasi birinchisi tugashini kutmay boshlandi");
  release();
  await done;
  assert.deepStrictEqual(st.agents[0].permission, { ...PERM, since: 5 });
  assert.ok(!("permission" in st.agents[1]));
});

test("enricher: permission.since (ms) tiklar orasida barqaror; yangi id yoki yopilib qayta ochilsa — yangi since; ofislar alohida", async () => {
  let t = 1000;
  const dialogs = { a_1: "aaa", a_2: "bbb" };
  const enrich = createPermissionEnricher({
    capture: async (p) => dialogs[p] || "",
    detect: (p, text) => (text ? { ...PERM, id: text } : null),
    now: () => t,
  });
  const mk = () => ({ agents: [{ agentId: "a_1", state: "waiting" }, { agentId: "a_2", state: "waiting" }] });
  let st = mk();
  await enrich(st, "cp-a");
  assert.deepStrictEqual(st.agents.map((a) => a.permission.since), [1000, 1000]);
  const json = JSON.stringify(st);
  t = 2000;
  st = mk();
  await enrich(st, "cp-a");
  assert.strictEqual(JSON.stringify(st), json, "o'zgarmagan dialog — holat JSON'i bir xil (dedupe)");
  // boshqa ofisdagi xuddi shu agentId/id — o'z since'i, cp-a ga ta'sir qilmaydi
  const other = mk();
  await enrich(other, "cp-b");
  assert.strictEqual(other.agents[0].permission.since, 2000);
  t = 3000;
  dialogs.a_2 = "ccc"; // yangi dialog
  st = mk();
  await enrich(st, "cp-a");
  assert.deepStrictEqual(st.agents.map((a) => a.permission.since), [1000, 3000]);
  // a_1 dialogi yopildi, keyin xuddi shu id qayta ko'rindi — yangi since
  t = 4000;
  delete dialogs.a_1;
  st = mk();
  await enrich(st, "cp-a");
  assert.ok(!("permission" in st.agents[0]));
  t = 5000;
  dialogs.a_1 = "aaa";
  st = mk();
  await enrich(st, "cp-a");
  assert.deepStrictEqual(st.agents.map((a) => a.permission.since), [5000, 3000]);
  // agent waiting emas — kalit tushadi
  t = 6000;
  st = { agents: [{ agentId: "a_1", state: "busy" }, { agentId: "a_2", state: "waiting" }] };
  await enrich(st, "cp-a");
  st = mk();
  await enrich(st, "cp-a");
  assert.deepStrictEqual(st.agents.map((a) => a.permission.since), [6000, 3000]);
});

test("enricher: standart detect haqiqiy dialogni taniydi (ANSI bilan)", async () => {
  const enrich = createPermissionEnricher({ capture: async () => fx("write-create.ansi") });
  const st = { agents: [{ agentId: "a_4", state: "waiting" }] };
  await enrich(st, "cp-a");
  assert.strictEqual(st.agents[0].permission.type, "tool");
  assert.match(st.agents[0].permission.id, /^[0-9a-f]{12}$/);
});

test("guestView: permission har bir agentdan olib tashlanadi", () => {
  const st = { sess: "cp-a", dir: "/x", agents: [{ pane: "%1", state: "waiting", what: "Bash", permission: PERM }, { pane: "%2", state: "idle", what: "" }], services: [] };
  const g = guestView(st);
  for (const a of g.agents) assert.ok(!("permission" in a));
  assert.strictEqual(g.agents[0].what, "ruxsat kutyapti");
  assert.ok("permission" in st.agents[0], "asl holat o'zgarmaydi");
});

function fakeExec(text, { now = true } = {}) {
  const calls = [];
  const x = {
    capture: async (p, n) => { calls.push(["capture", p, n]); return text; },
    sendKeysLiteral: async (p, k) => { calls.push(["literal", p, k]); return ""; },
    sendKeys: async (p, keys, { tmuxFn } = {}) => {
      calls.push(["sendKeys", p, keys, !!tmuxFn]);
      if (tmuxFn) await tmuxFn("send-keys", "-t", p, ...keys);
      return true;
    },
  };
  if (now) x.tmuxNow = async (...args) => { calls.push(["now", ...args]); return args[0] === "capture-pane" ? text : ""; };
  return { x, calls };
}

test("answer handler: raqam tmuxNow bilan literal yuboriladi, kick chaqiriladi", async () => {
  const text = fx("bash-mkdir.txt");
  const perm = detectWithId("%3", text);
  const state = { agents: [{ agentId: DEV, state: "waiting", permission: perm }], services: [] };
  const { x, calls } = fakeExec(text);
  let kicks = 0;
  const logs = [];
  const h = await createAnswerHandler({ exec: x, text, log: (l) => logs.push(l) });
  const r = await h({ agentId: DEV, id: perm.id, choice: "1" }, { guest: false, state, kick: () => kicks++, office: "cp-a" });
  assert.deepStrictEqual(r, { ok: true });
  assert.strictEqual(kicks, 1);
  assert.deepStrictEqual(calls, [
    ["now", "capture-pane", "-p", "-e", "-t", "%3", "-S", "-80"],
    ["now", "send-keys", "-t", "%3", "-l", "--", "1"],
  ]);
  assert.deepStrictEqual(logs, [`answer_permission ok agent=${DEV} type=tool kind=allow id=${perm.id}`]);
});

test("answer handler: confirm uzatiladi; terminal-only variant va ofisda yo'q agent rad", async () => {
  const text = fx("bash-mkdir.txt");
  const perm = detectWithId("%3", text);
  const state = { agents: [{ agentId: DEV, state: "waiting", permission: perm }], services: [] };
  const { x, calls } = fakeExec(text);
  const logs = [];
  const h = await createAnswerHandler({ exec: x, text, log: (l) => logs.push(l) });
  const deps = { guest: false, state, office: "cp-a" };
  assert.deepStrictEqual(await h({ agentId: DEV, id: perm.id, choice: "2" }, deps), { ok: false, err: "choice" });
  assert.deepStrictEqual(await h({ agentId: DEV, id: perm.id, choice: "3", confirm: "always" }, deps), { ok: false, err: "choice" });
  assert.deepStrictEqual(calls, []);
  // egalik (adapter, o'z snapshot'i bo'yicha) — ofis agentlari ro'yxatida bo'lmagan agentId, boshqa ofis nomi bilan ham
  assert.deepStrictEqual(await h({ agentId: QA, id: perm.id, choice: "1" }, deps), { ok: false, err: "pane" });
  assert.deepStrictEqual(await h({ agentId: DEV, id: perm.id, choice: "1" }, { ...deps, office: "cp-b" }), { ok: false, err: "pane" });
  assert.deepStrictEqual(await h({ agentId: DEV, id: perm.id, choice: "2", confirm: "always" }, deps), { ok: true });
  assert.deepStrictEqual(calls.at(-1), ["now", "send-keys", "-t", "%3", "-l", "--", "2"]);
  assert.strictEqual(logs.length, 5);
  assert.ok(logs.every((l) => !l.includes("mkdir")));
});

test("answer handler: guest belgilanmagan — rad (fail closed); tmuxNow yo'q bo'lsa exec.capture", async () => {
  const text = fx("bash-mkdir.txt");
  const perm = detectWithId("%3", text);
  const state = { agents: [{ agentId: DEV, state: "waiting", permission: perm }], services: [] };
  const { x, calls } = fakeExec(text, { now: false });
  const h = await createAnswerHandler({ exec: x, text, log: () => {} });
  assert.deepStrictEqual(await h({ agentId: DEV, id: perm.id, choice: "1" }, { state, office: "cp-a" }), { ok: false, err: "guest" });
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(await h({ agentId: DEV, id: perm.id, choice: "1" }, { guest: false, state, office: "cp-a" }), { ok: true });
  assert.deepStrictEqual(calls, [["capture", "%3", 80], ["literal", "%3", "1"]]);
});

test("audit: har urinish JSONL qatori, pane matni/label yo'q", async () => {
  const recs = [];
  const state = { agents: [{ role: "backend-developer", agentId: "a_5", permission: { id: "abc", type: "tool", options: [{ key: "1", label: "Yes", kind: "allow" }] } }] };
  const h = createHandler({ answer: async () => ({ ok: true }), log: () => {}, audit: (r) => recs.push(r), now: () => new Date(0) });
  await h({ agentId: "a_5", id: "abc", choice: "1" }, { guest: false, state, office: "cp-x" });
  const h2 = createHandler({ answer: async () => ({ ok: false, err: "stale" }), log: () => {}, audit: (r) => recs.push(r), now: () => new Date(0) });
  await h2({ agentId: "a_5", id: "zzz", choice: "1" }, { guest: false, state, office: "cp-x" });
  assert.deepStrictEqual(recs[0], { ts: "1970-01-01T00:00:00.000Z", who: "local", office: "cp-x", agentId: "a_5", role: "backend-developer",
    id: "abc", type: "tool", choice: "1", kind: "allow", confirm: null, ok: true, err: null });
  assert.strictEqual(recs[1].ok, false);
  assert.strictEqual(recs[1].err, "stale");
  assert.ok(!JSON.stringify(recs).includes("Yes"));
});

test("audit: createAuditWriter faylga yozadi va 1 MB dan keyin aylantiradi", () => {
  const { createAuditWriter } = require("../../server/permission-wire");
  const os = require("os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-audit-"));
  const file = path.join(dir, "a.jsonl");
  const w = createAuditWriter(file);
  w({ a: 1 });
  w({ a: 2 });
  assert.deepStrictEqual(fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse), [{ a: 1 }, { a: 2 }]);
  fs.writeFileSync(file, "x".repeat((1 << 20) + 1));
  w({ a: 3 });
  assert.ok(fs.existsSync(file + ".1"));
  assert.strictEqual(fs.readFileSync(file, "utf8"), '{"a":3}\n');
  fs.rmSync(dir, { recursive: true, force: true });
});

test("audit: fayl symlink — nishon o'zgarmaydi, aylantirilmaydi, throw yo'q, warn bir marta (S-10)", (t) => {
  const { createAuditWriter } = require("../../server/permission-wire");
  const os = require("os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const victim = path.join(dir, "victim");
  fs.writeFileSync(victim, "x".repeat((1 << 20) + 1));
  const file = path.join(dir, "a.jsonl");
  fs.symlinkSync(victim, file);
  const warns = [];
  const w = createAuditWriter(file, { warn: (m) => warns.push(m) });
  w({ a: 1 });
  w({ a: 2 });
  assert.strictEqual(fs.readFileSync(victim, "utf8"), "x".repeat((1 << 20) + 1));
  assert.ok(fs.lstatSync(file).isSymbolicLink());
  assert.ok(!fs.existsSync(file + ".1"));
  assert.strictEqual(warns.length, 1);
  assert.match(warns[0], /ELOOP/);
});

test("audit: ws darajasidagi rad etish (reject) ham yoziladi", () => {
  const recs = [];
  const h = createHandler({ answer: async () => ({ ok: true }), log: () => {}, audit: (r) => recs.push(r), now: () => new Date(0) });
  h.reject({ agentId: "a_38", id: "abc", choice: "1" }, { err: "pane", office: "cp-x" });
  h.reject({ agentId: null, id: "abc", choice: "1" }, { err: "guest", office: "cp-x", guest: true });
  assert.deepStrictEqual(recs.map((r) => [r.who, r.agentId, r.err, r.ok]), [["local", "a_38", "pane", false], ["guest", null, "guest", false]]);
});
