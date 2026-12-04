"use strict";
// Asosiy ilova HTML'i uchun CSP (B5): rejimlar, inline script hashlari, kesh, login sahifasi o'zgarmagan
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { createHttpHandler, inlineScriptHashes, appCsp } = require("../../server/http");
const { createAuth, LOGIN_CSP } = require("../../server/auth");
const { parseCspMode, warnCspOff } = require("../../server/config");

const RO = "content-security-policy-report-only";
const EN = "content-security-policy";
const REDIRECT = 'if (!location.pathname.endsWith("/")) location.replace(location.pathname + "/");';
const IMPORTMAP = '\n    { "imports": { "three": "./vendor/three/three.module.js" } }\n  ';
const HTML = `<!doctype html><head><script>${REDIRECT}</script><script src="vendor/x.js"></script>`
  + `<script type="importmap">${IMPORTMAP}</script><script type="module" src="src/main.js"></script></head>`;
const h = (s) => "sha256-" + crypto.createHash("sha256").update(s, "utf8").digest("base64");

function tmpTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "co-csp-"));
  const pub = path.join(root, "public");
  fs.mkdirSync(path.join(pub, "styles"), { recursive: true });
  fs.writeFileSync(path.join(pub, "index.html"), HTML);
  fs.writeFileSync(path.join(pub, "app.js"), "1");
  fs.writeFileSync(path.join(pub, "styles", "login.css"), "body{}");
  fs.writeFileSync(path.join(pub, "a.svg"), "<svg/>");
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

const handlerFor = ({ root, pub }, csp) => createHttpHandler({ publicDir: pub, xtermDir: root, threeDir: root, threeFiles: {}, csp, owner: false });

test("inlineScriptHashes: src'siz script va importmap hashlanadi, src'li — yo'q", () => {
  assert.deepStrictEqual(inlineScriptHashes(HTML), [h(REDIRECT), h(IMPORTMAP)]);
  assert.deepStrictEqual(inlineScriptHashes("<script data-src=x>a</script><SCRIPT SRC='y'></SCRIPT><script>a</script >"), [h("a")], "takror bir marta");
  assert.deepStrictEqual(inlineScriptHashes("<p>skriptsiz</p>"), []);
  assert.ok(!/'unsafe-(inline|eval)'/.test(appCsp([h("a")]).split("; ").find((d) => d.startsWith("script-src"))));
});

test("rejimlar: report -> Report-Only, enforce -> majburiy, off -> yo'q", async () => {
  const t = tmpTree();
  const want = `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' '${h(REDIRECT)}' '${h(IMPORTMAP)}'; connect-src 'self' blob:; `
    + "img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; "
    + "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'";
  for (const [mode, ro, en] of [["report", want, undefined], ["enforce", undefined, want], ["off", undefined, undefined]]) {
    await serve(handlerFor(t, mode), async (req) => {
      for (const p of ["/", "/index.html"]) {
        const r = await req(p);
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.body, HTML);
        assert.strictEqual(r.headers[RO], ro, `${mode} ${p}`);
        assert.strictEqual(r.headers[EN], en, `${mode} ${p}`);
      }
    });
  }
  // standart (csp berilmagan) — enforce, Report-Only sarlavha yo'q
  await serve(createHttpHandler({ publicDir: t.pub, xtermDir: t.root, threeDir: t.root, threeFiles: {}, owner: false }), async (req) => {
    const r = await req("/");
    assert.strictEqual(r.headers[EN], want);
    assert.strictEqual(r.headers[RO], undefined);
  });
  fs.rmSync(t.root, { recursive: true, force: true });
});

test("sarlavha faqat HTML'da; 304 va HEAD da ham bor", async () => {
  const t = tmpTree();
  await serve(handlerFor(t, "enforce"), async (req) => {
    for (const p of ["/app.js", "/styles/login.css", "/a.svg", "/health", "/nope.html", "/../x"]) {
      const r = await req(p);
      assert.strictEqual(r.headers[EN], undefined, p);
      assert.strictEqual(r.headers[RO], undefined, p);
    }
    const r = await req("/");
    assert.ok(r.headers[EN]);
    const nm = await req("/", { headers: { "If-None-Match": r.headers.etag } });
    assert.strictEqual(nm.status, 304);
    assert.strictEqual(nm.body, "");
    assert.strictEqual(nm.headers[EN], r.headers[EN], "304 da ham CSP");
    assert.strictEqual(nm.headers.etag, r.headers.etag);
    const head = await req("/", { method: "HEAD" });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(head.headers[EN], r.headers[EN]);
    const js304 = await req("/app.js", { headers: { "If-None-Match": (await req("/app.js")).headers.etag } });
    assert.strictEqual(js304.status, 304);
    assert.strictEqual(js304.headers[EN], undefined);
  });
  fs.rmSync(t.root, { recursive: true, force: true });
});

test("hash keshi: size+mtime o'zgarmasa qayta o'qilmaydi, mtime o'zgarsa yangilanadi", async () => {
  const t = tmpTree();
  const file = path.join(t.pub, "index.html");
  const mtime = new Date("2026-01-01T00:00:00Z");
  fs.utimesSync(file, mtime, mtime);
  await serve(handlerFor(t, "report"), async (req) => {
    assert.ok((await req("/")).headers[RO].includes(h(REDIRECT)));
    // bir xil uzunlikdagi boshqa skript, mtime qaytariladi — kesh eski hashni beradi
    const same = HTML.replace(REDIRECT, REDIRECT.replace("endsWith", "endsWitH"));
    assert.strictEqual(same.length, HTML.length);
    fs.writeFileSync(file, same);
    fs.utimesSync(file, mtime, mtime);
    const cached = (await req("/")).headers[RO];
    assert.ok(cached.includes(h(REDIRECT)), "keshdan");
    const later = new Date("2026-01-02T00:00:00Z");
    fs.utimesSync(file, later, later);
    const fresh = (await req("/")).headers[RO];
    assert.ok(!fresh.includes(h(REDIRECT)), "eski hash ketdi");
    assert.ok(fresh.includes(h(REDIRECT.replace("endsWith", "endsWitH"))) && fresh.includes(h(IMPORTMAP)));
  });
  fs.rmSync(t.root, { recursive: true, force: true });
});

test("mehmon rejimi: login sahifasi o'z CSP'sini saqlaydi; kirgandan keyin ilova CSP'si", async () => {
  const t = tmpTree();
  const auth = createAuth({ password: "parol-1234567", trustedProxies: [], loginFile: path.join(t.root, "login.html"), log: () => {}, delayMs: 0 });
  await serve(createHttpHandler({ publicDir: t.pub, xtermDir: t.root, threeDir: t.root, threeFiles: {}, guest: true, auth, csp: "enforce" }), async (req) => {
    for (const r of [await req("/"), await req("/index.html"), await req("/login", { method: "POST", body: "p=wrong" })]) {
      assert.strictEqual(r.headers[EN], LOGIN_CSP, r.status);
      assert.strictEqual(r.headers[RO], undefined);
    }
    assert.strictEqual((await req("/styles/login.css")).headers[EN], undefined);
    const ok = await req("/login", { method: "POST", body: "p=parol-1234567" });
    const cookie = ok.headers["set-cookie"][0].split(";")[0];
    const page = await req("/", { headers: { Cookie: cookie } });
    assert.strictEqual(page.body, HTML);
    assert.ok(page.headers[EN].includes(h(IMPORTMAP)) && page.headers[EN] !== LOGIN_CSP);
  });
  fs.rmSync(t.root, { recursive: true, force: true });
});

test("parseCspMode: standart enforce, report/off env bilan; noto'g'ri qiymat — enforce va bitta ogohlantirish", () => {
  const warns = [];
  const warn = (m) => warns.push(m);
  assert.strictEqual(parseCspMode(undefined, warn), "enforce");
  assert.strictEqual(parseCspMode("", warn), "enforce");
  assert.strictEqual(parseCspMode("  ", warn), "enforce");
  assert.strictEqual(parseCspMode("Report", warn), "report");
  assert.strictEqual(parseCspMode("enforce", warn), "enforce");
  assert.strictEqual(parseCspMode(" OFF ", warn), "off");
  assert.strictEqual(parseCspMode("report", warn), "report");
  assert.strictEqual(warns.length, 0);
  assert.strictEqual(parseCspMode("strict", warn), "enforce");
  assert.strictEqual(warns.length, 1);
  assert.match(warns[0], /OFFICE_CSP="strict"/);
});

test("config.CSP_MODE env'dan: berilmasa enforce, OFFICE_CSP=report — eski Report-Only rejimi", () => {
  const { execFileSync } = require("child_process");
  const mode = (extra) => {
    const env = { ...process.env, ...extra };
    if (!("OFFICE_CSP" in extra)) delete env.OFFICE_CSP;
    return execFileSync(process.execPath, ["-e", "process.stdout.write(require('./server/config').CSP_MODE)"],
      { cwd: path.join(__dirname, "..", ".."), env, encoding: "utf8" });
  };
  assert.strictEqual(mode({}), "enforce");
  assert.strictEqual(mode({ OFFICE_CSP: "report" }), "report");
  assert.strictEqual(mode({ OFFICE_CSP: "off" }), "off");
});

test("warnCspOff: off'da ogohlantirish, mehmon rejimida kuchliroq; boshqa rejimlarda jim", () => {
  const warns = [];
  const warn = (m) => warns.push(m);
  warnCspOff("enforce", true, warn);
  warnCspOff("report", false, warn);
  assert.strictEqual(warns.length, 0);
  warnCspOff("off", false, warn);
  warnCspOff("off", true, warn);
  assert.strictEqual(warns.length, 2);
  assert.match(warns[0], /OFFICE_CSP=off/);
  assert.doesNotMatch(warns[0], /internetga/);
  assert.match(warns[1], /mehmon rejimida.*internetga ochiq/);
});

test("createHttpHandler: noma'lum csp satri — enforce (fail-closed)", async () => {
  const t = tmpTree();
  for (const bad of ["strict", "Report", null]) {
    await serve(handlerFor(t, bad), async (req) => {
      const r = await req("/");
      assert.ok(r.headers[EN], String(bad));
      assert.strictEqual(r.headers[RO], undefined, String(bad));
    });
  }
  fs.rmSync(t.root, { recursive: true, force: true });
});
