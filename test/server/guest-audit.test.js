"use strict";
// server/guest-audit.js: mehmon audit izi — hodisa shakllari, maxfiy qiymatlar yozilmasligi, birlashtirish, minut chegarasi,
// fayl xavfsizligi (symlink, 0600, aylantirish), yozish xatosi; auth/ws/poller/index ulanishlari
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { EventEmitter } = require("events");
const { spawnSync } = require("child_process");
const WebSocket = require("ws");
const { createGuestAudit, sidOf } = require("../../server/guest-audit");
const { createAuth, TOKEN_TTL } = require("../../server/auth");
const { attachWs, MAX_PAYLOAD } = require("../../server/ws");
const { createPoller } = require("../../server/state-poller");
const security = require("../../server/security");
const config = require("../../server/config");

const PASS = "parol-audit-9876";
const T0 = Date.parse("2026-12-03T10:00:00.000Z");

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-gaudit-"));
  return { dir, file: path.join(dir, "a", "guest-audit.jsonl"), rm: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const sha8 = (tok) => crypto.createHash("sha256").update(tok).digest("hex").slice(0, 8);

test("guest-audit: har hodisa shakli; ts ISO UTC; ua/origin/req tozalanadi", () => {
  const t = tmp();
  try {
    const a = createGuestAudit({ file: t.file, now: () => T0, warn: () => {} });
    a.record("start", { offices: ["cp-a", "cp-b"], showBranch: false, trustedProxy: true });
    a.record("login_ok", { ip: "1.1.1.1", ua: "Mozilla\u0000\u001b[31m/5.0" + "x".repeat(300), sid: "deadbeef" });
    a.record("login_fail", { ip: "1.1.1.2", ua: "ua", reason: "password", fails: 2 });
    a.record("ws_reject", { ip: "1.1.1.3", code: 403, reason: "origin", sid: "0011aabb", origin: "https://evil.example:8443/path?q=1" });
    a.record("ws_reject", { ip: "1.1.1.4", code: 401, reason: "auth" });
    a.record("ws_close", { ip: "1.1.1.5", sid: "0011aabb", code: 1009, reason: "size" });
    a.record("office_denied", { ip: "1.1.1.6", sid: "0011aabb", req: "cp-secret" });
    a.record("office_denied", { ip: "1.1.1.7", sid: "0011aabb", req: "../../etc/passwd" });
    a.record("token_expired", { ip: "1.1.1.8", sid: "0011aabb", token: "f".repeat(64), password: PASS });
    a.stop();
    const L = readLines(t.file);
    const ts = new Date(T0).toISOString();
    assert.ok(L.every((l) => l.ts === ts && /Z$/.test(l.ts)));
    const by = (ev, ip) => L.find((l) => l.ev === ev && (!ip || l.ip === ip));
    assert.deepStrictEqual(by("start"), { ts, ev: "start", offices: ["cp-a", "cp-b"], showBranch: false, trustedProxy: true });
    const ok = by("login_ok");
    assert.strictEqual(ok.ua.length, 120);
    assert.ok(!/[\u0000-\u001f]/.test(ok.ua), "boshqaruv belgilari yo'q");
    assert.deepStrictEqual(by("login_fail"), { ts, ev: "login_fail", ip: "1.1.1.2", ua: "ua", reason: "password", fails: 2 });
    assert.deepStrictEqual(by("ws_reject", "1.1.1.3"), { ts, ev: "ws_reject", ip: "1.1.1.3", sid: "0011aabb", code: 403, reason: "origin", origin: "evil.example:8443" });
    assert.deepStrictEqual(by("ws_reject", "1.1.1.4"), { ts, ev: "ws_reject", ip: "1.1.1.4", code: 401, reason: "auth" });
    assert.deepStrictEqual(by("ws_close"), { ts, ev: "ws_close", ip: "1.1.1.5", sid: "0011aabb", code: 1009, reason: "size" });
    assert.strictEqual(by("office_denied", "1.1.1.6").req, "cp-secret");
    assert.deepStrictEqual(by("office_denied", "1.1.1.7"), { ts, ev: "office_denied", ip: "1.1.1.7", sid: "0011aabb", req: "-", len: 16 });
    // allowlist: noma'lum maydonlar (token, password) yozilmaydi
    assert.deepStrictEqual(by("token_expired"), { ts, ev: "token_expired", ip: "1.1.1.8", sid: "0011aabb" });
    const raw = fs.readFileSync(t.file, "utf8");
    assert.ok(!raw.includes(PASS) && !raw.includes("f".repeat(64)));
  } finally { t.rm(); }
});

test("guest-audit: birlashtirish — bir xil (ev, ip, reason, code) bitta qator n bilan; oyna yopilganda va stop'da", () => {
  const t = tmp();
  let now = T0;
  try {
    const a = createGuestAudit({ file: t.file, now: () => now, coalesceMs: 10000, warn: () => {} });
    for (let i = 0; i < 3; i++) a.record("ws_reject", { ip: "2.2.2.2", code: 401, reason: "auth" });
    a.record("ws_reject", { ip: "2.2.2.2", code: 429, reason: "per_ip" });
    assert.deepStrictEqual(readLines(t.file), [], "oyna ochiq — hali yozilmagan");
    now += 10001;
    a.record("ws_reject", { ip: "2.2.2.2", code: 401, reason: "auth" }); // yangi oyna; eskisi yopiladi
    let L = readLines(t.file);
    assert.strictEqual(L.length, 2);
    assert.strictEqual(L.find((l) => l.code === 401).n, 3);
    assert.strictEqual(L.find((l) => l.code === 429).n, undefined, "bitta hodisa — n yo'q");
    a.record("ws_reject", { ip: "2.2.2.2", code: 401, reason: "auth" });
    a.stop();
    L = readLines(t.file);
    assert.strictEqual(L.length, 3);
    assert.strictEqual(L[2].n, 2, "stop kutilayotganni yozadi");
    a.record("ws_reject", { ip: "3.3.3.3", code: 401, reason: "auth" });
    a.flush();
    assert.strictEqual(readLines(t.file).length, 3, "stop'dan keyin yozilmaydi");
  } finally { t.rm(); }
});

test("guest-audit: oyna taymer bilan ham yopiladi (yangi hodisasiz)", async () => {
  const t = tmp();
  try {
    const a = createGuestAudit({ file: t.file, coalesceMs: 30, warn: () => {} });
    a.record("ws_reject", { ip: "2.2.2.3", code: 401, reason: "auth" });
    a.record("ws_reject", { ip: "2.2.2.3", code: 401, reason: "auth" });
    await new Promise((r) => setTimeout(r, 120));
    assert.deepStrictEqual(readLines(t.file).map((l) => l.n), [2]);
    a.stop();
  } finally { t.rm(); }
});

test("guest-audit: minutiga 600 dan ortiq qator tashlanadi, keyingi minutda {ev:dropped, n}", () => {
  const t = tmp();
  let now = T0;
  try {
    const a = createGuestAudit({ file: t.file, now: () => now, coalesceMs: 10000, warn: () => {} });
    for (let i = 0; i < 700; i++) a.record("login_fail", { ip: `10.0.${i >> 8}.${i & 255}`, ua: "x", reason: "password", fails: 1 });
    a.flush();
    assert.strictEqual(readLines(t.file).length, 600);
    now += 60 * 1000;
    a.record("login_ok", { ip: "9.9.9.9", ua: "x", sid: "abcdef01" });
    a.flush();
    const L = readLines(t.file);
    assert.strictEqual(L.length, 602);
    assert.deepStrictEqual(L[600], { ts: new Date(now).toISOString(), ev: "dropped", n: 100 });
    assert.strictEqual(L[601].ev, "login_ok");
    a.stop();
  } finally { t.rm(); }
});

test("guest-audit: dropped stop'da ham chiqadi", () => {
  const t = tmp();
  try {
    const a = createGuestAudit({ file: t.file, now: () => T0, maxLinesPerMin: 2, warn: () => {} });
    for (let i = 0; i < 5; i++) a.record("ws_reject", { ip: `10.1.0.${i}`, code: 401, reason: "auth" });
    a.stop();
    const L = readLines(t.file);
    assert.strictEqual(L.length, 3);
    assert.deepStrictEqual(L[2], { ts: new Date(T0).toISOString(), ev: "dropped", n: 3 });
  } finally { t.rm(); }
});

test("guest-audit: fayl symlink — yozilmaydi (nishon o'zgarmaydi), bitta warn", () => {
  const t = tmp();
  try {
    const target = path.join(t.dir, "target.txt");
    fs.writeFileSync(target, "asl\n");
    fs.mkdirSync(path.dirname(t.file), { recursive: true });
    fs.symlinkSync(target, t.file);
    const warns = [];
    const a = createGuestAudit({ file: t.file, now: () => T0, warn: (m) => warns.push(m) });
    a.record("start", { offices: [], showBranch: false, trustedProxy: false });
    a.record("login_ok", { ip: "1.1.1.1", ua: "x", sid: "abcdef01" });
    a.stop();
    assert.strictEqual(fs.readFileSync(target, "utf8"), "asl\n");
    assert.ok(fs.lstatSync(t.file).isSymbolicLink());
    assert.strictEqual(warns.length, 1);
    assert.match(warns[0], /symlink/);
  } finally { t.rm(); }
});

test("guest-audit: papka 0700, fayl 0600; aylantirishdan keyin .1 ham 0600", () => {
  const t = tmp();
  try {
    const a = createGuestAudit({ file: t.file, now: () => T0, coalesceMs: 0, maxBytes: 300, warn: () => {} });
    for (let i = 0; i < 10; i++) { a.record("ws_reject", { ip: `10.2.0.${i}`, code: 401, reason: "auth" }); a.flush(); }
    a.stop();
    assert.strictEqual(fs.statSync(path.dirname(t.file)).mode & 0o777, 0o700);
    assert.strictEqual(fs.statSync(t.file).mode & 0o777, 0o600);
    assert.ok(fs.existsSync(`${t.file}.1`), "aylantirildi");
    assert.strictEqual(fs.statSync(`${t.file}.1`).mode & 0o777, 0o600);
    assert.ok(fs.statSync(t.file).size <= 300);
    // oldindan boshqa huquq bilan turgan fayl ham 0600 ga tushadi
    fs.chmodSync(t.file, 0o644);
    const b = createGuestAudit({ file: t.file, now: () => T0, warn: () => {} });
    b.record("start", { offices: [], showBranch: false, trustedProxy: false });
    b.stop();
    assert.strictEqual(fs.statSync(t.file).mode & 0o777, 0o600);
  } finally { t.rm(); }
});

test("guest-audit: yozish xatosi (papka yozilmaydi) — throw yo'q, bitta warn", { skip: process.getuid && process.getuid() === 0 ? "root" : false }, () => {
  const t = tmp();
  try {
    const ro = path.join(t.dir, "ro");
    fs.mkdirSync(ro, { mode: 0o500 });
    const warns = [];
    const a = createGuestAudit({ file: path.join(ro, "sub", "g.jsonl"), now: () => T0, coalesceMs: 0, warn: (m) => warns.push(m) });
    assert.doesNotThrow(() => {
      a.record("start", { offices: [], showBranch: false, trustedProxy: false });
      for (let i = 0; i < 5; i++) { a.record("ws_reject", { ip: `10.3.0.${i}`, code: 401, reason: "auth" }); a.flush(); }
      a.stop();
    });
    assert.strictEqual(warns.length, 1);
    assert.match(warns[0], /EACCES/);
    fs.chmodSync(ro, 0o700);
  } finally { t.rm(); }
});

test("guest-audit: egasi rejimi (guest:false) — hech narsa yozmaydi", () => {
  const t = tmp();
  try {
    const a = createGuestAudit({ guest: false, file: t.file, now: () => T0 });
    a.record("start", { offices: [], showBranch: false, trustedProxy: false });
    a.record("login_ok", { ip: "1.1.1.1", ua: "x", sid: "abcdef01" });
    a.flush();
    a.stop();
    assert.ok(!fs.existsSync(path.dirname(t.file)));
  } finally { t.rm(); }
});

// --- auth.js ulanishi ---

function fakeReq(ip, { url = "/login", method = "POST", headers = {} } = {}) {
  return Object.assign(new EventEmitter(), { method, url, headers: { "user-agent": "TestUA/1.0", ...headers }, socket: { remoteAddress: ip }, resume() {}, destroy() {} });
}
function fakeLogin(auth, ip, p) {
  return new Promise((resolve) => {
    const req = fakeReq(ip);
    const out = { status: 0, headers: {} };
    const res = Object.assign(new EventEmitter(), {
      setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; },
      writeHead: (st, h = {}) => { out.status = st; for (const k of Object.keys(h)) out.headers[k.toLowerCase()] = h[k]; },
      end: () => resolve(out),
    });
    auth.guestGate(req, res, new URL("http://x/login"));
    req.emit("data", `p=${encodeURIComponent(p)}`);
    req.emit("end");
  });
}

test("auth: login_ok (sid = sha256 prefiksi), login_fail password/locked/global_limit, token_expired; maxfiy qiymat yo'q", async () => {
  const t = tmp();
  let now = T0;
  try {
    const audit = createGuestAudit({ file: t.file, now: () => now, coalesceMs: 0, warn: () => {} });
    const auth = createAuth({ password: PASS, trustedProxies: [], loginFile: "/nonexistent", log: () => {}, delayMs: 0, now: () => now, globalPerMin: 1e9, globalDelayMs: 0, audit });
    const ok = await fakeLogin(auth, "5.5.5.1", PASS);
    assert.strictEqual(ok.status, 303);
    const tok = /co_guest=([a-f0-9]{64})/.exec(ok.headers["set-cookie"])[1];
    const tok2 = /co_guest=([a-f0-9]{64})/.exec((await fakeLogin(auth, "5.5.5.3", PASS)).headers["set-cookie"])[1];
    for (let i = 0; i < 5; i++) assert.strictEqual((await fakeLogin(auth, "5.5.5.2", "wrong-pass")).status, 401);
    assert.strictEqual((await fakeLogin(auth, "5.5.5.2", PASS)).status, 429);
    // token muddati o'tdi
    now += TOKEN_TTL + 1;
    assert.strictEqual(auth.guestAuthed(fakeReq("5.5.5.1", { url: "/", method: "GET", headers: { cookie: `co_guest=${tok}` } })), false);
    audit.flush();
    const L = readLines(t.file);
    const raw = fs.readFileSync(t.file, "utf8");
    for (const secret of [PASS, tok, tok2, `co_guest=${tok}`, "wrong-pass"]) assert.ok(!raw.includes(secret), secret);
    const okLine = L.find((l) => l.ev === "login_ok");
    assert.deepStrictEqual(okLine, { ts: new Date(T0).toISOString(), ev: "login_ok", ip: "5.5.5.1", ua: "TestUA/1.0", sid: sha8(tok) });
    assert.strictEqual(okLine.sid, sidOf(tok));
    const fails = L.filter((l) => l.ev === "login_fail" && l.reason === "password");
    assert.deepStrictEqual(fails.map((l) => l.fails), [1, 2, 3, 4, 5]);
    assert.deepStrictEqual(L.find((l) => l.reason === "locked"), { ts: new Date(T0).toISOString(), ev: "login_fail", ip: "5.5.5.2", ua: "TestUA/1.0", reason: "locked", fails: 5 });
    // o'z so'rovida aniqlangan — ip bilan; boshqa so'rov paytida tozalangan — ip "-"
    assert.deepStrictEqual(L.filter((l) => l.ev === "token_expired"), [
      { ts: new Date(now).toISOString(), ev: "token_expired", ip: "5.5.5.1", sid: sha8(tok) },
      { ts: new Date(now).toISOString(), ev: "token_expired", ip: "-", sid: sha8(tok2) },
    ]);
    audit.stop();

    // umumiy limit tugagan paytdagi noto'g'ri parol — reason global_limit
    const t2 = tmp();
    try {
      const a2 = createGuestAudit({ file: t2.file, now: () => now, coalesceMs: 0, warn: () => {} });
      const auth2 = createAuth({ password: PASS, trustedProxies: [], loginFile: "/nonexistent", log: () => {}, delayMs: 0, now: () => now, globalPerMin: 1, globalDelayMs: 0, audit: a2 });
      await fakeLogin(auth2, "6.6.6.1", "wrong-pass");
      await fakeLogin(auth2, "6.6.6.2", "wrong-pass");
      a2.stop();
      assert.deepStrictEqual(readLines(t2.file).map((l) => l.reason), ["password", "global_limit"]);
    } finally { t2.rm(); }
  } finally { t.rm(); }
});

// --- ws.js ulanishi ---

async function startWs(opts = {}) {
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const poller = { subscribe() {}, unsubscribe() {}, setVisible: async () => {} };
  const ws = attachWs({
    server, guest: true, guestAuthed: (req) => /co_guest=/.test(req.headers.cookie || ""), owner: false, home: "/home/u", poller, actions: {},
    notifs: { items: () => [] }, makeMirror: () => ({ close: async () => {} }), warn: () => {}, port,
    clientIp: (req) => security.clientIp(req, { trustProxy: ["127.0.0.1", "::1"] }), ...opts,
  });
  const socks = [];
  const open = (ip, { origin = `http://127.0.0.1:${port}`, cookie } = {}) => new Promise((resolve) => {
    const headers = { "X-Forwarded-For": ip, ...(cookie ? { Cookie: cookie } : {}) };
    const sock = new WebSocket(`ws://127.0.0.1:${port}/`, { origin, headers });
    socks.push(sock);
    sock.on("message", () => {});
    sock.on("error", () => {});
    sock.on("open", () => resolve({ sock, res: "open" }));
    sock.on("unexpected-response", (req, res) => { res.resume(); resolve({ sock, res: res.statusCode }); });
  });
  const close = () => {
    for (const s of socks) s.terminate();
    for (const c of ws.clients) c.ws.terminate();
    ws.wss.close();
    server.close();
  };
  return { open, close, clients: ws.clients };
}
const until = async (cond) => {
  for (const end = Date.now() + 3000; !cond(); await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) throw new Error("until: vaqt tugadi");
  }
};

test("ws: 401/403/429/503 rad etishlar va 1008/1009 yopilishlar audit'ga; cookie/token yozilmaydi", async () => {
  const t = tmp();
  let now = T0;
  const audit = createGuestAudit({ file: t.file, now: () => now, coalesceMs: 0, warn: () => {} });
  const tok = crypto.randomBytes(32).toString("hex");
  const cookie = `co_guest=${tok}`;
  const { open, close } = await startWs({ audit, maxGuests: 4, now: () => now });
  try {
    assert.strictEqual((await open("7.7.7.1")).res, 401);
    assert.strictEqual((await open("7.7.7.2", { cookie, origin: "https://evil.example/x" })).res, 403);
    for (let i = 0; i < 3; i++) assert.strictEqual((await open("7.7.7.3", { cookie })).res, "open");
    assert.strictEqual((await open("7.7.7.3", { cookie })).res, 429);
    const big = await open("7.7.7.4", { cookie });
    assert.strictEqual(big.res, "open");
    assert.strictEqual((await open("7.7.7.5", { cookie })).res, 503);
    // 1009: katta xabar
    let code = null;
    big.sock.on("close", (c) => { code = c; });
    big.sock.send("x".repeat(MAX_PAYLOAD + 1));
    await until(() => code !== null);
    assert.strictEqual(code, 1009);
    // 1008: xabar oqimi
    const rateSock = (await open("7.7.7.6", { cookie })).sock;
    let rcode = null;
    rateSock.on("close", (c) => { rcode = c; });
    const vis = JSON.stringify({ t: "visibility", hidden: false });
    for (let i = 0; i < 300; i++) rateSock.send(vis);
    await until(() => rcode !== null);
    assert.strictEqual(rcode, 1008);
    audit.stop();
    const L = readLines(t.file);
    const raw = fs.readFileSync(t.file, "utf8");
    assert.ok(!raw.includes(tok), "token yozilmaydi");
    const sid = sha8(tok);
    const ts = new Date(T0).toISOString();
    assert.deepStrictEqual(L.find((l) => l.code === 401), { ts, ev: "ws_reject", ip: "7.7.7.1", code: 401, reason: "auth" });
    assert.deepStrictEqual(L.find((l) => l.code === 403), { ts, ev: "ws_reject", ip: "7.7.7.2", sid, code: 403, reason: "origin", origin: "evil.example" });
    assert.deepStrictEqual(L.find((l) => l.code === 429), { ts, ev: "ws_reject", ip: "7.7.7.3", sid, code: 429, reason: "per_ip" });
    assert.deepStrictEqual(L.find((l) => l.code === 503), { ts, ev: "ws_reject", ip: "7.7.7.5", sid, code: 503, reason: "max_guests" });
    assert.deepStrictEqual(L.find((l) => l.code === 1009), { ts, ev: "ws_close", ip: "7.7.7.4", sid, code: 1009, reason: "size" });
    assert.deepStrictEqual(L.filter((l) => l.code === 1008), [{ ts, ev: "ws_close", ip: "7.7.7.6", sid, code: 1008, reason: "rate" }]);
  } finally { close(); t.rm(); }
});

test("ws: egasi rejimidagi 403 audit'ga yozilmaydi", async () => {
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const calls = [];
  const ws = attachWs({
    server, guest: false, guestAuthed: () => false, owner: false, home: "/home/u", poller: { subscribe() {}, unsubscribe() {} }, actions: {},
    notifs: { items: () => [] }, makeMirror: () => ({ close: async () => {} }), warn: () => {}, port, audit: { record: (...a) => calls.push(a) },
  });
  try {
    const res = await new Promise((resolve) => {
      const sock = new WebSocket(`ws://127.0.0.1:${port}/`, { origin: "https://evil.example" });
      sock.on("error", () => {});
      sock.on("unexpected-response", (req, r) => { r.resume(); resolve(r.statusCode); });
    });
    assert.strictEqual(res, 403);
    assert.deepStrictEqual(calls, []);
  } finally { ws.wss.close(); server.close(); }
});

// --- state-poller ulanishi ---

test("poller: mehmon ruxsat etilmagan ofisni so'rasa onGuestDenied; ruxsat etilgani va egasi — yo'q", async () => {
  const denied = [];
  const source = { listOffices: async () => ["cp-a", "cp-b"], fetchStates: async (l) => Object.fromEntries(l.map((s) => [s, { sess: s, agents: [], services: [] }])) };
  const poller = createPoller({ source, guestOffices: ["cp-a"], onGuestDenied: (c, s) => denied.push([c.id, s]), warn: () => {} });
  const g = { id: "g", guest: true, ws: { readyState: 1, send() {} }, visible: false };
  const o = { id: "o", guest: false, ws: { readyState: 1, send() {} }, visible: false };
  await poller.subscribe(g, "cp-a");
  await poller.subscribe(g, "cp-b");
  await poller.subscribe(g, null);
  await poller.subscribe(o, "cp-b");
  poller.unsubscribe(g);
  poller.unsubscribe(o);
  assert.deepStrictEqual(denied, [["g", "cp-b"]]);
});

// --- index.js ulanishi (bola jarayon, port 0) ---

function runIndex(env) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "co-gaudit-home-"));
  const file = path.join(home, "audit", "g.jsonl");
  try {
    const INDEX = path.join(__dirname, "../../server/index.js");
    const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(INDEX)}); setTimeout(() => process.kill(process.pid, "SIGTERM"), 300);`], {
      env: { PATH: process.env.PATH, HOME: home, OFFICE_PORT: "0", OFFICE_GUEST_AUDIT: file, ...env }, encoding: "utf8", timeout: 10000,
    });
    return { r, lines: readLines(file), exists: fs.existsSync(file) };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

test("index: mehmon serveri ishga tushishda start yozadi; egasi serveri faylni yaratmaydi", () => {
  const g = runIndex({ OFFICE_GUEST: "1", OFFICE_PASSWORD: PASS, OFFICE_GUEST_OFFICES: "cp-a,cp-b", OFFICE_TRUSTED_PROXY: "127.0.0.1" });
  assert.strictEqual(g.r.status, 128 + 15, g.r.stderr);
  assert.strictEqual(g.lines.length, 1);
  assert.deepStrictEqual({ ...g.lines[0], ts: "-" }, { ts: "-", ev: "start", offices: ["cp-a", "cp-b"], showBranch: false, trustedProxy: true });
  assert.ok(!JSON.stringify(g.lines).includes(PASS));
  const o = runIndex({});
  assert.strictEqual(o.exists, false);
});

test("config: guest-audit fayli OFFICE_GUEST_AUDIT dan", () => {
  assert.ok(config); // config yuklanadi (OFFICE_GUEST o'rnatilmagan)
  const { execFileSync } = require("child_process");
  const env = { ...process.env, OFFICE_GUEST_AUDIT: "/tmp/x-audit.jsonl" };
  delete env.OFFICE_GUEST;
  const out = execFileSync(process.execPath, ["-p", `require(${JSON.stringify(path.join(__dirname, "../../server/guest-audit"))}).GUEST_AUDIT_FILE`], { env }).toString().trim();
  assert.strictEqual(out, "/tmp/x-audit.jsonl");
});

test("guest-audit: ko'p IP'li flood — pending ≤ maxPending (2000), ortig'i dropped'ga sanaladi", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-gaudit-p-"));
  const file = path.join(dir, "a", "g.jsonl");
  let t = Date.UTC(2026, 11, 3, 12, 0, 0);
  const a = createGuestAudit({ file, now: () => t, warn: () => {} });
  for (let i = 0; i < 5000; i++) a.record("ws_reject", { ip: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, code: 401, reason: "auth" });
  const st = a.stats();
  assert.ok(st.pending <= 2000, `pending ${st.pending}`);
  assert.strictEqual(st.dropped, 3000);
  t += 61000;
  a.stop();
  const out = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const dropped = out.filter((x) => x.ev === "dropped").reduce((s, x) => s + x.n, 0);
  assert.ok(dropped >= 3000, `dropped ${dropped}`);
  fs.rmSync(dir, { recursive: true, force: true });
});
