"use strict";
// Runner WS: token auth (upgrade'da), revoke -> 4401, almashtirish -> 4409, kadr cheklovlari, onlayn/oflayn, ping, state.json.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const { startHub, login, devices, runner, sleep, until, STATE } = require("./helpers");

test("correct token: hello accepted, device online with allowlisted snapshot; never-connected device listed", async (t) => {
  const h = await startHub(t);
  const { id, token } = h.add("mac");
  const idle = h.add("pc");
  const cookie = await login(h);
  const ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello({ enterUrl: "javascript:alert(1)" });
  ws.sendJson(STATE);
  const list = await until(async () => {
    const d = await devices(h, cookie);
    return d.find((x) => x.id === id && x.online && x.offices.length) && d;
  });
  const mac = list.find((x) => x.id === id);
  assert.equal(mac.name, "mac");
  assert.equal(mac.runnerVersion, "1.2.3");
  assert.equal(mac.enter, true);
  assert.ok(!Number.isNaN(Date.parse(mac.lastSeenAt)));
  assert.deepEqual(mac.offices, [{ office: "main", name: "Asosiy", agents: [{ agentId: `${id}/main:be-1`, role: "be-1", status: "busy", model: "opus" }] }]);
  const raw = JSON.stringify(list);
  assert.ok(!raw.includes("pane") && !raw.includes("maxfiy") && !raw.includes("%3"), "pane/matn chiqmasin");
  assert.ok(!raw.includes("javascript") && !raw.includes("token_hash") && !raw.includes("enter_url"));
  const pc = list.find((x) => x.id === idle.id);
  assert.deepEqual(pc, { id: idle.id, name: "pc", online: false, lastSeenAt: null, runnerVersion: null, enter: false, offices: [] });
  assert.ok(h.audit().some((a) => a.event === "device-connect" && a.deviceId === id));
});

test("wrong/missing/query token, foreign Host, Origin, other path → rejected before upgrade", async (t) => {
  const h = await startHub(t);
  const { token } = h.add("mac");
  const status = async (opts, tok = token) => (await runner(t, h.port, tok, opts).opened.then(() => 101, (e) => e.status || e.code || e.message));
  assert.equal(await status({}, "x".repeat(43)), 401);
  assert.equal(await status({}, null), 401);
  assert.equal(await status({}, "short"), 401);
  assert.equal(await status({ path: `/fleet/v0/runner?token=${token}` }, null), 400);
  assert.equal(await status({ path: `/fleet/v0/runner?x=1` }), 400);
  assert.equal(await status({ headers: { Host: `evil.example:${h.port}` } }), 421);
  assert.equal(await status({ headers: { Origin: `http://127.0.0.1:${h.port}` } }), 403);
  assert.notEqual(await status({ path: "/fleet/v0/other" }), 101);
  assert.equal(await status({ headers: { Host: `localhost:${h.port}` } }), 101);
  // auth xatosi audit'i IP boshiga ≤ 1 qator/s (yuqoridagi tez urinishlar bitta qator bo'lib tushadi)
  assert.equal(h.audit().filter((a) => a.event === "device-auth-fail").length, 1);
  assert.ok(!fs.readFileSync(h.files.auditFile, "utf8").includes(token));
});

test("fail-soft fields: model/role \"\" or control chars -> null, office name \"\" -> office id, bad agentId/status -> agent dropped; connection stays open", async (t) => {
  const h = await startHub(t);
  const { id, token } = h.add("mac");
  const cookie = await login(h);
  const ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello();
  ws.sendJson({ t: "fleet-state", offices: [
    { office: "cp-qa-two", name: "", agents: [
      { agentId: "cp-qa-two:backend-developer", role: "backend-developer", status: "idle", model: "" },
      { agentId: "cp-qa-two:qa", role: "", status: "busy", model: "op\x1bus" },
      { agentId: "cp-qa-two:x", role: "r", status: "hacked" },
      { agentId: "", role: "r", status: "idle" },
      { agentId: "a\x00b", role: "r", status: "idle" },
      null,
    ] },
    { office: "", name: "bo'sh", agents: [] },
  ] });
  const mac = await until(async () => (await devices(h, cookie)).find((x) => x.id === id && x.online && x.offices.length));
  assert.deepEqual(mac.offices, [{ office: "cp-qa-two", name: "cp-qa-two", agents: [
    { agentId: `${id}/cp-qa-two:backend-developer`, role: "backend-developer", status: "idle", model: null },
    { agentId: `${id}/cp-qa-two:qa`, role: null, status: "busy", model: null },
  ] }]);
  await sleep(1100);                                   // tezlik oynasi (2 kadr/s) o'tsin
  ws.sendJson({ t: "heartbeat" });
  await sleep(100);
  assert.equal(ws.readyState, 1, "ulanish uzilmasin");
});

test("revoked: new connect 401 and the live connection is closed 4401 after reload", async (t) => {
  const h = await startHub(t);
  const { token } = h.add("mac");
  const ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello();
  await sleep(50);
  h.revoke("mac");
  const t0 = Date.now();
  assert.equal(await ws.closed, 4401);
  assert.ok(Date.now() - t0 < 1500);
  assert.equal(await runner(t, h.port, token).opened.catch((e) => e.status), 401);
});

test("a second connection replaces the first with 4409", async (t) => {
  const h = await startHub(t);
  const { token } = h.add("mac");
  const a = runner(t, h.port, token);
  await a.opened;
  a.hello();
  const b = runner(t, h.port, token);
  await b.opened;
  assert.equal(await a.closed, 4409);
  b.hello();
  const cookie = await login(h);
  await until(async () => (await devices(h, cookie))[0].online);
});

test("frame limits: oversize 1009, rate 1008, offices not array 1008, too many offices 1008, first frame not hello 1008, hello timeout 1008", async (t) => {
  const h = await startHub(t, { timeouts: { helloMs: 150 } });
  const { token } = h.add("mac");
  const conn = async () => { const ws = runner(t, h.port, token); await ws.opened; return ws; };

  let ws = await conn();
  ws.hello();
  ws.send(JSON.stringify({ t: "heartbeat", pad: "x".repeat(64 * 1024) }));
  assert.equal(await ws.closed, 1009);

  ws = await conn();
  ws.hello();
  ws.sendJson({ t: "heartbeat" });
  ws.sendJson({ t: "heartbeat" });
  assert.equal(await ws.closed, 1008);

  ws = await conn();
  ws.hello();
  ws.sendJson({ t: "fleet-state", offices: { main: [] } });   // tuzilma buzilgan — fail-soft emas
  assert.equal(await ws.closed, 1008);

  ws = await conn();
  ws.hello();
  ws.sendJson({ t: "fleet-state", offices: Array.from({ length: 51 }, (_, i) => ({ office: `o${i}`, agents: [] })) });
  assert.equal(await ws.closed, 1008);

  ws = await conn();
  ws.hello();
  ws.sendJson({ t: "fleet-state", offices: [{ office: "main", agents: Array.from({ length: 65 }, (_, i) => ({ agentId: `a${i}`, role: "r", status: "idle" })) }] });
  assert.equal(await ws.closed, 1008);

  ws = await conn();
  ws.sendJson(STATE);
  assert.equal(await ws.closed, 1008);

  ws = await conn();
  ws.hello({ v: 2 });
  assert.equal(await ws.closed, 1008);

  ws = await conn();
  assert.equal(await ws.closed, 1008);                         // hello kelmadi (helloMs)

  ws = await conn();
  ws.hello();
  ws.sendJson({ t: "whatever", x: 1 });                         // noma'lum t — e'tiborsiz + log
  await sleep(100);
  assert.equal(ws.readyState, 1);
  assert.ok(h.logs.some((l) => /noma'lum kadr t="whatever"/.test(l)));
});

test("offline after silence (small threshold), back online on frame; injected clock: terminated after 20 s, reconnect online", async (t) => {
  const h = await startHub(t, { timeouts: { onlineMs: 300 } });
  const { token } = h.add("mac");
  const cookie = await login(h);
  const online = async () => (await devices(h, cookie))[0].online;
  let ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello();
  await until(online);
  await until(async () => !(await online()), 2000);
  ws.sendJson({ t: "heartbeat" });
  await until(online);

  const h2 = await startHub(t);
  const d2 = h2.add("pc");
  const c2 = await login(h2);
  ws = runner(t, h2.port, d2.token);
  await ws.opened;
  ws.hello();
  await until(async () => (await devices(h2, c2))[0].online);
  h2.clock.offset += 21 * 1000;
  assert.equal((await devices(h2, c2))[0].online, false);
  assert.equal(await ws.closed, 1006);                          // jim > 20 s — terminate
  ws = runner(t, h2.port, d2.token);
  await ws.opened;
  ws.hello();
  await until(async () => (await devices(h2, c2))[0].online);
});

test("ping: no pong and no frames → terminated; auto-pong keeps the socket open", async (t) => {
  const h = await startHub(t, { timeouts: { pingMs: 50, silentMs: 300 } });
  const a = h.add("mute");
  const b = h.add("alive");
  const mute = runner(t, h.port, a.token, { autoPong: false });
  const alive = runner(t, h.port, b.token);
  await Promise.all([mute.opened, alive.opened]);
  mute.hello();
  alive.hello();
  assert.equal(await mute.closed, 1006);
  assert.equal(alive.readyState, 1);
  assert.ok(h.logs.some((l) => /mute: 300 ms jim/.test(l)));
});

test("pre-hello connections are capped (503 beyond the cap)", async (t) => {
  const h = await startHub(t, { maxPending: 2 });
  const [a, b, c] = ["a", "b", "c"].map((n) => h.add(n));
  const wa = runner(t, h.port, a.token);
  const wb = runner(t, h.port, b.token);
  await Promise.all([wa.opened, wb.opened]);
  assert.equal(await runner(t, h.port, c.token).opened.catch((e) => e.status), 503);
  wa.hello();
  await until(() => h.hub.link.pendingCount() === 1);
  const wc = runner(t, h.port, c.token);
  await wc.opened;
});

test("hub writes last_seen_at/runner_version to state.json only; registry.json untouched", async (t) => {
  const h = await startHub(t, { timeouts: { stateWriteMs: 50 } });
  const { id, token } = h.add("mac");
  const regBefore = fs.readFileSync(h.files.registryFile, "utf8");
  const ws = runner(t, h.port, token);
  await ws.opened;
  ws.hello({ runnerVersion: "9.9.9" });
  const st = await until(() => {
    try { return JSON.parse(fs.readFileSync(h.files.stateFile, "utf8")).devices[id]; } catch { return null; }
  });
  assert.equal(st.runner_version, "9.9.9");
  assert.ok(!Number.isNaN(Date.parse(st.last_seen_at)));
  assert.equal(fs.statSync(h.files.stateFile).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(h.files.registryFile, "utf8"), regBefore);
});
