"use strict";
// Mehmon rejimi limitlari (Reliz B): umumiy login limiti, xaritalar hajmi, IP bo'yicha WS ulanishlar, xabar tezligi,
// WS rad etish kodlari
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { EventEmitter } = require("events");
const { createHttpHandler } = require("../../server/http");
const { createAuth } = require("../../server/auth");
const { attachWs } = require("../../server/ws");
const security = require("../../server/security");
const WebSocket = require("ws");

const PASS = "parol-1234567";

function loginFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-limits-"));
  const file = path.join(dir, "login.html");
  fs.writeFileSync(file, '<body data-login="__LOGIN_STATE__"><!--ERR-->');
  return { dir, file };
}

async function serve(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  // ip — X-Forwarded-For orqali (server 127.0.0.1 ni ishonchli proxy deb biladi)
  const login = (p, ip) => new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/login", method: "POST", headers: { "X-Forwarded-For": ip } }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    r.on("error", reject);
    r.end(`p=${p}`);
  });
  try { await fn(login); } finally { server.close(); }
}

test("login: umumiy limit tugasa rad etilmaydi — qo'shimcha kutishdan keyin oddiy tekshiruv (B1)", async () => {
  const { dir, file } = loginFile();
  let t = 1e12;
  const D = 400;
  const auth = createAuth({
    password: PASS, trustedProxies: ["127.0.0.1", "::1"], loginFile: file, log: () => {},
    delayMs: 0, now: () => t, globalPerMin: 3, globalDelayMs: D,
  });
  const handler = createHttpHandler({ publicDir: dir, xtermDir: dir, threeDir: dir, threeFiles: {}, guest: true, auth });
  await serve(handler, async (login) => {
    const timed = async (p, ip) => {
      const start = Date.now();
      const r = await login(p, ip);
      return { status: r.status, ms: Date.now() - start };
    };
    // limit bor — kutishsiz
    for (let i = 0; i < 3; i++) {
      const r = await timed(i % 2 ? PASS : "wrong", `10.0.0.${i + 1}`);
      assert.strictEqual(r.status, i % 2 ? 303 : 401, String(i));
      assert.ok(r.ms < D - 100, `kutish yo'q: ${r.ms} ms`);
    }
    // limit tugagan — yangi IP'dan to'g'ri parol kiradi, noto'g'risi 401, ikkalasi ham kutish bilan
    const ok = await timed(PASS, "10.0.1.1");
    assert.strictEqual(ok.status, 303, "to'g'ri parol rad etilmaydi");
    assert.ok(ok.ms >= D - 5, `kutish: ${ok.ms} ms`);
    const bad = await timed("wrong", "10.0.1.2");
    assert.strictEqual(bad.status, 401);
    assert.ok(bad.ms >= D - 5, `kutish: ${bad.ms} ms`);
    // 20 s = 1 urinish to'ladi — yana kutishsiz, keyingisi yana kutish bilan
    t += 20 * 1000;
    const fast = await timed(PASS, "10.0.1.3");
    assert.strictEqual(fast.status, 303);
    assert.ok(fast.ms < D - 100, `kutish yo'q: ${fast.ms} ms`);
    const slow = await timed(PASS, "10.0.1.4");
    assert.strictEqual(slow.status, 303);
    assert.ok(slow.ms >= D - 5, `kutish: ${slow.ms} ms`);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("config: OFFICE_LOGIN_GLOBAL_PER_MIN env'dan, noto'g'ri qiymatda standart", () => {
  const { execFileSync } = require("child_process");
  const get = (v) => {
    const env = { ...process.env };
    delete env.OFFICE_GUEST;
    if (v === undefined) delete env.OFFICE_LOGIN_GLOBAL_PER_MIN; else env.OFFICE_LOGIN_GLOBAL_PER_MIN = v;
    return Number(execFileSync(process.execPath, ["-p", `require(${JSON.stringify(path.join(__dirname, "../../server/config"))}).LOGIN_GLOBAL_PER_MIN`], { env }).toString());
  };
  assert.strictEqual(get(undefined), 30);
  assert.strictEqual(get("7"), 7);
  for (const v of ["0", "-3", "abc", "1.5", ""]) assert.strictEqual(get(v), 30, v);
});

test("config: OFFICE_LOGIN_GLOBAL_DELAY_MS env'dan, noto'g'ri qiymatda standart 3000", () => {
  const { execFileSync } = require("child_process");
  const get = (v) => {
    const env = { ...process.env };
    delete env.OFFICE_GUEST;
    if (v === undefined) delete env.OFFICE_LOGIN_GLOBAL_DELAY_MS; else env.OFFICE_LOGIN_GLOBAL_DELAY_MS = v;
    return Number(execFileSync(process.execPath, ["-p", `require(${JSON.stringify(path.join(__dirname, "../../server/config"))}).LOGIN_GLOBAL_DELAY_MS`], { env }).toString());
  };
  assert.strictEqual(get(undefined), 3000);
  assert.strictEqual(get("500"), 500);
  for (const v of ["0", "-3", "abc", "1.5", ""]) assert.strictEqual(get(v), 3000, v);
});

// HTTP serversiz /login: guestGate'ga soxta req/res (10k so'rov tez o'tsin)
function fakeLogin(auth, ip, p) {
  return new Promise((resolve) => {
    const req = Object.assign(new EventEmitter(), {
      method: "POST", url: "/login", headers: {}, socket: { remoteAddress: ip }, resume() {}, destroy() {},
    });
    const out = { status: 0, headers: {} };
    const res = Object.assign(new EventEmitter(), {
      setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; },
      writeHead: (st, h = {}) => { out.status = st; for (const k of Object.keys(h)) out.headers[k.toLowerCase()] = h[k]; },
      end: () => resolve(out),
    });
    auth.guestGate(req, res, new URL("http://x/login"));
    req.emit("data", `p=${p}`);
    req.emit("end");
  });
}
const ipOf = (i) => `10.${(i >> 8) & 255}.${i & 255}.7`;
const cookieOf = (r) => String(r.headers["set-cookie"]).split(";")[0];

test("login: ko'p IP'dan parallel noto'g'ri urinishlar to'g'ri parolni bloklamaydi, IP qoidalari saqlanadi (B1)", async () => {
  const { dir, file } = loginFile();
  let t = 1e12;
  const auth = createAuth({ password: PASS, trustedProxies: [], loginFile: file, log: () => {}, delayMs: 0, now: () => t, globalPerMin: 5, globalDelayMs: 50 });
  // 45 ta parallel noto'g'ri urinish (limit 5) bilan bir vaqtda yangi IP'dan to'g'ri parol
  const wrong = Array.from({ length: 45 }, (_, i) => fakeLogin(auth, ipOf(i), "wrong"));
  const ok = fakeLogin(auth, "10.200.0.1", PASS);
  assert.ok((await Promise.all(wrong)).every((r) => r.status === 401));
  assert.strictEqual((await ok).status, 303, "to'g'ri parol 429 olmaydi");
  // limit tugagan holda ham: bitta IP'dan bir vaqtda ikkinchi so'rov — 429
  const first = fakeLogin(auth, "10.200.0.2", PASS);
  assert.strictEqual((await fakeLogin(auth, "10.200.0.2", PASS)).status, 429, "bir vaqtda bitta");
  assert.strictEqual((await first).status, 303);
  // 5 noto'g'ri urinishdan keyin IP bloklanadi, to'g'ri parol ham 429
  for (let i = 0; i < 5; i++) assert.strictEqual((await fakeLogin(auth, "10.200.0.3", "wrong")).status, 401, String(i));
  assert.strictEqual((await fakeLogin(auth, "10.200.0.3", PASS)).status, 429, "blok saqlandi");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("xaritalar hajmi: 10k yozuvda guestTokens <= 1000, loginFails <= 5000 (L3)", async () => {
  const { GUEST_TOKENS_MAX, LOGIN_FAILS_MAX } = require("../../server/config");
  assert.deepStrictEqual([GUEST_TOKENS_MAX, LOGIN_FAILS_MAX], [1000, 5000]);
  const { dir, file } = loginFile();
  const auth = createAuth({ password: PASS, trustedProxies: [], loginFile: file, log: () => {}, delayMs: 0, globalPerMin: 1e9 });
  const fails = await Promise.all(Array.from({ length: 10000 }, (_, i) => fakeLogin(auth, ipOf(i), "wrong")));
  assert.ok(fails.every((r) => r.status === 401));
  assert.deepStrictEqual(auth.sizes(), { tokens: 0, fails: 5000 });
  const oks = await Promise.all(Array.from({ length: 10000 }, (_, i) => fakeLogin(auth, ipOf(20000 + i), PASS)));
  assert.ok(oks.every((r) => r.status === 303));
  // har urinish avval loginFails'ga yoziladi (eski 5000 ta siqib chiqariladi), muvaffaqiyatdan keyin o'chadi
  assert.deepStrictEqual(auth.sizes(), { tokens: 1000, fails: 0 });
  const authed = (r) => auth.guestAuthed({ headers: { cookie: cookieOf(r) } });
  assert.strictEqual(authed(oks[9999]), true, "eng yangi token amal qiladi");
  assert.strictEqual(authed(oks[9000]), true);
  assert.strictEqual(authed(oks[8999]), false, "eng eskilari o'chirilgan");
  assert.strictEqual(authed(oks[0]), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("xaritalar hajmi: to'lganda avval eskirgan/eng eski yozuv o'chadi, yangi urinish oxiriga o'tadi", async () => {
  const { dir, file } = loginFile();
  let t = 1e12;
  const auth = createAuth({ password: PASS, trustedProxies: [], loginFile: file, log: () => {}, delayMs: 0, now: () => t, globalPerMin: 1e9, maxFails: 3 });
  for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) await fakeLogin(auth, ip, "wrong");
  // 1.1.1.1 qayta urinadi — ro'yxat oxiriga o'tadi, eng eskisi endi 2.2.2.2
  for (let i = 0; i < 4; i++) await fakeLogin(auth, "1.1.1.1", "wrong");
  assert.strictEqual((await fakeLogin(auth, "1.1.1.1", "wrong")).status, 429, "1.1.1.1 bloklandi");
  await fakeLogin(auth, "4.4.4.4", "wrong");
  await fakeLogin(auth, "5.5.5.5", "wrong");
  assert.strictEqual(auth.sizes().fails, 3);
  assert.strictEqual((await fakeLogin(auth, "1.1.1.1", PASS)).status, 429, "blok saqlandi (yangi yozuv o'chirilmadi)");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("xaritalar hajmi: to'lganda bloklanmagan eng eski yozuv o'chadi, bloklanganlar faqat hammasi bloklangan bo'lsa (B2)", async () => {
  const { dir, file } = loginFile();
  let t = 1e12;
  const auth = createAuth({ password: PASS, trustedProxies: [], loginFile: file, log: () => {}, delayMs: 0, now: () => t, globalPerMin: 1e9, maxFails: 4 });
  const lock = async (ip) => { for (let i = 0; i < 5; i++) await fakeLogin(auth, ip, "wrong"); };
  const status = async (ip) => (await fakeLogin(auth, ip, PASS)).status;
  // eng eskilari bloklangan: [A*, B*, C, D]
  await lock("1.0.0.1");
  await lock("1.0.0.2");
  await fakeLogin(auth, "1.0.0.3", "wrong");
  await fakeLogin(auth, "1.0.0.4", "wrong");
  assert.strictEqual(auth.sizes().fails, 4);
  // yangi IP'lar C va D ni siqib chiqaradi, A va B qoladi
  for (let i = 0; i < 10; i++) await fakeLogin(auth, `2.0.0.${i}`, "wrong");
  assert.strictEqual(auth.sizes().fails, 4);
  assert.strictEqual(await status("1.0.0.1"), 429, "A bloki saqlandi");
  assert.strictEqual(await status("1.0.0.2"), 429, "B bloki saqlandi");
  // hammasi bloklangan bo'lsa — eng eskisi (A) o'chadi
  await lock("3.0.0.1");
  await lock("3.0.0.2");
  assert.strictEqual(auth.sizes().fails, 4);
  await fakeLogin(auth, "4.0.0.1", "wrong");
  assert.strictEqual(auth.sizes().fails, 4);
  assert.strictEqual(await status("1.0.0.2"), 429, "B bloki saqlandi");
  assert.strictEqual(await status("1.0.0.1"), 303, "A siqib chiqarilgan");
  fs.rmSync(dir, { recursive: true, force: true });
});

// Mehmon WS serveri: IP X-Forwarded-For'dan (127.0.0.1 ishonchli proxy), guestAuthed doim true
async function startWs(opts = {}) {
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const calls = [];
  const poller = { subscribe() {}, unsubscribe() {}, setVisible: async (c, v) => { calls.push(v); } };
  const ws = attachWs({
    server, guest: true, guestAuthed: () => true, owner: false, home: "/home/u", poller, actions: {}, notifs: { items: () => [] },
    makeMirror: () => ({ close: async () => {} }), warn: () => {}, port,
    clientIp: (req) => security.clientIp(req, { trustProxy: ["127.0.0.1", "::1"] }), ...opts,
  });
  const socks = [];
  // ochilsa "open", rad etilsa HTTP status kodi
  // ip null — X-Forwarded-For yuborilmaydi; origin null — Origin yuborilmaydi
  const open = (ip, { origin = `http://127.0.0.1:${port}` } = {}) => new Promise((resolve) => {
    const sock = new WebSocket(`ws://127.0.0.1:${port}/`, { ...(origin ? { origin } : {}), headers: ip ? { "X-Forwarded-For": ip } : {} });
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
  return { open, close, clients: ws.clients, calls };
}

// shart bajarilguncha kutish (ko'pi bilan 3 s — test osilib qolmasin)
const until = async (cond) => {
  for (const end = Date.now() + 3000; !cond(); await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) throw new Error("until: vaqt tugadi");
  }
};

test("mehmon WS: bitta IP'dan 3 tadan ortiq ulanish rad etiladi, boshqa IP ulanadi, yopilgach joy bo'shaydi (L2)", async () => {
  const { GUEST_MAX_PER_IP } = require("../../server/config");
  assert.strictEqual(GUEST_MAX_PER_IP, 3);
  const { open, close, clients } = await startWs();
  try {
    const a = [];
    for (let i = 0; i < 3; i++) {
      const r = await open("1.2.3.4");
      assert.strictEqual(r.res, "open", String(i));
      a.push(r.sock);
    }
    assert.notStrictEqual((await open("1.2.3.4")).res, "open", "4-ulanish rad");
    assert.strictEqual((await open("5.6.7.8")).res, "open", "boshqa IP ulanadi");
    a[0].close();
    await until(() => clients.size === 3);
    assert.strictEqual((await open("1.2.3.4")).res, "open", "joy bo'shagach yana ulanadi");
    assert.notStrictEqual((await open("1.2.3.4")).res, "open");
  } finally { close(); }
});

test("mehmon WS: umumiy limit IP limitidan alohida saqlanadi", async () => {
  const { open, close } = await startWs({ maxGuests: 4 });
  try {
    for (let i = 0; i < 4; i++) assert.strictEqual((await open(`9.9.9.${i}`)).res, "open", String(i));
    assert.notStrictEqual((await open("9.9.8.1")).res, "open", "umumiy 4 to'lgan");
  } finally { close(); }
});

// Server freymlarni tartib bilan ishlaydi: pong kelsa, oldingi barcha xabarlar ishlangan (ishlangan yoki tashlangan)
const flush = (sock) => new Promise((r) => { sock.once("pong", r); sock.ping(); });

test("mehmon WS: xabar oqimi — ortiqchasi jim tashlanadi, ko'p tashlansa 1008 bilan yopiladi (L2)", async () => {
  let t = 1e12;
  const { open, close, calls } = await startWs({ now: () => t });
  try {
    const { sock } = await open("1.2.3.4");
    let code = null;
    sock.on("close", (c) => { code = c; });
    const vis = JSON.stringify({ t: "visibility", hidden: false });
    for (let i = 0; i < 100; i++) sock.send(vis);
    await flush(sock);
    assert.strictEqual(calls.length, 20, "zaxira 20, 80 tasi tashlandi");
    // 1 s — 10 ta to'ladi
    t += 1000;
    sock.send(vis);
    await flush(sock);
    assert.strictEqual(calls.length, 21);
    assert.strictEqual(code, null, "80 ta tashlanish — ulanish ochiq");
    for (let i = 0; i < 200; i++) sock.send(vis);
    await until(() => code !== null);
    assert.strictEqual(code, 1008);
    assert.strictEqual(calls.length, 30, "qolgan 9 tasi ishlandi, qolgani tashlandi");
  } finally { close(); }
});

test("mehmon WS: tashlanishlar 10 s oynasidan tashqarida yig'ilmaydi", async () => {
  let t = 1e12;
  const { open, close, calls } = await startWs({ now: () => t });
  try {
    const { sock } = await open("1.2.3.4");
    let code = null;
    sock.on("close", (c) => { code = c; });
    const vis = JSON.stringify({ t: "visibility", hidden: true });
    for (let round = 0; round < 3; round++) {
      t += 11 * 1000;
      for (let i = 0; i < 170; i++) sock.send(vis); // 20 ishlanadi, 150 tashlanadi
      await flush(sock);
    }
    assert.strictEqual(code, null, "jami 450 tashlandi, lekin har oynada 200 dan kam");
    assert.strictEqual(calls.length, 60);
  } finally { close(); }
});

test("WS rad etish kodlari: mehmon emas — 403; mehmon — 401/403/503/429", async () => {
  const local = await startWs({ guest: false });
  try {
    assert.strictEqual((await local.open(null)).res, "open", "lokal so'rov ochiq");
    assert.strictEqual((await local.open(null, { origin: null })).res, "open", "Origin'siz lokal");
    assert.strictEqual((await local.open("1.2.3.4")).res, 403, "proxy sarlavhasi");
    assert.strictEqual((await local.open(null, { origin: "http://evil.com" })).res, 403, "begona Origin");
  } finally { local.close(); }
  const anon = await startWs({ guestAuthed: () => false });
  try {
    assert.strictEqual((await anon.open("1.2.3.4")).res, 401, "kirmagan mehmon");
    assert.strictEqual((await anon.open("1.2.3.4", { origin: "http://evil.com" })).res, 401, "avval kirish tekshiriladi");
  } finally { anon.close(); }
  const g = await startWs({ maxGuests: 4 });
  try {
    for (const origin of ["http://evil.com", "null", null]) assert.strictEqual((await g.open("1.2.3.4", { origin })).res, 403, String(origin));
    for (let i = 0; i < 3; i++) assert.strictEqual((await g.open("1.2.3.4")).res, "open");
    assert.strictEqual((await g.open("1.2.3.4")).res, 429, "IP limiti");
    assert.strictEqual((await g.open("5.6.7.8")).res, "open");
    assert.strictEqual((await g.open("5.6.7.9")).res, 503, "umumiy limit");
  } finally { g.close(); }
});
