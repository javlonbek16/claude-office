"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSource, createGitHeads } = require("../../server/state-source");
const { parseTextRows, parseAllJson } = require("../../server/runtime/tmux-cpanel/state");
const { tmuxRuntime } = require("../helpers");
// F-5a: runtime snapshot'ida pane o'rnida barqaror id (ofis + rol / servis nomi)
const { agentIdOf, serviceIdOf } = require("../../server/runtime/tmux-cpanel/ids");
// R2b: manba runtime porti orqali — avvalgi injeksiya (runFull, tmux, serve, stateCmd, warn) adapterga beriladi
const sourceOf = ({ sessions, stateCmd, ...deps }) => createSource({ runtime: tmuxRuntime(deps, stateCmd ? { commands: { state: stateCmd } } : {}), sessions });


// Vaqtinchalik papkalar testlar oxirida o'chiriladi
const TMP = [];
const tmpDir = (p) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); TMP.push(d); return d; };
test.after(() => { for (const d of TMP) fs.rmSync(d, { recursive: true, force: true }); });

// Vaqtinchalik repo: <root>/.git/HEAD = head; root qaytadi
function tmpRepo(head = "ref: refs/heads/main\n") {
  const root = tmpDir("co-git-");
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(root, ".git", "HEAD"), head);
  return root;
}
const REPO = tmpRepo();

const TEXT = "team-lead|%1|busy|3m|Bash ls|100|400|5000|7|1|2|90|7\nqa|%2|off|||0|0|0|0|0|0|0|0\n";
const JSON_OUT = JSON.stringify({
  ts: 1,
  offices: {
    "cp-a": { agents: [
      { role: "team-lead", pane: "%1", state: "busy", since: "3m", what: "Bash ls", tokens: { today: 100, convo: 400, ctx: 5000, helpers_today: 7, split: [1, 2, 90, 7] } },
      { role: "qa", pane: "%2", state: "off", since: "", what: "", tokens: { today: 0, convo: 0, ctx: 0, helpers_today: 0, split: [0, 0, 0, 0] } },
    ] },
    "cp-b": { error: "no such office" },
  },
});

test("JSON xaritalash matn yo'li bilan aynan bir xil", () => {
  const all = parseAllJson(JSON_OUT, ["cp-a", "cp-b", "cp-c"]);
  assert.deepStrictEqual(all.get("cp-a"), parseTextRows(TEXT));
  assert.strictEqual(JSON.stringify(all.get("cp-a")), JSON.stringify(parseTextRows(TEXT)), "kalitlar tartibi ham bir xil");
  assert.strictEqual(all.get("cp-b"), null, "ofis-darajali error — null");
  assert.strictEqual(all.get("cp-c"), null);
  assert.strictEqual(parseAllJson("not json", ["cp-a"]), null);
  assert.strictEqual(parseAllJson(JSON.stringify({ error: "x" }), ["cp-a"]), null);
});

function fake(allOut, { allOk = true } = {}) {
  const calls = [];
  const runFull = async (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "tmux") return { ok: true, stdout: "cp-a\nother\ncp-b\n", timedOut: false };
    if (args[0] === "--all") return { ok: allOk, stdout: allOk ? allOut : "", timedOut: !allOk };
    return { ok: true, stdout: args[0] === "cp-a" ? TEXT : "", timedOut: false };
  };
  const tmux = async (...args) => {
    if (args[0] === "list-panes") return `cp-a\t1\t0\t1\t%1\tyellow\t\t${REPO}\tteam-lead (opus)\ncp-a\t2\t0\t1\t%2\tblue\tsonnet\t/x\tqa\n`;
    if (args[0] === "list-windows") return "cp-a\t@1\t0\t\t%1\tteam-lead\ncp-a\t@5\t1\t2\t%9\tsrv:app\n";
    return "";
  };
  const sessions = { liveSessions: async () => ({ "a-team-lead": { cwd: "/r", sessionId: "s" } }), activeHelpers: async (s) => (s ? [{ type: "coder", desc: "d" }] : []) };
  return { src: sourceOf({ runFull, tmux, sessions, stateCmd: "cpanel-state" }), calls };
}

test("fetchStates: --all --json bitta chaqiruv, natija to'liq holat", async () => {
  const { src, calls } = fake(JSON_OUT);
  assert.deepStrictEqual(await src.listOffices(), ["cp-a", "cp-b"]);
  const m = await src.fetchStates(["cp-a", "cp-b"]);
  assert.strictEqual(calls.filter((c) => c.startsWith("cpanel-state")).length, 1);
  const a = m.get("cp-a");
  assert.strictEqual(m.get("cp-b"), null);
  assert.deepStrictEqual(a.agents[0], {
    role: "team-lead", agentId: agentIdOf("cp-a", "team-lead"), state: "busy", when: "3m", what: "Bash ls",
    tokens: { today: 100, total: 400, ctx: 5000, helpers: 7, parts: [1, 2, 90, 7] },
    model: "opus", color: "yellow", helpers: [{ type: "coder", desc: "d" }],
  });
  assert.deepStrictEqual(a.services, [{ name: "app", serviceId: serviceIdOf("cp-a", "app"), running: false, code: "2" }]);
  assert.strictEqual(a.dir, REPO);
  assert.strictEqual(a.branch, "main");
});

test("fetchStates: yaroqsiz JSON / umumiy error / timeout — matn yo'liga o'tadi", async () => {
  for (const [out, opt] of [["garbage", {}], [JSON.stringify({ error: "x" }), {}], ["", { allOk: false }]]) {
    const { src, calls } = fake(out, opt);
    const m = await src.fetchStates(["cp-a", "cp-b"]);
    assert.ok(calls.includes("cpanel-state cp-a") && calls.includes("cpanel-state cp-b"));
    assert.strictEqual(m.get("cp-a").agents.length, 2);
    assert.strictEqual(m.get("cp-b"), null, "bo'sh matn — xato");
  }
  const j = await fake(JSON_OUT).src.fetchStates(["cp-a"]);
  const t = await fake("garbage").src.fetchStates(["cp-a"]);
  assert.deepStrictEqual(j.get("cp-a"), t.get("cp-a"));
});

test("listOffices: tmux xatosi — null (oxirgi ro'yxat saqlanadi), server yo'q — []", async () => {
  const mkSrc = (r) => sourceOf({ runFull: async () => r, run: async () => "", tmux: async () => "" });
  assert.strictEqual(await mkSrc({ ok: false, stdout: "", stderr: "lost server", timedOut: false }).listOffices(), null);
  assert.strictEqual(await mkSrc({ ok: false, stdout: "", stderr: "", timedOut: true }).listOffices(), null);
  assert.deepStrictEqual(await mkSrc({ ok: false, stdout: "", stderr: "no server running on /tmp/tmux-1000/default", timedOut: false }).listOffices(), []);
});

test("listOffices: tmux o'rnatilmagan (ENOENT) — [] va bitta warn, tmux qaytsa qayta ogohlantiradi", async () => {
  const warns = [];
  let r = { ok: false, stdout: "", stderr: "", timedOut: false, code: "ENOENT" };
  const src = sourceOf({ runFull: async () => r, run: async () => "", tmux: async () => "", warn: (m) => warns.push(m) });
  assert.deepStrictEqual(await src.listOffices(), []);
  assert.deepStrictEqual(await src.listOffices(), []);
  assert.strictEqual(warns.length, 1);
  r = { ok: true, stdout: "cp-a\n", stderr: "", timedOut: false, code: null };
  assert.deepStrictEqual(await src.listOffices(), ["cp-a"]);
  r = { ok: false, stdout: "", stderr: "", timedOut: false, code: "ENOENT" };
  assert.deepStrictEqual(await src.listOffices(), []);
  assert.strictEqual(warns.length, 2);
  // boshqa spawn xatosi (EACCES) — oxirgi ro'yxat saqlanadi
  r = { ok: false, stdout: "", stderr: "", timedOut: false, code: "EACCES" };
  assert.strictEqual(await src.listOffices(), null);
});

test("git branch exec'siz: .git papka (yuqoriga qidirish), worktree gitdir fayli, detached, repo yo'q", async () => {
  const heads = createGitHeads();
  const root = tmpRepo("ref: refs/heads/feat/x\n");
  fs.mkdirSync(path.join(root, "a", "b"), { recursive: true });
  assert.strictEqual(await heads.branch(root), "feat/x");
  assert.strictEqual(await heads.branch(path.join(root, "a", "b")), "feat/x", "ota papkalardagi .git topiladi");

  // worktree: .git — fayl, gitdir nisbiy (.git turgan papkaga nisbatan) va absolyut
  const wtGit = path.join(root, ".git", "worktrees", "wt");
  fs.mkdirSync(wtGit, { recursive: true });
  fs.writeFileSync(path.join(wtGit, "HEAD"), "ref: refs/heads/wt-branch\n");
  const wt = path.join(root, "wt");
  fs.mkdirSync(path.join(wt, "sub"), { recursive: true });
  fs.writeFileSync(path.join(wt, ".git"), "gitdir: ../.git/worktrees/wt\n");
  assert.strictEqual(await heads.branch(path.join(wt, "sub")), "wt-branch");
  const wt2 = tmpDir("co-wt-");
  fs.writeFileSync(path.join(wt2, ".git"), `gitdir: ${wtGit}\n`);
  assert.strictEqual(await heads.branch(wt2), "wt-branch");

  const det = tmpRepo("0123456789abcdef0123456789abcdef01234567\n");
  assert.strictEqual(await heads.branch(det), "", "detached HEAD — bo'sh (--show-current kabi)");

  const none = tmpDir("co-norepo-");
  assert.strictEqual(await heads.branch(none), "", "repo yo'q");
  assert.strictEqual(await heads.branch(path.join(none, "missing")), "", "papka yo'q — ota repo qidirilmaydi");
  const bad = tmpDir("co-badwt-");
  fs.writeFileSync(path.join(bad, ".git"), "gitdir: /nonexistent/x\n");
  assert.strictEqual(await heads.branch(bad), "", "gitdir yo'q — xato");
});

test("git branch keshi: o'zgarmagan HEAD — bitta stat, o'qishsiz; checkout — yangi nom", async () => {
  const root = tmpRepo("ref: refs/heads/one\n");
  const n = { stat: 0, readFile: 0 };
  const cfs = {
    stat: (p) => { n.stat++; return fs.promises.stat(p); },
    readFile: (...a) => { n.readFile++; return fs.promises.readFile(...a); },
  };
  const heads = createGitHeads(cfs);
  assert.strictEqual(await heads.branch(root), "one");
  n.stat = n.readFile = 0;
  assert.strictEqual(await heads.branch(root), "one");
  assert.deepStrictEqual(n, { stat: 1, readFile: 0 });
  // git kabi: lock fayl + rename (yangi inode)
  fs.writeFileSync(path.join(root, ".git", "HEAD.lock"), "ref: refs/heads/two\n");
  fs.renameSync(path.join(root, ".git", "HEAD.lock"), path.join(root, ".git", "HEAD"));
  assert.strictEqual(await heads.branch(root), "two");
  fs.rmSync(path.join(root, ".git"), { recursive: true });
  assert.strictEqual(await heads.branch(root), "", "repo o'chirildi");
});

// Ikki ofis: bitta `list-panes -a` / `list-windows -a` natijasidan avvalgi (ofis-ofis) holat bilan bir xil obyektlar
const T = (...f) => f.join("\t");
function batchFake(sessList, { panes, windows }) {
  const calls = [];
  const agents = (pane, role) => ({ role, pane, state: "idle", since: "1m", what: "", tokens: { today: 1, convo: 2, ctx: 3, helpers_today: 0, split: [1] } });
  const offices = {};
  for (const s of sessList) offices[s] = { agents: [agents(`%${s.length}1`, "team-lead"), agents(`%${s.length}2`, "qa")] };
  const runFull = async (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (args[0] === "--all") return { ok: true, stdout: JSON.stringify({ offices }), timedOut: false };
    return { ok: false, stdout: "", timedOut: false };
  };
  const tmux = async (...args) => {
    calls.push(["tmux", ...args].join(" "));
    if (args[0] === "list-panes") return panes;
    if (args[0] === "list-windows") return windows;
    return "";
  };
  const sessions = { liveSessions: async () => ({}), activeHelpers: async () => [] };
  return { src: sourceOf({ runFull, tmux, sessions, stateCmd: "cpanel-state" }), calls };
}

test("fetchStates: 2 ofis bitta list-panes/list-windows -a dan — kutilgan holat (kalitlar tartibi bilan)", async () => {
  const repoB = tmpRepo("ref: refs/heads/dev\n");
  const panes = [
    // cp-aa (pane id'lari %51, %52): 1-oynada ikki pane — faol (1-indeks) papkasi olinadi (`display -t S:1` kabi)
    T("cp-aa", "1", "0", "0", "%51", "yellow", "", "/elsewhere", "1 team-lead (opus)"),
    T("cp-aa", "1", "1", "1", "%55", "", "", REPO, ""),
    T("other", "1", "0", "1", "%7", "red", "x", "/other", "o"),
    T("cp-aa", "2", "0", "1", "%52", "blue", "sonnet", "/x", "2 qa"),
    // cp-bbb (%61, %62): label ichida `|` va tab — rang/model buzilmaydi
    T("cp-bbb", "1", "0", "1", "%61", "colour39", "", repoB, "1 lead|x\ty (haiku)"),
    T("cp-bbb", "2", "0", "1", "%62", "green", "", repoB, "2 qa|tester"),
    "",
  ].join("\n");
  const windows = [
    T("cp-aa", "@1", "0", "", "%51", "team-lead"),
    T("cp-aa", "@5", "1", "2", "%9", "srv:app"),
    T("other", "@7", "0", "", "%7", "srv:nope"),
    T("cp-bbb", "@8", "0", "", "%63", "srv:web|1"),
    T("cp-aa", "@6", "0", "", "%10", "srv:db"),
    "",
  ].join("\n");
  const { src } = batchFake(["cp-aa", "cp-bbb"], { panes, windows });
  const m = await src.fetchStates(["cp-aa", "cp-bbb"]);
  const tok = { today: 1, total: 2, ctx: 3, helpers: 0, parts: [1] };
  // pane'lar (%51, %52, ...) faqat tmux meta'ni bog'lash uchun — natijada pane yo'q, o'rnida agentId/serviceId
  const ag = (sess, role, model, color) => ({ role, agentId: agentIdOf(sess, role), state: "idle", when: "1m", what: "", tokens: tok, model, color, helpers: [] });
  const sv = (sess, name, running, code) => ({ name, serviceId: serviceIdOf(sess, name), running, code });
  const expected = {
    "cp-aa": {
      sess: "cp-aa", repo: "aa", dir: REPO, branch: "main",
      agents: [ag("cp-aa", "team-lead", "opus", "yellow"), ag("cp-aa", "qa", "sonnet", "blue")],
      services: [sv("cp-aa", "app", false, "2"), sv("cp-aa", "db", true, "")],
    },
    "cp-bbb": {
      sess: "cp-bbb", repo: "bbb", dir: repoB, branch: "dev",
      agents: [ag("cp-bbb", "team-lead", "haiku", "colour39"), ag("cp-bbb", "qa", "", "green")],
      services: [sv("cp-bbb", "web|1", true, "")],
    },
  };
  for (const s of ["cp-aa", "cp-bbb"]) assert.strictEqual(JSON.stringify(m.get(s)), JSON.stringify(expected[s]), s);
});

test("fetchStates: 1-oyna yo'q yoki ofis tmux'da yo'q — dir/branch bo'sh, meta/servislar yo'q", async () => {
  const panes = T("cp-aa", "2", "0", "1", "%52", "blue", "sonnet", REPO, "2 qa") + "\n";
  const { src } = batchFake(["cp-aa", "cp-bbb"], { panes, windows: "" });
  const m = await src.fetchStates(["cp-aa", "cp-bbb"]);
  assert.strictEqual(m.get("cp-aa").dir, "");
  assert.strictEqual(m.get("cp-aa").branch, "");
  assert.strictEqual(m.get("cp-aa").agents[1].model, "sonnet");
  const b = m.get("cp-bbb");
  assert.deepStrictEqual([b.dir, b.branch, b.services, Object.keys(b.agents[0])], ["", "", [], ["role", "agentId", "state", "when", "what", "tokens", "helpers"]]);
});

test("fetchStates: 3 ofis — tikda 1 cpanel-state + 1 list-panes + 1 list-windows, git/display exec yo'q", async () => {
  const sessList = ["cp-a", "cp-bb", "cp-ccc"];
  const panes = sessList.map((s, i) => T(s, "1", "0", "1", `%${i}`, "", "", REPO, "x")).join("\n");
  const { src, calls } = batchFake(sessList, { panes, windows: "" });
  for (let tick = 1; tick <= 2; tick++) {
    calls.length = 0;
    const m = await src.fetchStates(sessList);
    assert.deepStrictEqual(sessList.map((s) => m.get(s).branch), ["main", "main", "main"]);
    const count = (re) => calls.filter((c) => re.test(c)).length;
    assert.strictEqual(count(/^cpanel-state /), 1, `tick ${tick}`);
    assert.strictEqual(count(/^tmux list-panes -a /), 1);
    assert.strictEqual(count(/^tmux list-windows -a /), 1);
    assert.strictEqual(count(/^git /), 0);
    assert.strictEqual(calls.length, 3, calls.join("; "));
  }
  calls.length = 0;
  assert.strictEqual((await src.fetchStates(["cp-zzz"])).get("cp-zzz"), null);
  assert.deepStrictEqual(calls, ["cpanel-state --all --json"], "qatorli ofis yo'q — tmux chaqirilmaydi");
});

test("parseAllJson: yarim/buzilgan agentlar — null elementlar tashlanadi, maydonlar yo'q bo'lsa bo'sh qiymat", () => {
  const out = JSON.stringify({ offices: {
    "cp-a": { agents: [null, "x", 5, { pane: "%1", tokens: null }, { role: "qa", tokens: { split: "x", today: "abc" } }] },
    "cp-b": { agents: "emas" },
    "cp-c": { agents: [null] },
    "cp-d": null,
  } });
  const all = parseAllJson(out, ["cp-a", "cp-b", "cp-c", "cp-d"]);
  assert.deepStrictEqual(all.get("cp-a").map((a) => [a.role, a.pane, a.tokens.today, a.tokens.parts]), [["", "%1", 0, []], ["qa", "", 0, []]]);
  assert.strictEqual(all.get("cp-b"), null);
  assert.strictEqual(all.get("cp-c"), null, "faqat yaroqsiz agentlar — null");
  assert.strictEqual(all.get("cp-d"), null);
  for (const bad of ["", "null", "[]", "42", '"s"', JSON.stringify({ offices: [] }), JSON.stringify({ offices: "x" }), "\u0000￿{"]) {
    const r = parseAllJson(bad, ["cp-a"]);
    assert.ok(r === null || r.get("cp-a") === null, bad);
  }
});

test("fetchStates: bitta ofisni yig'ishdagi xato faqat shu ofisni null qiladi; tmux ishlamasa — throw yo'q", async () => {
  const runFull = async (cmd, args) => {
    if (args[0] === "--all") return { ok: true, stdout: JSON.stringify({ offices: { "cp-a": { agents: [{ role: "dev", pane: "%1" }] }, "cp-b": { agents: [{ role: "dev", pane: "%2" }] } } }), timedOut: false };
    return { ok: false, stdout: "", stderr: "", timedOut: false }; // tmux/git ishlamadi
  };
  const sessions = {
    liveSessions: async () => ({ "b-dev": { cwd: 5, sessionId: "s" } }),
    activeHelpers: async (s) => { if (s) throw new Error("buzilgan sessiya fayli"); return []; },
  };
  const src = sourceOf({ runFull, tmux: async () => "", sessions, stateCmd: "x" });
  assert.strictEqual(await src.listOffices(), null, "tmux xatosi — oxirgi ro'yxat saqlanadi");
  const m = await src.fetchStates(["cp-a", "cp-b"]);
  assert.strictEqual(m.get("cp-a").agents[0].agentId, agentIdOf("cp-a", "dev"));
  assert.ok(!("pane" in m.get("cp-a").agents[0]), "runtime snapshot'ida pane yo'q");
  assert.deepStrictEqual(m.get("cp-a").services, []);
  assert.strictEqual(m.get("cp-a").branch, "");
  assert.strictEqual(m.get("cp-b"), null);
});
