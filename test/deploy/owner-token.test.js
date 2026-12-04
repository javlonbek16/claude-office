"use strict";
// Egasi tokeni (standart yoqilgan): staging smoke — sandbox HOME tokeni, jonli tekshiruv — jonli HOME token fayli
// (X-Office-Token); token yo'q/eskirgan bo'lsa 403 sababi va avtomatik rollback; tokensiz eski relizga --rollback;
// OFFICE_OWNER_TOKEN=off. Serverlar stub orqali sandbox HOME bilan ishga tushadi va token faylini o'zi yaratadi.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

const tokenOf = (f) => fs.readFileSync(f, "utf8").trim();

// Tokensiz WS — egasi tokeni yoqilgan serverda 403
async function assertWsDenied(port) {
  await assert.rejects(h.wsHello(port), /403/);
}

test("owner token: --apply happy path — smoke and live WS hello with X-Office-Token; the server keeps its HOME token", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  const oldPid = h.readPid(h.livePidFile(sb));
  assert.equal(h.environ(oldPid).HOME, sb.home, "stub starts the server with the sandbox HOME");
  assert.ok(fs.existsSync(sb.tokenFile), "the live server created its token file in the sandbox HOME");
  assert.equal(fs.statSync(sb.tokenFile).mode & 0o777, 0o600);
  const token = tokenOf(sb.tokenFile);
  await assertWsDenied(sb.port);

  const r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 0, r.all);
  const ws = [...r.stdout.matchAll(/^ {2}WS \((X-Office-Token|tokensiz)\) → (\{.*\})$/gm)];
  assert.equal(ws.length, 2, "staging smoke + live check");
  for (const [, label, hello] of ws) {
    assert.equal(label, "X-Office-Token");
    assert.equal(JSON.parse(hello).guest, false);
  }
  assert.ok(!r.all.includes(token), "token is never printed");
  assert.match(r.stdout, /Jonli nusxa yangilandi: HEAD/);

  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, oldPid);
  assert.equal(h.environ(pid).HOME, sb.home);
  assert.equal(tokenOf(sb.tokenFile), token, "new server reuses the existing token file");
  assert.equal((await h.wsHello(sb.port, sb.tokenFile)).guest, false);
  await assertWsDenied(sb.port);
});

test("owner token: live token file missing after the restart — 403 explained, automatic rollback", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  fs.rmSync(sb.tokenFile);
  // Yangi server tokenini boshqa faylga yozadi — deploy.sh o'qiydigan jonli fayl yo'q
  const other = path.join(sb.root, "other-owner.token");
  const r = await h.runDeploy(sb, ["--apply", "--yes"], { env: { DEPLOY_STUB_TOKEN_FILE: other } });
  assert.equal(r.code, 1, r.all);
  assert.match(r.stdout, /Staging smoke: OK/);
  assert.match(r.stderr, new RegExp(`403: token fayli topilmadi \\(${sb.tokenFile}\\) — server egasi tokenini talab qilyapti`));
  assert.match(r.stderr, /WS hello olinmadi/);
  assert.match(r.stdout, /== Avtomatik rollback/);
  assert.match(r.stderr, /yangilash muvaffaqiyatsiz, eski nusxa qaytarildi/);
  assert.ok(fs.existsSync(path.join(sb.live, h.OLD_MARKER)), "old live dir is back");
  assert.equal(h.failed(sb).length, 1);
  assert.ok(!fs.existsSync(sb.tokenFile), "deploy.sh never creates the live token file");
  assert.equal((await h.wsHello(sb.port, other)).guest, false, "restored server serves");
});

test("owner token: stale live token file — 'token mos kelmadi', automatic rollback", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  const stale = tokenOf(sb.tokenFile);
  const rotated = path.join(sb.root, "rotated-owner.token");
  const r = await h.runDeploy(sb, ["--apply", "--yes"], { env: { DEPLOY_STUB_TOKEN_FILE: rotated } });
  assert.equal(r.code, 1, r.all);
  assert.notEqual(tokenOf(rotated), stale);
  assert.match(r.stderr, new RegExp(`403: token mos kelmadi \\(${sb.tokenFile} eskirganmi\\?\\)`));
  assert.match(r.stdout, /== Avtomatik rollback/);
  assert.match(r.stderr, /yangilash muvaffaqiyatsiz, eski nusxa qaytarildi/);
  assert.ok(!r.all.includes(stale) && !r.all.includes(tokenOf(rotated)), "tokens are never printed");
  assert.equal(tokenOf(sb.tokenFile), stale, "live token file is read-only for deploy.sh");
  assert.ok(fs.existsSync(path.join(sb.live, h.OLD_MARKER)));
  assert.equal((await h.wsHello(sb.port, rotated)).guest, false);
});

test("owner token: --rollback to a release without the owner token passes (old server ignores the header)", async (t) => {
  const sb = await h.makeSandbox(t);
  const old = await h.oldRelease();
  const bak = path.join(path.dirname(sb.live), "claude-office.bak-20000101-000000");
  h.sh("cp", ["-a", old.dir, bak]);
  h.stub(sb, "start");
  assert.ok(fs.existsSync(sb.tokenFile));

  const r = await h.runDeploy(sb, ["--rollback", bak, "--apply", "--yes"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, /^ {2}WS \(X-Office-Token\) → \{"t":"hello"/m, "header sent, old server accepts the connection");
  assert.match(r.stdout, /Rollback tugadi; yiqilgan nusxa: /);
  assert.ok(!fs.existsSync(path.join(sb.live, "server/owner.js")), `live is ${old.tag}`);
  assert.equal((await h.httpGet(sb.port, "/health")).body, "ok");
  assert.equal((await h.wsHello(sb.port)).t, "hello", "no token needed on the old release");
});

test("owner token: OFFICE_OWNER_TOKEN=off in the server env — live check passes without a token", async (t) => {
  const sb = await h.makeSandbox(t);
  sb.env.OFFICE_OWNER_TOKEN = "off";
  h.stub(sb, "start");
  assert.ok(!fs.existsSync(sb.tokenFile), "off: no token file");

  const r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 0, r.all);
  const ws = [...r.stdout.matchAll(/^ {2}WS \((X-Office-Token|tokensiz)\) → /gm)].map((m) => m[1]);
  assert.deepEqual(ws, ["X-Office-Token", "tokensiz"], "smoke stays default-on (OFFICE_OWNER_TOKEN dropped), live without token");
  const pid = h.listenPids(sb.port)[0];
  assert.equal(h.environ(pid).OFFICE_OWNER_TOKEN, "off");
  assert.ok(!fs.existsSync(sb.tokenFile));
  assert.match(fs.readFileSync(path.join(sb.cache, "claude-office.log"), "utf8"), /egasi tokeni o'chirilgan \(OFFICE_OWNER_TOKEN=off\)/);
  assert.equal((await h.wsHello(sb.port)).guest, false);
});

test("owner token: LIVE_TOKEN_FILE defaults to the HOME token, DEPLOY_LIVE_TOKEN_FILE overrides; guard rejects a file outside the sandbox", async (t) => {
  const sb = await h.makeSandbox(t);
  assert.equal(h.assertSandboxed(sb).LIVE_TOKEN_FILE, sb.tokenFile);
  const inside = path.join(sb.root, "x.token");
  assert.equal(h.assertSandboxed(sb, undefined, { ...sb.env, DEPLOY_LIVE_TOKEN_FILE: inside }).LIVE_TOKEN_FILE, inside);
  assert.equal(h.assertSandboxed(sb, undefined, { ...sb.env, OFFICE_OWNER_TOKEN_FILE: inside }).LIVE_TOKEN_FILE, inside);
  for (const env of [{ DEPLOY_LIVE_TOKEN_FILE: "/nonexistent-deploy-test/x.token" }, { XDG_CONFIG_HOME: "/nonexistent-deploy-test" }]) {
    assert.throws(() => h.assertSandboxed(sb, undefined, { ...sb.env, ...env }), /SAFETY: LIVE_TOKEN_FILE=\/nonexistent-deploy-test/);
    assert.throws(() => h.runDeploy(sb, ["--apply", "--yes"], { env }), /SAFETY: LIVE_TOKEN_FILE/, "runDeploy refuses before spawning deploy.sh");
  }
  assert.deepEqual(h.calls(sb), []);
});
