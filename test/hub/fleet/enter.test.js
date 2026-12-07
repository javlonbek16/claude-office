"use strict";
// "Kirish": POST /fleet/api/enter -> mint_login -> url (registry enter_url + ?office= + #c=), xatolar, audit, maxfiylar loglarda yo'q.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const { startHub, login, post, runner, until, devices, adminToken, sleep, STATE } = require("./helpers");

async function online(t, h, name = "mac", { enter = true, enterUrl } = {}) {
  const dev = h.add(name, enterUrl);
  const ws = runner(t, h.port, dev.token);
  await ws.opened;
  ws.hello({ enter, enterUrl: "https://evil.example/steal" });   // hello.enterUrl e'tiborsiz
  ws.sendJson(STATE);
  return { ...dev, ws };
}

const enter = (h, cookie, body) => post(h.port, "/fleet/api/enter", body, { cookie });

test("enter works: runner answers mint_login, url = registry enter_url + ?office= + #c=; audit has no secrets", async (t) => {
  const h = await startHub(t);
  const cookie = await login(h);
  const dev = await online(t, h, "mac", { enterUrl: "https://mac.tail-x.ts.net:8444" });
  await until(async () => (await devices(h, cookie))[0].online);
  await sleep(1050);                                    // hello+state tezlik oynasidan chiqsin (soxta javoblar hisobga kiradi)
  const CODE = "c0de/+x=y";
  dev.ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.t !== "mint_login") return;
    assert.match(m.reqId, /^[0-9a-f-]{36}$/);
    assert.equal(m.office, "ofis 1");
    dev.ws.sendJson({ t: "login", reqId: "nope", code: "EVIL" });   // noma'lum reqId — tashlanadi
    dev.ws.sendJson({ t: "login", reqId: m.reqId, code: CODE });
    dev.ws.sendJson({ t: "login", reqId: m.reqId, code: "DUP" });   // takror — tashlanadi
  });
  const r = await enter(h, cookie, { deviceId: dev.id, office: "ofis 1" });
  assert.equal(r.status, 200);
  const { url } = r.json();
  assert.equal(url, `https://mac.tail-x.ts.net:8444/?office=ofis+1#c=${encodeURIComponent(CODE)}`);
  const u = new URL(url);
  assert.equal(u.searchParams.get("office"), "ofis 1");
  assert.equal(decodeURIComponent(u.hash.slice(3)), CODE);
  assert.ok(!url.includes("evil"));
  assert.equal(dev.ws.readyState, 1);

  const line = h.audit().find((a) => a.event === "enter");
  assert.deepEqual(Object.keys(line).sort(), ["deviceId", "event", "name", "office", "result", "ts"]);
  assert.deepEqual({ ...line, ts: undefined }, { ts: undefined, event: "enter", deviceId: dev.id, name: "mac", office: "ofis 1", result: "ok" });

  // audit fayli va loglarda kod, token, url, cookie, admin token yo'q
  const sid = cookie.split("=")[1];
  const haystack = fs.readFileSync(h.files.auditFile, "utf8") + "\n" + h.logs.join("\n");
  for (const secret of [CODE, encodeURIComponent(CODE), "EVIL", "DUP", dev.token, url, "mac.tail-x.ts.net", sid, adminToken(h)]) {
    assert.ok(!haystack.includes(secret), `logda bo'lmasin: ${secret.slice(0, 12)}`);
  }
});

test("enter errors: runner err 502, timeout 504, enter:false 403, no enter_url 403, offline 409, unknown 404, bad body 400", async (t) => {
  const h = await startHub(t, { timeouts: { enterMs: 200 } });
  const cookie = await login(h);
  const errDev = await online(t, h, "err");
  errDev.ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.t === "mint_login") errDev.ws.sendJson({ t: "login", reqId: m.reqId, err: "enter-disabled" });
  });
  const slow = await online(t, h, "slow");
  const ro = await online(t, h, "ro", { enter: false });
  const nourl = h.add("nourl", null);
  const nourlWs = runner(t, h.port, nourl.token);
  await nourlWs.opened;
  nourlWs.hello();
  const off = h.add("off");
  await until(async () => (await devices(h, cookie)).filter((d) => d.online).length === 4);

  let r = await enter(h, cookie, { deviceId: errDev.id, office: "main" });
  assert.equal(r.status, 502);
  assert.deepEqual(r.json(), { error: "enter-disabled" });
  r = await enter(h, cookie, { deviceId: slow.id, office: "main" });
  assert.equal(r.status, 504);
  assert.deepEqual(r.json(), { error: "timeout" });
  r = await enter(h, cookie, { deviceId: ro.id, office: "main" });
  assert.equal(r.status, 403);
  assert.deepEqual(r.json(), { error: "enter-disabled" });
  r = await enter(h, cookie, { deviceId: nourl.id, office: "main" });
  assert.equal(r.status, 403);
  assert.deepEqual(r.json(), { error: "enter-disabled" });
  r = await enter(h, cookie, { deviceId: off.id, office: "main" });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json(), { error: "offline" });
  assert.equal((await enter(h, cookie, { deviceId: "00000000-0000-4000-8000-000000000000", office: "main" })).status, 404);
  assert.equal((await enter(h, cookie, { deviceId: off.id })).status, 400);
  assert.equal((await enter(h, cookie, { deviceId: 5, office: "main" })).status, 400);
  const results = h.audit().filter((a) => a.event === "enter").map((a) => a.result);
  assert.deepEqual(results, ["enter-disabled", "timeout", "enter-disabled", "enter-disabled", "offline", "not-found", "bad-request", "bad-request"]);
  assert.equal(slow.ws.readyState, 1);
});

test("enter is rate-limited to 10 per minute per session → 429 {error:'rate'}", async (t) => {
  const h = await startHub(t);
  const cookie = await login(h);
  const off = h.add("off");
  for (let i = 0; i < 10; i++) assert.equal((await enter(h, cookie, { deviceId: off.id, office: "main" })).status, 409);
  const r = await enter(h, cookie, { deviceId: off.id, office: "main" });
  assert.equal(r.status, 429);
  assert.deepEqual(r.json(), { error: "rate" });
  const other = await login(h);
  assert.equal((await enter(h, other, { deviceId: off.id, office: "main" })).status, 409);
  h.clock.offset += 61 * 1000;
  assert.equal((await enter(h, cookie, { deviceId: off.id, office: "main" })).status, 409);
});

test("enter_url re-validated on use: hand-edited registry with a bad enter_url -> 403 enter-disabled", async (t) => {
  const h = await startHub(t);
  const cookie = await login(h);
  const dev = await online(t, h, "mac", { enterUrl: "http://127.0.0.1:7842" });
  const reg = JSON.parse(fs.readFileSync(h.files.registryFile, "utf8"));
  reg.devices.find((d) => d.id === dev.id).enter_url = "javascript:alert(1)//";
  fs.writeFileSync(h.files.registryFile, JSON.stringify(reg));
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(h.files.registryFile, later, later);
  dev.ws.on("message", () => assert.fail("mint_login yuborilmasligi kerak"));
  const r = await enter(h, cookie, { deviceId: dev.id, office: "main" });
  assert.equal(r.status, 403);
  assert.deepEqual(r.json(), { error: "enter-disabled" });
});
