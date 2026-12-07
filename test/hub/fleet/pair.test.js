"use strict";
// Qurilma juftlash (RFC 8628): start -> poll -> admin approve -> token (bir marta) -> runner WS; muddat, slow_down, deny, limitlar,
// admin API himoyasi, nom bandligi, panel marshrutlari (sessiya), audit'da maxfiylar yo'q, revoke -> 4401.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const { startHub, request, post, get, admin, pairPost, adminToken, login, devices, runner, until } = require("./helpers");
const { ALPHABET } = require("../../../hub/fleet/pairing");

const START = "/fleet/v0/pair/start", POLL = "/fleet/v0/pair/poll";
const USER_RE = new RegExp(`^[${ALPHABET}]{4}-[${ALPHABET}]{4}$`);

const start = (h, body = {}, headers) => pairPost(h.port, START, body, headers);
const poll = (h, deviceCode, headers) => pairPost(h.port, POLL, { device_code: deviceCode }, headers);
const approve = (h, body) => admin(h, "POST", "/fleet/admin/pair/approve", body);
const deny = (h, userCode) => admin(h, "POST", "/fleet/admin/pair/deny", { user_code: userCode });
const pending = async (h) => (await admin(h, "GET", "/fleet/admin/pair")).json().pending;
// Poll oralig'idan o'tish (soxta soat)
const wait = (h, s = 5) => { h.clock.offset += s * 1000 + 1; };

async function begin(h, body) {
  const r = await start(h, body);
  assert.equal(r.status, 200);
  return r.json();
}

test("full flow: start → pending → admin approve → poll gives token once → token opens runner WS", async (t) => {
  const h = await startHub(t);
  const s = await begin(h, { name: "mac" });
  assert.match(s.device_code, /^[A-Za-z0-9_-]{43}$/);
  assert.match(s.user_code, USER_RE);
  assert.equal(s.interval, 5);
  assert.equal(s.expires_in, 600);
  assert.equal(s.verification_uri, `http://127.0.0.1:${h.port}/fleet/`);
  assert.equal(h.audit().find((a) => a.event === "pair-start").result, "ok");

  let r = await poll(h, s.device_code);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "authorization_pending" });

  const p = await pending(h);
  assert.equal(p.length, 1);
  assert.deepEqual(Object.keys(p[0]).sort(), ["ageSec", "expiresInSec", "hint", "ip", "name", "status"]);
  assert.equal(p[0].hint, `${s.user_code.slice(0, 2)}**-**${s.user_code.slice(7)}`);
  assert.equal(p[0].name, "mac");
  assert.equal(p[0].status, "pending");
  assert.equal(p[0].ip, "127.0.0.1");

  // kod kichik harf va bo'sh joy bilan terilsa ham
  const a = await approve(h, { user_code: ` ${s.user_code.toLowerCase().replace("-", " - ")} `, name: "mac-book", enterUrl: "http://127.0.0.1:7842/" });
  assert.equal(a.status, 200);
  assert.deepEqual(a.json(), { name: "mac-book", ip: "127.0.0.1" });
  assert.equal((await pending(h))[0].status, "approved");

  wait(h);
  r = await poll(h, s.device_code);
  assert.equal(r.status, 200);
  const { token, device_id, name } = r.json();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(name, "mac-book");
  const row = JSON.parse(fs.readFileSync(h.files.registryFile, "utf8")).devices.find((d) => d.id === device_id);
  assert.equal(row.name, "mac-book");
  assert.equal(row.enter_url, "http://127.0.0.1:7842");

  wait(h);
  r = await poll(h, s.device_code);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "invalid_grant" });          // approved → consumed: token ikkinchi marta berilmaydi
  assert.deepEqual(await pending(h), []);

  const ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello();
  const cookie = await login(h);
  await until(async () => (await devices(h, cookie)).find((d) => d.id === device_id && d.online));
  assert.ok(h.audit().some((x) => x.event === "pair-poll" && x.result === "consumed" && x.deviceId === device_id));
});

test("expiry: poll → expired_token (then invalid_grant); approve of an expired code → 404", async (t) => {
  const h = await startHub(t);
  const a = await begin(h);
  const b = await begin(h);
  h.clock.offset += 601 * 1000;
  assert.equal((await approve(h, { user_code: b.user_code, name: "x" })).status, 404);
  let r = await poll(h, a.device_code);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "expired_token" });
  r = await poll(h, a.device_code);
  assert.deepEqual(r.json(), { error: "invalid_grant" });
  assert.deepEqual(await pending(h), []);
  assert.ok(h.audit().some((x) => x.event === "pair-poll" && x.result === "expired"));
});

test("slow_down: polling faster than interval raises it by 5", async (t) => {
  const h = await startHub(t);
  const s = await begin(h);
  assert.deepEqual((await poll(h, s.device_code)).json(), { error: "authorization_pending" });
  let r = await poll(h, s.device_code);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "slow_down", interval: 10 });
  wait(h, 5);
  assert.deepEqual((await poll(h, s.device_code)).json(), { error: "slow_down", interval: 15 });   // endi 10 s kerak edi
  wait(h, 15);
  assert.deepEqual((await poll(h, s.device_code)).json(), { error: "authorization_pending" });
});

test("deny → {ok:true}; poll gets access_denied once; approving a denied code → 404", async (t) => {
  const h = await startHub(t);
  const s = await begin(h, { name: "evil" });
  const d = await deny(h, s.user_code);
  assert.equal(d.status, 200);
  assert.deepEqual(d.json(), { ok: true });
  assert.equal((await approve(h, { user_code: s.user_code, name: "evil" })).status, 404);
  const r = await poll(h, s.device_code);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "access_denied" });
  wait(h);
  assert.deepEqual((await poll(h, s.device_code)).json(), { error: "invalid_grant" });
  assert.ok(h.audit().some((x) => x.event === "pair-deny" && x.result === "ok" && x.via === "admin"));
});

test("limits: 6th start per IP → 429; live cap → 503; 6th wrong user_code → 429; unknown device_code > 10/min → 429", async (t) => {
  const h = await startHub(t, { pair: { maxLivePerIp: 100 } });   // bu yerda faqat start tezligi tekshiriladi
  for (let i = 0; i < 5; i++) await begin(h);
  let r = await start(h);
  assert.equal(r.status, 429);
  assert.deepEqual(r.json(), { error: "rate" });
  // boshqa IP (tailscale serve: loopback + X-Forwarded-For oxirgi yozuvi) o'z limitiga ega
  assert.equal((await start(h, {}, { "X-Forwarded-For": "1.2.3.4, 100.64.0.7" })).status, 200);
  assert.ok((await pending(h)).some((p) => p.ip === "100.64.0.7"));
  h.clock.offset += 61 * 1000;
  assert.equal((await start(h)).status, 200);

  for (let i = 0; i < 5; i++) assert.equal((await approve(h, { user_code: "2222-2222", name: "x" })).status, 404);
  r = await approve(h, { user_code: "2222-2222", name: "x" });
  assert.equal(r.status, 429);
  assert.deepEqual(r.json(), { error: "rate" });
  assert.equal((await deny(h, "3333-3333")).status, 429);        // approve va deny umumiy limiter

  for (let i = 0; i < 10; i++) assert.deepEqual((await poll(h, "A".repeat(43))).json(), { error: "invalid_grant" });
  r = await poll(h, "A".repeat(43));
  assert.equal(r.status, 429);
  assert.deepEqual(r.json(), { error: "rate" });

  // bitta IP'dan tirik juftlash ≤ 3 (security Low-1); boshqa IP (tailscale serve XFF) — alohida
  const ipc = await startHub(t);
  for (let i = 0; i < 3; i++) assert.equal((await start(ipc)).status, 200);
  r = await start(ipc);
  assert.equal(r.status, 429);
  assert.deepEqual(r.json(), { error: "rate" });
  assert.equal((await start(ipc, {}, { "X-Forwarded-For": "100.64.0.7" })).status, 200);

  const small = await startHub(t, { pair: { maxLive: 2 } });
  await begin(small);
  await begin(small);
  r = await start(small);
  assert.equal(r.status, 503);
  assert.deepEqual(r.json(), { error: "busy" });
});

test("pair endpoints: Origin → 403, non-JSON → 415, foreign Host → 421, GET → 405, bad name → 400", async (t) => {
  const h = await startHub(t);
  assert.equal((await start(h, {}, { Origin: `http://127.0.0.1:${h.port}` })).status, 403);
  assert.equal((await poll(h, "x", { Origin: "http://evil.example" })).status, 403);
  assert.equal((await start(h, "name=x", { "Content-Type": "application/x-www-form-urlencoded" })).status, 415);
  assert.equal((await start(h, {}, { Host: `evil.example:${h.port}` })).status, 421);
  assert.equal((await request(h.port, { path: START })).status, 405);
  assert.equal((await request(h.port, { method: "POST", path: "/fleet/v0/nope" })).status, 404);
  for (const name of ["", " mac", "-x", "a\nb", "x".repeat(65), 5]) {
    const r = await start(h, { name });
    assert.equal(r.status, 400, JSON.stringify(name));
    assert.deepEqual(r.json(), { error: "invalid_request" });
  }
  assert.equal((await start(h, "{bad")).status, 400);
});

test("admin API: X-Forwarded-For / non-loopback Host / Origin → 403; missing or wrong Bearer → 401; unknown 404; wrong method 405", async (t) => {
  const h = await startHub(t);
  const paths = [["GET", "/fleet/admin/pair"], ["POST", "/fleet/admin/pair/approve"], ["POST", "/fleet/admin/devices"], ["POST", "/fleet/admin/devices/revoke"]];
  for (const [method, p] of paths) {
    const body = method === "POST" ? {} : undefined;
    assert.equal((await admin(h, method, p, body, { "X-Forwarded-For": "100.64.0.2" })).status, 403, p);
    assert.equal((await admin(h, method, p, body, { Host: "box.tail1234.ts.net" })).status, 403, p);
    assert.equal((await admin(h, method, p, body, { Origin: `http://127.0.0.1:${h.port}` })).status, 403, p);
    assert.equal((await admin(h, method, p, body, { Authorization: "" })).status, 401, p);
    assert.equal((await admin(h, method, p, body, { Authorization: `Bearer ${"0".repeat(64)}` })).status, 401, p);
  }
  assert.equal((await admin(h, "GET", "/fleet/admin/nope")).status, 404);
  assert.equal((await admin(h, "GET", "/fleet/admin/devices")).status, 405);
  assert.equal((await admin(h, "POST", "/fleet/admin/devices", "name=x", { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await admin(h, "POST", "/fleet/admin/devices", { name: " bad" })).status, 400);
  assert.equal((await admin(h, "POST", "/fleet/admin/devices/revoke", { name: "nope" })).status, 404);
  assert.equal((await admin(h, "POST", "/fleet/admin/devices/enter-url", { name: "nope", enterUrl: "http://evil.com" })).status, 400);
});

test("pending never shows the full user_code", async (t) => {
  const h = await startHub(t);
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await begin(h)).user_code);
  const raw = (await admin(h, "GET", "/fleet/admin/pair")).body;
  const cookie = await login(h);
  const panel = (await get(h.port, "/fleet/api/pair", cookie)).body;
  for (const c of codes) {
    for (const body of [raw, panel]) assert.ok(!body.includes(c) && !body.includes(c.replace("-", "")), "to'liq kod chiqmasin");
  }
  assert.equal(JSON.parse(panel).pending.length, 3);
});

test("name reservation: second approve with the same name → 409; admin add of a reserved name → 409; active name → 409", async (t) => {
  const h = await startHub(t);
  const a = await begin(h);
  const b = await begin(h);
  assert.equal((await approve(h, { user_code: a.user_code, name: "mac" })).status, 200);
  let r = await approve(h, { user_code: b.user_code, name: "mac" });
  assert.equal(r.status, 409);
  assert.equal(r.json().error, "exists");
  r = await admin(h, "POST", "/fleet/admin/devices", { name: "mac" });
  assert.equal(r.status, 409);
  h.add("pc");
  assert.equal((await approve(h, { user_code: b.user_code, name: "pc" })).status, 409);
  assert.equal((await approve(h, { user_code: b.user_code, name: "pc2", enterUrl: "http://evil.com" })).status, 400);
  assert.equal((await approve(h, { user_code: b.user_code, name: "pc2" })).status, 200);
  // a olingach nom registry'da — endi bandlik registry orqali
  wait(h);
  assert.equal((await poll(h, a.device_code)).status, 200);
  assert.equal((await admin(h, "POST", "/fleet/admin/devices", { name: "mac" })).status, 409);
  r = await admin(h, "POST", "/fleet/admin/devices", { name: "free", enterUrl: "http://localhost:7900/" });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json()).sort(), ["enter_url", "id", "name", "token"]);
  assert.equal(r.json().enter_url, "http://localhost:7900");
});

test("approved pairing whose name was taken meanwhile (hand edit) → access_denied, audit name-conflict", async (t) => {
  const h = await startHub(t);
  const s = await begin(h);
  assert.equal((await approve(h, { user_code: s.user_code, name: "mac" })).status, 200);
  h.add("mac");                                                   // qo'lda tahrir (hub tekshiruvini chetlab)
  wait(h);
  const r = await poll(h, s.device_code);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "access_denied" });
  assert.ok(h.audit().some((x) => x.event === "pair-poll" && x.result === "name-conflict" && x.name === "mac"));
});

test("panel pair routes require a session; with a session they work like the admin API (via panel)", async (t) => {
  const h = await startHub(t);
  const s = await begin(h);
  assert.equal((await get(h.port, "/fleet/api/pair")).status, 401);
  assert.equal((await post(h.port, "/fleet/api/pair/approve", { user_code: s.user_code, name: "mac" })).status, 401);
  assert.equal((await post(h.port, "/fleet/api/pair/deny", { user_code: s.user_code })).status, 401);
  const cookie = await login(h);
  assert.equal((await post(h.port, "/fleet/api/pair/approve", { user_code: s.user_code, name: "mac" }, { cookie, headers: { Origin: "http://evil.example" } })).status, 403);
  const r = await post(h.port, "/fleet/api/pair/approve", { user_code: s.user_code, name: "mac" }, { cookie });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json(), { name: "mac", ip: "127.0.0.1" });
  assert.ok(h.audit().some((x) => x.event === "pair-approve" && x.result === "ok" && x.via === "panel"));
  const s2 = await begin(h);
  const d = await post(h.port, "/fleet/api/pair/deny", { user_code: s2.user_code }, { cookie });
  assert.equal(d.status, 200);
  assert.deepEqual(d.json(), { ok: true });
  assert.equal((await post(h.port, "/fleet/api/pair/deny", { user_code: "2222-2222" }, { cookie })).status, 404);
});

test("audit has no token, device_code, user_code; only allowed fields", async (t) => {
  const h = await startHub(t);
  const a = await begin(h, { name: "mac" });
  const b = await begin(h);
  await approve(h, { user_code: a.user_code, name: "mac", enterUrl: "https://mac.tail-x.ts.net:8444" });
  await deny(h, b.user_code);
  wait(h);
  const { token } = (await poll(h, a.device_code)).json();
  await poll(h, b.device_code);
  await approve(h, { user_code: "2222-2222", name: "x" });
  const haystack = fs.readFileSync(h.files.auditFile, "utf8") + "\n" + h.logs.join("\n");
  for (const secret of [token, a.device_code, b.device_code, a.user_code, b.user_code, a.user_code.replace("-", ""), b.user_code.replace("-", ""), "mac.tail-x.ts.net", adminToken(h)]) {
    assert.ok(!haystack.includes(secret), `logda bo'lmasin: ${secret.slice(0, 12)}`);
  }
  const allowed = { "pair-start": ["ip", "name", "result"], "pair-approve": ["name", "ip", "result", "via"], "pair-deny": ["ip", "result", "via"], "pair-poll": ["deviceId", "name", "result"] };
  const lines = h.audit().filter((x) => allowed[x.event]);
  assert.ok(lines.length >= 6);
  for (const x of lines) for (const k of Object.keys(x)) assert.ok(["ts", "event", ...allowed[x.event]].includes(k), `${x.event}.${k}`);
});

test("revoke via admin API closes the live WS with 4401 immediately (no sweep wait)", async (t) => {
  const h = await startHub(t, { timeouts: { sweepMs: 60000 } });
  const { token } = (await admin(h, "POST", "/fleet/admin/devices", { name: "mac" })).json();
  const ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello();
  const r = await admin(h, "POST", "/fleet/admin/devices/revoke", { name: "mac" });
  assert.equal(r.status, 200);
  assert.equal(r.json().name, "mac");
  assert.ok(!("token_hash" in r.json()));
  const t0 = Date.now();
  assert.equal(await ws.closed, 4401);
  assert.ok(Date.now() - t0 < 500);
  assert.ok(h.audit().some((x) => x.event === "revoke" && x.via === "admin-api"));
  assert.equal(await runner(t, h.port, token).opened.catch((e) => e.status), 401);
});

test("panel revoke by deviceId: 401 without cookie, 400 bad id, 404 unknown, success closes live WS 4401 and hides the device", async (t) => {
  const h = await startHub(t, { timeouts: { sweepMs: 60000 } });
  const dev = h.add("mac");
  const other = h.add("pc");
  const ws = runner(t, h.port, dev.token);
  await ws.opened;
  ws.hello();
  assert.equal((await post(h.port, "/fleet/api/devices/revoke", { deviceId: dev.id })).status, 401);
  const cookie = await login(h);
  assert.equal((await post(h.port, "/fleet/api/devices/revoke", { deviceId: dev.id }, { cookie, headers: { Origin: "http://evil.example" } })).status, 403);
  let r = await post(h.port, "/fleet/api/devices/revoke", { deviceId: "mac" }, { cookie });
  assert.equal(r.status, 400);
  assert.deepEqual(r.json(), { error: "invalid" });
  r = await post(h.port, "/fleet/api/devices/revoke", { deviceId: "00000000-0000-4000-8000-000000000000" }, { cookie });
  assert.equal(r.status, 404);
  assert.deepEqual(r.json(), { error: "not-found" });
  r = await post(h.port, "/fleet/api/devices/revoke", { deviceId: dev.id }, { cookie });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json()).sort(), ["id", "name", "revoked_at"]);
  assert.equal(r.json().id, dev.id);
  assert.equal(r.json().name, "mac");
  assert.ok(!Number.isNaN(Date.parse(r.json().revoked_at)));
  assert.equal(await ws.closed, 4401);
  assert.deepEqual((await devices(h, cookie)).map((d) => d.id), [other.id]);
  assert.equal((await post(h.port, "/fleet/api/devices/revoke", { deviceId: dev.id }, { cookie })).status, 404);
  assert.ok(h.audit().some((x) => x.event === "revoke" && x.via === "panel" && x.deviceId === dev.id));
});
