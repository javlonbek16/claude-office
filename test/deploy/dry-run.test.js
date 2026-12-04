"use strict";
// DRY-RUN: hech narsa o'zgarmaydi — sandbox fayl tizimi surati, jonli/mehmon pid'lari, stub chaqiruvlari, fixture repo
const { test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./harness");

test("dry-run (plain and --with-smoke --with-guest) changes nothing", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.stub(sb, "guest", "start", "cp-alpha", "--show-branch");
  h.resetCalls(sb);
  const livePid = h.readPid(h.livePidFile(sb));
  const guestPid = h.readPid(h.guestPidFile(sb));
  assert.deepEqual(h.listenPids(sb.port), [livePid]);
  const before = h.snapshot(sb.root, [sb.qaRoot]);
  const gitBefore = [h.git(sb.repo, "rev-parse", "HEAD"), h.git(sb.repo, "status", "--porcelain")];

  const check = (r, what) => {
    assert.equal(r.code, 0, `${what}: exit\n${r.all}`);
    assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before, `${what}: sandbox fs changed`);
    assert.deepEqual(h.calls(sb), [], `${what}: cpanel-office was called`);
    assert.deepEqual(h.listenPids(sb.port), [livePid], `${what}: live pid`);
    assert.deepEqual(h.listenPids(sb.gport), [guestPid], `${what}: guest pid`);
    assert.deepEqual([h.git(sb.repo, "rev-parse", "HEAD"), h.git(sb.repo, "status", "--porcelain")], gitBefore, `${what}: repo`);
    assert.deepEqual(h.leftoverTmp(sb), [], `${what}: /tmp staging/export dirs left`);
    assert.doesNotMatch(r.all, /preflight xatolari bor/);
  };

  const r1 = await h.runDeploy(sb, []);
  check(r1, "plain");
  assert.match(r1.stdout, /Rejim: DRY-RUN/);
  assert.match(r1.stdout, /\[dry-run\] .*build\.sh .*--with-smoke bilan bajariladi/);
  assert.match(r1.stdout, new RegExp(`\\[dry-run\\] mv ${sb.live}\\S* ${sb.live}\\.bak-`));
  assert.match(r1.stdout, /\[dry-run\] \S*cpanel-office stop\n[\s\S]*\[dry-run\] mv [\s\S]*\[dry-run\] \S*cpanel-office start\n/);
  assert.match(r1.stdout, /Mehmon serveri \(\d+\): ishlayapti, pid \d+/);
  assert.match(r1.stdout, /ESLATMA: mehmon serveri .* eski kod bilan qoldi/);

  const r2 = await h.runDeploy(sb, ["--dry-run", "--with-smoke", "--with-guest"]);
  check(r2, "--with-smoke --with-guest");
  assert.match(r2.stdout, /Dev\/test fayllar build'da yo'q/);
  assert.match(r2.stdout, /WS \(X-Office-Token\) → \{"t":"hello"/);
  assert.match(r2.stdout, /Staging smoke: OK/);
  assert.match(r2.stdout, /ulashish fayli .*ofislar: cp-alpha; showBranch: true/);
  assert.match(r2.stdout, /\[dry-run\] env -u OFFICE_GUEST_LAN \S*cpanel-office guest start cp-alpha --show-branch/);
  assert.match(r2.stdout, /Jonli papkada bor, build'da yo'q \(1 ta.*\n\s+\.\/public\/deploy-test-old\.txt/);
  assert.doesNotMatch(r2.stdout, /ESLATMA: mehmon/);
});
