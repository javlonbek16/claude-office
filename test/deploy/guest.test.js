"use strict";
// --with-guest: ishlayotgan mehmon ulashish fayli bo'yicha qayta ishga tushiriladi; fayl yo'q/buzuq — o'tkazib yuboriladi
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const h = require("./harness");

test("--with-guest, guest running: restarted with the same offices from the share JSON, pid changes", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.stub(sb, "guest", "start", "cp-alpha", "cp-beta", "--show-branch");
  const oldGuest = h.readPid(h.guestPidFile(sb));
  h.resetCalls(sb);

  const r = await h.runDeploy(sb, ["--apply", "--yes", "--with-guest"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, /ofislar: cp-alpha cp-beta; showBranch: true/);
  assert.deepEqual(h.calls(sb), ["stop", "start", "status", "guest start cp-alpha cp-beta --show-branch", "funnel on"]);
  assert.doesNotMatch(r.all, /deploy-test-secret-pw/, "guest password must not reach the deploy output");

  const g = h.readPid(h.guestPidFile(sb));
  assert.notEqual(g, oldGuest);
  assert.deepEqual(h.listenPids(sb.gport), [g]);
  assert.deepEqual(h.listenAddrs(sb.gport), [`127.0.0.1:${sb.gport}`]);
  assert.match(h.cmdline(g), new RegExp(`${sb.live}/server\\.js`));
  const env = h.environ(g);
  assert.equal(env.OFFICE_GUEST, "1");
  assert.equal(env.OFFICE_GUEST_OFFICES, "cp-alpha,cp-beta");
  assert.equal(env.OFFICE_GUEST_SHOW_BRANCH, "1");
  const share = JSON.parse(fs.readFileSync(h.shareFile(sb), "utf8"));
  assert.deepEqual([share.enabled, share.port, share.offices, share.showBranch], [true, sb.gport, ["cp-alpha", "cp-beta"], true]);
  assert.equal((await h.httpGet(sb.gport, "/")).status, 200);
  assert.match(r.stdout, new RegExp(`yangi mehmon pid: ${g} \\(eski: ${oldGuest}\\)`));
  assert.doesNotMatch(r.stdout, /ESLATMA: mehmon/);
});

test("--with-guest, share file missing: owner deploy succeeds, guest untouched, manual command, exit 1", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.stub(sb, "guest", "start", "cp-alpha");
  fs.rmSync(h.shareFile(sb));
  const oldPid = h.readPid(h.livePidFile(sb));
  const oldGuest = h.readPid(h.guestPidFile(sb));
  h.resetCalls(sb);

  const r = await h.runDeploy(sb, ["--apply", "--yes", "--with-guest"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stdout, /ulashish fayli: yaroqsiz — fayl yo'q/);
  assert.match(r.stdout, /Jonli nusxa yangilandi/);
  assert.match(r.stdout, /Qo'lda: \S*cpanel-office guest start <cp-ofis>… \[--show-branch\]/);
  assert.match(r.stderr, /jonli nusxa yangilandi, lekin mehmon serveri qayta ishga tushmadi — qo'lda: \S*cpanel-office guest start <cp-ofis>/);
  assert.deepEqual(h.calls(sb), ["stop", "start", "status"]);
  assert.equal(h.backups(sb).length, 1);
  assert.ok(!fs.existsSync(`${sb.live}/${h.OLD_MARKER}`));
  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, oldPid);
  assert.equal((await h.httpGet(sb.port, "/health")).body, "ok");
  assert.deepEqual(h.listenPids(sb.gport), [oldGuest], "guest not restarted");
});

test("--with-guest dry-run: broken share file / guest pid file → skipped with reason and manual command", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.stub(sb, "guest", "start", "cp-alpha");
  const good = fs.readFileSync(h.shareFile(sb), "utf8");
  const j = JSON.parse(good);
  const cases = [
    ["{not json", /o'qilmadi: /],
    [JSON.stringify({ ...j, enabled: false }), /enabled true emas/],
    [JSON.stringify({ ...j, port: 1 }), new RegExp(`port 1, kutilgan ${sb.gport}`)],
    [JSON.stringify({ ...j, offices: ["cp-shaxsiy"] }), /noto'g'ri ofis: cp-shaxsiy/], // OFFICE_PROTECTED
    [JSON.stringify({ ...j, offices: ["../x"] }), /noto'g'ri ofis: \.\.\/x/],
    [JSON.stringify({ ...j, showBranch: "yes" }), /showBranch boolean emas/],
  ];
  h.resetCalls(sb);
  for (const [body, re] of cases) {
    fs.writeFileSync(h.shareFile(sb), body);
    const r = await h.runDeploy(sb, ["--with-guest"], { env: { OFFICE_PROTECTED: " cp-boshqa, cp-shaxsiy" } });
    assert.equal(r.code, 0, r.all);
    assert.match(r.stdout, re, body);
    assert.match(r.stderr, /--with-guest: mehmon qayta ishga tushirilmaydi — ulashish fayli/);
    assert.match(r.stdout, /Qo'lda: \S*cpanel-office guest start <cp-ofis>… \[--show-branch\]/);
    assert.match(r.stderr, /mehmon serveri --apply rejimida qayta ishga tushirilmasdi/);
  }
  // Ulashish fayli yaxshi, lekin pid fayli yo'q: guest start eski jarayonni to'xtata olmaydi
  fs.writeFileSync(h.shareFile(sb), good);
  const gpid = h.readPid(h.guestPidFile(sb));
  fs.rmSync(h.guestPidFile(sb));
  const r = await h.runDeploy(sb, ["--with-guest"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, new RegExp(`pid ${gpid}; \\d+ dagi mehmon jarayoni \\(${gpid}\\) pid fayldagi \\(mavjud emas\\) emas`));
  assert.match(r.stdout, /Qo'lda: \S*cpanel-office guest start cp-alpha$/m);
  assert.deepEqual(h.calls(sb), []);
});
