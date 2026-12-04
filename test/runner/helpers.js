"use strict";
// runner/cpanel testlari uchun sandbox: soxta HOME/XDG_*, fakebin (tmux, claude, systemctl, curl ... — faqat argv'ni logga yozadi).
// PATH har doim aniq quriladi: fakebin → runner/cpanel → /usr/bin:/bin (meros PATH'ga tayanilmaydi; TMUX/TMUX_PANE o'tmaydi).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "../..");
const CPANEL = path.join(ROOT, "runner/cpanel");
const INSTALLER = path.join(ROOT, "tools/install-cpanel.sh");
const FIXTURES = path.join(ROOT, "test/fixtures/cpanel-state");
const SYS_PATH = "/usr/bin:/bin";
const FILES = ["cpanel", "cpanel-lib", "cpanel-state", "cpanel-team", "cpanel-wake", "cpanel-zzz", "cpanel-nap",
  "cpanel-hire", "cpanel-fire", "cpanel-hook", "cpanel-office", "cpanel-offices", "cpanel-sessions", "cpanel-view",
  "cpanel-srv", "cpanel-menu", "cpanel-style", "cpanel-kind", "cpanel-compact"];

// tmux: $FAKE_TMUX_DIR/<buyruq> fayli bo'lsa uni chiqaradi; has-session/show — "yo'q" (1), qolgani bo'sh chiqish, 0.
const TMUX_STUB = `#!/bin/bash
printf '%s\\n' "tmux $*" >>"$FAKE_LOG"
if [ -n "\${FAKE_TMUX_DIR:-}" ] && [ -f "$FAKE_TMUX_DIR/\${1:-}" ]; then cat "$FAKE_TMUX_DIR/$1"; exit 0; fi
case "\${1:-}" in has-session|show|show-options) exit 1 ;; esac
exit 0
`;
const STUBS = ["claude", "claude-faoliyat", "systemctl", "notify-send", "osascript", "tailscale", "xdg-open", "open", "setsid", "ss"];

function isPython(file) {
  return /^#!.*python/.test(fs.readFileSync(file, "utf8").split("\n", 1)[0]);
}

function makeSandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cpanel-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, "home");
  const fakebin = path.join(dir, "fakebin");
  const log = path.join(dir, "calls.log");
  for (const d of [home, fakebin, path.join(dir, "work")]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(log, "");
  fs.writeFileSync(path.join(fakebin, "tmux"), TMUX_STUB, { mode: 0o755 });
  for (const s of STUBS) {
    fs.writeFileSync(path.join(fakebin, s), `#!/bin/bash\nprintf '%s\\n' "${s} $*" >>"$FAKE_LOG"\nexit 0\n`, { mode: 0o755 });
  }
  // curl: tarmoq yo'q — "ulanib bo'lmadi" (7)
  fs.writeFileSync(path.join(fakebin, "curl"), `#!/bin/bash\nprintf '%s\\n' "curl $*" >>"$FAKE_LOG"\nexit 7\n`, { mode: 0o755 });
  const env = {
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_DATA_HOME: path.join(home, ".local/share"),
    XDG_STATE_HOME: path.join(home, ".local/state"),
    PATH: `${fakebin}:${CPANEL}:${SYS_PATH}`,
    LANG: "C.UTF-8",
    FAKE_LOG: log,
    // 7788/7799 ga hech qachon murojaat qilinmasin (curl baribir soxta)
    OFFICE_PORT: "7810",
    OFFICE_GUEST_PORT: "7811",
  };
  return {
    dir, home, fakebin, env, cwd: path.join(dir, "work"),
    calls: () => fs.readFileSync(log, "utf8").split("\n").filter(Boolean),
  };
}

// Skript doim runner/cpanel dagi absolyut yo'l bilan chaqiriladi.
function run(sb, script, args = [], opts = {}) {
  const r = spawnSync(path.join(CPANEL, script), args, {
    cwd: opts.cwd || sb.cwd,
    env: { ...sb.env, ...(opts.env || {}) },
    input: opts.input,
    stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    encoding: "utf8",
    timeout: 10000,
  });
  return { code: r.status, signal: r.signal, stdout: r.stdout || "", stderr: r.stderr || "", error: r.error };
}

function runInstaller(args, binDir) {
  const r = spawnSync(INSTALLER, args, {
    env: { HOME: os.tmpdir(), PATH: SYS_PATH, LANG: "C.UTF-8", CPANEL_BIN_DIR: binDir },
    encoding: "utf8",
    timeout: 30000,
  });
  return { code: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

module.exports = { ROOT, CPANEL, INSTALLER, FIXTURES, SYS_PATH, FILES, isPython, makeSandbox, run, runInstaller };
