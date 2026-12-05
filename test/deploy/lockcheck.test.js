"use strict";
// tools/lockcheck.cjs — deploy --ref semantik tekshiruvi (teg lock'i ↔ o'rnatilgan node_modules), serversiz, tez:
// node --test test/deploy/lockcheck.test.js (test/deploy suite'i ham index.js orqali yuklaydi)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const LOCKCHECK = path.join(__dirname, "..", "..", "tools", "lockcheck.cjs");
const { checkTagLock, installedKeys } = require(LOCKCHECK);

const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + "\n"); };
const RUNTIME = { "node_modules/ws": { version: "8.23.1" }, "node_modules/three": { version: "0.171.0" }, "node_modules/@xterm/xterm": { version: "6.0.0" } };
const lock = (packages) => ({ name: "dt", lockfileVersion: 3, requires: true, packages });
// Eski teg: ildizda dependencies, workspace yo'q
const LEGACY = lock({ "": { name: "dt", dependencies: { ws: "^8.23.1", three: "^0.171.0", "@xterm/xterm": "^6.0.0" } }, ...RUNTIME });
// F-3 dan keyingi: workspace papka yozuvlari va node_modules/@co/* link'lari
const WORKSPACE = lock({
  "": { name: "dt", workspaces: ["server", "public"] },
  server: { name: "@co/server", dependencies: { ws: "^8.23.1" } },
  public: { name: "@co/public", dependencies: { three: "^0.171.0", "@xterm/xterm": "^6.0.0" } },
  "node_modules/@co/server": { resolved: "server", link: true },
  "node_modules/@co/public": { resolved: "public", link: true },
  ...RUNTIME,
});

// <tmp>/node_modules: installed — key -> versiya; workspaces — node_modules/@co/<ws> symlink (../../<ws>)
function srcDir(t, { installed = { "node_modules/ws": "8.23.1", "node_modules/three": "0.171.0", "node_modules/@xterm/xterm": "6.0.0" }, workspaces = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-lockcheck-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [key, v] of Object.entries(installed)) writeJson(path.join(dir, key, "package.json"), { name: key.split("node_modules/").pop(), version: v });
  for (const w of workspaces) {
    writeJson(path.join(dir, w, "package.json"), { name: `@co/${w}`, version: "0.1.0" });
    fs.mkdirSync(path.join(dir, "node_modules/@co"), { recursive: true });
    fs.symlinkSync(`../../${w}`, path.join(dir, "node_modules/@co", w));
  }
  fs.mkdirSync(path.join(dir, "node_modules/.bin"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules/.package-lock.json"), "{}\n");
  return dir;
}

test("lockcheck: legacy (old tag) lock vs workspace-installed node_modules — @co links ignored → OK", (t) => {
  const dir = srcDir(t, { workspaces: ["server", "public", "runner"] });
  const probs = checkTagLock(LEGACY, dir);
  assert.deepEqual([...probs], []);
  assert.equal(probs.checked, 3);
  assert.deepEqual(installedKeys(dir), ["node_modules/@xterm/xterm", "node_modules/three", "node_modules/ws"]);
});

test("lockcheck: workspace lock vs installed — workspace dir and link entries ignored → OK", (t) => {
  const dir = srcDir(t, { workspaces: ["server", "public"] });
  assert.deepEqual([...checkTagLock(WORKSPACE, dir)], []);
});

test("lockcheck: version mismatch and missing package are reported with tag vs installed version", (t) => {
  const dir = srcDir(t, { installed: { "node_modules/ws": "8.23.1", "node_modules/@xterm/xterm": "6.0.0" } });
  const old = lock({ ...LEGACY.packages, "node_modules/ws": { version: "8.22.2" } });
  assert.deepEqual([...checkTagLock(old, dir)], ["MOS EMAS: ws teg 8.22.2, o'rnatilgan 8.23.1", "YO'Q: three teg 0.171.0, o'rnatilmagan"]);
});

test("lockcheck: nested entries checked; extra real (non-link) installed package is reported; dev/optional tolerated", (t) => {
  const dir = srcDir(t, { installed: {
    "node_modules/ws": "8.23.1", "node_modules/three": "0.171.0", "node_modules/@xterm/xterm": "6.0.0",
    "node_modules/ws/node_modules/dt-inner": "1.0.0", "node_modules/dt-extra": "1.0.0", "node_modules/eslint": "8.0.0",
  } });
  const l = lock({ ...LEGACY.packages,
    "node_modules/ws/node_modules/dt-inner": { version: "2.0.0" },
    "node_modules/eslint": { version: "9.0.0", dev: true },
    "node_modules/bufferutil": { version: "4.0.8", optional: true } });
  assert.deepEqual([...checkTagLock(l, dir)], [
    "MOS EMAS: ws/node_modules/dt-inner teg 2.0.0, o'rnatilgan 1.0.0",
    "ORTIQCHA: dt-extra o'rnatilgan, teg lock'ida yo'q",
  ]);
});

test("lockcheck CLI: exit 0 / 1 / 2", (t) => {
  const dir = srcDir(t, { workspaces: ["server"] });
  const lockFile = path.join(dir, "tag-lock.json");
  const run = () => spawnSync(process.execPath, [LOCKCHECK, lockFile, dir], { encoding: "utf8" });
  writeJson(lockFile, LEGACY);
  let r = run();
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^OK: teg lock'idagi 3 ta runtime paket /m);
  writeJson(lockFile, lock({ ...LEGACY.packages, "node_modules/ws": { version: "8.22.2" } }));
  r = run();
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^MOS EMAS: ws teg 8\.22\.2, o'rnatilgan 8\.23\.1$/m);
  assert.match(r.stdout, /^XATO: 1 ta farq$/m);
  fs.rmSync(lockFile);
  assert.equal(run().status, 2);
});

test("lockcheck: only node_modules/@co/* symlinks are allowed — any other symlink is SYMLINK error (security nit)", (t) => {
  const dir = srcDir(t, { workspaces: ["server"] });
  const evil = fs.mkdtempSync(path.join(os.tmpdir(), "co-lockcheck-evil-"));
  t.after(() => fs.rmSync(evil, { recursive: true, force: true }));
  writeJson(path.join(evil, "package.json"), { name: "evil", version: "1.0.0" });
  fs.symlinkSync(evil, path.join(dir, "node_modules/evil"));
  fs.mkdirSync(path.join(dir, "node_modules/@x"), { recursive: true });
  fs.symlinkSync(evil, path.join(dir, "node_modules/@x/y"));
  assert.deepEqual([...checkTagLock(LEGACY, dir)], [
    "SYMLINK: @x/y — faqat node_modules/@co/* workspace link'lariga ruxsat",
    "SYMLINK: evil — faqat node_modules/@co/* workspace link'lariga ruxsat",
  ]);
});

test("lockcheck: non-link lock entry without version is MOS EMAS (security nit)", (t) => {
  const dir = srcDir(t);
  const l = lock({ ...LEGACY.packages, "node_modules/ws": {} });
  assert.deepEqual([...checkTagLock(l, dir)], ["MOS EMAS: ws teg lock'ida versiya yo'q, o'rnatilgan 8.23.1"]);
});

test("lockcheck: node_modules/@co/* link resolving outside the source root (or dangling) is SYMLINK error (security)", (t) => {
  const dir = srcDir(t, { workspaces: ["server"] });
  // Qo'shni papka — nomi ildiz bilan bir xil boshlanadi (<dir>-x): oddiy startsWith(dir) uni ichida deb hisoblardi
  const sib = dir + "-x";
  t.after(() => fs.rmSync(sib, { recursive: true, force: true }));
  writeJson(path.join(sib, "package.json"), { name: "@co/evil", version: "0.1.0" });
  fs.symlinkSync(sib, path.join(dir, "node_modules/@co/evil"));
  fs.symlinkSync(path.join(dir, "nope"), path.join(dir, "node_modules/@co/gone"));
  const real = fs.realpathSync(dir);
  assert.deepEqual([...checkTagLock(LEGACY, dir)], [
    `SYMLINK: @co/evil → ${fs.realpathSync(sib)} — ${real} tashqarisida`,
    `SYMLINK: @co/gone → ${path.join(dir, "nope")} (yechilmadi) — ${real} tashqarisida`,
  ]);
});

test("lockcheck: node_modules itself a symlink (deploy fixture) — @co/* links inside its real repo are OK", (t) => {
  const real = srcDir(t, { workspaces: ["server", "public"] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-lockcheck-link-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.symlinkSync(path.join(real, "node_modules"), path.join(dir, "node_modules"));
  assert.deepEqual([...checkTagLock(LEGACY, dir)], []);
});

test("lockcheck: node_modules symlinked to a non-node_modules dir (e.g. /usr) disables nothing — @co links are rejected (security nit)", (t) => {
  const dir = srcDir(t, { workspaces: ["server"] });
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "co-lockcheck-nm-"));
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  fs.renameSync(path.join(dir, "node_modules"), path.join(other, "pkgs"));
  fs.symlinkSync(path.join(other, "pkgs"), path.join(dir, "node_modules"));
  const probs = [...checkTagLock(LEGACY, dir)];
  assert.equal(probs.length, 1);
  assert.match(probs[0], /^SYMLINK: @co\/server → /);
});

test("lockcheck (G.2): extra package present in the current (src) lock at the same version is a note, not an error", (t) => {
  const dir = srcDir(t, { installed: {
    "node_modules/ws": "8.23.1", "node_modules/three": "0.171.0", "node_modules/@xterm/xterm": "6.0.0",
    "node_modules/pg": "8.23.1", "node_modules/pg/node_modules/pg-types": "2.2.0", "node_modules/dt-extra": "1.0.0", "node_modules/dt-old": "1.0.0",
  } });
  const src = lock({ ...LEGACY.packages, "node_modules/pg": { version: "8.23.1" }, "node_modules/pg/node_modules/pg-types": { version: "2.2.0" },
    "node_modules/dt-old": { version: "2.0.0" } });
  const probs = checkTagLock(LEGACY, dir, src);
  assert.deepEqual([...probs], [
    "ORTIQCHA: dt-extra o'rnatilgan, teg lock'ida yo'q",
    "ORTIQCHA: dt-old o'rnatilgan, teg lock'ida yo'q",
  ]);
  assert.deepEqual(probs.notes, [
    "ESLATMA: pg 8.23.1 — teg ishlatmaydi (joriy lock'da bor)",
    "ESLATMA: pg/node_modules/pg-types 2.2.0 — teg ishlatmaydi (joriy lock'da bor)",
  ]);
  // src lock'siz — avvalgidek hammasi xato
  assert.equal(checkTagLock(LEGACY, dir).length, 4);
});

test("lockcheck CLI (G.2): 3rd arg src lock — known extras exit 0 with ESLATMA; unreadable src lock keeps them errors", (t) => {
  const dir = srcDir(t, { installed: { "node_modules/ws": "8.23.1", "node_modules/three": "0.171.0", "node_modules/@xterm/xterm": "6.0.0", "node_modules/pg": "8.23.1" } });
  const tagLock = path.join(dir, "tag-lock.json"), srcLock = path.join(dir, "src-lock.json");
  writeJson(tagLock, LEGACY);
  writeJson(srcLock, lock({ ...LEGACY.packages, "node_modules/pg": { version: "8.23.1" } }));
  let r = spawnSync(process.execPath, [LOCKCHECK, tagLock, dir, srcLock], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^ESLATMA: 1 ta ortiqcha paket .*: pg$/m);
  r = spawnSync(process.execPath, [LOCKCHECK, tagLock, dir, path.join(dir, "nope.json")], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^OGOH: joriy lock o'qilmadi/m);
  assert.match(r.stdout, /^ORTIQCHA: pg o'rnatilgan, teg lock'ida yo'q$/m);
});
