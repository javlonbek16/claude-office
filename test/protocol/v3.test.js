"use strict";
// Protokol v3 (docs/protocol-v3.md §8, F-5a qabul mezoni): bitta server, v2 va v3 klientlar bir vaqtda. v3 kadrlarida
// `pane` kaliti hech qayerda yo'q (rekursiv), v2 klient butun ulanish davomida v2 shaklini oladi (pane bor, agentId yo'q).
const test = require("node:test");
const assert = require("node:assert");
const S = require("./schemas.cjs");
const { startServer, tick } = require("./harness");
const { agentIdOf, serviceIdOf } = require("../../server/runtime/tmux-cpanel/ids");

const LEAD = agentIdOf("cp-a", "team-lead");
const CODER = agentIdOf("cp-a", "coder");
const QA = agentIdOf("cp-a", "qa");
const APP = serviceIdOf("cp-a", "app");
const SECRET = agentIdOf("cp-secret", "team-lead");
const STALE = "a_" + "0".repeat(16);

// v3 ga o'tgandan keyingi kadrlar: server hello v3 ni qayta ishlagach qayta yuborgan `notifs {initial}` dan boshlab
const afterSwitch = (c) => {
  const i = c.msgs.findIndex((m, k) => m.t === "notifs" && m.initial && c.msgs.slice(0, k).some((x) => x.t === "notifs" && x.initial));
  assert.ok(i > 0, "v3 ga o'tganda bildirishnomalar qayta yuborildi");
  return c.msgs.slice(i);
};
function conformsV3(msgs, opts = {}) {
  for (const m of msgs) {
    assert.deepStrictEqual(S.paneKeys(m), [], `v3 kadrida pane: ${JSON.stringify(m).slice(0, 200)}`);
    const r = S.check("server", m, { ...opts, v: 3 });
    assert.deepStrictEqual(r.errors, [], `${r.type}: ${JSON.stringify(m).slice(0, 300)}`);
  }
}
const sendV3 = (c, m) => {
  assert.deepStrictEqual(S.check("client", m, { v: 3 }).errors, [], JSON.stringify(m));
  c.send(m);
};

test("v2|v3 bitta serverda: holat, ko'zgu, amallar, ruxsat, bildirishnoma — har klient o'z shaklida", async () => {
  const s = await startServer();
  try {
    const c2 = s.connect(), c3 = s.connect();
    await Promise.all([c2.opened, c3.opened]);
    c2.send({ t: "hello", v: 2 });
    c3.send({ t: "hello", v: 3 });
    const st2 = await c2.wait("state", (m) => m.office && m.office.sess === "cp-a");
    const st3 = await c3.wait("state", (m) => m.office && m.office.sess === "cp-a" && m.office.agents[0].agentId);
    // holat: v2 — pane, v3 — agentId/serviceId (tartib va qolgan maydonlar bir xil)
    assert.deepStrictEqual(st2.office.agents.map((a) => a.pane), ["%1", "%2", "%3"]);
    assert.deepStrictEqual(st3.office.agents.map((a) => a.agentId), [LEAD, CODER, QA]);
    assert.deepStrictEqual(st3.office.services.map((x) => x.serviceId), [APP]);
    const strip = (o, k) => o.agents.map(({ [k]: _, ...a }) => a);
    assert.deepStrictEqual(strip(st3.office, "agentId"), strip(st2.office, "pane"));
    const perm = st3.office.agents[0].permission;
    assert.strictEqual(perm.type, "tool");

    // ko'zgu: klient so'ragan kalit qaytadi (echo)
    sendV3(c3, { t: "watch", agentId: LEAD });
    const scr = await c3.next("screen", (m) => m.agentId === LEAD);
    assert.ok(!("serviceId" in scr));
    sendV3(c3, { t: "fit", agentId: LEAD, cols: 100, rows: 30 });
    sendV3(c3, { t: "input", agentId: LEAD, data: "ls\r" });
    await tick(20);
    assert.ok(s.world.calls.some((x) => x[1] === "resize-window" && x.includes("100")), "fit -> resize-window");
    assert.ok(s.world.calls.some((x) => x[1] === "send-keys" && x.includes("-H") && x.includes("6c")), "input -> send-keys -H");
    sendV3(c3, { t: "watch", serviceId: APP });
    const dead = await c3.next("screen", (m) => m.serviceId === APP);
    assert.strictEqual(dead.dead, 1);
    // ikkalasi berilgan — jim tashlanadi; serviceId maydonida agent id — rad (tur mos emas)
    const n0 = c3.msgs.length;
    c3.send({ t: "watch", agentId: LEAD, serviceId: APP });
    c3.send({ t: "input", agentId: LEAD, serviceId: APP, data: "x" });
    c3.send({ t: "watch", serviceId: LEAD });
    await tick(40);
    assert.ok(!c3.msgs.slice(n0).some((m) => m.t === "screen" && m.agentId === LEAD), "rad etilgan watch ko'zguni almashtirmadi");
    sendV3(c3, { t: "watch", agentId: null, serviceId: "" }); // ikkalasi bo'sh — drawer yopildi

    // begona ofis va noma'lum id — javobsiz; ruxsat javobi — err agent (v3) / pane (v2)
    const n1 = c3.msgs.length;
    sendV3(c3, { t: "watch", agentId: SECRET });
    sendV3(c3, { t: "task", agentId: SECRET, text: "x" });
    sendV3(c3, { t: "input", agentId: STALE, data: "x" });
    sendV3(c3, { t: "answer_permission", agentId: SECRET, id: perm.id, choice: "1" });
    assert.deepStrictEqual(await c3.next("permission-result"), { t: "permission-result", ok: false, agentId: SECRET, id: perm.id, choice: "1", err: "agent" });
    sendV3(c3, { t: "answer_permission", agentId: STALE, id: perm.id, choice: "1" });
    assert.strictEqual((await c3.next("permission-result")).err, "agent");
    c3.send({ t: "answer_permission", agentId: "a b", id: perm.id, choice: "1" }); // buzilgan agentId — kadr tekshiruvi
    assert.strictEqual((await c3.next("permission-result")).err, "agent");
    c2.send({ t: "answer_permission", pane: "%5", id: perm.id, choice: "1" });
    assert.deepStrictEqual(await c2.next("permission-result"), { t: "permission-result", ok: false, pane: "%5", id: perm.id, choice: "1", err: "pane" });
    assert.deepStrictEqual(c3.msgs.slice(n1).map((m) => m.t).filter((t) => t !== "state"), ["permission-result", "permission-result", "permission-result"]);
    assert.ok(s.warns.some((w) => w.includes(`agent rad etildi: ${SECRET}`)), "begona id logda (qisqartirilgan)");
    // kadr turi aralash emas: v3 da pane, v2 da agentId — unknown_field
    const n2 = c3.msgs.length;
    c3.send({ t: "task", pane: "%1", text: "x" });
    c2.send({ t: "task", agentId: LEAD, text: "x" });
    await tick(30);
    assert.ok(!c3.msgs.slice(n2).some((m) => m.t === "toast"));
    assert.ok(s.warns.some((w) => w === "ws: kadr rad etildi: unknown_field:pane"));
    assert.ok(s.warns.some((w) => w === "ws: kadr rad etildi: unknown_field:agentId"));

    // amallar v3 id bilan: topshiriq (uxlayotgan qa — toast), model, ruxsat javobi
    sendV3(c3, { t: "task", agentId: QA, text: "testlar" });
    assert.match((await c3.next("toast")).text, /uyg'onyapti/);
    sendV3(c3, { t: "model", agentId: LEAD, model: "sonnet" });
    assert.deepStrictEqual(await c3.next("model-result"), { t: "model-result", ok: true, role: "team-lead", model: "sonnet" });
    sendV3(c3, { t: "answer_permission", agentId: LEAD, id: perm.id, choice: "1" });
    assert.deepStrictEqual(await c3.next("permission-result"), { t: "permission-result", ok: true, agentId: LEAD, id: perm.id, choice: "1" });
    await c2.wait("state", (m) => m.office && m.office.sess === "cp-a" && !m.office.agents[0].permission);

    // bildirishnomalar: v3 — hook pane o'rnida agentId (sess+role), key o'zgarmaydi; v2 — pane bilan
    await s.appendNotif(3);
    const a3 = await c3.wait("notif-add");
    const a2 = await c2.wait("notif-add");
    assert.deepStrictEqual([a3.items[0].agentId, a3.items[0].key, "pane" in a3.items[0]], [LEAD, a2.items[0].key, false]);
    assert.strictEqual(a2.items[0].pane, "%1");
    await s.stopService();
    const sv = await c3.wait("notif-add", (m) => m.items.some((n) => n.service === "app"));
    assert.strictEqual(sv.items[0].serviceId, APP);
    await s.rotateNotifs(7);
    const full3 = await c3.wait("notifs", (m) => !m.initial);
    assert.deepStrictEqual(full3.items.map((n) => n.agentId || n.serviceId).sort(), [APP, LEAD].sort(), "rotate: hook va servis yozuvi v3 shaklida");

    conformsV3(afterSwitch(c3));
    // majburiy (SA): v2 klient butun ulanish davomida v2 shakli — pane bor, agentId/serviceId yo'q
    for (const m of c2.msgs) assert.deepStrictEqual(S.check("server", m).errors, [], JSON.stringify(m).slice(0, 300));
    assert.ok(c2.raw.every((r) => !r.includes("agentId") && !r.includes("serviceId")), "v2 kadrlarida id yo'q");
    assert.ok(c2.of("state").every((m) => !m.office || m.office.agents.every((a) => /^%\d+$/.test(a.pane))));
  } finally {
    await s.close();
  }
});

test("hello v3 await'siz: keyingi kadr shu zahoti v3 qoidalari bilan; keyingi hello v2 — jim, v3 qotgan", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    await c.opened;
    await c.wait("state", (m) => m.office);
    c.send({ t: "hello", v: "3" });
    c.send({ t: "watch", agentId: LEAD }); // xuddi shu tick'da
    await c.next("screen", (m) => m.agentId === LEAD);
    const n = c.msgs.length;
    c.send({ t: "hello", v: 2 });
    c.send({ t: "office", sess: "cp-a" });
    const st = await c.next("state", (m) => m.office);
    assert.strictEqual(st.office.agents[0].agentId, LEAD);
    assert.ok(!("pane" in st.office.agents[0]));
    assert.ok(!c.msgs.slice(n).some((m) => m.t === "notifs" && m.initial), "takror hello'ga bildirishnoma qayta ketmaydi");
  } finally {
    await s.close();
  }
});

test("versiya qotadi: v2 o'rtasida hello {v:3} — javobsiz, kadrlar baribir v2 (pane bor, agentId yo'q)", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    await c.opened;
    c.send({ t: "hello", v: 2 });
    await c.wait("state", (m) => m.office && m.office.sess === "cp-a");
    const n = c.msgs.length;
    c.send({ t: "hello", v: 3 });
    c.send({ t: "office", sess: "cp-a" });
    const st = await c.next("state", (m) => m.office);
    assert.strictEqual(st.office.agents[0].pane, "%1");
    assert.ok(!("agentId" in st.office.agents[0]));
    c.send({ t: "watch", pane: "%1" });
    const scr = await c.next("screen", (m) => m.pane === "%1");
    assert.ok(!("agentId" in scr));
    const late = c.msgs.slice(n);
    assert.ok(!late.some((m) => m.t === "hello" || (m.t === "notifs" && m.initial)), "takror hello'ga javob yo'q");
    assert.ok(late.some((m) => S.paneKeys(m).length), "v2 kadrlarida pane bor");
  } finally {
    await s.close();
  }
});

test("mehmon v3: caps [view], holatda agentId/serviceId (pane yo'q), amallar — err guest", async () => {
  const s = await startServer({ guest: true });
  try {
    const g = s.connect();
    await g.opened;
    assert.deepStrictEqual(await g.wait("hello"), { t: "hello", guest: true, v: 3, caps: ["view"], catalogVersion: "" });
    g.send({ t: "hello", v: 3 });
    const st = await g.wait("state", (m) => m.office && m.office.agents[0].agentId);
    assert.deepStrictEqual(st.office.agents.map((a) => a.agentId), [LEAD, CODER, QA]);
    assert.deepStrictEqual(st.office.services.map((x) => x.serviceId), [APP]);
    g.send({ t: "watch", agentId: LEAD });
    g.send({ t: "answer_permission", agentId: LEAD, id: "0123456789ab", choice: "1" });
    assert.deepStrictEqual(await g.next("permission-result"), { t: "permission-result", ok: false, agentId: LEAD, id: "0123456789ab", choice: "1", err: "guest" });
    g.send({ t: "close_office", office: "cp-a", confirm: "close" });
    assert.deepStrictEqual(await g.next("close-result"), { t: "close-result", ok: false, office: "cp-a", err: "guest" });
    await tick(30);
    const from = g.msgs.findIndex((m) => m === st);
    conformsV3(g.msgs.slice(from), { guest: true });
    assert.ok(!g.msgs.some((m) => m.t === "screen"));
    assert.ok(!g.raw.slice(from).some((r) => r.includes("%1") || r.includes("cp-secret")));
  } finally {
    await s.close();
  }
});
