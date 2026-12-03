"use strict";
// --ref <tag> haqiqiy repodan (git archive eksporti), jonli papka — sandbox'dagi stub nusxa
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

const TAG = process.env.DEPLOY_TEST_TAG || "reliz-b.1";

test(`--ref ${TAG} (real repo, export path) deploys onto the stub live dir`, async (t) => {
  const sb = await h.makeSandbox(t, { repo: h.REPO });
  h.stub(sb, "start");
  const oldPid = h.readPid(h.livePidFile(sb));
  h.resetCalls(sb);
  const repoBefore = [h.git(h.REPO, "rev-parse", "HEAD"), h.git(h.REPO, "status", "--porcelain"), h.git(h.REPO, "tag")];
  const commit = h.git(h.REPO, "rev-parse", "--short", `${TAG}^{commit}`);

  const r = await h.runDeploy(sb, ["--ref", TAG, "--apply", "--yes"]);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, new RegExp(`Ref: ${TAG.replace(/\./g, "\\.")} → ${commit}`));
  assert.match(r.stdout, /Eksport: \/tmp\/co-ref-\S+\/src/);
  assert.match(r.stdout, /package\.json\/package-lock\.json bir xil; node_modules → /);
  assert.match(r.stdout, /Testlar: .*\n\s+# pass \d+ # fail 0/);
  assert.match(r.stdout, new RegExp(`Jonli nusxa yangilandi: ${TAG.replace(/\./g, "\\.")} — ${commit}`));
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
