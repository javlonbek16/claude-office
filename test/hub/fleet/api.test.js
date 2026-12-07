"use strict";
// Fleet panel API: sarlavhalar (CSP, CORS yo'q), statik, Origin/Host/Content-Type, admin kod (faqat lokal), login/logout, limitlar.
const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const { startHub, request, post, get, adminCode, login } = require("./helpers");
const { CSP } = require("../../../hub/fleet/server");

const noCors = (r) => assert.ok(!Object.keys(r.headers).some((k) => k.startsWith("access-control-")), "CORS sarlavhasi bo'lmasin");

test("security headers on static and API responses; redirects; no CORS; OPTIONS 405", async (t) => {
  const h = await startHub(t);
  const page = await get(h.port, "/fleet/");
  assert.equal(page.status, 200);
  assert.match(page.headers["content-type"], /^text\/html/);
  assert.ok(!/<script>/.test(page.body), "inline skript yo'q");
  const api = await get(h.port, "/fleet/api/me");
  for (const r of [page, api]) {
    assert.equal(r.headers["content-security-policy"], CSP);
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.equal(r.headers["referrer-policy"], "no-referrer");
    noCors(r);
  }
  assert.equal(api.headers["cache-control"], "no-store");
  for (const p of ["/", "/fleet"]) {
    const r = await get(h.port, p);
    assert.equal(r.status, 302);
    assert.equal(r.headers.location, "/fleet/");
  }
  for (const p of ["/fleet/api/login", "/fleet/api/devices", "/fleet/"]) {
    const r = await request(h.port, { method: "OPTIONS", path: p, headers: { Origin: "http://evil.example", "Access-Control-Request-Method": "POST" } });
    assert.equal(r.status, 405, p);
    noCors(r);
  }
});

test("static: index.html served, traversal and unknown types 404", async (t) => {
  const h = await startHub(t);
  assert.equal((await get(h.port, "/fleet/index.html")).status, 200);
  for (const p of ["/fleet/..%2f..%2fpackage.json", "/fleet/%2e%2e/server.js", "/fleet/../server.js", "/fleet/.hidden.js", "/fleet/nope.txt", "/fleet/missing.js", "/fleet/api"]) {
    assert.equal((await get(h.port, p)).status, 404, p);
  }
});

test("API without cookie → 401 (me, devices, enter, logout)", async (t) => {
  const h = await startHub(t);
  assert.equal((await get(h.port, "/fleet/api/me")).status, 401);
  assert.equal((await get(h.port, "/fleet/api/devices")).status, 401);
  assert.equal((await post(h.port, "/fleet/api/enter", { deviceId: "x", office: "main" })).status, 401);
  assert.equal((await post(h.port, "/fleet/api/logout", {})).status, 401);
  assert.equal((await get(h.port, "/fleet/api/me", "fleet_sess=" + "A".repeat(43))).status, 401);
});

test("POST checks: foreign/missing Origin 403, wrong content-type 415, big body 413, foreign Host 421", async (t) => {
  const h = await startHub(t);
  const cookie = await login(h);
  const body = { deviceId: "x", office: "main" };
  assert.equal((await post(h.port, "/fleet/api/enter", body, { cookie, headers: { Origin: "http://evil.example" } })).status, 403);
  assert.equal((await post(h.port, "/fleet/api/login", { code: "x" }, { headers: { Origin: "http://evil.example" } })).status, 403);
  const noOrigin = await request(h.port, { method: "POST", path: "/fleet/api/enter", body, headers: { "Content-Type": "application/json", Cookie: cookie } });
  assert.equal(noOrigin.status, 403);
  assert.equal((await post(h.port, "/fleet/api/enter", body, { cookie, headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await post(h.port, "/fleet/api/login", "code=x", { headers: { "Content-Type": "application/x-www-form-urlencoded" } })).status, 415);
  assert.equal((await post(h.port, "/fleet/api/enter", { office: "x".repeat(5000) }, { cookie })).status, 413);
  assert.equal((await post(h.port, "/fleet/api/enter", "{bad", { cookie })).status, 400);
  assert.equal((await get(h.port, "/fleet/api/me", cookie, { Host: "evil.example:80" })).status, 421);
  assert.equal((await get(h.port, "/fleet/api/me", cookie, { Host: `rebind.example:${h.port}` })).status, 421);
  assert.equal((await get(h.port, "/fleet/api/me", cookie, { Host: `localhost:${h.port}` })).status, 200);
  assert.equal((await post(h.port, "/fleet/api/logout", {}, { cookie, headers: { Origin: `http://localhost:${h.port}` } })).status, 204);
});

test("admin code: only true local requests with the admin token", async (t) => {
  const h = await startHub(t);
  const tok = require("fs").readFileSync(h.files.adminTokenFile, "utf8").trim();
  assert.equal((await adminCode(h, {})).status, 401);
  assert.equal((await adminCode(h, { Authorization: `Bearer ${"0".repeat(64)}` })).status, 401);
  assert.equal((await adminCode(h, { "X-Office-Token": tok })).status, 401);   // faqat Authorization
  const auth = { Authorization: `Bearer ${tok}` };
  assert.equal((await adminCode(h, { ...auth, "Tailscale-User-Login": "me@example.com" })).status, 403);
  assert.equal((await adminCode(h, { ...auth, Host: "box.tail1234.ts.net" })).status, 403);
  assert.equal((await adminCode(h, { ...auth, "X-Forwarded-For": "100.64.0.2" })).status, 403);
  assert.equal((await adminCode(h, { ...auth, Forwarded: "for=100.64.0.2" })).status, 403);
  assert.equal((await adminCode(h, { ...auth, "X-Real-IP": "100.64.0.2" })).status, 403);
  assert.equal((await adminCode(h, { ...auth, Origin: `http://127.0.0.1:${h.port}` })).status, 403);
  assert.equal((await request(h.port, { path: "/fleet/admin/code", headers: auth })).status, 405);
  const ok = await adminCode(h, auth);
  assert.equal(ok.status, 200);
  assert.match(ok.json().code, /^[A-Z2-7]{12}$/);
  assert.equal(require("fs").statSync(h.files.adminTokenFile).mode & 0o777, 0o600);
});

test("login flow: cookie flags, me 200, single-use code, expired code, logout clears", async (t) => {
  const h = await startHub(t);
  const code = (await adminCode(h)).json().code;
  const r = await post(h.port, "/fleet/api/login", { code: code.toLowerCase() });
  assert.equal(r.status, 204);
  const sc = r.headers["set-cookie"][0];
  assert.match(sc, /^fleet_sess=[A-Za-z0-9_-]{43}; /);
  for (const flag of ["HttpOnly", "SameSite=Strict", "Path=/fleet", "Max-Age=43200"]) assert.ok(sc.split("; ").includes(flag), flag);
  assert.ok(!/Secure/.test(sc));
  const cookie = sc.split(";")[0];
  const me = await get(h.port, "/fleet/api/me", cookie);
  assert.equal(me.status, 200);
  assert.deepEqual(me.json(), { ok: true });
  assert.equal((await post(h.port, "/fleet/api/login", { code })).status, 401);          // bir martalik
  const late = (await adminCode(h)).json().code;
  h.clock.offset += 61 * 1000;
  assert.equal((await post(h.port, "/fleet/api/login", { code: late })).status, 401);    // muddati o'tgan
  const out = await post(h.port, "/fleet/api/logout", {}, { cookie });
  assert.equal(out.status, 204);
  assert.match(out.headers["set-cookie"][0], /^fleet_sess=; .*Max-Age=0/);
  assert.equal((await get(h.port, "/fleet/api/me", cookie)).status, 401);
  h.clock.offset += 13 * 3600 * 1000;
  const c2 = await login(h);
  assert.equal((await get(h.port, "/fleet/api/me", c2)).status, 200);
  h.clock.offset += 12 * 3600 * 1000 + 1000;                                              // sessiya 12 soat
  assert.equal((await get(h.port, "/fleet/api/me", c2)).status, 401);
});

test("https mode: __Host-fleet_sess with Path=/ and Secure; only the matching name is accepted", async (t) => {
  // plain hub: klient X-Forwarded-Proto'si https rejimini yoqmaydi
  const plain = await startHub(t);
  const pr = await post(plain.port, "/fleet/api/login", { code: (await adminCode(plain)).json().code }, { headers: { "X-Forwarded-Proto": "https" } });
  assert.match(pr.headers["set-cookie"][0], /^fleet_sess=.*Path=\/fleet;/);
  const h = await startHub(t, { secure: true });
  const https = {};
  const code = (await adminCode(h)).json().code;
  const r = await post(h.port, "/fleet/api/login", { code }, { headers: https });
  const sc = r.headers["set-cookie"][0];
  assert.match(sc, /^__Host-fleet_sess=[A-Za-z0-9_-]{43}; /);
  for (const flag of ["HttpOnly", "SameSite=Strict", "Path=/", "Secure", "Max-Age=43200"]) assert.ok(sc.split("; ").includes(flag), flag);
  const sid = sc.split(";")[0].split("=")[1];
  assert.equal((await get(h.port, "/fleet/api/me", `__Host-fleet_sess=${sid}`, https)).status, 200);
  assert.equal((await get(h.port, "/fleet/api/me", `fleet_sess=${sid}`, https)).status, 401);
  const out = await post(h.port, "/fleet/api/logout", {}, { cookie: `__Host-fleet_sess=${sid}`, headers: https });
  assert.equal(out.status, 204);
  assert.match(out.headers["set-cookie"][0], /^__Host-fleet_sess=; .*Path=\/;.*Max-Age=0; Secure$/);

  const h2 = await startHub(t, { secure: true });
  const r2 = await post(h2.port, "/fleet/api/login", { code: (await adminCode(h2)).json().code });
  assert.match(r2.headers["set-cookie"][0], /^__Host-fleet_sess=.*; Secure$/);
});

test("login failures: 10 per minute, then 429", async (t) => {
  const h = await startHub(t);
  for (let i = 0; i < 10; i++) assert.equal((await post(h.port, "/fleet/api/login", { code: "AAAAAAAAAAAA" })).status, 401);
  assert.equal((await post(h.port, "/fleet/api/login", { code: "AAAAAAAAAAAA" })).status, 429);
  assert.ok(h.audit().some((a) => a.event === "login" && a.result === "limited"));
  h.clock.offset += 61 * 1000;
  assert.equal((await post(h.port, "/fleet/api/login", { code: "AAAAAAAAAAAA" })).status, 401);
});

test("slow request headers are cut off (requestTimeout)", async (t) => {
  const h = await startHub(t, { timeouts: { requestMs: 300 } });
  assert.equal(h.hub.server.headersTimeout, 300);
  const sock = net.connect(h.port, "127.0.0.1");
  sock.on("error", () => {});
  sock.write("GET /fleet/ HTTP/1.1\r\nHost: 127.0.0.1\r\n");
  const t0 = Date.now();
  await new Promise((resolve) => sock.on("close", resolve));
  assert.ok(Date.now() - t0 < 2000);
});
