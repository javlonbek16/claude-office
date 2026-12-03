"use strict";
// Egasi tokeni (OFFICE_OWNER_TOKEN=on): token fayli, bir martalik kod -> co_owner cookie, egasi sahifasi, WS, /auth/status,
// mehmon rejimi va standart (flag yo'q) holat
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { spawnSync, execFileSync } = require("child_process");
const { createHttpHandler } = require("../../server/http");
const { attachWs } = require("../../server/ws");
const { createAuth } = require("../../server/auth");
const { createOwner, setupOwner, ensureToken, cookieFor, pageCsp, PAGE_FILE, COOKIE_MAX_AGE } = require("../../server/owner");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "co-owner-"));

// Tokenni tashqaridan almashtirish (cpanel-office owner-token new kabi): 0600 vaqtinchalik fayl -> rename
function writeToken(file, tok = crypto.randomBytes(32).toString("hex")) {
  const t = file + ".new";
  fs.writeFileSync(t, tok + "\n", { mode: 0o600 });
  fs.renameSync(t, file);
  return tok;
}

// guest=false: egasi serveri (owner: createOwner yoki false). guest=true: mehmon (auth bilan), owner berilsa ham e'tiborsiz
async function start({ guest = false, owner: ownerOpt } = {}) {
  const dir = tmp();
  const pub = path.join(dir, "public");
  fs.mkdirSync(path.join(pub, "src"), { recursive: true });
  fs.writeFileSync(path.join(pub, "index.html"), "<h1>ofis</h1>");
  fs.writeFileSync(path.join(pub, "src", "main.js"), "1");
  fs.writeFileSync(path.join(dir, "login.html"), '<body data-login="__LOGIN_STATE__"><!--ERR--></body>');
  const file = path.join(dir, "cfg", "cpanel", "office-owner.token");
  const logs = [];
  const log = (s) => logs.push(String(s));
  let t = 1e12;
  const now = () => t;
  const owner = ownerOpt !== undefined ? ownerOpt : createOwner({ file, now, warn: log });
  const auth = guest ? createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(dir, "login.html"), log, delayMs: 0 }) : null;
  const server = http.createServer(createHttpHandler({ publicDir: pub, xtermDir: pub, threeDir: pub, threeFiles: {}, guest, auth, owner }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const ws = attachWs({
    server, guest, guestAuthed: auth ? auth.guestAuthed : () => false, owner, home: "/home/u",
    poller: { subscribe() {}, unsubscribe() {} }, actions: {}, notifs: { items: () => [] },
    makeMirror: () => ({ close: async () => {} }), warn: log,
  });
  const req = (p, { method = "GET", headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: p, method, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on("error", reject);
    r.end(body);
  });
  const json = (p, obj, headers = {}) => req(p, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: obj === undefined ? "" : JSON.stringify(obj) });
  // WS upgrade: 101 — qabul, aks holda status kodi
  const upgrade = (headers = {}) => new Promise((resolve, reject) => {
    const r = http.request({
      host: "127.0.0.1", port, path: "/",
      headers: {
        Host: `127.0.0.1:${port}`, Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"), ...headers,
      },
    });
    r.on("upgrade", (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    r.on("response", (res) => { res.resume(); resolve(res.statusCode); });
    r.on("error", reject);
    r.end();
  });
  const token = () => fs.readFileSync(file, "utf8").trim();
  const close = () => {
    for (const c of ws.clients) c.ws.terminate();
    ws.wss.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { port, req, json, upgrade, close, file, token, owner, logs, advance: (ms) => { t += ms; } };
}

// Kod -> cookie (to'liq oqim); cookie "co_owner=<hex>" ko'rinishida
async function login(s) {
  const c = await s.json("/owner/code", {}, { "X-Office-Token": s.token() });
  assert.strictEqual(c.status, 200);
  const r = await s.json("/owner", { code: JSON.parse(c.body).code });
  assert.strictEqual(r.status, 204);
  return r.headers["set-cookie"][0].split(";")[0];
}

test("token fayli: yo'q bo'lsa 0600 bilan atomik yaratiladi, keyin o'sha token o'qiladi", () => {
  const dir = tmp();
  try {
    const file = path.join(dir, "a", "b", "office-owner.token");
    const { token } = ensureToken(file);
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
    assert.strictEqual(fs.statSync(path.dirname(file)).mode & 0o077, 0, "papka 0700");
    assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ["office-owner.token"], "vaqtinchalik fayl qolmaydi");
    assert.strictEqual(ensureToken(file).token, token, "mavjud fayl qayta yaratilmaydi");
    assert.strictEqual(fs.readFileSync(file, "utf8").trim(), token);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("token fayli: 0644, symlink yoki buzilgan format rad etiladi; index.js exit 1", () => {
  const dir = tmp();
  try {
    const file = path.join(dir, "office-owner.token");
    fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o644 });
    fs.chmodSync(file, 0o644);
    assert.throws(() => createOwner({ file }), /600/);
    fs.chmodSync(file, 0o600);
    assert.ok(createOwner({ file }), "0600 qabul");
    fs.symlinkSync(file, path.join(dir, "link"));
    assert.throws(() => createOwner({ file: path.join(dir, "link") }), /symlink/);
    fs.writeFileSync(path.join(dir, "bad"), "qisqa", { mode: 0o600 });
    assert.throws(() => createOwner({ file: path.join(dir, "bad") }), /format/);
    fs.chmodSync(file, 0o640);
    // server o'zi ishga tushmaydi (listen'dan oldin chiqadi); port faqat 7804 (ruxsat etilgan dev port)
    const r = spawnSync(process.execPath, [path.join(__dirname, "../../server/index.js")], {
      env: { ...process.env, OFFICE_PORT: "7804", OFFICE_GUEST: "", OFFICE_OWNER_TOKEN: "on", OFFICE_OWNER_TOKEN_FILE: file },
      timeout: 10000, encoding: "utf8",
    });
    assert.strictEqual(r.status, 1, r.stderr);
    assert.match(r.stderr, /egasi tokeni: .*600/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("config: token fayli yo'li HOME/XDG_CONFIG_HOME'dan ishga tushganda olinadi", () => {
  const cfg = (extra) => {
    const env = { ...process.env, OFFICE_GUEST: "", ...extra };
    for (const k of ["XDG_CONFIG_HOME", "OFFICE_OWNER_TOKEN_FILE", "OFFICE_OWNER_TOKEN"]) if (!(k in extra)) delete env[k];
    const out = execFileSync(process.execPath, ["-p", `const c = require(${JSON.stringify(path.join(__dirname, "../../server/config"))}); JSON.stringify([c.OWNER_TOKEN_FILE, c.OWNER_TOKEN_ON])`], { env });
    return JSON.parse(out.toString());
  };
  assert.deepStrictEqual(cfg({ HOME: "/tmp/qa-co/home" }), ["/tmp/qa-co/home/.config/cpanel/office-owner.token", false]);
  assert.deepStrictEqual(cfg({ HOME: "/tmp/qa-co/home", XDG_CONFIG_HOME: "/tmp/x" }), ["/tmp/x/cpanel/office-owner.token", false]);
  assert.deepStrictEqual(cfg({ OFFICE_OWNER_TOKEN_FILE: "/tmp/t.token", OFFICE_OWNER_TOKEN: "on" }), ["/tmp/t.token", true]);
  for (const v of ["off", "1", "true", "ON", ""]) assert.strictEqual(cfg({ OFFICE_OWNER_TOKEN: v })[1], false, `faqat aniq 'on': ${v}`);
});

test("kod -> cookie: 200 JSON kod, 204 + Set-Cookie atributlari; cookie bilan ilova va WS", async () => {
  const s = await start();
  try {
    const c = await s.json("/owner/code", {}, { "X-Office-Token": s.token() });
    assert.strictEqual(c.status, 200);
    assert.strictEqual(c.headers["content-type"], "application/json");
    assert.strictEqual(c.headers["cache-control"], "no-store");
    const { code } = JSON.parse(c.body);
    assert.match(code, /^[0-9a-f]{32}$/);
    const r = await s.json("/owner", { code }, { Origin: `http://127.0.0.1:${s.port}` });
    assert.strictEqual(r.status, 204);
    const sc = r.headers["set-cookie"];
    assert.strictEqual(sc.length, 1);
    assert.strictEqual(sc[0], `co_owner=${cookieFor(s.token())}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`);
    assert.strictEqual(COOKIE_MAX_AGE, 2592000);
    assert.ok(!sc[0].includes(s.token()), "cookie'da tokenning o'zi yo'q");
    const cookie = sc[0].split(";")[0];
    for (const p of ["/", "/index.html"]) assert.strictEqual((await s.req(p, { headers: { Cookie: `a=1; ${cookie}; b=2` } })).body, "<h1>ofis</h1>", p);
    assert.strictEqual(await s.upgrade({ Cookie: cookie, Origin: `http://127.0.0.1:${s.port}` }), 101);
    assert.ok(!s.logs.join("\n").includes(s.token()), "token logga yozilmaydi");
  } finally { s.close(); }
});

test("kod: bir martalik, 61 s dan keyin eskiradi, 20 tadan ortig'ida eng eskisi o'chadi", async () => {
  const s = await start();
  const code = async () => JSON.parse((await s.json("/owner/code", {}, { "X-Office-Token": s.token() })).body).code;
  try {
    const a = await code();
    assert.strictEqual((await s.json("/owner", { code: a })).status, 204);
    assert.strictEqual((await s.json("/owner", { code: a })).status, 401, "ikkinchi marta");
    const b = await code();
    s.advance(61 * 1000);
    assert.strictEqual((await s.json("/owner", { code: b })).status, 401, "61 s");
    const c = await code();
    s.advance(59 * 1000);
    assert.strictEqual((await s.json("/owner", { code: c })).status, 204, "59 s");
    const list = [];
    for (let i = 0; i < 21; i++) list.push(await code());
    assert.strictEqual(s.owner.sizes().codes, 20);
    assert.strictEqual((await s.json("/owner", { code: list[0] })).status, 401, "eng eskisi o'chgan");
    assert.strictEqual((await s.json("/owner", { code: list[20] })).status, 204);
    for (const bad of [{ code: "x" }, { code: 1 }, {}, { code: "0".repeat(32) }]) assert.strictEqual((await s.json("/owner", bad)).status, 401, JSON.stringify(bad));
    assert.strictEqual((await s.req("/owner", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" })).status, 400);
    assert.strictEqual((await s.req("/owner", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "a".repeat(2000) }) })).status, 413);
  } finally { s.close(); }
});

test("egasi yo'llari: faqat POST JSON, lokal Host/Origin, noto'g'ri token 403; xatolar limiti 429", async () => {
  const s = await start();
  try {
    const tok = { "X-Office-Token": s.token() };
    for (const p of ["/owner/code", "/owner"]) {
      assert.strictEqual((await s.req(p, { headers: tok })).status, 405, `GET ${p}`);
      assert.strictEqual((await s.req(p, { method: "POST", headers: { ...tok, "Content-Type": "application/x-www-form-urlencoded" }, body: "code=x" })).status, 415, p);
      assert.strictEqual((await s.req(p, { method: "POST", headers: { ...tok, "Content-Type": "text/plain" }, body: "{}" })).status, 415, p);
      assert.strictEqual((await s.req(p, { method: "POST", headers: tok, body: "{}" })).status, 415, `Content-Type'siz ${p}`);
      assert.strictEqual((await s.json(p, {}, { ...tok, "X-Forwarded-For": "1.2.3.4" })).status, 403, `proxy ${p}`);
      assert.strictEqual((await s.json(p, {}, { ...tok, Host: "evil:1" })).status, 403, `Host ${p}`);
      assert.strictEqual((await s.json(p, {}, { ...tok, Origin: "http://localhost:5173" })).status, 403, `Origin ${p}`);
    }
    assert.strictEqual(s.owner.sizes().fails, 0, "415/403 (guard) limitga sanalmaydi");
    assert.strictEqual((await s.json("/owner/code", {})).status, 403, "tokensiz");
    for (let i = 0; i < 9; i++) assert.strictEqual((await s.json("/owner/code", {}, { "X-Office-Token": "x".repeat(64) })).status, 403);
    assert.strictEqual((await s.json("/owner/code", {}, { "X-Office-Token": "y".repeat(64) })).status, 429, "limit: noto'g'ri token 429");
    assert.strictEqual((await s.json("/owner", { code: "0".repeat(32) })).status, 429, "limit: noto'g'ri kod 429");
    // to'g'ri token va yaroqli kod limiter'dan o'tadi — boshqa lokal foydalanuvchi egasini to'sa olmaydi
    const r = await s.json("/owner/code", {}, tok);
    assert.strictEqual(r.status, 200, "limitda ham to'g'ri token o'tadi");
    const code = JSON.parse(r.body).code;
    assert.strictEqual((await s.json("/owner", { code })).status, 204, "limitda ham yaroqli kod o'tadi");
    s.advance(61 * 1000);
    assert.strictEqual((await s.json("/owner/code", {}, { "X-Office-Token": "y".repeat(64) })).status, 403, "minutdan keyin limit tushadi");
  } finally { s.close(); }
});

test("WS: cookie'siz 403; X-Office-Token yoki cookie bilan 101; begona cookie 403", async () => {
  const s = await start();
  try {
    assert.strictEqual(await s.upgrade(), 403);
    assert.strictEqual(await s.upgrade({ Origin: `http://127.0.0.1:${s.port}` }), 403);
    assert.strictEqual(await s.upgrade({ Cookie: `co_owner=${"0".repeat(64)}` }), 403);
    assert.strictEqual(await s.upgrade({ "X-Office-Token": "x".repeat(64) }), 403);
    assert.strictEqual(await s.upgrade({ "X-Office-Token": s.token() }), 101);
    const cookie = await login(s);
    assert.strictEqual(await s.upgrade({ Cookie: cookie }), 101);
    assert.notStrictEqual(await s.upgrade({ Cookie: cookie, "X-Forwarded-For": "1.2.3.4" }), 101, "lokal tekshiruv avval");
    assert.notStrictEqual(await s.upgrade({ Cookie: cookie, Origin: "http://localhost:5173" }), 101);
  } finally { s.close(); }
});

test("token almashsa (rotation): eski cookie va eski token 403, yangisi ishlaydi; fayl buzilsa hammasi rad", async () => {
  const s = await start();
  try {
    const oldTok = s.token();
    const cookie = await login(s);
    const fresh = writeToken(s.file);
    assert.strictEqual(await s.upgrade({ Cookie: cookie }), 101, "5 s ichida eski token hali amalda (stat kesh)");
    s.advance(5000);
    assert.strictEqual(await s.upgrade({ Cookie: cookie }), 403, "eski cookie");
    assert.strictEqual(await s.upgrade({ "X-Office-Token": oldTok }), 403, "eski token");
    assert.notStrictEqual((await s.req("/", { headers: { Cookie: cookie } })).body, "<h1>ofis</h1>");
    assert.strictEqual(await s.upgrade({ "X-Office-Token": fresh }), 101);
    assert.strictEqual(await s.upgrade({ Cookie: await login(s) }), 101);
    assert.ok(s.logs.some((l) => /qayta o'qildi/.test(l)));
    fs.chmodSync(s.file, 0o644);
    s.advance(5000);
    assert.strictEqual(await s.upgrade({ "X-Office-Token": fresh }), 403, "0644 bo'lib qolsa rad");
    assert.ok(s.logs.some((l) => /600/.test(l)));
    assert.ok(!s.logs.join("\n").includes(fresh) && !s.logs.join("\n").includes(oldTok));
  } finally { s.close(); }
});

test("GET / cookie'siz: egasi sahifasi (no-store, CSP hash); statik fayllar cookie'siz ochiq", async () => {
  const s = await start();
  try {
    const html = fs.readFileSync(PAGE_FILE, "utf8");
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
    const hash = crypto.createHash("sha256").update(script).digest("base64");
    const csp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'`;
    for (const p of ["/", "/index.html", "/?x=1"]) {
      const r = await s.req(p);
      assert.strictEqual(r.status, 200, p);
      assert.strictEqual(r.body, html, p);
      assert.strictEqual(r.headers["cache-control"], "no-store", p);
      assert.strictEqual(r.headers["content-security-policy"], csp, p);
      assert.strictEqual(r.headers["content-type"], "text/html; charset=utf-8", p);
      assert.strictEqual(r.headers["x-frame-options"], "DENY", p);
    }
    assert.strictEqual((await s.req("/", { method: "HEAD" })).status, 200);
    assert.strictEqual((await s.req("/", { headers: { "X-Office-Token": s.token() } })).body, "<h1>ofis</h1>", "CLI/QA sarlavha bilan");
    const js = await s.req("/src/main.js");
    assert.strictEqual(js.status, 200);
    assert.strictEqual(js.body, "1");
    assert.strictEqual(js.headers["content-security-policy"], undefined);
    assert.strictEqual((await s.req("/health")).body, "ok");
  } finally { s.close(); }
});

test("server/owner.html: bitta inline script, tashqi resurs yo'q, matn va oqim", () => {
  const html = fs.readFileSync(PAGE_FILE, "utf8");
  assert.ok(!/(src|href)=/.test(html), "tashqi fayl so'ralmaydi");
  assert.strictEqual((html.match(/<script/g) || []).length, 1);
  assert.ok(!/\son[a-z]+=/.test(html), "inline handler yo'q");
  assert.ok(html.includes("Ofisni cpanel-office orqali oching (terminalda: <code>cpanel-office</code>)"));
  for (const x of ['fetch("owner"', '"Content-Type": "application/json"', "history.replaceState(null, \"\", location.pathname + location.search)", "location.reload()", "#c="]) {
    assert.ok(html.includes(x), x);
  }
  assert.match(pageCsp(html), /^default-src 'none'; script-src 'sha256-[A-Za-z0-9+/]{43}='; /);
  assert.throws(() => pageCsp(html + "<script>1</script>"), /bitta/);
});

test("/auth/status: WS bilan bir xil tekshiruv, no-store, boshqa narsa aytmaydi", async () => {
  const s = await start();
  try {
    const st = async (headers) => {
      const r = await s.req("/auth/status", { headers });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.headers["cache-control"], "no-store");
      assert.strictEqual(r.headers["content-type"], "application/json");
      return JSON.parse(r.body);
    };
    assert.deepStrictEqual(await st(), { mode: "owner", ok: false });
    assert.deepStrictEqual(await st({ Cookie: await login(s) }), { mode: "owner", ok: true });
    assert.deepStrictEqual(await st({ "X-Office-Token": s.token() }), { mode: "owner", ok: true });
    assert.strictEqual((await s.req("/auth/status", { headers: { "X-Forwarded-For": "1.2.3.4" } })).status, 403, "lokal guard");
  } finally { s.close(); }
  const g = await start({ guest: true });
  try {
    const r = await g.req("/auth/status");
    assert.strictEqual(r.status, 200, "mehmon: kirishsiz ochiq");
    assert.strictEqual(r.headers["cache-control"], "no-store");
    assert.deepStrictEqual(JSON.parse(r.body), { mode: "guest", ok: false });
    const lg = await g.req("/login", { method: "POST", body: "p=parol-1234567" });
    const cookie = lg.headers["set-cookie"][0].split(";")[0];
    assert.deepStrictEqual(JSON.parse((await g.req("/auth/status", { headers: { Cookie: cookie } })).body), { mode: "guest", ok: true });
    assert.strictEqual((await g.req("/auth/status", { method: "POST" })).status, 401, "faqat GET/HEAD ochiq");
  } finally { g.close(); }
});

test("mehmon rejimi: egasi tokeni ishlamaydi, co_owner qabul qilinmaydi va logga yozilmaydi", async () => {
  const dir = tmp();
  const ownerFile = path.join(dir, "owner.token");
  const owner = createOwner({ file: ownerFile, warn: () => {} });
  const ownerCookie = `co_owner=${cookieFor(fs.readFileSync(ownerFile, "utf8").trim())}`;
  const g = await start({ guest: true, owner });
  try {
    const origin = `http://127.0.0.1:${g.port}`;
    const page = await g.req("/", { headers: { Cookie: ownerCookie, "X-Office-Token": fs.readFileSync(ownerFile, "utf8").trim() } });
    assert.ok(page.body.includes("data-login"), "mehmon login sahifasi");
    assert.strictEqual((await g.req("/src/main.js", { headers: { Cookie: ownerCookie } })).status, 401);
    assert.strictEqual(await g.upgrade({ Cookie: ownerCookie, Origin: origin }), 401, "co_owner bilan WS yo'q");
    for (const p of ["/owner/code", "/owner"]) {
      assert.strictEqual((await g.json(p, {})).status, 404, p);
      assert.strictEqual((await g.req(p)).status, 404, `GET ${p}`);
    }
    await g.req("/login", { method: "POST", body: "p=xato-parol", headers: { Cookie: ownerCookie } });
    const lg = await g.req("/login", { method: "POST", body: "p=parol-1234567", headers: { Cookie: ownerCookie } });
    const guestCookie = lg.headers["set-cookie"][0].split(";")[0];
    assert.strictEqual(await g.upgrade({ Cookie: guestCookie, Origin: origin }), 101, "mehmon cookie bilan WS");
    assert.strictEqual(await g.upgrade({ Cookie: guestCookie, Origin: origin, "X-Forwarded-For": "1.2.3.4", Host: `127.0.0.1:${g.port}` }), 101, "mehmon: lokal tekshiruv yo'q (avvalgidek)");
    assert.ok(g.logs.length > 0);
    assert.ok(!g.logs.join("\n").includes(ownerCookie.split("=")[1]), "co_owner logda yo'q");
    assert.strictEqual(setupOwner({ guest: true, file: path.join(dir, "never") }), false);
    assert.ok(!fs.existsSync(path.join(dir, "never")), "mehmon rejimida token fayli yaratilmaydi");
  } finally { g.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("standart (OFFICE_OWNER_TOKEN=on emas): token fayli yaratilmaydi, ilova va WS tokensiz, /owner* 404", async () => {
  const dir = tmp();
  try {
    const logs = [];
    for (const on of [undefined, false]) {
      assert.strictEqual(setupOwner({ on, file: path.join(dir, "x", "office-owner.token"), warn: (m) => logs.push(m), info: (m) => logs.push(m) }), false);
    }
    assert.ok(!fs.existsSync(path.join(dir, "x")), "token fayli (va papkasi) yaratilmaydi");
    assert.deepStrictEqual(logs, [], "standartda hech narsa chiqarilmaydi");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const s = await start({ owner: false });
  try {
    assert.strictEqual((await s.req("/")).body, "<h1>ofis</h1>");
    assert.strictEqual((await s.req("/index.html")).body, "<h1>ofis</h1>");
    assert.strictEqual(await s.upgrade(), 101, "WS tokensiz");
    assert.strictEqual(await s.upgrade({ Origin: `http://127.0.0.1:${s.port}` }), 101);
    assert.notStrictEqual(await s.upgrade({ Origin: "http://localhost:5173" }), 101, "lokal guard saqlanadi");
    assert.notStrictEqual(await s.upgrade({ "X-Forwarded-For": "1.2.3.4" }), 101, "lokal guard saqlanadi");
    for (const p of ["/owner/code", "/owner"]) {
      assert.strictEqual((await s.json(p, {})).status, 404, `POST ${p} — cpanel-office oddiy URL ochadi`);
      assert.strictEqual((await s.req(p)).status, 404, `GET ${p}`);
    }
    assert.deepStrictEqual(JSON.parse((await s.req("/auth/status")).body), { mode: "owner", ok: true });
  } finally { s.close(); }
});

test("OFFICE_OWNER_TOKEN=on: bitta info qatori; mehmon bilan birga ishga tushmaydi; owner majburiy", () => {
  const dir = tmp();
  try {
    const info = [];
    const file = path.join(dir, "office-owner.token");
    assert.ok(setupOwner({ on: true, file, info: (m) => info.push(m), warn: () => {} }));
    assert.strictEqual(info.length, 1);
    assert.match(info[0], /OFFICE_OWNER_TOKEN=on/);
    assert.ok(!info[0].includes(fs.readFileSync(file, "utf8").trim()), "token chiqarilmaydi");
    assert.throws(() => setupOwner({ guest: true, on: true, file: path.join(dir, "g") }), /OFFICE_GUEST=1/);
    assert.ok(!fs.existsSync(path.join(dir, "g")));
    assert.strictEqual(setupOwner({ guest: true, on: false }), false, "mehmon, flag yo'q — avvalgidek");
    // listen'dan oldin chiqadi; port faqat 7804
    const r = spawnSync(process.execPath, [path.join(__dirname, "../../server/index.js")], {
      env: { ...process.env, OFFICE_PORT: "7804", OFFICE_GUEST: "1", OFFICE_PASSWORD: "parol-1234567", OFFICE_OWNER_TOKEN: "on", OFFICE_OWNER_TOKEN_FILE: path.join(dir, "g") },
      timeout: 10000, encoding: "utf8",
    });
    assert.strictEqual(r.status, 1, r.stderr);
    assert.match(r.stderr, /egasi rejimi yo'q/);
    assert.ok(!fs.existsSync(path.join(dir, "g")));
    assert.throws(() => createHttpHandler({ publicDir: "/x", xtermDir: "/x", threeDir: "/x", threeFiles: {} }), /owner/);
    assert.throws(() => attachWs({ server: http.createServer(), guest: false }), /owner/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
