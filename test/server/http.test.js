"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { createHttpHandler, resolvePublic } = require("../../server/http");
const { createAuth, renderLogin } = require("../../server/auth");

function tmpTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "co-http-"));
  const pub = path.join(root, "public");
  for (const d of ["styles", "vendor/fonts", "src"]) fs.mkdirSync(path.join(pub, d), { recursive: true });
  fs.mkdirSync(path.join(root, "public2"));
  fs.writeFileSync(path.join(pub, "index.html"), "<h1>ofis</h1>");
  fs.writeFileSync(path.join(pub, "app.woff2"), "font");
  for (const f of ["logo.png", "logo.jpg", "logo.jpeg", "logo.webp"]) fs.writeFileSync(path.join(pub, f), "img");
  for (const f of ["fonts", "tokens", "components", "login"]) fs.writeFileSync(path.join(pub, "styles", f + ".css"), "body{}");
  fs.writeFileSync(path.join(pub, "styles", "other.css"), "x{}");
  fs.writeFileSync(path.join(pub, "icons.svg"), "<svg/>");
  fs.writeFileSync(path.join(pub, "vendor/fonts/inter.woff2"), "w2");
  fs.writeFileSync(path.join(pub, "src/main.js"), "1");
  fs.writeFileSync(path.join(root, "server.js"), "SECRET");
  fs.writeFileSync(path.join(root, "public2", "secret.txt"), "SECRET");
  fs.writeFileSync(path.join(root, "login.html"), '<body data-login="__LOGIN_STATE__"><form method="post" action="login"><input name="p"><!--ERR--></form>');
  return { root, pub };
}

async function serve(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const req = (p, { method = "GET", headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: p, method, headers }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on("error", reject);
    r.end(body);
  });
  try { await fn(req); } finally { server.close(); }
}

test("ETag/Last-Modified va 304; yangi MIME turlari; traversal", async () => {
  const { root, pub } = tmpTree();
  const handler = createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: { "a.js": "server.js" }, owner: false });
  await serve(handler, async (req) => {
    const r = await req("/");
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body, "<h1>ofis</h1>");
    assert.match(r.headers.etag, /^W\/"\d+-\d+"$/);
    assert.ok(r.headers["last-modified"]);
    assert.strictEqual(r.headers["cache-control"], "no-cache");
    const r2 = await req("/index.html", { headers: { "If-None-Match": r.headers.etag } });
    assert.strictEqual(r2.status, 304);
    assert.strictEqual(r2.body, "");
    const r3 = await req("/index.html", { headers: { "If-Modified-Since": r.headers["last-modified"] } });
    assert.strictEqual(r3.status, 304);
    const r4 = await req("/index.html", { headers: { "If-None-Match": 'W/"1-1"' } });
    assert.strictEqual(r4.status, 200);
    assert.strictEqual((await req("/app.woff2")).headers["content-type"], "font/woff2");
    // brend logosi (config/brand.json, TA-1): klient blob.type bo'yicha PNG/JPEG/WebP qabul qiladi
    for (const [f, t] of [["logo.png", "image/png"], ["logo.jpg", "image/jpeg"], ["logo.jpeg", "image/jpeg"], ["logo.webp", "image/webp"]]) {
      assert.strictEqual((await req("/" + f)).headers["content-type"], t, f);
    }
    assert.strictEqual((await req("/health")).body, "ok");
    for (const p of ["/../server.js", "/..%2fserver.js", "/%2e%2e/server.js", "/../public2/secret.txt", "/vendor/three/__proto__", "/vendor/three/../../server.js"]) {
      const x = await req(p);
      assert.notStrictEqual(x.status, 200, p);
      assert.ok(!x.body.includes("SECRET"), p);
    }
    assert.strictEqual((await req("/vendor/three/a.js")).body, "SECRET", "whitelist ishlaydi");
  });
  assert.strictEqual(resolvePublic(pub, "/../public2/secret.txt"), null, "sibling prefix (public2) rad etiladi");
  assert.strictEqual(resolvePublic(pub, "/x/../../server.js"), null);
  assert.strictEqual(resolvePublic(pub, "/styles/fonts.css"), path.join(pub, "styles/fonts.css"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("mehmon rejimi: login oldi ochiq fayllar, qolgani gate ortida; login sahifasi", async () => {
  const { root, pub } = tmpTree();
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(root, "login.html"), log: () => {}, delayMs: 0 });
  const handler = createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, guest: true, auth });
  await serve(handler, async (req) => {
    for (const [p, type] of [["/styles/fonts.css", "text/css"], ["/styles/tokens.css", "text/css"], ["/styles/components.css", "text/css"],
      ["/styles/login.css", "text/css"], ["/icons.svg", "image/svg+xml"], ["/vendor/fonts/inter.woff2", "font/woff2"]]) {
      const r = await req(p);
      assert.strictEqual(r.status, 200, p);
      assert.strictEqual(r.headers["content-type"], type, p);
      assert.ok(r.headers.etag, p);
      assert.strictEqual((await req(p, { method: "HEAD" })).status, 200, p);
    }
    assert.strictEqual((await req("/vendor/fonts/missing.woff2")).status, 404);
    for (const p of ["/index.html", "/src/main.js", "/styles/other.css", "/styles/../server.js", "/vendor/fonts/../../x", "/styles/",
      "/styles/%2e%2e/server.js", "/styles/%2E%2E/%2E%2E/server.js", "//icons.svg", "/styles//fonts.css", "/vendor/fonts/x.ttf", "/%69cons.svg%"]) {
      const r = await req(p);
      assert.ok(r.status === 401 || r.status === 404, `${p} -> ${r.status}`);
      assert.ok(!r.body.includes("SECRET"), p);
    }
    assert.strictEqual((await req("/icons.svg", { method: "POST" })).status, 401);
    const gate = await req("/");
    assert.strictEqual(gate.status, 200);
    assert.strictEqual(gate.headers["cache-control"], "no-store");
    assert.ok(gate.body.includes('data-login=""') && !gate.body.includes("<!--ERR-->"));
    const bad = await req("/login", { method: "POST", body: "p=wrong", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    assert.strictEqual(bad.status, 401);
    assert.ok(bad.body.includes('data-login="error"'));
    assert.ok(bad.body.includes('<div class="err">Parol noto&#39;g&#39;ri. Qayta urinib ko&#39;ring.</div>'));
    for (let i = 0; i < 4; i++) await req("/login", { method: "POST", body: "p=wrong" });
    const locked = await req("/login", { method: "POST", body: "p=parol-1234567" });
    assert.strictEqual(locked.status, 429);
    assert.ok(locked.body.includes('data-login="locked"'));
  });
  fs.rmSync(root, { recursive: true, force: true });
});

test("login: muvaffaqiyatli kirish cookie beradi; renderLogin escape", async () => {
  const { root, pub } = tmpTree();
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(root, "login.html"), log: () => {}, delayMs: 0 });
  const handler = createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, guest: true, auth });
  await serve(handler, async (req) => {
    const ok = await req("/login", { method: "POST", body: "p=parol-1234567" });
    assert.strictEqual(ok.status, 303);
    const cookie = ok.headers["set-cookie"][0].split(";")[0];
    assert.match(cookie, /^co_guest=[a-f0-9]{64}$/);
    const page = await req("/index.html", { headers: { Cookie: cookie } });
    assert.strictEqual(page.status, 200);
    assert.strictEqual(page.body, "<h1>ofis</h1>");
  });
  const t = "A __LOGIN_STATE__ B <!--ERR--> C <!--ERR-->";
  assert.strictEqual(renderLogin(t, "", ""), "A  B  C ");
  assert.strictEqual(renderLogin(t, "locked", `<x>&"'$&`), 'A locked B <div class="err">&lt;x&gt;&amp;&quot;&#39;$&amp;</div> C <div class="err">&lt;x&gt;&amp;&quot;&#39;$&amp;</div>');
  fs.rmSync(root, { recursive: true, force: true });
});

test("server/login.html: shablon belgilari va forma o'zgarmagan", () => {
  const html = fs.readFileSync(path.join(__dirname, "../../server/login.html"), "utf8");
  assert.ok(html.includes("__LOGIN_STATE__") && html.includes("<!--ERR-->"));
  const form = /<form\b[^>]*>/.exec(html);
  assert.ok(form, "forma bor");
  assert.match(form[0], /\bmethod="post"/i);
  assert.match(form[0], /\baction="login"/);
  assert.ok(/<input\b[^>]*\bname="p"/.test(html), "parol maydoni name=p");
  assert.ok(!/<script\b[^>]*\bsrc=/i.test(html), "tashqi skript yo'q");
  // auth'dan oldin faqat pre-auth allowlist'dagi fayllar (§6.1) yoki data: URI
  const allowed = /^(data:|styles\/(fonts|tokens|components|login)\.css$|icons\.svg(#[\w-]+)?$)/;
  const refs = [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 0);
  for (const r of refs) assert.match(r, allowed, `ruxsat etilmagan resurs: ${r}`);
});

test("clientIp: X-Forwarded-For faqat ishonchli proxy'dan", () => {
  const mk = (remote, xff) => ({ socket: { remoteAddress: remote }, headers: xff ? { "x-forwarded-for": xff } : {} });
  const none = createAuth({ password: "x".repeat(10), trustedProxies: [], loginFile: "/nonexistent" });
  assert.strictEqual(none.clientIp(mk("::ffff:10.0.0.5", "1.2.3.4")), "10.0.0.5", "proxy ishonchsiz — XFF e'tiborsiz");
  const tr = createAuth({ password: "x".repeat(10), trustedProxies: ["127.0.0.1", "::1"], loginFile: "/nonexistent" });
  assert.strictEqual(tr.clientIp(mk("::ffff:127.0.0.1", "6.6.6.6, 1.2.3.4")), "1.2.3.4", "o'ngdagi ishonchsiz manzil");
  assert.strictEqual(tr.clientIp(mk("127.0.0.1", "1.2.3.4, 127.0.0.1")), "1.2.3.4");
  assert.strictEqual(tr.clientIp(mk("::1", "")), "::1");
  assert.strictEqual(tr.clientIp(mk("10.0.0.9", "1.2.3.4")), "10.0.0.9");
});

test("login: parallel urinishlar limitni chetlab o'tolmaydi; to'g'ri parol hisobni tozalaydi (M4)", async () => {
  const { root, pub } = tmpTree();
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(root, "login.html"), log: () => {}, delayMs: 50 });
  const handler = createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, guest: true, auth });
  await serve(handler, async (req) => {
    // 3 noto'g'ri + to'g'ri -> hisob nolga tushadi: keyingi 4 noto'g'ri hali 401
    for (let i = 0; i < 3; i++) assert.strictEqual((await req("/login", { method: "POST", body: "p=wrong" })).status, 401);
    assert.strictEqual((await req("/login", { method: "POST", body: "p=parol-1234567" })).status, 303);
    for (let i = 0; i < 4; i++) assert.strictEqual((await req("/login", { method: "POST", body: "p=wrong" })).status, 401);
    assert.strictEqual((await req("/login", { method: "POST", body: "p=parol-1234567" })).status, 303);
    const rs = await Promise.all(Array.from({ length: 15 }, () => req("/login", { method: "POST", body: "p=wrong" })));
    const n401 = rs.filter((r) => r.status === 401).length;
    assert.ok(n401 <= 5, `401: ${n401}`);
    assert.strictEqual(rs.filter((r) => r.status === 429).length, 15 - n401);
    const locked = await req("/login", { method: "POST", body: "p=parol-1234567" });
    assert.strictEqual(locked.status, 429, "lock paytida to'g'ri parol ham 429");
  });
  fs.rmSync(root, { recursive: true, force: true });
});

test("guestView: faqat allowlist maydonlari; yangi maydonlar (permission) mehmonga bormaydi (M9)", () => {
  const { guestView } = require("../../server/auth");
  const tokens = { today: 1, total: 2, ctx: 3, helpers: 4, parts: [5, 6] };
  const agent = { role: "dev", pane: "%1", state: "busy", when: "1m", what: "Bash rm -rf /x", tokens, model: "opus", color: "#fff", helpers: [{ type: "Explore", desc: "maxfiy" }] };
  const st = {
    sess: "cp-a", repo: "a", dir: "/home/u/a", branch: "main",
    agents: [agent, { role: "qa", pane: "%2", state: "waiting", when: "", what: "Edit /x", tokens }, { role: "pm", pane: "%3", state: "busy", what: "SendMessage team-lead: salom", tokens }],
    services: [{ name: "app", pane: "%9", running: true, code: "" }],
  };
  const want = {
    sess: "cp-a", repo: "a", dir: "", branch: "",
    agents: [
      { role: "dev", pane: "", state: "busy", when: "1m", what: "Bash", tokens, model: "opus", color: "#fff", helpers: [{ type: "Explore", desc: "" }] },
      { role: "qa", pane: "", state: "waiting", when: "", what: "ruxsat kutyapti", tokens, helpers: [] },
      { role: "pm", pane: "", state: "busy", what: "SendMessage team-lead:", tokens, helpers: [] },
    ],
    services: [{ name: "app", pane: "", running: true, code: "" }],
  };
  assert.deepStrictEqual(guestView(st), want);
  const extra = {
    ...st, secret: "s", permission: { ask: "x" },
    agents: [{ ...agent, permission: { detail: "rm -rf" }, secret: "s", tokens: { ...tokens, secret: 1 }, helpers: [{ type: "Explore", desc: "d", secret: 1 }] }, ...st.agents.slice(1)],
    services: [{ ...st.services[0], secret: "s", cmd: "npm run x" }],
  };
  assert.deepStrictEqual(guestView(extra), want);
  assert.ok(!/permission|secret|rm -rf|npm run/.test(JSON.stringify(guestView(extra))));
  assert.strictEqual(guestView(null), null);
});

test("login: eskirgan token va urinish yozuvlari tozalanadi (L3)", async () => {
  const { root, pub } = tmpTree();
  let t = 1e12;
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(root, "login.html"), log: () => {}, delayMs: 0, now: () => t });
  const handler = createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, guest: true, auth });
  await serve(handler, async (req) => {
    assert.strictEqual((await req("/login", { method: "POST", body: "p=parol-1234567" })).status, 303);
    assert.strictEqual((await req("/login", { method: "POST", body: "p=wrong" })).status, 401);
    assert.deepStrictEqual(auth.sizes(), { tokens: 1, fails: 1 });
    t += 9 * 60 * 1000;
    await req("/");
    assert.deepStrictEqual(auth.sizes(), { tokens: 1, fails: 1 }, "10 daqiqa o'tmagan");
    t += 2 * 60 * 1000;
    await req("/");
    assert.deepStrictEqual(auth.sizes(), { tokens: 1, fails: 0 }, "eski urinish o'chdi");
    // lock muddati tugaguncha yozuv saqlanadi
    for (let i = 0; i < 5; i++) await req("/login", { method: "POST", body: "p=wrong" });
    t += 9 * 60 * 1000;
    assert.strictEqual((await req("/login", { method: "POST", body: "p=parol-1234567" })).status, 429);
    t += 2 * 60 * 1000;
    await req("/");
    assert.deepStrictEqual(auth.sizes(), { tokens: 1, fails: 0 }, "lock tugadi");
    t += 12 * 3600 * 1000;
    await req("/");
    assert.deepStrictEqual(auth.sizes(), { tokens: 0, fails: 0 }, "token muddati o'tdi");
  });
  fs.rmSync(root, { recursive: true, force: true });
});

test("xavfsizlik sarlavhalari: hamma javobda; CSP — login sahifasida va (standart enforce) ilova HTML'ida (L4, B5)", async () => {
  const { LOGIN_CSP } = require("../../server/auth");
  const { root, pub } = tmpTree();
  const generic = (r, p) => {
    assert.strictEqual(r.headers["x-content-type-options"], "nosniff", p);
    assert.strictEqual(r.headers["x-frame-options"], "DENY", p);
    assert.strictEqual(r.headers["referrer-policy"], "no-referrer", p);
  };
  await serve(createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, owner: false }), async (req) => {
    for (const p of ["/", "/src/main.js", "/health", "/nope", "/../server.js"]) {
      const r = await req(p);
      generic(r, p);
      assert.strictEqual(r.headers["content-security-policy-report-only"], undefined, p);
      if (p === "/") assert.ok(r.headers["content-security-policy"].startsWith("default-src 'self'; script-src 'self'"), "ilova HTML'ida enforce CSP");
      else assert.strictEqual(r.headers["content-security-policy"], undefined, `HTML emas — CSP yo'q: ${p}`);
    }
  });
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(root, "login.html"), log: () => {}, delayMs: 0 });
  await serve(createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, guest: true, auth }), async (req) => {
    const login = [await req("/"), await req("/src/main.js"), await req("/login", { method: "POST", body: "p=wrong" })];
    for (let i = 0; i < 4; i++) await req("/login", { method: "POST", body: "p=wrong" });
    login.push(await req("/login", { method: "POST", body: "p=wrong" }));
    assert.deepStrictEqual(login.map((r) => r.status), [200, 401, 401, 429]);
    for (const r of login) { generic(r, r.status); assert.strictEqual(r.headers["content-security-policy"], LOGIN_CSP); }
    const css = await req("/styles/login.css");
    generic(css, "css");
    assert.strictEqual(css.headers["content-security-policy"], undefined);
  });
  assert.strictEqual(LOGIN_CSP, "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; form-action 'self'");
  fs.rmSync(root, { recursive: true, force: true });
});

test("login (G5): Location doim './' — next/redirect/returnTo/Referer e'tiborsiz (ochiq redirect yo'q)", async () => {
  const { root, pub } = tmpTree();
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(root, "login.html"), log: () => {}, delayMs: 0 });
  const handler = createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, guest: true, auth });
  await serve(handler, async (req) => {
    const cases = [
      ["/login?next=//evil.example", "p=parol-1234567", {}],
      ["/login", "p=parol-1234567&next=https://evil", {}],
      ["/login?redirect=https://evil&returnTo=//evil", "p=parol-1234567&returnTo=/x&redirect=//evil", {}],
      ["/login", "p=parol-1234567", { Referer: "https://evil.example/office/" }],
    ];
    for (const [url, body, headers] of cases) {
      const r = await req(url, { method: "POST", body, headers });
      assert.strictEqual(r.status, 303, url);
      assert.strictEqual(r.headers.location, "./", `${url} ${body}`);
    }
  });
  fs.rmSync(root, { recursive: true, force: true });
});
