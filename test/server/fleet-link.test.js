"use strict";
// Fleet v0 runner (server/fleet-link.js): soxta hub (haqiqiy `ws` serveri, 127.0.0.1) bilan — ishga tushish shartlari,
// hello, allowlist (pane/yo'l yo'q), mint_login (enter on/off, ofis, limit, bildirishnoma), chiquvchi limit,
// qayta ulanish, noma'lum kadr, 4401
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const { createFleetLink, buildState, backoffDelay, hubUrlOk, MAX_FRAME } = require("../../server/fleet-link");
const { sleep } = require("./helpers");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "co-fleet-"));
const TOKEN = crypto.randomBytes(32).toString("base64url");

function tokenFile(dir, { tok = TOKEN, mode = 0o600 } = {}) {
  const f = path.join(dir, "fleet.token");
  fs.writeFileSync(f, tok + "\n", { mode });
  fs.chmodSync(f, mode);
  return f;
}

// Soxta poller: ofislar va ichki holat (agentId, pane, dir, ... — runtime snapshot kabi). change() — obunachilarga signal
function fakePoller(states) {
  let cur = states;
  const subs = new Set();
  return {
    subs,
    offices: () => Object.keys(cur),
    stateOf: (s) => cur[s] || null,
    subscribe(c) { subs.add(c); },
    unsubscribe(c) { subs.delete(c); },
    set(next) { cur = next; for (const c of subs) c.ws.send("{}"); },
  };
}

const AG = (n, extra = {}) => ({
  agentId: `a_${String(n).padStart(16, "0")}`, role: `role-${n}`, state: "busy", model: "opus", pane: `%${n}`,
  when: "1m", what: "/home/u/secret/path yozmoqda", tokens: { today: 5 }, helpers: [{ id: "h" }], permission: { prompt: "rm -rf" }, ...extra,
});
const STATES = { "cp-alpha": { sess: "cp-alpha", repo: "alpha", dir: "/home/u/alpha", branch: "main", agents: [AG(1), AG(2, { state: "weird" })], services: [{ pane: "%9" }] } };

// Soxta hub: ulanishlar, kelgan kadrlar (vaqti bilan), sarlavhalar
async function startHub({ verify } = {}) {
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0, verifyClient: verify });
  await new Promise((r) => wss.on("listening", r));
  const hub = { wss, conns: [], frames: [], headers: [] };
  wss.on("connection", (sock, req) => {
    hub.conns.push(sock);
    hub.headers.push(req.headers);
    sock.on("message", (d) => hub.frames.push({ at: Date.now(), m: JSON.parse(String(d)), raw: String(d) }));
  });
  hub.url = `ws://127.0.0.1:${wss.address().port}/fleet/v0/runner`;
  hub.of = (t) => hub.frames.filter((f) => f.m.t === t).map((f) => f.m);
  hub.close = () => new Promise((r) => { for (const c of wss.clients) c.terminate(); wss.close(r); });
  return hub;
}

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await sleep(20); }
  assert.fail("kutilgan holat bo'lmadi");
}

function link(hub, dir, opts = {}) {
  const logs = [];
  const notes = [];
  const l = createFleetLink({
    hubUrl: hub.url, tokenFile: tokenFile(dir), runnerVersion: "0.1.0", poller: opts.poller || fakePoller(STATES),
    owner: { mintCode: () => "c".repeat(32) }, notify: (x) => notes.push(x), backoff: () => 100, dupHold: 150, tokenCheck: 50, revokedRetry: 60000,
    warn: (s) => logs.push(String(s)), info: (s) => logs.push(String(s)), ...opts,
  });
  return { l, logs, notes };
}

test("ishga tushmaydi: hubUrl yo'q, huquqlar noto'g'ri, format noto'g'ri, ochiq ws:// yoki http://", () => {
  const dir = tmp();
  try {
    const logs = [];
    const base = { poller: fakePoller({}), warn: (s) => logs.push(s), info: (s) => logs.push(s) };
    assert.strictEqual(createFleetLink({ ...base, hubUrl: "", tokenFile: tokenFile(dir) }), null);
    const f = tokenFile(dir, { mode: 0o644 });
    assert.strictEqual(createFleetLink({ ...base, hubUrl: "wss://h.ts.net/x", tokenFile: f }), null);
    assert.strictEqual(createFleetLink({ ...base, hubUrl: "wss://h.ts.net/x", tokenFile: tokenFile(dir, { tok: "a".repeat(64) }) }), null, "base64url 43 belgi");
    const link = path.join(dir, "link.token");
    fs.symlinkSync(tokenFile(dir), link);
    assert.strictEqual(createFleetLink({ ...base, hubUrl: "wss://h.ts.net/x", tokenFile: link }), null, "symlink");
    assert.strictEqual(createFleetLink({ ...base, hubUrl: "ws://100.64.0.5:7841/x", tokenFile: tokenFile(dir) }), null, "tailnet'da ochiq ws:// yo'q");
    assert.strictEqual(createFleetLink({ ...base, hubUrl: "http://127.0.0.1:7841/x", tokenFile: tokenFile(dir) }), null);
    assert.ok(hubUrlOk("ws://127.0.0.1:7841/fleet/v0/runner"));
    assert.ok(hubUrlOk("wss://hub.tail.ts.net/fleet/v0/runner"));
    assert.strictEqual(hubUrlOk("wss://u:p@hub.ts.net/"), null);
    assert.ok(!logs.join("\n").includes(TOKEN), "token log'ga tushmaydi");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("hello birinchi kadr (enterUrl yo'q), Bearer sarlavhada; fleet-state allowlist — pane/yo'l/matn yo'q", async () => {
  const dir = tmp();
  const hub = await startHub();
  const { l } = link(hub, dir);
  try {
    l.start();
    await until(() => hub.of("fleet-state").some((s) => s.offices.length && s.offices[0].agents.length));
    assert.strictEqual(hub.headers[0].authorization, `Bearer ${TOKEN}`);
    assert.ok(!hub.headers[0].host.includes(TOKEN));
    assert.deepStrictEqual(hub.frames[0].m, { t: "hello", v: 3, proto: "fleet/0", runnerVersion: "0.1.0", enter: false });
    const st = hub.of("fleet-state").find((s) => s.offices.length && s.offices[0].agents.length);
    assert.deepStrictEqual(st.offices, [{
      office: "cp-alpha", name: "alpha", agents: [
        { agentId: "a_0000000000000001", role: "role-1", status: "busy", model: "opus" },
        { agentId: "a_0000000000000002", role: "role-2", status: "off", model: "opus" },
      ],
    }]);
    for (const f of hub.frames) {
      assert.ok(!/pane|%\d|\/home\/|secret|rm -rf|helpers|branch|tokens/.test(f.raw), `allowlist buzildi: ${f.raw}`);
    }
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("holat o'zgarsa debounce bilan yangi fleet-state; o'zgarmasa takror yuborilmaydi; ≤2 kadr/s", async () => {
  const dir = tmp();
  const hub = await startHub();
  const poller = fakePoller(STATES);
  const { l } = link(hub, dir, { poller });
  try {
    l.start();
    await until(() => hub.of("fleet-state").some((s) => s.offices.length && s.offices[0].agents.length));
    const n = hub.of("fleet-state").length;
    poller.set(STATES); // o'zgarishsiz signal
    await sleep(1300);
    assert.strictEqual(hub.of("fleet-state").length, n, "o'zgarmagan holat takror ketmaydi");
    poller.set({ ...STATES, "cp-beta": { agents: [AG(3, { state: "waiting" })] } });
    poller.set({ ...STATES, "cp-beta": { agents: [AG(3, { state: "idle" })] } });
    await until(() => hub.of("fleet-state").some((s) => s.offices.length === 2));
    const last = hub.of("fleet-state").at(-1);
    assert.strictEqual(last.offices[1].agents[0].status, "idle");
    assert.ok(poller.subs.size >= 3, "har ofisga virtual obunachi + ildiz");
    const at = hub.frames.map((f) => f.at);
    for (let i = 2; i < at.length; i++) assert.ok(at[i] - at[i - 2] >= 1000, "1 s oynada 2 tadan ko'p kadr yo'q");
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  assert.strictEqual(poller.subs.size, 0, "to'xtaganda virtual obunachilar olib tashlanadi");
});

test("mint_login: sukut (enter o'chiq) — err disabled, kod yaratilmaydi", async () => {
  const dir = tmp();
  const hub = await startHub();
  let minted = 0;
  const { l, notes } = link(hub, dir, { owner: { mintCode: () => { minted++; return "c".repeat(32); } } });
  try {
    l.start();
    await until(() => hub.frames.length >= 1);
    hub.conns[0].send(JSON.stringify({ t: "mint_login", reqId: "r1", office: "cp-alpha" }));
    await until(() => hub.of("login").length === 1);
    assert.deepStrictEqual(hub.of("login")[0], { t: "login", reqId: "r1", err: "disabled" });
    assert.strictEqual(minted, 0);
    assert.strictEqual(notes.length, 0);
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("mint_login: enter=1 — kod, lokal log (kodsiz), UI bildirishnoma; noma'lum ofis, yaroqsiz reqId, ≤5/daq", async () => {
  const dir = tmp();
  const hub = await startHub();
  let i = 0;
  const { l, logs, notes } = link(hub, dir, { enter: true, owner: { mintCode: () => (++i).toString(16).padStart(32, "f") } });
  try {
    l.start();
    await until(() => hub.frames.length >= 1);
    assert.strictEqual(hub.frames[0].m.enter, true);
    const send = (m) => hub.conns[0].send(JSON.stringify(m));
    send({ t: "mint_login", reqId: "r1", office: "cp-alpha" });
    await until(() => hub.of("login").length === 1);
    const code = hub.of("login")[0].code;
    assert.match(code, /^[0-9a-f]{32}$/);
    assert.ok(logs.some((s) => /mint_login office=cp-alpha reqId=r1/.test(s)));
    assert.ok(!logs.join("\n").includes(code), "kod log'ga yozilmaydi");
    assert.strictEqual(notes.length, 1);
    assert.strictEqual(notes[0].office, "cp-alpha");
    assert.ok(!JSON.stringify(notes).includes(code));
    send({ t: "mint_login", reqId: "r2", office: "cp-begona" });
    send({ t: "mint_login", reqId: "bad id!", office: "cp-alpha" });
    await until(() => hub.of("login").length === 2);
    assert.deepStrictEqual(hub.of("login")[1], { t: "login", reqId: "r2", err: "office" });
    await sleep(1100); // kiruvchi limit (5/s) ga tushmaslik uchun
    for (let k = 3; k <= 7; k++) send({ t: "mint_login", reqId: `r${k}`, office: "cp-alpha" });
    await until(() => hub.of("login").length === 7, 6000);
    const res = hub.of("login").slice(2);
    assert.strictEqual(res.filter((m) => m.code).length, 4, "daqiqasiga jami 5 ta kod");
    assert.deepStrictEqual(res.at(-1), { t: "login", reqId: "r7", err: "rate" });
    assert.ok(!hub.of("login").some((m) => m.reqId === "bad id!"), "yaroqsiz reqId — javobsiz");
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("noma'lum va buzilgan kadrlar e'tiborsiz qoldiriladi va log'ga yoziladi, ulanish uzilmaydi", async () => {
  const dir = tmp();
  const hub = await startHub();
  const { l, logs } = link(hub, dir);
  try {
    l.start();
    await until(() => hub.frames.length >= 1);
    hub.conns[0].send(JSON.stringify({ t: "exec", cmd: "rm -rf /" }));
    hub.conns[0].send("{buzuq");
    hub.conns[0].send(JSON.stringify({ t: "input", data: "x" }));
    await until(() => logs.filter((s) => /e'tiborsiz/.test(s)).length >= 3);
    assert.ok(logs.some((s) => /t=exec/.test(s)));
    assert.ok(l.connected());
    assert.strictEqual(hub.of("login").length, 0);
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("qayta ulanish: oddiy uzilishda backoff bilan tez, 4409 da dupHold dan keyin qayta ulanadi", async () => {
  const dir = tmp();
  const hub = await startHub();
  const { l, logs } = link(hub, dir);
  try {
    l.start();
    await until(() => hub.conns.length === 1);
    hub.conns[0].terminate();
    await until(() => hub.conns.length === 2, 4000);
    hub.conns[1].close(4409);
    await until(() => logs.some((s) => /4409.*ikki mashinada/.test(s)));
    await until(() => hub.conns.length === 3, 4000);
    await until(() => hub.frames.filter((f) => f.m.t === "hello").length === 3);
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("4409: dupHold tugamaguncha qayta urinmaydi", async () => {
  const dir = tmp();
  const hub = await startHub();
  const { l, logs } = link(hub, dir, { dupHold: 60000 });
  try {
    l.start();
    await until(() => hub.conns.length === 1);
    hub.conns[0].close(4409);
    await until(() => logs.some((s) => /4409.*1 daq dan keyin/.test(s)));
    await sleep(500);
    assert.strictEqual(hub.conns.length, 1, "4409 dan keyin darhol qayta ulanmasligi kerak");
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("401 va 4401: revokedRetry gacha qayta urinmaydi (bitta warn), token fayli o'zgarsa darhol ulanadi", async () => {
  const dir = tmp();
  let reject = true;
  const hub = await startHub({ verify: (_info, cb) => (reject ? cb(false, 401) : cb(true)) });
  const { l, logs } = link(hub, dir);
  const tok = () => crypto.randomBytes(32).toString("base64url");
  const stopWarns = () => logs.filter((s) => /almashtirilsa darhol/.test(s)).length;
  try {
    l.start();
    await until(() => stopWarns() === 1);
    await sleep(400);                                   // tokenCheck=50 ms: bir necha tekshiruv o'tadi
    assert.strictEqual(logs.filter((s) => /Unexpected server response: 401/.test(s)).length, 1, "401 dan keyin shu token bilan qayta urinmaydi");
    assert.strictEqual(stopWarns(), 1);
    reject = false;
    const t2 = tok();
    tokenFile(dir, { tok: t2 });
    await until(() => hub.conns.length === 1);
    assert.strictEqual(hub.headers.at(-1).authorization, `Bearer ${t2}`);
    assert.ok(logs.some((s) => /token fayli yangilandi/.test(s)));
    hub.conns[0].close(4401);
    await until(() => stopWarns() === 2 && logs.some((s) => /4401/.test(s)));
    await sleep(400);
    assert.strictEqual(hub.conns.length, 1, "4401 dan keyin qayta ulanmaydi");
    tokenFile(dir, { tok: tok() });
    await until(() => hub.conns.length === 2);
    await until(() => hub.frames.filter((f) => f.m.t === "hello").length === 2);
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("401/403: har revokedRetry da bitta urinish, warn faqat birinchi marta", async () => {
  for (const status of [401, 403]) {
    const dir = tmp();
    const at = [];
    const hub = await startHub({ verify: (_info, cb) => { at.push(Date.now()); cb(false, status); } });
    const { l, logs } = link(hub, dir, { revokedRetry: 250 });
    try {
      l.start();
      await until(() => at.length >= 3, 3000);
      for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 200, `${status}: urinishlar oralig'i ${at[i] - at[i - 1]} ms`);
      assert.strictEqual(logs.filter((s) => /almashtirilsa darhol/.test(s)).length, 1, `${status}: warn bir marta`);
    } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test("503 va 421: oddiy backoff bilan tez qayta urinadi, revokedRetry qo'llanmaydi", async () => {
  for (const status of [503, 421]) {
    const dir = tmp();
    let n = 0;
    const hub = await startHub({ verify: (_info, cb) => { n++; cb(false, status); } });
    const { l, logs } = link(hub, dir);
    try {
      l.start();
      await until(() => n >= 3, 2000);
      assert.ok(!logs.some((s) => /almashtirilsa darhol/.test(s)), `${status}: token xatosi deb ko'rilmaydi`);
    } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test("token fayli yo'q: tarmoqqa chiqmay kutadi, fleet-pair yozgach ulanadi (server qayta ishga tushmaydi)", async () => {
  const dir = tmp();
  const hub = await startHub();
  const f = path.join(dir, "fleet.token");
  const logs = [];
  const l = createFleetLink({
    hubUrl: hub.url, tokenFile: f, runnerVersion: "0.1.0", poller: fakePoller(STATES),
    owner: { mintCode: () => "c".repeat(32) }, backoff: () => 100, tokenCheck: 50,
    warn: (s) => logs.push(String(s)), info: (s) => logs.push(String(s)),
  });
  try {
    assert.ok(l, "token fayli yo'q bo'lsa ham link yaratiladi");
    l.start();
    await sleep(400);
    assert.strictEqual(hub.conns.length, 0);
    assert.strictEqual(logs.filter((s) => /juftlash kutilmoqda/.test(s)).length, 1, "xabar bir marta");
    tokenFile(dir);
    await until(() => hub.conns.length === 1, 2000);
    assert.strictEqual(hub.headers[0].authorization, `Bearer ${TOKEN}`);
  } finally { l.stop(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("backoff: 1 s dan 60 s gacha eksponensial, jitter [base/2, base]", () => {
  assert.strictEqual(backoffDelay(0, () => 1), 1000);
  assert.strictEqual(backoffDelay(0, () => 0), 500);
  assert.strictEqual(backoffDelay(3, () => 1), 8000);
  assert.strictEqual(backoffDelay(10, () => 1), 60000);
  assert.strictEqual(backoffDelay(50, () => 0), 30000);
});

test("buildState: ≤50 ofis × 64 xodim, kadr ≤64 KB", () => {
  const states = {};
  for (let o = 0; o < 60; o++) states[`cp-o${o}`] = { agents: Array.from({ length: 80 }, (_, n) => AG(o * 100 + n, { role: "r".repeat(200) })) };
  const warns = [];
  const json = buildState(Object.keys(states), (s) => states[s], (s) => warns.push(s));
  const m = JSON.parse(json);
  assert.ok(Buffer.byteLength(json) <= MAX_FRAME);
  assert.ok(m.offices.length <= 50);
  assert.ok(m.offices.every((o) => o.agents.length <= 64 && o.agents.every((a) => a.role.length <= 64)));
  assert.strictEqual(warns.length, 1);
});
