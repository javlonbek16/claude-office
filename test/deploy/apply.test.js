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
  const hello = await h.wsHello(sb.port);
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

  assert.deepEqual(h.calls(sb), ["restart", "status"]);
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

  assert.deepEqual(h.calls(sb), ["restart", "stop", "start", "guest start cp-alpha cp-beta", "funnel on"]);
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
