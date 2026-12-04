"use strict";
// --ref <tag> haqiqiy repodan (git archive eksporti), jonli papka — sandbox'dagi stub nusxa.
// Sukut teg: package.json/package-lock.json'i ishchi daraxt bilan bir xil eng oxirgi reliz-* (test eskirmaydi);
// bog'liqliklari farq qiladigan eng oxirgi reliz-* esa depcheck'da rad etilishi kerak.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

const DEPS = ["package.json", "package-lock.json", "server/package.json", "public/package.json", "runner/package.json"];
// deploy.sh export_ref ham ref'ni ishchi daraxtdagi (SRC) fayllar bilan solishtiradi
const sameDeps = (tag) => h.sh("git", ["-C", h.REPO, "diff", "--name-only", tag, "--", ...DEPS]).trim() === "";
const relTags = h.git(h.REPO, "tag", "-l", "reliz-*", "--sort=-creatordate").split("\n").filter(Boolean);

const TAG = process.env.DEPLOY_TEST_TAG || relTags.find(sameDeps);
const STALE = relTags.find((tg) => !sameDeps(tg));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test(`--ref ${TAG} (real repo, export path) deploys onto the stub live dir`, { skip: !TAG && "package.json'i mos reliz-* tegi yo'q" }, async (t) => {
  const sb = await h.makeSandbox(t, { repo: h.REPO });
  h.stub(sb, "start");
  const oldPid = h.readPid(h.livePidFile(sb));
  h.resetCalls(sb);
  const repoBefore = [h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")];
  const commit = h.git(h.REPO, "rev-parse", "--short", `${TAG}^{commit}`);

  const r = await h.runDeploy(sb, ["--ref", TAG, "--apply", "--yes"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, new RegExp(`Ref: ${reEsc(TAG)} → ${commit}`));
  assert.match(r.stdout, /Eksport: \/tmp\/co-ref-\S+\/src/);
  assert.match(r.stdout, /package\.json\/package-lock\.json bir xil; node_modules → /);
  assert.match(r.stdout, /Testlar: .*\n\s+# pass \d+ # fail 0/);
  assert.match(r.stdout, new RegExp(`Jonli nusxa yangilandi: ${reEsc(TAG)} — ${commit}`));
  assert.doesNotMatch(r.all, /--ref berilmadi/);
  for (const f of ["server.js", "server/index.js", "server/config.js"]) {
    assert.equal(fs.readFileSync(path.join(sb.live, f), "utf8"), h.sh("git", ["-C", h.REPO, "show", `${TAG}:${f}`]), f);
  }
  assert.equal(h.backups(sb).length, 1);
  assert.deepEqual(h.calls(sb), ["stop", "start", "status"]);
  const pid = h.listenPids(sb.port)[0];
  assert.notEqual(pid, oldPid);
  assert.match(h.cmdline(pid), new RegExp(`${sb.live}/server\\.js`));
  assert.equal((await h.httpGet(sb.port, "/health")).body, "ok");
  assert.equal((await h.wsHello(sb.port, sb.tokenFile)).t, "hello");
  assert.deepEqual(h.leftoverTmp(sb), [], "export and staging dirs removed");
  assert.deepEqual([h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")], repoBefore, "real repo untouched");
});

test(`--ref ${STALE} (other package.json) is rejected by depcheck before touching anything`, { skip: !STALE && "package.json'i farq qiladigan reliz-* tegi yo'q" }, async (t) => {
  const sb = await h.makeSandbox(t, { repo: h.REPO });
  h.stub(sb, "start");
  h.resetCalls(sb);
  const pid = h.readPid(h.livePidFile(sb));
  const before = h.snapshot(sb.root, [sb.qaRoot]);
  const repoBefore = [h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")];

  const r = await h.runDeploy(sb, ["--ref", STALE, "--apply", "--yes"]);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.stderr, new RegExp(`package(-lock)?\\.json ${reEsc(STALE)} da va \\S+ da farq qiladi — node_modules mos kelmaydi`));
  assert.doesNotMatch(r.stdout, /Testlar:|Jonli nusxa yangilandi/);
  assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before, "sandbox fs unchanged");
  assert.deepEqual(h.calls(sb), [], "cpanel-office not called");
  assert.deepEqual(h.listenPids(sb.port), [pid], "live server untouched");
  assert.equal(h.backups(sb).length, 0);
  assert.deepEqual(h.leftoverTmp(sb), [], "export dir removed");
  assert.deepEqual([h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")], repoBefore, "real repo untouched");
});
