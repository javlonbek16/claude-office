"use strict";
// Jonli log tekshiruvi: restartdan keyin yozilgan xato qatorlari avtomatik rollback'ga olib keladi
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

async function deployLogs(t, mode, env = {}) {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.resetCalls(sb);
  const r = await h.runDeploy(sb, ["--ref", "dt-logs", "--apply", "--yes"], { env: { DEPLOY_TEST_LOG_MODE: mode, ...env } });
  return { sb, r };
}

function assertRolledBack(sb, r, re) {
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /OGOHLANTIRISH: jonli logda xato/);
  assert.match(r.stderr, re);
  assert.match(r.stderr, /yangilash muvaffaqiyatsiz, eski nusxa qaytarildi/);
  assert.ok(fs.existsSync(path.join(sb.live, h.OLD_MARKER)), "old live dir is back");
  assert.equal(h.failed(sb).length, 1);
  assert.deepEqual(h.calls(sb), ["restart", "status", "stop", "start"]);
}

test("live log: an Error line written after the restart → automatic rollback", async (t) => {
  const { sb, r } = await deployLogs(t, "text");
  assertRolledBack(sb, r, /TypeError: deploy-test log error/);
});

test("live log: an Error line followed by >64 KiB of output is still caught (pipefail + grep -q)", async (t) => {
  const { sb, r } = await deployLogs(t, "noisy");
  assertRolledBack(sb, r, /Error: deploy-test noisy error/);
});
