"use strict";
// --apply: muvaffaqiyatli yangilash va buzuq build'dan keyin avtomatik rollback
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

async function assertLiveServes(sb, pid) {
  assert.deepEqual(h.listenPids(sb.port), [pid], "listening pid");
  assert.equal(h.readPid(h.livePidFile(sb)), pid, "pid file");
  assert.match(h.cmdline(pid), new RegExp(`node ${sb.live}/server\\.js`));
  assert.equal((await h.httpGet(sb.port, "/health")).body, "ok");
  assert.equal((await h.httpGet(sb.port, "/")).status, 200);
  const hello = await h.wsHello(sb.port, sb.tokenFile);
  assert.equal(hello.guest, false);
}

test("--apply happy path: backup, swap, restart via stub, new pid, health/WS; --with-guest skips a stopped guest", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  const oldPid = h.readPid(h.livePidFile(sb));
  await assertLiveServes(sb, oldPid);
  h.resetCalls(sb);

  const r = await h.runDeploy(sb, ["--apply", "--yes", "--with-guest"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, /Rejim: APPLY/);
  assert.match(r.stdout, /Staging smoke: OK/);
  assert.match(r.stdout, /Mehmon serveri \(\d+\): ishlamayapti/);
  assert.match(r.stdout, /mehmon serveri ishlamayapti — o'tkazib yuborildi/);
  assert.match(r.stdout, /Jonli nusxa yangilandi: HEAD/);
  assert.match(r.stdout, /Host: evil\.test → 403[\s\S]*X-Forwarded-For → 403[\s\S]*Tailscale-Funnel-Request → 403/);

  const baks = h.backups(sb);
  assert.equal(baks.length, 1);
  const bak = path.join(path.dirname(sb.live), baks[0]);
  assert.match(r.stdout, new RegExp(`Zaxira: ${bak}`));
  assert.ok(fs.existsSync(path.join(bak, h.OLD_MARKER)), "backup is the old live dir");
  assert.ok(!fs.existsSync(path.join(sb.live, h.OLD_MARKER)), "old-only file not carried over");
  assert.equal(fs.readFileSync(path.join(sb.live, "server/index.js"), "utf8"), fs.readFileSync(path.join(sb.repo, "server/index.js"), "utf8"));
  assert.deepEqual(fs.readdirSync(path.dirname(sb.live)).filter((n) => n.includes(".new-")), []);
  assert.deepEqual(h.failed(sb), []);

  assert.deepEqual(h.calls(sb), ["stop", "start", "status"]);
  const newPid = h.listenPids(sb.port)[0];
  assert.notEqual(newPid, oldPid);
  await assertLiveServes(sb, newPid);
  assert.ok(!fs.existsSync(path.join(sb.qaRoot, "home")), "QA sandbox started by deploy.sh is down again");
  assert.deepEqual(h.leftoverTmp(sb), []);
  assert.match(r.stdout, new RegExp(`tools/deploy\\.sh --rollback ${bak} --apply`));
});

test("--apply broken build: automatic rollback restores the backup, old server runs, --with-guest restarts the guest", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.stub(sb, "guest", "start", "cp-alpha", "cp-beta");
  const oldPid = h.readPid(h.livePidFile(sb));
  const oldGuest = h.readPid(h.guestPidFile(sb));
  h.resetCalls(sb);

  const r = await h.runDeploy(sb, ["--ref", "dt-broken", "--apply", "--yes", "--with-guest"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stdout, /Staging smoke: OK/, "broken build passes the staging smoke");
  assert.match(r.stdout, /== Avtomatik rollback/);
  assert.match(r.stderr, /yangilash muvaffaqiyatsiz, eski nusxa qaytarildi; yiqilgan nusxa: \S+\.failed-/);

  assert.ok(fs.existsSync(path.join(sb.live, h.OLD_MARKER)), "old live dir is back");
  assert.doesNotMatch(fs.readFileSync(path.join(sb.live, "server.js"), "utf8"), /broken build/);
  assert.deepEqual(h.backups(sb), [], "backup was moved back");
  const fl = h.failed(sb);
  assert.equal(fl.length, 1);
  assert.match(fs.readFileSync(path.join(path.dirname(sb.live), fl[0], "server.js"), "utf8"), /deploy-test: broken build/);
  assert.match(fs.readFileSync(path.join(sb.cache, "claude-office.log"), "utf8"), /deploy-test: broken build/);

  assert.deepEqual(h.calls(sb), ["stop", "start", "stop", "start", "guest start cp-alpha cp-beta", "funnel on"]);
  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, oldPid);
  await assertLiveServes(sb, pid);

  const g = h.readPid(h.guestPidFile(sb));
  assert.notEqual(g, oldGuest);
  assert.deepEqual(h.listenPids(sb.gport), [g]);
  assert.equal(h.environ(g).OFFICE_GUEST_OFFICES, "cp-alpha,cp-beta");
  assert.match(r.stdout, new RegExp(`yangi mehmon pid: ${g} \\(eski: ${oldGuest}\\)`));
  assert.deepEqual(h.leftoverTmp(sb), []);
});

test("--apply with the live server stopped: warns, restart just starts the new build", async (t) => {
  const sb = await h.makeSandbox(t);
  const r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stderr, new RegExp(`jonli server ${sb.port} da ishlamayapti — restart uni shunchaki ishga tushiradi`));
  assert.deepEqual(h.calls(sb), ["stop", "start", "status"]);
  assert.equal(h.backups(sb).length, 1);
  await assertLiveServes(sb, h.listenPids(sb.port)[0]);
});

test("--apply when the old server ignores SIGTERM: aborts before the swap, prints manual recovery that works", async (t) => {
  const sb = await h.makeSandbox(t);
  const sj = path.join(sb.live, "server.js");
  // server/index.js SIGTERM'da chiqadi (require paytida o'rnatiladi) — undan keyin olib tashlanadi
  fs.appendFileSync(sj, 'process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => {});\n');
  h.stub(sb, "start");
  const oldPid = h.readPid(h.livePidFile(sb));
  h.resetCalls(sb);

  const r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, new RegExp(`eski server SIGTERM'ga javob bermadi: pid ${oldPid} — qo'lda to'xtating`));
  assert.match(r.stdout, new RegExp(`jonli pid fayli yo'q \\(${h.livePidFile(sb)}\\)`));
  assert.doesNotMatch(r.stdout, /== 4\. Start/);
  assert.deepEqual(h.calls(sb), ["stop"]);
  assert.deepEqual(h.backups(sb), [], "no swap");
  assert.deepEqual(h.failed(sb), []);
  assert.deepEqual(fs.readdirSync(path.dirname(sb.live)).filter((n) => n.includes(".new-")), [], "staged copy removed");
  assert.ok(fs.existsSync(path.join(sb.live, h.OLD_MARKER)), "live dir unchanged");
  assert.deepEqual(h.listenPids(sb.port), [oldPid], "the stubborn old process is still serving");

  // Ko'rsatilgan qo'lda tiklash buyrug'i ishlaydi
  const manual = /^ {2}Qo'lda: (.+)$/m.exec(r.stdout)[1];
  assert.match(manual, new RegExp(`^kill -9 ${oldPid}; \\S*cpanel-office start`));
  h.sh("bash", ["-c", manual], { env: sb.env });
  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, oldPid);
  await assertLiveServes(sb, pid);
});

test("automatic rollback when the new server ignores SIGTERM: no swap back, explicit guidance that works", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.resetCalls(sb);
  const r = await h.runDeploy(sb, ["--ref", "dt-logs", "--apply", "--yes"], { env: { DEPLOY_TEST_LOG_MODE: "text", DEPLOY_TEST_IGNORE_TERM: "1" } });
  assert.equal(r.code, 1, r.all);
  const newPid = h.listenPids(sb.port)[0];
  assert.match(r.stdout, /== Avtomatik rollback/);
  assert.match(r.stderr, new RegExp(`server SIGTERM'ga javob bermadi: pid ${newPid} — qo'lda to'xtating`));
  assert.match(r.stdout, new RegExp(`jonli pid fayli yo'q \\(${h.livePidFile(sb)}\\)`));
  assert.match(r.stderr, /ROLLBACK HAM O'TMADI/);
  assert.deepEqual(h.calls(sb), ["stop", "start", "status", "stop"]);
  assert.equal(h.backups(sb).length, 1, "backup not moved while the new server still runs");
  assert.ok(!fs.existsSync(path.join(sb.live, h.OLD_MARKER)));

  const manual = /^ {2}Qo'lda: (.+)$/m.exec(r.stdout)[1];
  assert.match(manual, new RegExp(`^kill -9 ${newPid}; mv `));
  h.sh("bash", ["-c", manual], { env: sb.env });
  assert.ok(fs.existsSync(path.join(sb.live, h.OLD_MARKER)), "old live dir back");
  assert.deepEqual(h.backups(sb), []);
  assert.equal(h.failed(sb).length, 1);
  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, newPid);
  await assertLiveServes(sb, pid);
});
