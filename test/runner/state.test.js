"use strict";
// cpanel-state va cpanel-sessions: test/fixtures/cpanel-state (soxta HOME + soxta tmux chiqishi) bo'yicha chiqish shakli
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { FIXTURES, makeSandbox, run } = require("./helpers");

function fixtureSandbox(t) {
  const sb = makeSandbox(t);
  fs.cpSync(path.join(FIXTURES, "home"), sb.home, { recursive: true });
  // Ro'yxatdagi sessiya "tirik" bo'lishi uchun pid — test jarayonining o'zi
  const reg = path.join(sb.home, ".claude/sessions");
  fs.mkdirSync(reg, { recursive: true });
  fs.writeFileSync(path.join(reg, `${process.pid}.json`),
    JSON.stringify({ pid: process.pid, name: "demo-team-lead", status: "busy", sessionId: "sid-1", cwd: "/work/demo" }));
  fs.writeFileSync(path.join(reg, "999999999.json"),
    JSON.stringify({ pid: 999999999, name: "demo-qa-engineer", status: "idle", sessionId: "sid-2", cwd: "/work/demo" }));
  sb.env.FAKE_TMUX_DIR = path.join(FIXTURES, "tmux");
  return sb;
}

test("cpanel-state --all --json: ofis, holatlar, tokenlar (takror id bir marta, yordamchilar qo'shiladi)", (t) => {
  const sb = fixtureSandbox(t);
  const r = run(sb, "cpanel-state", ["--all", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(typeof d.ts, "number");
  assert.equal(d.error, undefined);
  assert.deepEqual(Object.keys(d.offices), ["cp-demo"]);
  const [lead, qa] = d.offices["cp-demo"].agents;
  assert.equal(lead.role, "team-lead");
  assert.equal(lead.pane, "%1");
  assert.equal(lead.state, "busy");
  assert.match(lead.since, /^\d+h\d\dm$/);
  assert.equal(lead.what, "Bash: npm test");
  assert.deepEqual(lead.tokens, { today: 175, convo: 175, ctx: 101, helpers_today: 5, split: [14, 20, 130, 11] });
  // Claude ochilmagan (ro'yxatda tirik emas) + ekranda "trust this folder" — waiting
  assert.equal(qa.role, "qa-engineer");
  assert.equal(qa.state, "waiting");
  assert.equal(qa.what, "papkaga ishonch: Yes ni tanlang");
  assert.deepEqual(qa.tokens, { today: 0, convo: 0, ctx: 0, helpers_today: 0, split: [0, 0, 0, 0] });
  assert.ok(fs.existsSync(path.join(sb.home, ".cache/cpanel/all-tokens.json")), "kesh sandbox HOME ichida");
});

test("cpanel-state <sessiya>: \"|\" qatorlari; --all --json'siz — xato", (t) => {
  const sb = fixtureSandbox(t);
  fs.writeFileSync(path.join(sb.dir, "show"), "team-lead qa-engineer\n");
  fs.writeFileSync(path.join(sb.dir, "list-panes"), "team-lead\t%1\t1700000000\t\tBash: npm test\nqa-engineer\t%2\t\t\t\n");
  const r = run(sb, "cpanel-state", ["cp-demo"], { env: { FAKE_TMUX_DIR: sb.dir } });
  assert.equal(r.code, 0, r.stderr);
  const rows = r.stdout.trim().split("\n").map((l) => l.split("|"));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((c) => c.length === 13), r.stdout);
  assert.deepEqual([rows[0][0], rows[0][1], rows[0][2], rows[0][4]], ["team-lead", "%1", "busy", "Bash: npm test"]);
  assert.deepEqual(rows[0].slice(5), ["175", "175", "101", "5", "14", "20", "130", "11"]);
  assert.deepEqual(rows[1].slice(0, 3), ["qa-engineer", "%2", "off"]);
  const bad = run(sb, "cpanel-state", ["--all"]);
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /foydalanish: cpanel-state --all --json/);
});

test("cpanel-sessions: eng yangisi birinchi, ofis xodimi suhbati chiqmaydi, tirik sessiya [ochiq]", (t) => {
  const sb = fixtureSandbox(t);
  const proj = path.join(sb.home, ".claude/projects/-work-demo");
  const now = Date.now() / 1000;
  fs.utimesSync(path.join(proj, "sid-1.jsonl"), now - 60, now - 60);
  fs.utimesSync(path.join(proj, "sid-3.jsonl"), now, now);
  const r = run(sb, "cpanel-sessions", ["/work/demo", "5"]);
  assert.equal(r.code, 0, r.stderr);
  const rows = r.stdout.trim().split("\n").map((l) => l.split("\t"));
  assert.deepEqual(rows.map((c) => [c[0], c[2]]), [["sid-3", "Reja — Faza 0 rejasi"], ["sid-1", "[ochiq] Testlarni yoz"]]);
  assert.ok(rows.every((c) => /^\d\d\.\d\d \d\d:\d\d$/.test(c[1])));
});
