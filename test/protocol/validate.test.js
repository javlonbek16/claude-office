"use strict";
// Kiruvchi kadr tekshiruvi (server/ws-validate.js, docs/protocol-v2.md §1): haqiqiy server, soxta tmux.
// Buzilgan kadr — javobsiz, ulanish ochiq, keyingi to'g'ri kadr ishlaydi; sxemaga mos klient kadrlari tekshiruvdan o'tadi.
const test = require("node:test");
const assert = require("node:assert");
const { validateClientFrame, LIMITS } = require("../../server/ws-validate");
const S = require("./schemas.cjs");
const { startServer, tick } = require("./harness");

const deep = (n) => `{"t":"hello","v":${"[".repeat(n)}2${"]".repeat(n)}}`;
const manyKeys = () => JSON.stringify(Object.fromEntries([["t", "watch"], ...Array.from({ length: 3000 }, (_, i) => ["k" + i, 1])]));
const MALFORMED = [
  deep(30000), manyKeys(), JSON.stringify({ t: "hello", v: 2, pad: "maxfiy-qiymat" }),
  '{"t":"watch","pane":"%1","__proto__":{"pane":"%9"}}', JSON.stringify({ t: "constructor" }), JSON.stringify({ t: 7 }),
  JSON.stringify({ t: "watch", pane: "%" + "1".repeat(64) }), JSON.stringify({ t: "watch", pane: { x: 1 } }),
  JSON.stringify({ t: "input", pane: "%1", data: ["ls\r"] }), JSON.stringify({ t: "office", sess: 42 }),
  JSON.stringify({ t: "visibility", hidden: "ha" }), JSON.stringify({ t: "convos", dir: { a: 1 } }),
  JSON.stringify({ t: "model", pane: "%1", model: ["opus"] }), JSON.stringify({ t: "open", dir: "/x", resume: 1 }),
  JSON.stringify({ t: "close_office", office: "cp-a", confirm: "yes" }), JSON.stringify({ t: "close_office", office: "cp-a" }),
  JSON.stringify({ t: "close_office", office: "cp-a; rm", confirm: "close" }),
];

test("kadr tekshiruvi: buzilgan kadrlar javobsiz, ulanish ochiq, log'da qiymat yo'q; keyin to'g'ri oqim ishlaydi", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    await c.opened;
    c.send({ t: "hello", v: 2 });
    await c.wait("state", (m) => m.office);
    c.send({ t: "watch", pane: "%1" });
    await c.next("screen");
    await tick(30);
    const n = c.msgs.length, calls = s.world.calls.length;
    for (const raw of MALFORMED) c.send(raw);
    await tick(60);
    assert.deepStrictEqual(c.msgs.slice(n).filter((m) => m.t !== "screen"), [], "javob yo'q");
    assert.ok(!s.world.calls.slice(calls).some((x) => ["send-keys", "resize-window", "cpanel", "cpanel-sessions"].includes(x[0] === "tmux" ? x[1] : x[0])));
    assert.deepStrictEqual(s.closeCalls(), [], "tasdiqsiz close_office buyruqqa yetmadi");
    assert.strictEqual(c.sock.readyState, 1, "ulanish ochiq");
    const rej = s.warns.filter((w) => w.startsWith("ws: kadr rad etildi"));
    assert.deepStrictEqual(rej, ["ws: kadr rad etildi: too_deep"], "10 s da bitta log");
    assert.ok(!s.warns.some((w) => w.includes("maxfiy")));
    // ulanish ishlayveradi: to'g'ri kadrlar
    c.send({ t: "input", pane: "%1", data: "ls\r" });
    c.send({ t: "convos", dir: "~/loyiha" });
    await c.next("convos");
    assert.ok(s.world.calls.slice(calls).some((x) => x[0] === "tmux" && x[1] === "send-keys"), "input yetdi");
  } finally {
    await s.close();
  }
});

test("kadr tekshiruvi: buzilgan answer_permission — permission-result (egasi: maydon xatosi, mehmon: guest)", async () => {
  for (const guest of [false, true]) {
    const s = await startServer({ guest });
    try {
      const c = s.connect();
      await c.opened;
      await c.wait("state", (m) => m.office);
      const res = [];
      for (const m of [{ id: "abc", choice: "1", confirm: "yes" }, { id: "abc", choice: "1", extra: 1 }]) {
        c.send({ t: "answer_permission", pane: "%1", ...m });
        res.push((await c.next("permission-result")).err);
      }
      assert.deepStrictEqual(res, guest ? ["guest", "guest"] : ["choice", "choice"]);
      c.send(deep(30000).replace('"hello"', '"answer_permission"'));
      await tick(40);
      assert.strictEqual(c.of("permission-result").length, 2, "tuzilmasi buzilgan kadrga javob yo'q");
      assert.strictEqual(c.sock.readyState, 1);
    } finally {
      await s.close();
    }
  }
});

test("schemas.cjs klient sxemasiga mos har kadr kadr tekshiruvidan o'tadi; chegaralar bir xil", () => {
  assert.strictEqual(LIMITS.id, S.LIMITS.id);
  assert.strictEqual(LIMITS.choice, S.LIMITS.choice);
  const samples = [
    { t: "hello", v: 2 }, { t: "visibility", hidden: false }, { t: "office", sess: "cp-a" }, { t: "office", sess: null },
    { t: "watch", pane: "%1" }, { t: "watch", pane: null }, { t: "watch", pane: "" },
    { t: "fit", pane: "%1", cols: 40, rows: 10 }, { t: "fit", pane: "%1", cols: 400, rows: 200 },
    { t: "scroll", pane: "%1", up: true }, { t: "scroll", pane: "%1", up: false, n: 2, x: 5, y: 5 },
    { t: "input", pane: "%1", data: "ls\r" }, { t: "task", pane: "%1", text: "x" },
    ...S.MODELS.map((model) => ({ t: "model", pane: "%1", model })),
    { t: "convos", dir: "~/x" }, { t: "convos", dir: "" },
    { t: "open", dir: "/x" }, { t: "open", dir: "/x", resume: null }, { t: "open", dir: "/x", resume: "11111111-2222-4333-8444-555555555555" },
    { t: "answer_permission", pane: "%1", id: "a".repeat(S.LIMITS.id), choice: "y", confirm: "always" },
    { t: "close_office", office: "cp-a", confirm: "close" }, { t: "close_office", office: "cp-a.b_c-1", confirm: "close", force: false },
  ];
  for (const t of Object.keys(S.CLIENT)) assert.ok(samples.some((m) => m.t === t), `namuna yo'q: ${t}`);
  for (const m of samples) {
    assert.deepStrictEqual(S.check("client", m).errors, [], JSON.stringify(m));
    const r = validateClientFrame(JSON.stringify(m));
    assert.ok(r.ok, `${JSON.stringify(m)} → ${r.reason}`);
  }
});

test("v3: schemas.cjs CLIENT_V3 ga mos har kadr validateClientFrame(_, 3) dan o'tadi, v2 da pane'siz kadr rad", () => {
  assert.strictEqual(LIMITS.agentId, S.LIMITS.agentId);
  const A = "a_0123456789abcdef", SV = "s_0123456789abcdef";
  const samples = [
    { t: "hello", v: 3 }, { t: "visibility", hidden: false }, { t: "office", sess: "cp-a" },
    { t: "watch", agentId: A }, { t: "watch", serviceId: SV }, { t: "watch", agentId: null }, { t: "watch", agentId: "", serviceId: "" },
    { t: "fit", agentId: A, cols: 40, rows: 10 }, { t: "fit", serviceId: SV, cols: 400, rows: 200 },
    { t: "scroll", agentId: A, up: true }, { t: "scroll", serviceId: SV, up: false, n: 2, x: 5, y: 5 },
    { t: "input", agentId: A, data: "ls\r" }, { t: "input", serviceId: SV, data: "q" }, { t: "task", agentId: A, text: "x" },
    ...S.MODELS.map((model) => ({ t: "model", agentId: A, model })),
    { t: "convos", dir: "~/x" }, { t: "open", dir: "/x", resume: null },
    { t: "answer_permission", agentId: "x".repeat(S.LIMITS.agentId), id: "a".repeat(S.LIMITS.id), choice: "y", confirm: "always" },
    { t: "close_office", office: "cp-a", confirm: "close" },
  ];
  assert.deepStrictEqual(Object.keys(S.CLIENT_V3).sort(), Object.keys(S.CLIENT).sort());
  for (const t of Object.keys(S.CLIENT_V3)) assert.ok(samples.some((m) => m.t === t), `namuna yo'q: ${t}`);
  for (const m of samples) {
    assert.deepStrictEqual(S.validate(S.CLIENT_V3[m.t], m), [], JSON.stringify(m));
    const r = validateClientFrame(JSON.stringify(m), 3);
    assert.ok(r.ok, `${JSON.stringify(m)} → ${r.reason}`);
    if ("agentId" in m || "serviceId" in m) assert.match(validateClientFrame(JSON.stringify(m)).reason, /^unknown_field:(agentId|serviceId)$/);
  }
  // v3 sxemasida pane yo'q; aynan bitta id (ws.js tashlaydi, validator faqat tur)
  for (const m of [{ t: "task", pane: "%1", text: "x" }, { t: "fit", agentId: A, serviceId: SV, cols: 40, rows: 10 }, { t: "input", data: "x" },
    { t: "watch", agentId: A, serviceId: SV }]) {
    assert.notDeepStrictEqual(S.validate(S.CLIENT_V3[m.t], m), [], JSON.stringify(m));
  }
});
