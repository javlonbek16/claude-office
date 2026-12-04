"use strict";
// --print-config: standart qiymatlar o'zgarmagan, DEPLOY_* faqat DEPLOY_CPANEL_OFFICE bilan; argument xatolari
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DEPLOY, SAFE_PATH, makeSandbox, runDeploy, assertSandboxed, sh } = require("./harness");
const { spawnSync } = require("child_process");

const run = (args, env) => spawnSync(DEPLOY, args, { env, encoding: "utf8", timeout: 20000 });
const parse = (out) => Object.fromEntries(out.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("config: defaults are the pre-refactor values; legacy env vars still apply", () => {
  const home = "/nonexistent-deploy-test-home";
  const d = parse(sh(DEPLOY, ["--print-config"], { env: { PATH: SAFE_PATH, HOME: home } }));
  assert.equal(d.LIVE, `${home}/.local/share/claude-office`);
  assert.equal(d.LIVE_PORT, "7788");
  assert.equal(d.GUEST_PORT, "7799");
  assert.equal(d.CACHE, `${home}/.cache`);
  assert.equal(d.LOG, `${home}/.cache/claude-office.log`);
  assert.equal(d.SERVER_LOG, `${home}/.cache/claude-office.server.log`);
  assert.equal(d.PIDF, `${home}/.cache/claude-office-7788.pid`);
  assert.equal(d.GUEST_PIDF, `${home}/.cache/claude-office-guest.pid`);
  assert.equal(d.GUEST_SHAREF, `${home}/.cache/claude-office-guest.json`);
  assert.equal(d.CPANEL, `${home}/.local/bin/cpanel-office`);
  assert.equal(d.MAX_LOAD, "14");
  assert.equal(d.LIVE_TOKEN_FILE, `${home}/.config/cpanel/office-owner.token`);
  assert.equal(d.BUILD_ENV, `${home}/.config/claude-office/build.env`);
  const l = parse(sh(DEPLOY, ["--print-config"], { env: {
    PATH: SAFE_PATH, HOME: home, CLAUDE_OFFICE_HOME: "/x/live", OFFICE_PORT: "7001", OFFICE_GUEST_PORT: "7002", XDG_CACHE_HOME: "/x/cache",
  } }));
  assert.deepEqual([l.LIVE, l.LIVE_PORT, l.GUEST_PORT, l.PIDF], ["/x/live", "7001", "7002", "/x/cache/claude-office-7001.pid"]);
  const x = parse(sh(DEPLOY, ["--print-config"], { env: { PATH: SAFE_PATH, HOME: home, XDG_CONFIG_HOME: "/x/cfg" } }));
  assert.deepEqual([x.LIVE_TOKEN_FILE, x.BUILD_ENV], ["/x/cfg/cpanel/office-owner.token", "/x/cfg/claude-office/build.env"]);
  assert.equal(parse(sh(DEPLOY, ["--print-config"], { env: { PATH: SAFE_PATH, HOME: home, DEPLOY_BUILD_ENV: "/x/b.env" } })).BUILD_ENV, "/x/b.env");
});

test("config: DEPLOY_* overrides need DEPLOY_CPANEL_OFFICE; sandbox config is fully inside the sandbox", async (t) => {
  for (const v of ["DEPLOY_LIVE_DIR", "DEPLOY_LIVE_PORT", "DEPLOY_GUEST_PORT", "DEPLOY_CACHE_DIR"]) {
    const r = run([], { PATH: SAFE_PATH, HOME: "/nonexistent-deploy-test-home", [v]: "/tmp/x" });
    assert.equal(r.status, 1, v);
    assert.match(r.stderr, /DEPLOY_CPANEL_OFFICE ham bering/, v);
    assert.doesNotMatch(r.stdout, /Preflight/, v);
  }
  const sb = await makeSandbox(t);
  const c = assertSandboxed(sb);
  assert.equal(c.LIVE, sb.live);
  assert.equal(c.CPANEL, sb.cpanel);
  assert.equal(c.LIVE_PORT, String(sb.port));
});

test("config: argument errors exit 1 before touching anything", async (t) => {
  const sb = await makeSandbox(t);
  for (const [args, re] of [
    [["--ref"], /--ref uchun git ref kerak/],
    [["--ref", "--apply"], /--ref uchun git ref kerak/],
    [["--ref", "main", "--rollback"], /--ref faqat yangilash uchun/],
    [["--bogus"], /noma'lum argument: --bogus/],
  ]) {
    const r = await runDeploy(sb, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, re, args.join(" "));
    assert.doesNotMatch(r.stdout, /Preflight/);
  }
  const r = await runDeploy(sb, ["--help"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, new RegExp(`jonli nusxasini yangilash \\(${sb.live.replace(/[.]/g, "\\.")}, port ${sb.port}\\)`));
});
