"use strict";
// Hajm va maydon chegaralari: maxPayload 64 KiB (1009), mehmon tezligi (1008), upgrade rad kodlari (401/403/429/503),
// klient maydon chegaralari (protocol.js) — bajariladi yoki xavfsiz e'tiborsiz qoldiriladi. Har javob sxemaga mos.
const test = require("node:test");
const assert = require("node:assert");
const config = require("../../server/config");
const { MAX_PAYLOAD } = require("../../server/ws");
const { check } = require("./schemas.cjs");
const { startServer, until, tick } = require("./harness");

const conforms = (c, opts) => {
  for (const m of c.msgs) assert.deepStrictEqual(check("server", m, opts).errors, [], JSON.stringify(m).slice(0, 200));
};
const closed = (c) => until(() => c.closeCode != null, "close").then(() => c.closeCode);
// aynan `size` baytlik to'g'ri JSON hello (JSON bo'shliqlari bilan: noma'lum maydon kadr tekshiruvida rad etiladi)
const helloOfSize = (size) => {
  const head = JSON.stringify({ t: "hello", v: 2 });
  return head + " ".repeat(size - head.length);
};

test("maxPayload: aynan 64 KiB o'tadi, 64 KiB + 1 — 1009 (egasi va mehmon)", async () => {
  for (const guest of [false, true]) {
    const s = await startServer({ guest });
    try {
      const a = s.connect(), b = s.connect();
      await Promise.all([a.opened, b.opened]);
      await a.wait("state");
      const exact = helloOfSize(MAX_PAYLOAD);
      assert.strictEqual(Buffer.byteLength(exact), MAX_PAYLOAD);
      a.send(exact);
      await until(() => [...s.api.clients].some((c) => c.v === 2), "hello v2 ishlandi");
      assert.strictEqual(a.sock.readyState, 1);
      b.send("x".repeat(MAX_PAYLOAD + 1));
      assert.strictEqual(await closed(b), 1009, guest ? "mehmon" : "egasi");
      await tick(10);
      assert.strictEqual(a.sock.readyState, 1, "boshqa klient ochiq");
      conforms(a, { guest });
    } finally {
      await s.close();
    }
  }
});

test("mehmon xabar tezligi: zaxira tugagach tashlanadi, ko'p tashlansa 1008", async () => {
  const s = await startServer({ guest: true });
  try {
    const g = s.connect();
    await g.opened;
    await g.wait("state");
    const n = config.GUEST_MSG_BURST + config.GUEST_MSG_DROP_CLOSE + 5;
    for (let i = 0; i < n; i++) g.send({ t: "hello", v: 2 });
    assert.strictEqual(await closed(g), 1008);
    conforms(g, { guest: true });
  } finally {
    await s.close();
  }
});

test("upgrade rad kodlari: 403 begona Origin/proxy, 401 mehmon kirmagan, 429 IP limiti, 503 mehmonlar to'lgan", async () => {
  const owner = await startServer();
  try {
    assert.strictEqual(await owner.connect({ origin: "http://evil.test" }).opened, 403);
    assert.strictEqual(await owner.connect({ headers: { "X-Forwarded-For": "1.2.3.4" } }).opened, 403);
    assert.strictEqual(await owner.connect({ origin: `http://127.0.0.1:${owner.port}` }).opened, "open");
  } finally {
    await owner.close();
  }
  const noAuth = await startServer({ guest: true, guestAuthed: () => false });
  try {
    assert.strictEqual(await noAuth.connect().opened, 401);
  } finally {
    await noAuth.close();
  }
  const g = await startServer({ guest: true, maxPerIp: 1 });
  try {
    assert.strictEqual(await g.connect({ origin: "http://evil.test" }).opened, 403);
    assert.strictEqual(await g.connect({ origin: null }).opened, 403, "Origin'siz mehmon");
    assert.strictEqual(await g.connect().opened, "open");
    assert.strictEqual(await g.connect().opened, 429);
  } finally {
    await g.close();
  }
  const full = await startServer({ guest: true, maxGuests: 1 });
  try {
    assert.strictEqual(await full.connect().opened, "open");
    assert.strictEqual(await full.connect().opened, 503);
  } finally {
    await full.close();
  }
});

test("klient maydon chegaralari: chegaradan tashqari qiymatlar tmux'ga yetmaydi, javoblar sxemaga mos", async () => {
  const s = await startServer();
  const sent = (pred) => s.world.calls.filter((x) => x[0] === "tmux" && pred(x));
  try {
    const c = s.connect();
    await c.opened;
    c.send({ t: "hello", v: 2 });
    const st = await c.wait("state", (m) => m.office);
    const perm = st.office.agents[0].permission;
    c.send({ t: "watch", pane: "%1" });
    await c.next("screen");

    // fit: 40–400 × 10–200 dan tashqari — resize-window yo'q; kuzatilmagan pane — e'tiborsiz
    for (const [cols, rows] of [[39, 24], [401, 24], [80, 9], [80, 201], ["abc", 24], [null, null]]) c.send({ t: "fit", pane: "%1", cols, rows });
    c.send({ t: "fit", pane: "%2", cols: 80, rows: 24 });
    await tick(30);
    assert.deepStrictEqual(sent((x) => x[1] === "resize-window"), []);
    c.send({ t: "fit", pane: "%1", cols: 40, rows: 10 });
    await until(() => sent((x) => x[1] === "resize-window").length === 1, "resize-window");

    // scroll: katta n — tarix siljishi history_size (500) bilan cheklanadi
    c.send({ t: "scroll", pane: "%1", up: true, n: 1e9 });
    const sc = await c.next("screen", (m) => m.back > 0);
    assert.strictEqual(sc.back, 500);

    // input: satr bo'lmagan data; task: bo'sh matn; begona ofis pane'i — hech narsa yuborilmaydi
    const keysBefore = sent((x) => x[1] === "send-keys").length;
    c.send({ t: "input", pane: "%1", data: 42 });
    c.send({ t: "input", pane: "%1", data: { a: 1 } });
    c.send({ t: "task", pane: "%1", text: "" });
    c.send({ t: "input", pane: "%5", data: "x" });
    c.send({ t: "watch", pane: "%5" });
    await tick(30);
    assert.strictEqual(sent((x) => x[1] === "send-keys").length, keysBefore);
    assert.ok(!c.msgs.some((m) => m.t === "screen" && m.pane === "%5"));

    // answer_permission: id > 64 — stale (aks-sado null), choice > 8 — choice, bo'sh/obyekt — stale/choice
    const results = [];
    for (const m of [
      { id: "a".repeat(65), choice: "1" }, { id: perm.id, choice: "123456789" }, { id: "", choice: "1" },
      { id: perm.id, choice: "" }, { id: { x: 1 }, choice: "1" }, { id: perm.id, choice: ["1"] },
    ]) {
      c.send({ t: "answer_permission", pane: "%1", ...m });
      results.push(await c.next("permission-result"));
    }
    assert.deepStrictEqual(results.map((r) => r.err), ["stale", "choice", "stale", "choice", "stale", "choice"]);
    assert.strictEqual(results[0].id, null, "64 dan uzun id qaytarilmaydi");
    assert.strictEqual(results[1].choice, "123456789", "≤ 64 — aks-sado");
    assert.deepStrictEqual(sent((x) => x[1] === "send-keys" && x.includes("-l")), [], "hech bir tugma yuborilmadi");

    // noma'lum ofis — standart (birinchi) ofis
    c.send({ t: "office", sess: "cp-yoq" });
    assert.strictEqual((await c.next("state")).office.sess, "cp-a");
    conforms(c);
  } finally {
    await s.close();
  }
});

// Server kodida topilgan kamchiliklar — fix-ws-input'da tuzatilgan, regress testlari

// ws.js `fit`: cols/rows butun son va 40–400 × 10–200 bo'lmasa tmux'ga yetmaydi
test("fit: butun bo'lmagan cols/rows tmux'ga yetmasligi kerak", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    await c.opened;
    await c.wait("state", (m) => m.office);
    c.send({ t: "watch", pane: "%1" });
    await c.next("screen");
    c.send({ t: "fit", pane: "%1", cols: 80.5, rows: 24 });
    await tick(30);
    assert.deepStrictEqual(s.world.calls.filter((x) => x[1] === "resize-window"), []);
  } finally {
    await s.close();
  }
});

// ws.js `convos`: dir satr bo'lmasa so'rov e'tiborsiz, berilmasa "." — javobdagi dir har doim satr
test("convos: javobdagi dir har doim satr, satr bo'lmagan dir e'tiborsiz", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    await c.opened;
    await c.wait("state", (m) => m.office);
    c.send({ t: "convos" });
    c.send({ t: "convos", dir: 42 });
    c.send({ t: "convos", dir: "/tmp" });
    await until(() => c.of("convos").length === 2, "convos");
    await tick(30);
    assert.strictEqual(c.of("convos").length, 2, "dir: 42 — javobsiz");
    assert.deepStrictEqual(c.of("convos").map((m) => m.dir), [".", "/tmp"]);
    conforms(c);
  } finally {
    await s.close();
  }
});
