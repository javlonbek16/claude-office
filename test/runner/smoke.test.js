"use strict";
// Soxta muhitda smoke: sandbox HOME/XDG_*, fakebin (tmux/claude/systemctl/curl/... faqat logga yozadi).
// Faqat sandboxda yon ta'sirsizligi kod o'qib tasdiqlangan chaqiruvlar ishga tushiriladi.
// O'tkazib yuborilganlar (ofis/servis ishga tushiradi, pane/jarayon o'ldiradi yoki systemd unit yozadi):
//   cpanel (tmux ofis va claude ochadi), cpanel-view (tmux pane'larni qayta joylaydi),
//   cpanel-nap --install/--uninstall (systemd user timer), cpanel-office open/start/restart/stop,
//   guest start|stop|status|password, owner-token new, close <mavjud ofis> (server, kill, tailscale funnel, tmux kill-session),
//   cpanel-hire/cpanel-fire haqiqiy yollash/bo'shatish (new-window, claude, kill-pane), cpanel-compact yuborish (send-keys),
//   cpanel-srv start/stop/restart, cpanel-menu asosiy menyu (display-menu), cpanel-wake tirik pane bilan (send-keys),
//   cpanel-hook PreToolUse SendMessage (cpanel-wake chaqiradi).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { CPANEL, makeSandbox, run } = require("./helpers");

// Hech bir smoke chaqiruv xodim/ofis ishga tushirmasligi, yopmasligi va systemd'ga tegmasligi kerak
const FORBIDDEN = /^(claude|claude-faoliyat|systemctl|setsid|tailscale|xdg-open|notify-send) |^tmux (send-keys|kill-|new-session|new-window|attach|switch-client|join-pane|break-pane)/;
function noSideEffects(sb) {
  assert.deepEqual(sb.calls().filter((c) => FORBIDDEN.test(c)), []);
}
function ok(r, code = 0) {
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(r.code, code, `kod ${r.code}\n${r.stdout}\n${r.stderr}`);
}

test("cpanel-lib: sof funksiyalar (model qoidasi, asosiy jamoa)", (t) => {
  const sb = makeSandbox(t);
  const r = spawnSync("bash", ["-c", `set -eu; . "$1"; cpanel_model_upgrade sonnet; cpanel_model_upgrade haiku; cpanel_model_upgrade opus;
    cpanel_base_entry qa-engineer; cpanel_base_entry yoq || echo yoq; echo "\${#CPANEL_STAFF[@]}"`, "_", path.join(CPANEL, "cpanel-lib")],
    { env: sb.env, encoding: "utf8", timeout: 10000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), ["opus", "sonnet", "opus", "qa-engineer|sonnet|colour177", "yoq", "10"]);
  noSideEffects(sb);
});

test("cpanel-hire: --help, --list (sandbox ~/.claude/agents)", (t) => {
  const sb = makeSandbox(t);
  let r = run(sb, "cpanel-hire", ["--help"]);
  ok(r);
  assert.match(r.stdout, /cpanel-hire <agent>/);
  const agents = path.join(sb.home, ".claude/agents");
  fs.mkdirSync(agents, { recursive: true });
  for (const [n, d] of [["devops-engineer", "CI va deploy"], ["coder", "yordamchi"], ["javlon-lead", "bosh"]]) {
    fs.writeFileSync(path.join(agents, `${n}.md`), `---\nname: ${n}\ndescription: ${d}\n---\n`);
  }
  r = run(sb, "cpanel-hire", ["--list"]);
  ok(r);
  assert.deepEqual(r.stdout.trim().split("\n").map((l) => l.split(/\s+/)[0]), ["devops-engineer"]);
  r = run(sb, "cpanel-hire", ["devops-engineer"]); // ofis yo'q — tmux'gacha yetmay to'xtaydi
  ok(r, 1);
  assert.match(r.stderr, /cpanel paneli ichida/);
  noSideEffects(sb);
});

test("cpanel-fire: --help, team-lead rad etiladi, ofissiz to'xtaydi", (t) => {
  const sb = makeSandbox(t);
  ok(run(sb, "cpanel-fire", ["--help"]));
  let r = run(sb, "cpanel-fire", ["team-lead"]);
  ok(r, 1);
  assert.match(r.stderr, /team-lead ofisdan chiqmaydi/);
  r = run(sb, "cpanel-fire", ["qa-engineer"]);
  ok(r, 1);
  assert.match(r.stderr, /cpanel paneli ichida/);
  assert.deepEqual(sb.calls(), []);
});

test("cpanel-compact: --help, noto'g'ri --min-pct, ofissiz", (t) => {
  const sb = makeSandbox(t);
  let r = run(sb, "cpanel-compact", ["--help"]);
  ok(r);
  assert.match(r.stdout, /--dry-run/);
  ok(run(sb, "cpanel-compact", ["--all", "--min-pct", "x"]), 1);
  r = run(sb, "cpanel-compact", ["--all", "--dry-run"]);
  ok(r, 1);
  assert.match(r.stderr, /--office cp-<repo>/);
  assert.deepEqual(sb.calls(), []);
});

test("cpanel-team: argumentsiz 1; cp-demo — sarlavha (bo'sh jamoa)", (t) => {
  const sb = makeSandbox(t);
  ok(run(sb, "cpanel-team"), 1);
  const r = run(sb, "cpanel-team", ["cp-demo"]);
  ok(r);
  assert.match(r.stdout.split("\n")[0], /SendMessage nomi\s+model\s+holat/);
  noSideEffects(sb);
});

test("cpanel-wake: argumentsiz — yordam (1); ofis yo'q — 2", (t) => {
  const sb = makeSandbox(t);
  let r = run(sb, "cpanel-wake");
  ok(r, 1);
  assert.match(r.stdout, /cpanel-wake <sessiya-nomi>/);
  r = run(sb, "cpanel-wake", ["demo-qa-engineer"]);
  ok(r, 2);
  assert.deepEqual(sb.calls(), ["tmux list-sessions -F #{session_name}"]);
});

test("cpanel-zzz: TMUX_PANE'siz darhol to'xtaydi", (t) => {
  const sb = makeSandbox(t);
  const r = run(sb, "cpanel-zzz");
  assert.notEqual(r.code, 0);
  assert.deepEqual(sb.calls(), []);
});

test("cpanel-nap: ochiq ofis yo'q — hech kim uxlatilmaydi", (t) => {
  const sb = makeSandbox(t);
  const r = run(sb, "cpanel-nap", ["10"]);
  ok(r);
  assert.equal(r.stdout, "");
  assert.deepEqual(sb.calls(), ["tmux list-sessions -F #{session_name}"]);
});

test("cpanel-kind: ofissiz 1; CPANEL_SESSION bilan o'qish/yozish (sandbox ~/.config)", (t) => {
  const sb = makeSandbox(t);
  ok(run(sb, "cpanel-kind"), 1);
  const env = { CPANEL_SESSION: "cp-demo" };
  let r = run(sb, "cpanel-kind", [], { env });
  ok(r);
  assert.equal(r.stdout.trim(), "nomalum");
  ok(run(sb, "cpanel-kind", ["boshqa"], { env }), 1);
  r = run(sb, "cpanel-kind", ["shaxsiy"], { env });
  ok(r);
  assert.equal(r.stdout.trim(), "demo: shaxsiy");
  assert.equal(fs.readFileSync(path.join(sb.home, ".config/cpanel/kinds/demo"), "utf8"), "shaxsiy\n");
  r = run(sb, "cpanel-kind", [], { env });
  assert.equal(r.stdout.trim(), "shaxsiy");
  noSideEffects(sb);
});

test("cpanel-style: faqat tmux set -w (soxta tmux)", (t) => {
  const sb = makeSandbox(t);
  ok(run(sb, "cpanel-style", ["cp-demo:1"]));
  const calls = sb.calls();
  assert.equal(calls.length, 7);
  assert.ok(calls.every((c) => c.startsWith("tmux set -w -t cp-demo:1 ")), calls.join("\n"));
});

test("cpanel-offices: ochiq ofis yo'q", (t) => {
  const sb = makeSandbox(t);
  const r = run(sb, "cpanel-offices");
  ok(r);
  assert.match(r.stdout, /Ochiq ofis yo'q/);
  noSideEffects(sb);
});

test("cpanel-srv: panel topilmasa 1", (t) => {
  const sb = makeSandbox(t);
  const r = run(sb, "cpanel-srv", ["list"]);
  ok(r, 1);
  assert.match(r.stdout, /Panel topilmadi: cp-work/);
  assert.deepEqual(sb.calls(), ["tmux has-session -t =cp-work"]);
});

test("cpanel-menu --help", (t) => {
  const sb = makeSandbox(t);
  const r = run(sb, "cpanel-menu", ["--help"]);
  ok(r);
  assert.match(r.stdout, /Claude panel — tugmalar/);
  assert.deepEqual(sb.calls(), []);
});

test("cpanel-hook: TMUX_PANE'siz jim; Stop — bildirishnoma sandbox ~/.cache ga, tizim bildirishnomasisiz", (t) => {
  const sb = makeSandbox(t);
  let r = run(sb, "cpanel-hook", [], { input: '{"hook_event_name":"Stop"}' });
  ok(r);
  assert.equal(r.stdout, "");
  assert.deepEqual(sb.calls(), []);
  r = run(sb, "cpanel-hook", [], { input: '{"hook_event_name":"Stop"}', env: { TMUX_PANE: "%7" } });
  ok(r);
  assert.equal(r.stdout, "");
  const lines = fs.readFileSync(path.join(sb.home, ".cache/cpanel/notifications.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  const n = JSON.parse(lines[0]);
  assert.equal(n.msg, "✓ agent tugatdi");
  assert.equal(n.pane, "%7");
  assert.equal(n.warn, false);
  assert.ok(sb.calls().some((c) => c.startsWith("tmux set -p -t %7 @done_at ")));
  noSideEffects(sb);
});

test("cpanel-office: status, owner-token, guest/close argument tekshiruvlari (server ishga tushmaydi)", (t) => {
  const sb = makeSandbox(t);
  let r = run(sb, "cpanel-office", ["status"]);
  ok(r);
  assert.equal(r.stdout.trim(), "Ishlamayapti");
  assert.deepEqual(sb.calls(), ["curl -fs http://127.0.0.1:7810/health"]);
  r = run(sb, "cpanel-office", ["owner-token"]);
  ok(r);
  assert.match(r.stdout, /Egasi tokeni yo'q: .*\/home\/\.config\/cpanel\/office-owner\.token/);
  r = run(sb, "cpanel-office", ["guest", "nimadir"]);
  ok(r, 1);
  assert.match(r.stdout, /cpanel-office guest \[start/);
  r = run(sb, "cpanel-office", ["close", "yomon nom"]);
  ok(r, 1);
  assert.deepEqual(JSON.parse(r.stdout), { ok: false, err: "usage" });
  r = run(sb, "cpanel-office", ["close", "cp-javlonbek"]);
  ok(r, 3);
  assert.deepEqual(JSON.parse(r.stdout), { ok: false, err: "personal" });
  r = run(sb, "cpanel-office", ["close", "cp-demo"]);
  ok(r, 2);
  assert.deepEqual(JSON.parse(r.stdout), { ok: false, err: "unknown" });
  const audit = fs.readFileSync(path.join(sb.home, ".cache/cpanel/office-audit.jsonl"), "utf8").trim().split("\n");
  assert.equal(audit.length, 3);
  noSideEffects(sb);
});
