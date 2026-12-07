"use strict";
// Fleet CLI: add/revoke/set-enter-url hub admin API orqali (registry'ning yagona yozuvchisi — hub), list, enter-url tekshiruvi,
// pending/approve/deny, login (hub'dan kod), hub o'chiq bo'lsa aniq xato.
// Hub shu jarayonda ishlaydi — CLI faqat async execFile bilan (execFileSync event loop'ni to'sib hub'ni qotirardi).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const net = require("net");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { promisify } = require("util");
const { CLI, tmpFiles, startHub, post, pairPost } = require("./helpers");
const { ensureToken } = require("../../../hub/fleet/admin");

const exec = promisify(execFile);

function cliEnv(f, extra = {}) {
  return {
    ...process.env, CO_FLEET_REGISTRY: f.registryFile, CO_FLEET_STATE: f.stateFile,
    CO_FLEET_AUDIT: f.auditFile, CO_FLEET_ADMIN_TOKEN_FILE: f.adminTokenFile, ...extra,
  };
}

async function setup(t) {
  const h = await startHub(t);
  const env = cliEnv(h.files, { CO_FLEET_PORT: String(h.port) });
  const run = async (...args) => (await exec(process.execPath, [CLI, ...args], { env })).stdout;
  const fails = async (...args) => {
    try { await run(...args); } catch (e) { return e; }
    assert.fail(`kutilgan xato yo'q: ${args.join(" ")}`);
  };
  return { h, f: h.files, run, fails, reg: () => JSON.parse(fs.readFileSync(h.files.registryFile, "utf8")) };
}

test("add prints a 43-char token once; registry stores only its sha256 (0600 file, 0700 dir)", async (t) => {
  const { f, run, reg } = await setup(t);
  const out = await run("add", "mac", "--enter-url", "http://127.0.0.1:7842");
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
  assert.equal(fs.statSync(path.dirname(f.registryFile)).mode & 0o777, 0o700);
  const audit = fs.readFileSync(f.auditFile, "utf8");
  assert.match(audit, /"event":"add".*"via":"admin-api"/);
  assert.ok(!audit.includes(token));
});

test("duplicate name is rejected; list shows no tokens or hashes; revoke sets revoked_at", async (t) => {
  const { run, fails, reg } = await setup(t);
  const token = (await run("add", "mac")).match(/^[A-Za-z0-9_-]{43}$/m)[0];
  await run("add", "pc");
  const dup = await fails("add", "mac");
  assert.equal(dup.code, 1);
  assert.match(dup.stderr, /allaqachon bor/);
  const list = await run("list");
  assert.match(list, /mac/);
  assert.match(list, /pc/);
  assert.ok(!list.includes(token));
  for (const d of reg().devices) assert.ok(!list.includes(d.token_hash), "list xeshni chiqarmasin");
  assert.ok(!/token_hash|[0-9a-f]{64}/.test(list));
  await run("revoke", "mac");
  const mac = reg().devices.find((d) => d.name === "mac");
  assert.ok(!Number.isNaN(Date.parse(mac.revoked_at)));
  assert.equal((await fails("revoke", "mac")).code, 1);           // allaqachon bekor
  const nope = await fails("revoke", "nope");
  assert.equal(nope.code, 1);
  assert.match(nope.stderr, /faol qurilma yo'q/);
  assert.equal((await fails("bogus")).code, 2);
  assert.equal((await fails("add")).code, 2);
  assert.equal((await fails("add", "x", "--bogus", "y")).code, 2);
});

test("enter-url: only https *.ts.net or http 127.0.0.1/localhost, no creds/path/query/hash", async (t) => {
  const { run, fails, reg } = await setup(t);
  const bad = [
    "javascript:alert(1)", "http://evil.com", "https://foo.ts.net.evil.com", "https://evil.com/?x=.ts.net",
    "https://user:pw@foo.ts.net", "http://127.0.0.1.evil.com", "https://foo.ts.net/path", "https://foo.ts.net/#x",
    "http://foo.ts.net", "https://127.0.0.1:8444", "https://.ts.net", "https://foo.ts.net/?", "not a url",
  ];
  for (const u of bad) {
    const e = await fails("add", "x", "--enter-url", u);
    assert.equal(e.code, 1, u);
    assert.match(e.stderr, /enter-url noto'g'ri/, u);
  }
  await run("add", "ok", "--enter-url", "https://host.tailnet-abc.ts.net:8444");
  await run("add", "local", "--enter-url", "http://localhost:7842/");
  const rows = reg().devices;
  assert.deepEqual(rows.map((d) => d.name), ["ok", "local"]);    // rad etilganlar yozilmadi
  assert.equal(rows[0].enter_url, "https://host.tailnet-abc.ts.net:8444");
  assert.equal(rows[1].enter_url, "http://localhost:7842");
  await run("set-enter-url", "local", "http://127.0.0.1:7900");
  assert.equal(reg().devices[1].enter_url, "http://127.0.0.1:7900");
  assert.equal((await fails("set-enter-url", "local", "http://evil.com")).code, 1);
  assert.equal((await fails("set-enter-url", "nope", "http://127.0.0.1:7900")).code, 1);
  assert.equal(reg().devices[1].enter_url, "http://127.0.0.1:7900");
});

test("pending shows only the hint; approve/deny by the code from the laptop screen", async (t) => {
  const { h, run, fails } = await setup(t);
  assert.match(await run("pending"), /kutilayotgan juftlash yo'q/);
  const a = (await pairPost(h.port, "/fleet/v0/pair/start", { name: "mac" })).json();
  const b = (await pairPost(h.port, "/fleet/v0/pair/start", {})).json();
  const list = await run("pending");
  assert.match(list, /^HINT\s+IP\s+NAME\s+AGE\s+EXPIRES\s+STATUS$/m);
  assert.ok(list.includes(`${a.user_code.slice(0, 2)}**-**${a.user_code.slice(7)}`));
  for (const c of [a.user_code, b.user_code]) {
    assert.ok(!list.includes(c) && !list.includes(c.replace("-", "")), "to'liq kod chiqmasin");
  }
  assert.equal((await fails("approve", a.user_code)).code, 2);                      // --name majburiy
  assert.equal((await fails("approve", "2222-2222", "--name", "mac")).code, 1);     // noto'g'ri kod
  assert.match(await run("approve", a.user_code.toLowerCase(), "--name", "mac", "--enter-url", "http://127.0.0.1:7842"), /Tasdiqlandi: mac/);
  assert.match(await run("deny", b.user_code), /rad etildi/);
  const after = await run("pending");
  assert.match(after, /approved/);
  assert.match(after, /denied/);
});

test("login prints a one-time code from the hub that opens a session", async (t) => {
  const h = await startHub(t);
  const r = await exec(process.execPath, [CLI, "login"], { env: cliEnv(h.files, { CO_FLEET_PORT: String(h.port) }) });
  const code = r.stdout.match(/Kod: ([A-Z2-7]{12})/)[1];
  assert.match(r.stdout, /60 s/);
  assert.equal((await post(h.port, "/fleet/api/login", { code })).status, 204);
  assert.equal((await post(h.port, "/fleet/api/login", { code })).status, 401);
});

test("hub down → clear error, exit 1, registry untouched", async (t) => {
  const f = tmpFiles();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  ensureToken(f.adminTokenFile);
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  await new Promise((r) => srv.close(r));                    // bo'sh port: hech kim tinglamaydi
  for (const args of [["add", "mac"], ["revoke", "mac"], ["set-enter-url", "mac", "http://127.0.0.1:7842"], ["pending"]]) {
    const e = await exec(process.execPath, [CLI, ...args], { env: cliEnv(f, { CO_FLEET_PORT: String(port) }) }).then(() => null, (x) => x);
    assert.ok(e, args.join(" "));
    assert.equal(e.code, 1);
    assert.match(e.stderr, new RegExp(`hub'ga ulanmadi \\(127\\.0\\.0\\.1:${port}, .*hub ishga tushganmi\\?`));
  }
  assert.ok(!fs.existsSync(f.registryFile));
});
