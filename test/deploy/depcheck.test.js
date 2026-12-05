"use strict";
// tools/depcheck.cjs va buildcheck'ning runtime paket versiyasi tekshiruvi — serversiz, tez:
// node --test test/deploy/depcheck.test.js (test/deploy suite'i ham index.js orqali yuklaydi)
// srcDir — workspace'siz eski lock (eski --ref back-compat), wsSrcDir — npm workspaces (F-3)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const TOOLS = path.join(__dirname, "..", "..", "tools");
const DEPCHECK = path.join(TOOLS, "depcheck.cjs");
const BUILDCHECK = path.join(TOOLS, "buildcheck.cjs");
const { checkInstalled, runtimeDeps } = require(DEPCHECK);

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

// npm workspaces (F-3) ko'rinishi: ildizda dependencies yo'q, ws — server/, three — public/ da; lock'da
// packages["server"|"public"] va node_modules/@co/* link yozuvlari. over — lock packages ustiga yozish/o'chirish (undefined)
const WS_DEPS = { server: { ws: "^8.23.1" }, public: { three: "^0.171.0" } };
function wsLockOf(wsDeps = WS_DEPS, over = {}) {
  const packages = { "": { name: "dt", version: "0.0.0", workspaces: Object.keys(wsDeps) }, ...PACKAGES };
  for (const [d, deps] of Object.entries(wsDeps)) {
    packages[d] = { name: `@co/${d}`, version: "0.1.0", dependencies: deps };
    packages[`node_modules/@co/${d}`] = { resolved: d, link: true };
  }
  for (const [k, v] of Object.entries(over)) if (v === undefined) delete packages[k]; else packages[k] = v;
  return { name: "dt", version: "0.0.0", lockfileVersion: 3, requires: true, packages };
}
function wsSrcDir(t, { wsDeps = WS_DEPS, lock = wsLockOf(), installed = INSTALLED } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-depcheck-ws-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  writeJson(path.join(dir, "package.json"), { name: "dt", version: "0.0.0", private: true, workspaces: Object.keys(wsDeps) });
  for (const [d, deps] of Object.entries(wsDeps)) writeJson(path.join(dir, d, "package.json"), { name: `@co/${d}`, version: "0.1.0", dependencies: deps });
  writeJson(path.join(dir, "package-lock.json"), lock);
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

test("depcheck (workspaces): workspace deps match the lock, @co links skipped → exit 0", (t) => {
  const dir = wsSrcDir(t);
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^OK: .*\(2 ta paket\)/m);
});

test("depcheck (workspaces): workspace package.json out of sync with lock packages[ws] → exit 1", (t) => {
  const lock = wsLockOf();
  lock.packages.server.dependencies = { ws: "^8.22.0" };
  const dir = wsSrcDir(t, { lock });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: server\/package\.json dependencies\.ws \^8\.23\.1, package-lock\.json \^8\.22\.0$/m);
  assert.match(r.out, /package-lock\.json ni package\.json bo'yicha yangilang/);
});

test("depcheck (workspaces): missing workspace manifest / lock entry / list mismatch → exit 1", (t) => {
  let dir = wsSrcDir(t, { lock: wsLockOf(WS_DEPS, { public: undefined }) });
  fs.rmSync(path.join(dir, "server/package.json"));
  let r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^YO'Q: server\/package\.json$/m);
  assert.match(r.out, /^YO'Q: package-lock\.json packages\["public"\]$/m);

  dir = wsSrcDir(t, { lock: wsLockOf({ server: WS_DEPS.server }) });
  r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: package\.json workspaces \[server, public\], package-lock\.json \[server\]$/m);
});

test("depcheck (workspaces): non-hoisted <ws>/node_modules entry is rejected (build.sh copies root node_modules only)", (t) => {
  const dir = wsSrcDir(t, { lock: wsLockOf(WS_DEPS, { "server/node_modules/ws": { version: "8.20.0" } }) });
  const r = run(DEPCHECK, dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^HOIST QILINMAGAN: server\/node_modules\/ws /m);
});

test("runtimeDeps: workspace lock — union of root and workspace deps; legacy lock — root deps", () => {
  assert.deepEqual(runtimeDeps(wsLockOf()), ["three", "ws"]);
  assert.deepEqual(runtimeDeps(lockOf(DEPS, PACKAGES)), ["three", "ws"]);
  assert.deepEqual(runtimeDeps(lockOf(undefined, PACKAGES)), []);
});

test("runtimeDeps: hub workspace (SaaS hub, not shipped by build.sh) deps are excluded", () => {
  const lock = wsLockOf();
  lock.packages[""].workspaces = [...lock.packages[""].workspaces, "hub"];
  lock.packages.hub = { name: "@co/hub", dependencies: { pg: "^8.23.1" } };
  assert.deepEqual(runtimeDeps(lock), ["three", "ws"]);
});

test("NOT_SHIPPED covers the repo's real @co/hub workspace path (moving hub must update NOT_SHIPPED)", () => {
  const { NOT_SHIPPED, workspacesOf } = require(DEPCHECK);
  const repo = path.resolve(__dirname, "../..");
  const ws = workspacesOf(JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")));
  const hub = ws.filter((d) => {
    try { return JSON.parse(fs.readFileSync(path.join(repo, d, "package.json"), "utf8")).name === "@co/hub"; } catch { return false; }
  });
  assert.equal(hub.length, 1, `@co/hub workspace: ${hub}`);
  assert.ok(NOT_SHIPPED.has(hub[0]), `NOT_SHIPPED da yo'q: ${hub[0]}`);
  const lock = JSON.parse(fs.readFileSync(path.join(repo, "package-lock.json"), "utf8"));
  assert.ok(!runtimeDeps(lock).includes("pg"), "pg runtimeDeps'ga tushmasligi kerak");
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

test("buildcheck (workspaces): runtime packages come from lock workspaces even if build package.json has none", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-buildcheck-ws-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const build = path.join(dir, "build"), lockFile = path.join(dir, "package-lock.json");
  fs.mkdirSync(path.join(build, "server"), { recursive: true });
  fs.mkdirSync(path.join(build, "public/src"), { recursive: true });
  fs.writeFileSync(path.join(build, "server/config.js"), "module.exports = { THREE_FILES: {} };\n");
  writeJson(path.join(build, "package.json"), { name: "dt", version: "0.0.0", workspaces: ["server", "public"] });
  writeJson(lockFile, wsLockOf());
  writeJson(path.join(build, "node_modules/ws/package.json"), { name: "ws", version: "8.23.1" });
  const threePkg = path.join(build, "node_modules/three/package.json");
  writeJson(threePkg, { name: "three", version: "0.171.0" });
  let r = run(BUILDCHECK, build, lockFile);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^OK: .*2 ta runtime paket/m);

  writeJson(threePkg, { name: "three", version: "0.170.0" });
  r = run(BUILDCHECK, build, lockFile);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MOS EMAS: three o'rnatilgan 0\.170\.0, package-lock\.json 0\.171\.0$/m);
});
