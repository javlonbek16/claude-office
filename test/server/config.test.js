"use strict";
// R2a (docs/architecture-review.md §8 R2): yo'llar va tashqi buyruq nomlari faqat config.js da hosil qilinadi.
// Standart qiymatlar R2a'dan oldingi yo'l/nomlar bilan bayt-ma-bayt bir xil; env ustunligi: har fayl env'i >
// papka env'i (OFFICE_DATA_DIR / OFFICE_CONFIG_DIR) > standart; OFFICE_CMD_* > eski OFFICE_STATE_CMD / OFFICE_CLOSE_CMD.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { spawnSync } = require("child_process");

const SERVER = path.join(__dirname, "../../server");
const HOME = "/tmp/co-config-home";
// Bola jarayonda config va undan foydalanadigan modullar yuklanadi; testga tegishli env'lar har safar toza
const CLEAR = [
  "XDG_CONFIG_HOME", "OFFICE_DATA_DIR", "OFFICE_CONFIG_DIR", "OFFICE_MODELS_FILE", "OFFICE_OWNER_TOKEN_FILE",
  "OFFICE_NOTIF_FILE", "OFFICE_PERMISSION_AUDIT", "OFFICE_GUEST_AUDIT", "OFFICE_GUEST_SHARE_FILE", "OFFICE_CLAUDE_DIR",
  "OFFICE_STATE_CMD", "OFFICE_CLOSE_CMD", "OFFICE_CMD_STATE", "OFFICE_CMD_WAKE", "OFFICE_CMD_SESSIONS", "OFFICE_CMD_VIEW",
  "OFFICE_CMD_OPEN", "OFFICE_CMD_CLOSE", "OFFICE_CMD_TMUX", "OFFICE_GUEST",
];

function load(extra = {}) {
  const env = { ...process.env, HOME, OFFICE_LOG_FORMAT: "text" };
  for (const k of CLEAR) delete env[k];
  Object.assign(env, extra);
  const r = (m) => `require(${JSON.stringify(path.join(SERVER, m))})`;
  const src = `const c = ${r("config")}; JSON.stringify({
    CONFIG_DIR: c.CONFIG_DIR, DATA_DIR: c.DATA_DIR, MODELS_FILE: c.MODELS_FILE, OWNER_TOKEN_FILE: c.OWNER_TOKEN_FILE,
    NOTIF_FILE: c.NOTIF_FILE, PERMISSION_AUDIT_FILE: c.PERMISSION_AUDIT_FILE, GUEST_AUDIT_FILE: c.GUEST_AUDIT_FILE,
    GUEST_SHARE_FILE: c.GUEST_SHARE_FILE, CLAUDE_DIR: c.CLAUDE_DIR, STATE_CMD: c.STATE_CMD, CLOSE_CMD: c.CLOSE_CMD,
    commands: c.runtime.commands,
    mod: { guestAudit: ${r("guest-audit")}.GUEST_AUDIT_FILE, permAudit: ${r("permission-wire")}.AUDIT_FILE,
      guestShare: ${r("guest-share")}.GUEST_SHARE_FILE },
  })`;
  const p = spawnSync(process.execPath, ["-p", src], { env, encoding: "utf8" });
  assert.strictEqual(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
}

test("config: standart yo'llar va buyruq nomlari R2a'dan oldingisi bilan bir xil", () => {
  const c = load();
  assert.deepStrictEqual(c, {
    CONFIG_DIR: `${HOME}/.config/cpanel`,
    DATA_DIR: `${HOME}/.cache/cpanel`,
    MODELS_FILE: `${HOME}/.config/cpanel/models.json`,
    OWNER_TOKEN_FILE: `${HOME}/.config/cpanel/office-owner.token`,
    NOTIF_FILE: `${HOME}/.cache/cpanel/notifications.jsonl`,
    PERMISSION_AUDIT_FILE: `${HOME}/.cache/cpanel/permission-audit.jsonl`,
    GUEST_AUDIT_FILE: `${HOME}/.cache/cpanel/guest-audit.jsonl`,
    GUEST_SHARE_FILE: `${HOME}/.cache/claude-office-guest.json`,
    CLAUDE_DIR: `${HOME}/.claude`,
    STATE_CMD: "cpanel-state",
    CLOSE_CMD: "cpanel-office",
    commands: {
      state: "cpanel-state", wake: "cpanel-wake", sessions: "cpanel-sessions", view: "cpanel-view",
      open: "cpanel", close: "cpanel-office", tmux: "tmux",
    },
    mod: {
      guestAudit: `${HOME}/.cache/cpanel/guest-audit.jsonl`,
      permAudit: `${HOME}/.cache/cpanel/permission-audit.jsonl`,
      guestShare: `${HOME}/.cache/claude-office-guest.json`,
    },
  });
  // XDG_CONFIG_HOME — avvalgidek models.json va token papkasi
  const x = load({ XDG_CONFIG_HOME: "/tmp/xdg" });
  assert.strictEqual(x.CONFIG_DIR, "/tmp/xdg/cpanel");
  assert.strictEqual(x.MODELS_FILE, "/tmp/xdg/cpanel/models.json");
  assert.strictEqual(x.OWNER_TOKEN_FILE, "/tmp/xdg/cpanel/office-owner.token");
});

test("config: OFFICE_DATA_DIR / OFFICE_CONFIG_DIR — fayllar shu papkadan, har fayl env'i ustun", () => {
  const c = load({ OFFICE_DATA_DIR: "/srv/d", OFFICE_CONFIG_DIR: "/srv/c", XDG_CONFIG_HOME: "/tmp/xdg" });
  assert.strictEqual(c.DATA_DIR, "/srv/d");
  assert.strictEqual(c.CONFIG_DIR, "/srv/c");
  assert.strictEqual(c.NOTIF_FILE, "/srv/d/notifications.jsonl");
  assert.strictEqual(c.PERMISSION_AUDIT_FILE, "/srv/d/permission-audit.jsonl");
  assert.strictEqual(c.GUEST_AUDIT_FILE, "/srv/d/guest-audit.jsonl");
  assert.strictEqual(c.MODELS_FILE, "/srv/c/models.json");
  assert.strictEqual(c.OWNER_TOKEN_FILE, "/srv/c/office-owner.token");
  assert.deepStrictEqual(c.mod, {
    guestAudit: "/srv/d/guest-audit.jsonl", permAudit: "/srv/d/permission-audit.jsonl",
    guestShare: `${HOME}/.cache/claude-office-guest.json`,
  }, "ulashish fayli cpanel-office bilan kelishilgan yo'l — DATA_DIR'ga bog'lanmaydi");

  const f = load({
    OFFICE_DATA_DIR: "/srv/d", OFFICE_CONFIG_DIR: "/srv/c", OFFICE_NOTIF_FILE: "/f/n", OFFICE_PERMISSION_AUDIT: "/f/p",
    OFFICE_GUEST_AUDIT: "/f/g", OFFICE_GUEST_SHARE_FILE: "/f/s", OFFICE_MODELS_FILE: "/f/m", OFFICE_OWNER_TOKEN_FILE: "/f/t",
  });
  assert.deepStrictEqual(
    [f.NOTIF_FILE, f.PERMISSION_AUDIT_FILE, f.GUEST_AUDIT_FILE, f.GUEST_SHARE_FILE, f.MODELS_FILE, f.OWNER_TOKEN_FILE],
    ["/f/n", "/f/p", "/f/g", "/f/s", "/f/m", "/f/t"]);
  assert.deepStrictEqual(f.mod, { guestAudit: "/f/g", permAudit: "/f/p", guestShare: "/f/s" });
});

test("config: OFFICE_CMD_* buyruq nomlarini almashtiradi; eski OFFICE_STATE_CMD / OFFICE_CLOSE_CMD ishlaydi", () => {
  const c = load({
    OFFICE_CMD_STATE: "/b/state", OFFICE_CMD_WAKE: "/b/wake", OFFICE_CMD_SESSIONS: "/b/sessions", OFFICE_CMD_VIEW: "/b/view",
    OFFICE_CMD_OPEN: "/b/open", OFFICE_CMD_CLOSE: "/b/close", OFFICE_CMD_TMUX: "/b/tmux",
  });
  assert.deepStrictEqual(c.commands, {
    state: "/b/state", wake: "/b/wake", sessions: "/b/sessions", view: "/b/view", open: "/b/open", close: "/b/close", tmux: "/b/tmux",
  });
  assert.deepStrictEqual([c.STATE_CMD, c.CLOSE_CMD], ["/b/state", "/b/close"]);

  const old = load({ OFFICE_STATE_CMD: "/old/state", OFFICE_CLOSE_CMD: "/old/close" });
  assert.deepStrictEqual([old.commands.state, old.commands.close, old.STATE_CMD, old.CLOSE_CMD],
    ["/old/state", "/old/close", "/old/state", "/old/close"]);

  const both = load({ OFFICE_STATE_CMD: "/old/state", OFFICE_CMD_STATE: "/new/state", OFFICE_CLOSE_CMD: "/old/close", OFFICE_CMD_CLOSE: "" });
  assert.strictEqual(both.commands.state, "/new/state", "yangi nom ustun");
  assert.strictEqual(both.commands.close, "/old/close", "bo'sh qiymat — berilmagan");
});
