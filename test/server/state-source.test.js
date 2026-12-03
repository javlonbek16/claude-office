"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSource, createGitHeads, parseTextRows, parseAllJson } = require("../../server/state-source");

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
    if (args[0] === "list-panes") return "%1|team-lead (opus)|yellow|\n%2|qa|blue|sonnet\n";
    if (args[0] === "list-windows") return "@1|team-lead|0||%1\n@5|srv:app|1|2|%9\n";
    if (args[0] === "display") return `${REPO}\n`;
    return "";
  };
  const sessions = { liveSessions: async () => ({ "a-team-lead": { cwd: "/r", sessionId: "s" } }), activeHelpers: async (s) => (s ? [{ type: "coder", desc: "d" }] : []) };
  return { src: createSource({ runFull, tmux, sessions, stateCmd: "cpanel-state" }), calls };
}

test("fetchStates: --all --json bitta chaqiruv, natija to'liq holat", async () => {
  const { src, calls } = fake(JSON_OUT);
  assert.deepStrictEqual(await src.listOffices(), ["cp-a", "cp-b"]);
  const m = await src.fetchStates(["cp-a", "cp-b"]);
  assert.strictEqual(calls.filter((c) => c.startsWith("cpanel-state")).length, 1);
  const a = m.get("cp-a");
  assert.strictEqual(m.get("cp-b"), null);
  assert.deepStrictEqual(a.agents[0], {
    role: "team-lead", pane: "%1", state: "busy", when: "3m", what: "Bash ls",
    tokens: { today: 100, total: 400, ctx: 5000, helpers: 7, parts: [1, 2, 90, 7] },
    model: "opus", color: "yellow", helpers: [{ type: "coder", desc: "d" }],
  });
  assert.deepStrictEqual(a.services, [{ name: "app", pane: "%9", running: false, code: "2" }]);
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
  const { createSource } = require("../../server/state-source");
  const mkSrc = (r) => createSource({ runFull: async () => r, run: async () => "", tmux: async () => "" });
  assert.strictEqual(await mkSrc({ ok: false, stdout: "", stderr: "lost server", timedOut: false }).listOffices(), null);
  assert.strictEqual(await mkSrc({ ok: false, stdout: "", stderr: "", timedOut: true }).listOffices(), null);
  assert.deepStrictEqual(await mkSrc({ ok: false, stdout: "", stderr: "no server running on /tmp/tmux-1000/default", timedOut: false }).listOffices(), []);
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
