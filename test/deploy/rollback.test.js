"use strict";
// --rollback [<zaxira>] [--apply]: dry-run hech narsani o'zgartirmaydi; --apply zaxirani qaytaradi va restart qiladi
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

test("--rollback: dry-run changes nothing, latest backup is chosen; --apply restores it (+ --with-guest)", async (t) => {
  const sb = await h.makeSandbox(t);
  const dir = path.dirname(sb.live);
  const older = path.join(dir, "claude-office.bak-19990101-000000");
  const bak = path.join(dir, "claude-office.bak-20000101-000000");
  for (const b of [older, bak]) {
    h.sh("cp", ["-a", sb.fx.base, b]);
    fs.writeFileSync(path.join(b, "public/deploy-test-bak.txt"), `${path.basename(b)}\n`);
  }
  h.stub(sb, "start");
  h.stub(sb, "guest", "start", "cp-alpha");
  const oldPid = h.readPid(h.livePidFile(sb));
  const oldGuest = h.readPid(h.guestPidFile(sb));
  h.resetCalls(sb);
  const before = h.snapshot(sb.root, [sb.qaRoot]);

  const d = await h.runDeploy(sb, ["--rollback"]);
  assert.equal(d.code, 0, d.all);
  assert.match(d.stdout, new RegExp(`Rejim: DRY-RUN, zaxira: ${bak} → ${sb.live}`));
  assert.match(d.stdout, new RegExp(`\\[dry-run\\] mv ${bak} ${sb.live}`));
  assert.match(d.stdout, /Rollback tugadi \(dry-run\)/);
  assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before);
  assert.deepEqual(h.calls(sb), []);

  for (const [args, re] of [
    [["--rollback", path.join(sb.root, "nope"), "--apply", "--yes"], /zaxira emas \(server\.js yo'q\)/],
    [["--rollback", sb.cache, "--apply", "--yes"], /zaxira emas \(server\.js yo'q\)/],
  ]) {
    const r = await h.runDeploy(sb, args);
    assert.equal(r.code, 1, r.all);
    assert.match(r.stderr, re);
  }
  assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before);
  assert.deepEqual(h.calls(sb), []);

  const r = await h.runDeploy(sb, ["--rollback", `${older}/`, "--apply", "--yes", "--with-guest"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, /Rollback tugadi; yiqilgan nusxa: \S+\.failed-/);
  assert.equal(fs.readFileSync(path.join(sb.live, "public/deploy-test-bak.txt"), "utf8"), "claude-office.bak-19990101-000000\n");
  assert.ok(!fs.existsSync(older));
  assert.ok(fs.existsSync(bak), "other backups untouched");
  const fl = h.failed(sb);
  assert.equal(fl.length, 1);
  assert.ok(fs.existsSync(path.join(dir, fl[0], h.OLD_MARKER)), "replaced live dir kept as .failed-*");
  assert.deepEqual(h.calls(sb), ["stop", "start", "guest start cp-alpha", "funnel on"]);
  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, oldPid);
  assert.equal(h.readPid(h.livePidFile(sb)), pid);
  assert.match(h.cmdline(pid), new RegExp(`${sb.live}/server\\.js`));
  assert.equal((await h.httpGet(sb.port, "/health")).body, "ok");
  assert.equal((await h.httpGet(sb.port, "/deploy-test-bak.txt")).status, 200);
  assert.notEqual(h.readPid(h.guestPidFile(sb)), oldGuest);
  assert.deepEqual(h.listenPids(sb.gport), [h.readPid(h.guestPidFile(sb))]);
});
