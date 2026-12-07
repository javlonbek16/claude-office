"use strict";
// Fleet juftlash (server/fleet-pair.js): soxta hub (node http, 127.0.0.1) bilan — to'liq oqim (pending, slow_down),
// rad/muddat, yaroqsiz token, mavjud fayl va --force, symlink, redirect'ga ergashmaslik, yaroqsiz hub manzili, 503
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { pair, pairUrls, sanitizeName } = require("../../server/fleet-pair");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "co-fleet-pair-"));
const TOKEN = crypto.randomBytes(32).toString("base64url");
const DEVICE_CODE = crypto.randomBytes(24).toString("base64url");
const START_OK = { status: 200, body: { device_code: DEVICE_CODE, user_code: "ABCD-2345", interval: 5, expires_in: 600, verification_uri: "https://hub.example/pair" } };
const TOKEN_OK = { status: 200, body: { token: TOKEN, device_id: "d_1", name: "lap" } };
const err400 = (error, extra = {}) => ({ status: 400, body: { error, ...extra } });

// Soxta hub: start/poll javoblari ro'yxatdan navbat bilan (oxirgisi takrorlanadi); so'rovlar yoziladi
async function stubHub({ start = [START_OK], poll = [TOKEN_OK] } = {}) {
  const reqs = [];
  const hits = { evil: 0 };
  const take = (list) => (list.length > 1 ? list.shift() : list[0]);
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      reqs.push({ url: req.url, method: req.method, headers: req.headers, body });
      if (req.url === "/evil") { hits.evil++; res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(TOKEN_OK.body)); return; }
      let r = req.url === "/fleet/v0/pair/start" ? take(start) : req.url === "/fleet/v0/pair/poll" ? take(poll) : { status: 404, body: {} };
      if (typeof r === "function") r = r(server.address().port);
      res.writeHead(r.status, { "Content-Type": "application/json", ...(r.headers || {}) });
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  return { reqs, hits, port, hubUrl: `ws://127.0.0.1:${port}/fleet/v0/runner`, close: () => new Promise((r) => server.close(r)) };
}

function harness(extra = {}) {
  const sleeps = [], outs = [], errs = [];
  const dir = tmp();
  return {
    dir, sleeps, outs, errs, tokenFile: path.join(dir, "cfg", "fleet.token"),
    opts: (o) => ({
      name: "lap", tokenFile: path.join(dir, "cfg", "fleet.token"),
      sleep: async (ms) => { sleeps.push(ms); await new Promise((r) => setTimeout(r, 1)); },
      out: (s) => outs.push(s), err: (s) => errs.push(s), ...extra, ...o,
    }),
  };
}

const rejectsCode = (p, code) => assert.rejects(p, (e) => { assert.strictEqual(e.exitCode, code, e.message); return true; });

test("to'liq oqim: pending, pending, slow_down(7) -> 7 s kutish, token 0600 faylda; kod/token ekranda yo'q", async () => {
  const hub = await stubHub({ poll: [err400("authorization_pending"), err400("authorization_pending"), err400("slow_down", { interval: 7 }), TOKEN_OK] });
  const h = harness();
  try {
    const r = await pair(h.opts({ hubUrl: hub.hubUrl }));
    assert.deepStrictEqual(r, { ok: true, deviceId: "d_1", name: "lap" });
    assert.deepStrictEqual(h.sleeps, [5000, 5000, 5000, 7000]);
    const st = fs.lstatSync(h.tokenFile);
    assert.ok(st.isFile());
    assert.strictEqual(st.mode & 0o777, 0o600);
    assert.strictEqual(fs.readFileSync(h.tokenFile, "utf8"), TOKEN + "\n");
    const text = h.outs.concat(h.errs).join("\n");
    assert.match(text, /ABCD-2345/);
    assert.match(text, /node hub\/fleet\/cli\.js approve ABCD-2345 --name lap/);
    assert.ok(!text.includes(TOKEN) && !text.includes(DEVICE_CODE));
    assert.deepStrictEqual(hub.reqs.map((q) => q.url), ["/fleet/v0/pair/start", ...Array(4).fill("/fleet/v0/pair/poll")]);
    for (const q of hub.reqs) {
      assert.strictEqual(q.method, "POST");
      assert.match(q.headers["content-type"], /^application\/json/);
      assert.strictEqual(q.headers.origin, undefined);
    }
    assert.deepStrictEqual(JSON.parse(hub.reqs[0].body), { name: "lap" });
    assert.deepStrictEqual(JSON.parse(hub.reqs[1].body), { device_code: DEVICE_CODE });
    assert.deepStrictEqual(fs.readdirSync(path.dirname(h.tokenFile)), ["fleet.token"]);
  } finally { await hub.close(); }
});

test("access_denied va expired_token -> exitCode 1, fayl yo'q", async () => {
  for (const code of ["access_denied", "expired_token", "invalid_grant"]) {
    const hub = await stubHub({ poll: [err400(code)] });
    const h = harness();
    try {
      await rejectsCode(pair(h.opts({ hubUrl: hub.hubUrl })), 1);
      assert.ok(!fs.existsSync(h.tokenFile));
    } finally { await hub.close(); }
  }
});

test("hub yaroqsiz token qaytarsa — xato, fayl yozilmaydi", async () => {
  const hub = await stubHub({ poll: [{ status: 200, body: { token: "../../etc/x", device_id: "d" } }] });
  const h = harness();
  try {
    await rejectsCode(pair(h.opts({ hubUrl: hub.hubUrl })), 1);
    assert.ok(!fs.existsSync(h.tokenFile));
    assert.deepStrictEqual(fs.existsSync(path.dirname(h.tokenFile)) ? fs.readdirSync(path.dirname(h.tokenFile)) : [], []);
  } finally { await hub.close(); }
});

test("token fayli bor: --force'siz exitCode 2 (o'zgarmaydi, hub'ga so'rov yo'q), --force bilan almashadi", async () => {
  const hub = await stubHub();
  const h = harness();
  try {
    fs.mkdirSync(path.dirname(h.tokenFile), { recursive: true });
    fs.writeFileSync(h.tokenFile, "old\n", { mode: 0o600 });
    await rejectsCode(pair(h.opts({ hubUrl: hub.hubUrl })), 2);
    assert.strictEqual(fs.readFileSync(h.tokenFile, "utf8"), "old\n");
    assert.strictEqual(hub.reqs.length, 0);
    await pair(h.opts({ hubUrl: hub.hubUrl, force: true }));
    assert.strictEqual(fs.readFileSync(h.tokenFile, "utf8"), TOKEN + "\n");
  } finally { await hub.close(); }
});

test("token yo'li symlink: oddiy 0600 fayl bilan almashadi, symlink manzili o'zgarmaydi", async () => {
  const hub = await stubHub();
  const h = harness();
  try {
    fs.mkdirSync(path.dirname(h.tokenFile), { recursive: true });
    const other = path.join(h.dir, "other.txt");
    fs.writeFileSync(other, "orig\n");
    fs.symlinkSync(other, h.tokenFile);
    await rejectsCode(pair(h.opts({ hubUrl: hub.hubUrl })), 2);
    await pair(h.opts({ hubUrl: hub.hubUrl, force: true }));
    const st = fs.lstatSync(h.tokenFile);
    assert.ok(st.isFile() && !st.isSymbolicLink());
    assert.strictEqual(st.mode & 0o777, 0o600);
    assert.strictEqual(fs.readFileSync(h.tokenFile, "utf8"), TOKEN + "\n");
    assert.strictEqual(fs.readFileSync(other, "utf8"), "orig\n");
  } finally { await hub.close(); }
});

test("start'ga 302 — xato, redirect'ga ergashilmaydi", async () => {
  const hub = await stubHub({ start: [(port) => ({ status: 302, headers: { Location: `http://127.0.0.1:${port}/evil` }, body: {} })] });
  const h = harness();
  try {
    await rejectsCode(pair(h.opts({ hubUrl: hub.hubUrl })), 1);
    assert.strictEqual(hub.hits.evil, 0);
    assert.deepStrictEqual(hub.reqs.map((q) => q.url), ["/fleet/v0/pair/start"]);
    assert.ok(!fs.existsSync(h.tokenFile));
  } finally { await hub.close(); }
});

test("yaroqsiz hub manzili -> exitCode 2 (tarmoqsiz)", async () => {
  const h = harness({ fetch: () => { throw new Error("fetch chaqirilmasligi kerak"); } });
  for (const u of ["http://example.com", "ws://example.com", "", undefined, "wss://u:p@hub.example/x"]) {
    await rejectsCode(pair(h.opts({ hubUrl: u })), 2);
  }
});

test("poll'da 503, keyin token — muvaffaqiyat", async () => {
  const hub = await stubHub({ poll: [{ status: 503, body: { error: "busy" } }, TOKEN_OK] });
  const h = harness();
  try {
    const r = await pair(h.opts({ hubUrl: hub.hubUrl }));
    assert.strictEqual(r.ok, true);
    assert.strictEqual(fs.readFileSync(h.tokenFile, "utf8"), TOKEN + "\n");
  } finally { await hub.close(); }
});

test("pairUrls va sanitizeName", () => {
  assert.deepStrictEqual(pairUrls("wss://hub.t.ts.net/fleet/v0/runner?x=1"), {
    start: "https://hub.t.ts.net/fleet/v0/pair/start", poll: "https://hub.t.ts.net/fleet/v0/pair/poll",
  });
  assert.strictEqual(pairUrls("ws://127.0.0.1:9/fleet/v0/runner").start, "http://127.0.0.1:9/fleet/v0/pair/start");
  assert.strictEqual(pairUrls("ws://hub.example/x"), null);
  assert.strictEqual(sanitizeName("  --lap\x1b[31m top\x07  "), "lap[31m top");
  assert.strictEqual(sanitizeName("x".repeat(100)).length, 64);
});
