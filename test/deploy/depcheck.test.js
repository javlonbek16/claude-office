"use strict";
// tools/depcheck.cjs va buildcheck'ning runtime paket versiyasi tekshiruvi — serversiz, tez:
// node --test test/deploy/depcheck.test.js (test/deploy suite'i ham index.js orqali yuklaydi)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const TOOLS = path.join(__dirname, "..", "..", "tools");
const DEPCHECK = path.join(TOOLS, "depcheck.cjs");
const BUILDCHECK = path.join(TOOLS, "buildcheck.cjs");
const { checkInstalled } = require(DEPCHECK);

const DEPS = { ws: "^8.23.1", three: "^0.171.0" };
const PACKAGES = { "node_modules/ws": { version: "8.23.1" }, "node_modules/three": { version: "0.171.0" } };
const INSTALLED = { "node_modules/ws": "8.23.1", "node_modules/three": "0.171.0" };

const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + "\n"); };
const lockOf = (rootDeps, packages) =>
  ({ name: "dt", version: "0.0.0", lockfileVersion: 3, requires: true, packages: { "": { name: "dt", version: "0.0.0", dependencies: rootDeps }, ...packages } });

// <tmp>/package.json + package-lock.json + soxta node_modules (key -> o'rnatilgan versiya)
function srcDir(t, { deps = DEPS, lockDeps = deps, packages = PACKAGES, installed = INSTALLED } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-depcheck-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  writeJson(path.join(dir, "package.json"), { name: "dt", version: "0.0.0", dependencies: deps });
  writeJson(path.join(dir, "package-lock.json"), lockOf(lockDeps, packages));
  for (const [key, v] of Object.entries(installed)) writeJson(path.join(dir, key, "package.json"), { name: key.split("node_modules/").pop(), version: v });
  return dir;
}

function run(script, ...args) {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, OFFICE_GUEST: "" } });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("depcheck: installed versions match the lock → exit 0, OK with count", (t) => {
  const dir = srcDir(t);
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^OK: .*\(2 ta paket\)/m);
});

test("depcheck: stale installed version → exit 1, names the package and both versions", (t) => {
  const dir = srcDir(t, { installed: { ...INSTALLED, "node_modules/ws": "8.22.2" } });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: ws o'rnatilgan 8\.22\.2, package-lock\.json 8\.23\.1$/m);
  assert.match(r.out, /^XATO: 1 ta muammo$/m);
  assert.ok(r.out.includes(`npm ci ishga tushiring: ${dir}`), r.out);
});

test("depcheck: missing runtime package → exit 1", (t) => {
  const dir = srcDir(t, { installed: { "node_modules/ws": "8.23.1" } });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^YO'Q: node_modules\/three$/m);
});

test("depcheck: dev-only, optional and link entries are not required", (t) => {
  const packages = {
    ...PACKAGES,
    "node_modules/eslint": { version: "9.0.0", dev: true },
    "node_modules/prettier": { version: "3.0.0", dev: true },
    "node_modules/bufferutil": { version: "4.0.8", optional: true },
    "node_modules/local": { resolved: "packages/local", link: true },
  };
  // dev paket eski versiyada o'rnatilgan — baribir e'tiborsiz (build'ga tushmaydi)
  const dir = srcDir(t, { packages, installed: { ...INSTALLED, "node_modules/prettier": "2.0.0" } });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\(3 ta paket\)/);
});

test("depcheck: nested node_modules entries are checked", (t) => {
  const packages = { ...PACKAGES, "node_modules/ws/node_modules/dt-inner": { version: "2.0.0" } };
  const dir = srcDir(t, { packages, installed: { ...INSTALLED, "node_modules/ws/node_modules/dt-inner": "1.0.0" } });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: ws\/node_modules\/dt-inner o'rnatilgan 1\.0\.0, package-lock\.json 2\.0\.0$/m);
});

test("depcheck: lock dependencies out of sync with package.json → exit 1", (t) => {
  const dir = srcDir(t, { deps: { ...DEPS, "@xterm/xterm": "^6.0.0" }, lockDeps: { ...DEPS, ws: "^8.22.0" } });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: package\.json dependencies\.ws \^8\.23\.1, package-lock\.json \^8\.22\.0$/m);
  assert.match(r.out, /^MOS EMAS: package\.json dependencies\.@xterm\/xterm \^6\.0\.0, package-lock\.json yo'q$/m);
  assert.match(r.out, /package-lock\.json ni package\.json bo'yicha yangilang/);
});

test("depcheck: missing or lockfileVersion 1 lock → exit 2", (t) => {
  const dir = srcDir(t);
  writeJson(path.join(dir, "package-lock.json"), { name: "dt", lockfileVersion: 1, dependencies: {} });
  let r = run(DEPCHECK, dir);
  assert.equal(r.code, 2, r.out);
  fs.rmSync(path.join(dir, "package-lock.json"));
  r = run(DEPCHECK, dir);
  assert.equal(r.code, 2, r.out);
});

test("checkInstalled({ only }): only listed top-level names, unknown name is a problem", (t) => {
  const dir = srcDir(t, { installed: { "node_modules/ws": "8.23.1" } });
  const lock = lockOf(DEPS, PACKAGES);
  assert.deepEqual([...checkInstalled({ lock, nmRoot: dir, only: ["ws"] })], []);
  assert.deepEqual([...checkInstalled({ lock, nmRoot: dir, only: ["ws", "dt-nope"] })], ["YO'Q: node_modules/dt-nope package-lock.json da"]);
});

test("buildcheck: runtime package version in the build must equal the lock (2nd arg)", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-buildcheck-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const build = path.join(dir, "build"), lockFile = path.join(dir, "package-lock.json");
  // Boshqa tekshiruvlar bo'sh o'tadi: THREE_FILES bo'sh, public/src da fayl yo'q
  fs.mkdirSync(path.join(build, "server"), { recursive: true });
  fs.mkdirSync(path.join(build, "public/src"), { recursive: true });
  fs.writeFileSync(path.join(build, "server/config.js"), "module.exports = { THREE_FILES: {} };\n");
  writeJson(path.join(build, "package.json"), { name: "dt", version: "0.0.0", dependencies: { ws: "^8.23.1" } });
  writeJson(lockFile, lockOf({ ws: "^8.23.1" }, { "node_modules/ws": { version: "8.23.1" } }));
  const wsPkg = path.join(build, "node_modules/ws/package.json");
  writeJson(wsPkg, { name: "ws", version: "8.23.1" });
  let r = run(BUILDCHECK, build, lockFile);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^OK: .*1 ta runtime paket/m);

  writeJson(wsPkg, { name: "ws", version: "8.22.2" });
  r = run(BUILDCHECK, build, lockFile);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: ws o'rnatilgan 8\.22\.2, package-lock\.json 8\.23\.1$/m);

  fs.rmSync(wsPkg);
  r = run(BUILDCHECK, build, lockFile);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^YO'Q: node_modules\/ws$/m);
});
