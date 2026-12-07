"use strict";
// CO_FLEET_REMOTE_ORIGIN (server/fleet-link.js createRemoteGate + http.js/ws.js/owner.js): masofadan (tailscale serve)
// egasi so'rovlari faqat bitta Origin/Host, aniq login, Funnel'siz va egasi cookie bilan; mint kodi cookie'si 12 soat,
// masofadan Secure; bayroqsiz — proxy so'rovi avvalgidek 403
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { createHttpHandler } = require("../../server/http");
const { attachWs } = require("../../server/ws");
const { createOwner, COOKIE_MAX_AGE, FLEET_COOKIE_MAX_AGE } = require("../../server/owner");
const { createRemoteGate, funnelOn, originOk } = require("../../server/fleet-link");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "co-fleet-remote-"));
const ORIGIN = "https://box.tail1234.ts.net:8444";
const HOST = "box.tail1234.ts.net:8444";
const LOGIN = "egasi@github";

function gate(opts = {}) {
  const logs = [];
  const g = createRemoteGate({
    origin: ORIGIN, ownerLogin: LOGIN, host: "127.0.0.1", funnelStatus: async () => ({}),
    warn: (s) => logs.push(String(s)), info: (s) => logs.push(String(s)), ...opts,
  });
  return { g, logs };
}

// Proxy (tailscale serve) orqali kelgan so'rov sarlavhalari
const viaServe = (extra = {}) => ({
  Host: HOST, "X-Forwarded-Host": HOST, "X-Forwarded-For": "100.64.0.7", "X-Forwarded-Proto": "https",
  "Tailscale-User-Login": LOGIN, "Tailscale-User-Name": "Egasi", ...extra,
});

const fakeReq = (headers, remoteAddress = "127.0.0.1") => ({
  headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), socket: { remoteAddress },
});

test("gate yoqilmaydi: origin yo'q (sukut), mehmon, HOST≠127.0.0.1, login yo'q, owner o'chiq, origin noto'g'ri", async () => {
  assert.strictEqual(createRemoteGate({ origin: "", ownerLogin: LOGIN, host: "127.0.0.1" }), null);
  for (const [opts, why] of [
    [{ guest: true }, /mehmon/], [{ host: "0.0.0.0" }, /HOST/], [{ ownerLogin: "" }, /OWNER_LOGIN/],
    [{ ownerEnabled: false }, /egasi tokeni/], [{ origin: "http://box.ts.net:8444" }, /https/],
    [{ origin: ORIGIN + "/x" }, /https/], [{ origin: ORIGIN + "/" }, /https/],
  ]) {
    const { g, logs } = gate(opts);
    assert.strictEqual(g, null, JSON.stringify(opts));
    assert.match(logs.join("\n"), why);
  }
  assert.ok(originOk(ORIGIN));
});

test("gate: Funnel aniqlansa yoki holatni tekshirib bo'lmasa — o'chiq (fail closed)", async () => {
  const u = new URL(ORIGIN);
  assert.strictEqual(funnelOn({ AllowFunnel: { "box.tail1234.ts.net:8444": true } }, u), true);
  assert.strictEqual(funnelOn({ AllowFunnel: { "box.tail1234.ts.net:443": true } }, u), false);
  assert.strictEqual(funnelOn({}, u), false);
  let cfg = { AllowFunnel: { "box.tail1234.ts.net:8444": true } };
  const { g, logs } = gate({ funnelStatus: async () => cfg });
  try {
    await g.ready;
    assert.strictEqual(g.active(), false);
    assert.strictEqual(g.allows(fakeReq(viaServe())), false);
    assert.match(logs.join("\n"), /Funnel/);
    assert.ok(!logs.join("\n").includes(LOGIN), "login log'da to'liq yozilmaydi");
    cfg = {};
    await g.check();
    assert.match(logs.join("\n"), /e\*\*\*@github/);
    assert.ok(!logs.join("\n").includes(LOGIN));
    assert.strictEqual(g.allows(fakeReq(viaServe())), true);
    cfg = null;
    const bad = gate({ funnelStatus: async () => { throw new Error("tailscale yo'q"); } });
    await bad.g.ready;
    assert.strictEqual(bad.g.allows(fakeReq(viaServe())), false);
    bad.g.stop();
  } finally { g.stop(); }
});

test("gate.allows: Funnel sarlavhasi, login yo'q/boshqa, Host/X-Forwarded-Host/Origin begona, Origin yo'q (POST/WS), lokal bo'lmagan socket", async () => {
  const { g } = gate();
  try {
    await g.ready;
    assert.strictEqual(g.allows(fakeReq(viaServe())), true, "GET navigatsiya: Origin'siz");
    assert.strictEqual(g.allows(fakeReq(viaServe({ Origin: ORIGIN })), { needOrigin: true }), true);
    const no = (h, opts, addr) => assert.strictEqual(g.allows(fakeReq(h, addr), opts), false, JSON.stringify(h));
    no(viaServe({ "Tailscale-Funnel-Request": "?1" }));
    const { "Tailscale-User-Login": _l, ...noLogin } = viaServe();
    no(noLogin);
    no(viaServe({ "Tailscale-User-Login": "begona@github" }));
    assert.strictEqual(g.allows(fakeReq(viaServe({ "Tailscale-User-Login": "EGASI@GitHub" }))), true, "login katta-kichik harfga sezgir emas");
    no(viaServe({ "Tailscale-User-Login": "egasi@github.evil" }));
    no(viaServe({ Host: "evil.ts.net:8444" }));
    no(viaServe({ "X-Forwarded-Host": "evil.ts.net" }));
    no(viaServe({ Origin: "https://evil.example" }));
    no(viaServe({ Origin: "null" }));
    no(viaServe(), { needOrigin: true });
    no(viaServe(), {}, "100.64.0.7");
  } finally { g.stop(); }
});

// HTTP + WS: haqiqiy owner (vaqtinchalik token), remote gate, statik papka
async function start({ remote: withRemote = true } = {}) {
  const dir = tmp();
  const pub = path.join(dir, "public");
  fs.mkdirSync(pub, { recursive: true });
  fs.writeFileSync(path.join(pub, "index.html"), "<h1>ofis</h1>");
  fs.writeFileSync(path.join(pub, "app.js"), "1");
  const g = withRemote ? gate().g : null;
  if (g) await g.ready;
  const owner = createOwner({ file: path.join(dir, "cfg", "office-owner.token"), warn: () => {}, remote: g });
  const server = http.createServer(createHttpHandler({ publicDir: pub, xtermDir: pub, threeDir: pub, threeFiles: {}, owner, remote: g }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const ws = attachWs({
    server, guest: false, guestAuthed: () => false, owner, home: "/home/u",
    poller: { subscribe() {}, unsubscribe() {} }, actions: {}, notifs: { items: () => [] },
    makeMirror: () => ({ close: async () => {} }), warn: () => {}, remote: g,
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
  const post = (p, obj, headers = {}) => req(p, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(obj) });
  const upgrade = (headers) => new Promise((resolve, reject) => {
    const r = http.request({
      host: "127.0.0.1", port, path: "/",
      headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"), ...headers },
    });
    r.on("upgrade", (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    r.on("response", (res) => { res.resume(); resolve(res.statusCode); });
    r.on("error", reject);
    r.end();
  });
  const close = () => {
    if (g) g.stop();
    for (const c of ws.clients) c.ws.terminate();
    ws.wss.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { port, req, post, upgrade, owner, close };
}

test("HTTP masofadan: cookie'siz faqat egasi sahifasi va POST /owner; mint kodi -> Secure, 12 soat cookie; keyin statik va WS", async () => {
  const s = await start();
  try {
    let r = await s.req("/", { headers: viaServe() });
    assert.strictEqual(r.status, 200);
    assert.match(r.headers["content-security-policy"], /default-src 'none'/, "egasi sahifasi (owner.html)");
    assert.strictEqual((await s.req("/app.js", { headers: viaServe() })).status, 403, "cookie'siz statik yo'q");
    assert.strictEqual((await s.req("/health", { headers: viaServe() })).status, 403);
    assert.strictEqual((await s.req("/auth/status", { headers: viaServe() })).status, 403);
    // /owner/code (token -> kod) faqat lokal
    r = await s.post("/owner/code", {}, viaServe({ Origin: ORIGIN, "X-Office-Token": s.owner.token() }));
    assert.strictEqual(r.status, 403);
    // POST /owner: Origin majburiy
    const code = s.owner.mintCode();
    assert.strictEqual((await s.post("/owner", { code }, viaServe())).status, 403, "Origin'siz POST");
    assert.strictEqual((await s.post("/owner", { code }, viaServe({ Origin: "https://evil.example" }))).status, 403);
    r = await s.post("/owner", { code }, viaServe({ Origin: ORIGIN }));
    assert.strictEqual(r.status, 204);
    const sc = r.headers["set-cookie"][0];
    assert.match(sc, /; Secure/);
    assert.match(sc, new RegExp(`Max-Age=${FLEET_COOKIE_MAX_AGE}(;|$)`));
    assert.match(sc, /HttpOnly; SameSite=Strict/);
    const cookie = sc.split(";")[0];
    assert.strictEqual((await s.req("/app.js", { headers: viaServe({ Cookie: cookie }) })).status, 200);
    r = await s.req("/", { headers: viaServe({ Cookie: cookie }) });
    assert.strictEqual(r.body, "<h1>ofis</h1>");
    // cookie bor, lekin login yo'q / boshqa / Funnel / begona Host — 403
    const { "Tailscale-User-Login": _l, ...noLogin } = viaServe({ Cookie: cookie });
    assert.strictEqual((await s.req("/app.js", { headers: noLogin })).status, 403);
    assert.strictEqual((await s.req("/", { headers: viaServe({ Cookie: cookie, "Tailscale-User-Login": "begona@x" }) })).status, 403);
    assert.strictEqual((await s.req("/", { headers: viaServe({ Cookie: cookie, "Tailscale-Funnel-Request": "?1" }) })).status, 403);
    assert.strictEqual((await s.req("/", { headers: viaServe({ Cookie: cookie, Host: "evil.ts.net", "X-Forwarded-Host": "evil.ts.net" }) })).status, 403);
    // WS: Origin + cookie + login
    assert.strictEqual(await s.upgrade(viaServe({ Origin: ORIGIN, Cookie: cookie })), 101);
    assert.strictEqual(await s.upgrade(viaServe({ Origin: ORIGIN })), 403, "cookie'siz");
    assert.strictEqual(await s.upgrade(viaServe({ Cookie: cookie })), 403, "Origin'siz");
    assert.strictEqual(await s.upgrade(viaServe({ Origin: "https://evil.example", Cookie: cookie })), 403);
    assert.strictEqual(await s.upgrade({ ...noLogin, Origin: ORIGIN }), 403, "login yo'q");
    assert.strictEqual(await s.upgrade(viaServe({ Origin: ORIGIN, Cookie: cookie, "Tailscale-Funnel-Request": "?1" })), 403);
    assert.strictEqual(await s.upgrade(viaServe({ Origin: ORIGIN, "X-Office-Token": s.owner.token() })), 403, "masofadan token sarlavhasi o'tmaydi");
  } finally { s.close(); }
});

test("lokal kirish: CLI kodi — avvalgidek (30 kun, Secure'siz); mint kodi lokal — 12 soat, Secure'siz; kod bir martalik", async () => {
  const s = await start();
  try {
    const local = { Origin: `http://127.0.0.1:${s.port}` };
    const c = await s.post("/owner/code", {}, { "X-Office-Token": s.owner.token() });
    let r = await s.post("/owner", { code: JSON.parse(c.body).code }, local);
    assert.strictEqual(r.status, 204);
    assert.strictEqual(r.headers["set-cookie"][0].replace(/co_owner=[0-9a-f]+/, "co_owner=X"), `co_owner=X; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`);
    const code = s.owner.mintCode();
    r = await s.post("/owner", { code }, local);
    assert.strictEqual(r.status, 204);
    assert.match(r.headers["set-cookie"][0], new RegExp(`Max-Age=${FLEET_COOKIE_MAX_AGE}$`));
    assert.strictEqual((await s.post("/owner", { code }, local)).status, 401, "bir martalik");
  } finally { s.close(); }
});

test("bayroqsiz (remote yo'q): proxy orqali kelgan so'rov — avvalgidek 403, WS ham", async () => {
  const s = await start({ remote: false });
  try {
    assert.strictEqual((await s.req("/", { headers: viaServe() })).status, 403);
    assert.strictEqual((await s.post("/owner", { code: s.owner.mintCode() }, viaServe({ Origin: ORIGIN }))).status, 403);
    assert.strictEqual(await s.upgrade(viaServe({ Origin: ORIGIN })), 403);
    assert.strictEqual((await s.req("/")).status, 200, "lokal — avvalgidek");
  } finally { s.close(); }
});
