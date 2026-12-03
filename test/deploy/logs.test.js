"use strict";
// Jonli log tekshiruvi: restartdan keyin yozilgan xato qatorlari avtomatik rollback'ga olib keladi
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

async function deployLogs(t, mode, setup = () => ({})) {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.resetCalls(sb);
  const env = setup(sb);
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
  assert.deepEqual(h.calls(sb), ["stop", "start", "status", "stop", "start"]);
}

test("live log: an Error line written after the restart → automatic rollback", async (t) => {
  const { sb, r } = await deployLogs(t, "text");
  assertRolledBack(sb, r, /TypeError: deploy-test log error/);
});

test("live log: an Error line followed by >64 KiB of output is still caught (pipefail + grep -q)", async (t) => {
  const { sb, r } = await deployLogs(t, "noisy");
  assertRolledBack(sb, r, /Error: deploy-test noisy error/);
});

test("live log: \"level\":\"error\" in the JSON server log (rotated after the restart, DEPLOY_LIVE_SERVER_LOG) → rollback", async (t) => {
  const { sb, r } = await deployLogs(t, "json-error", (sb) => {
    const slog = path.join(sb.root, "logs", "server.json.log");
    fs.mkdirSync(path.dirname(slog));
    fs.writeFileSync(slog, '{"level":"info","msg":"before restart"}\n'.repeat(200));
    return { DEPLOY_LIVE_SERVER_LOG: slog, DEPLOY_TEST_SERVER_LOG: slog };
  });
  assertRolledBack(sb, r, /\{"level":"error","msg":"deploy-test json error"\}/);
});

test("live log: old error lines and \"Error\" text at info level in the JSON log do not fail the deploy", async (t) => {
  const { sb, r } = await deployLogs(t, "json-info", (sb) => {
    const slog = path.join(sb.cache, "claude-office.server.log");
    fs.writeFileSync(slog, '{"level":"error","msg":"old error before the restart"}\n');
    return { DEPLOY_TEST_SERVER_LOG: slog };
  });
  assert.equal(r.code, 0, r.all);
  assert.match(fs.readFileSync(path.join(sb.cache, "claude-office.server.log"), "utf8"), /deploy-test mentioned at info level/);
  assert.doesNotMatch(r.stderr, /jonli logda xato/);
  assert.deepEqual(h.calls(sb), ["stop", "start", "status"]);
});

test("live log: missing log files are skipped (DEPLOY_LIVE_LOG / DEPLOY_LIVE_SERVER_LOG point to absent files)", async (t) => {
  const { sb, r } = await deployLogs(t, "text", (sb) => ({
    DEPLOY_LIVE_LOG: path.join(sb.root, "nope", "office.log"),
    DEPLOY_LIVE_SERVER_LOG: path.join(sb.root, "nope", "office.server.log"),
  }));
  assert.equal(r.code, 0, r.all);
  // Xato stub logiga yozilgan, lekin tekshiriladigan fayl — override (yo'q)
  assert.match(fs.readFileSync(path.join(sb.cache, "claude-office.log"), "utf8"), /TypeError: deploy-test log error/);
  assert.doesNotMatch(r.stderr, /jonli logda xato/);
  assert.equal(h.backups(sb).length, 1);
});

test("live log: an Error logged at startup (before the health checks) → rollback", async (t) => {
  const { sb, r } = await deployLogs(t, "startup");
  assertRolledBack(sb, r, /Error: deploy-test startup error/);
});
