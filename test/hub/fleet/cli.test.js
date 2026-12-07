"use strict";
// Fleet CLI: add/list/revoke/set-enter-url (registry'ning yagona yozuvchisi), enter-url tekshiruvi, login (hub'dan kod).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const crypto = require("crypto");
const { execFileSync, execFile } = require("child_process");
const { promisify } = require("util");
const { CLI, tmpFiles, startHub, post } = require("./helpers");

function cliEnv(f, extra = {}) {
  return {
    ...process.env, CO_FLEET_REGISTRY: f.registryFile, CO_FLEET_STATE: f.stateFile,
    CO_FLEET_AUDIT: f.auditFile, CO_FLEET_ADMIN_TOKEN_FILE: f.adminTokenFile, ...extra,
  };
}

function setup(t) {
  const f = tmpFiles();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync(process.execPath, [CLI, ...args], { env: cliEnv(f), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const fails = (...args) => {
    try { run(...args); } catch (e) { return e; }
    assert.fail(`kutilgan xato yo'q: ${args.join(" ")}`);
  };
  return { f, run, fails, reg: () => JSON.parse(fs.readFileSync(f.registryFile, "utf8")) };
}

test("add prints a 43-char token once; registry stores only its sha256 (0600 file, 0700 dir)", (t) => {
  const { f, run, reg } = setup(t);
  const out = run("add", "mac", "--enter-url", "http://127.0.0.1:7842");
  const token = out.match(/^[A-Za-z0-9_-]{43}$/m)[0];
  assert.match(out, /qayta ko'rsatilmaydi/);
  const raw = fs.readFileSync(f.registryFile, "utf8");
  assert.ok(!raw.includes(token), "token registry'da bo'lmasin");
  const [row] = reg().devices;
  assert.equal(row.token_hash, crypto.createHash("sha256").update(token).digest("hex"));
  assert.equal(row.name, "mac");
  assert.equal(row.enter_url, "http://127.0.0.1:7842");
  assert.equal(row.revoked_at, null);
  assert.match(row.id, /^[0-9a-f-]{36}$/);
  assert.equal(fs.statSync(f.registryFile).mode & 0o777, 0o600);
  assert.equal(fs.statSync(require("path").dirname(f.registryFile)).mode & 0o777, 0o700);
  const audit = fs.readFileSync(f.auditFile, "utf8");
  assert.match(audit, /"event":"add"/);
  assert.ok(!audit.includes(token));
});

test("duplicate name is rejected; list shows no tokens or hashes; revoke sets revoked_at", (t) => {
  const { run, fails, reg } = setup(t);
  const token = run("add", "mac").match(/^[A-Za-z0-9_-]{43}$/m)[0];
  run("add", "pc");
  assert.equal(fails("add", "mac").status, 1);
  const list = run("list");
  assert.match(list, /mac/);
  assert.match(list, /pc/);
  assert.ok(!list.includes(token));
  for (const d of reg().devices) assert.ok(!list.includes(d.token_hash), "list xeshni chiqarmasin");
  assert.ok(!/token_hash|[0-9a-f]{64}/.test(list));
  run("revoke", "mac");
  const mac = reg().devices.find((d) => d.name === "mac");
  assert.ok(!Number.isNaN(Date.parse(mac.revoked_at)));
  assert.equal(fails("revoke", "mac").status, 1);           // allaqachon bekor
  assert.equal(fails("revoke", "nope").status, 1);
  assert.equal(fails("bogus").status, 2);
});

test("enter-url: only https *.ts.net or http 127.0.0.1/localhost, no creds/path/query/hash", (t) => {
  const { run, fails, reg } = setup(t);
  const bad = [
    "javascript:alert(1)", "http://evil.com", "https://foo.ts.net.evil.com", "https://evil.com/?x=.ts.net",
    "https://user:pw@foo.ts.net", "http://127.0.0.1.evil.com", "https://foo.ts.net/path", "https://foo.ts.net/#x",
    "http://foo.ts.net", "https://127.0.0.1:8444", "https://.ts.net", "https://foo.ts.net/?", "not a url",
  ];
  for (const u of bad) {
    const e = fails("add", "x", "--enter-url", u);
    assert.notEqual(e.status, 0, u);
  }
  run("add", "ok", "--enter-url", "https://host.tailnet-abc.ts.net:8444");
  run("add", "local", "--enter-url", "http://localhost:7842/");
  const rows = reg().devices;
  assert.deepEqual(rows.map((d) => d.name), ["ok", "local"]);    // rad etilganlar yozilmadi
  assert.equal(rows[0].enter_url, "https://host.tailnet-abc.ts.net:8444");
  assert.equal(rows[1].enter_url, "http://localhost:7842");
  run("set-enter-url", "local", "http://127.0.0.1:7900");
  assert.equal(reg().devices[1].enter_url, "http://127.0.0.1:7900");
  assert.notEqual(fails("set-enter-url", "local", "http://evil.com").status, 0);
  assert.equal(reg().devices[1].enter_url, "http://127.0.0.1:7900");
});

test("login prints a one-time code from the hub that opens a session", async (t) => {
  const h = await startHub(t);
  const r = await promisify(execFile)(process.execPath, [CLI, "login"], { env: cliEnv(h.files, { CO_FLEET_PORT: String(h.port) }) });
  const code = r.stdout.match(/Kod: ([A-Z2-7]{12})/)[1];
  assert.match(r.stdout, /60 s/);
  assert.equal((await post(h.port, "/fleet/api/login", { code })).status, 204);
  assert.equal((await post(h.port, "/fleet/api/login", { code })).status, 401);
});
