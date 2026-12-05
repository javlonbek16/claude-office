"use strict";
// --ref <tag> haqiqiy repodan (git archive eksporti), jonli papka — sandbox'dagi stub nusxa.
// deploy.sh export_ref teg lock'idagi runtime paketlarni (nom → versiya) o'rnatilgan node_modules bilan solishtiradi
// (tools/lockcheck.cjs, F-3 dan keyin semantik; G.2 dan: joriy lock'dagi ortiqcha paketlar e'tiborsiz). Sukut teg: shu tekshiruvdan o'tadigan eng oxirgi reliz-* (hozir reliz-f.1 —
// workspace'siz eski teg); versiyasi farq qiladigan eng oxirgi reliz-* (hozir reliz-b.2, ws 8.22.2) rad etilishi kerak.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");
const { readLock } = require("../../tools/depcheck.cjs");
const { checkTagLock } = require("../../tools/lockcheck.cjs");

// Teg lock'i ↔ haqiqiy repodagi node_modules (deploy.sh aynan shuni symlink qiladi)
function tagProbs(tag) {
  const f = path.join(fs.mkdtempSync("/tmp/co-ref-lock-"), "package-lock.json");
  try {
    fs.writeFileSync(f, h.git(h.REPO, "show", `${tag}:package-lock.json`));
    // deploy.sh kabi: joriy lock 3-argument — tegdan keyin qo'shilgan (teg ishlatmaydigan) paketlar xato emas (G.2)
    return [...checkTagLock(readLock(f), h.REPO, readLock(path.join(h.REPO, "package-lock.json")))];
  } catch { return ["lock o'qilmadi"]; } finally { fs.rmSync(path.dirname(f), { recursive: true, force: true }); }
}
const relTags = h.git(h.REPO, "tag", "-l", "reliz-*", "--sort=-creatordate").split("\n").filter(Boolean);
const probsOf = new Map(relTags.map((tg) => [tg, tagProbs(tg)]));

const TAG = process.env.DEPLOY_TEST_TAG || relTags.find((tg) => !probsOf.get(tg).length);
const STALE = relTags.find((tg) => probsOf.get(tg).length);
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test(`--ref ${TAG} dry-run: semantic dependency check passes (old non-workspace tag from the workspace repo)`, { skip: !TAG && "bog'liqliklari mos reliz-* tegi yo'q" }, async (t) => {
  const sb = await h.makeSandbox(t, { repo: h.REPO });
  h.resetCalls(sb);
  // Sandbox HOME surati solishtirilmaydi: teg'ning o'z test/server i (preflight) sandbox HOME'ga audit yozadi
  const live = h.snapshot(sb.live);
  const r = await h.runDeploy(sb, ["--ref", TAG, "--dry-run"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, /^ {2}OK: teg lock'idagi \d+ ta runtime paket /m);
  assert.match(r.stdout, /runtime bog'liqliklar mos; node_modules → /);
  assert.match(r.stdout, /^ {2}OK: node_modules package-lock\.json bilan mos/m);
  assert.deepEqual(h.snapshot(sb.live), live, "stub live dir unchanged");
  assert.deepEqual(h.calls(sb), [], "cpanel-office not called");
  assert.equal(h.backups(sb).length, 0);
  assert.deepEqual(h.leftoverTmp(sb), [], "export dir removed");
});

test(`--ref ${TAG} (real repo, export path) deploys onto the stub live dir`, { skip: !TAG && "bog'liqliklari mos reliz-* tegi yo'q" }, async (t) => {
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
  assert.match(r.stdout, /runtime bog'liqliklar mos; node_modules → /);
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

test(`--ref ${STALE} (other runtime versions) is rejected by the semantic lock check before touching anything`, { skip: !STALE && "bog'liqliklari farq qiladigan reliz-* tegi yo'q" }, async (t) => {
  const sb = await h.makeSandbox(t, { repo: h.REPO });
  h.stub(sb, "start");
  h.resetCalls(sb);
  const pid = h.readPid(h.livePidFile(sb));
  const before = h.snapshot(sb.root, [sb.qaRoot]);
  const repoBefore = [h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")];

  const r = await h.runDeploy(sb, ["--ref", STALE, "--apply", "--yes"]);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.stderr, new RegExp(`${reEsc(STALE)} runtime bog'liqliklari \\S+ ga mos emas — bu tegga --rollback`));
  for (const p of probsOf.get(STALE)) assert.ok(r.stdout.includes(`  ${p}\n`), `${p}\n${r.stdout}`);
  if (STALE === "reliz-b.2") assert.match(r.stdout, /^ {2}MOS EMAS: ws teg 8\.22\.2, o'rnatilgan \S+$/m);
  assert.doesNotMatch(r.stdout, /Testlar:|Jonli nusxa yangilandi/);
  assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before, "sandbox fs unchanged");
  assert.deepEqual(h.calls(sb), [], "cpanel-office not called");
  assert.deepEqual(h.listenPids(sb.port), [pid], "live server untouched");
  assert.equal(h.backups(sb).length, 0);
  assert.deepEqual(h.leftoverTmp(sb), [], "export dir removed");
  assert.deepEqual([h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")], repoBefore, "real repo untouched");
});
