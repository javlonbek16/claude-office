"use strict";
// notifs.js va ws.broadcastNotifs uchun qo'shimcha testlar (chegaraviy holatlar)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createNotifs, normalize } = require("../../server/notifs");
const { broadcastNotifs } = require("../../server/ws");
const { sleep, fakeClient } = require("./helpers");

const raw = (id) => ({ id, msg: "m" + id, ts: 1 });
// o'qilgan yozuv: asl maydonlar + normalizatsiya (kind, key; sess yo'q — office yo'q)
const rec = (id) => ({ ...raw(id), kind: "done", key: "::done" });
const line = (id) => JSON.stringify(raw(id)) + "\n";
const lines = (from, to) => { let s = ""; for (let i = from; i <= to; i++) s += line(i); return s; };
const ids = (arr) => arr.map((x) => x.id);

// Har test o'z vaqtinchalik papkasida; oxirida tozalanadi
async function withNotifs(opts, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-notifx-"));
  const file = path.join(dir, "n.jsonl");
  if (opts.initial != null) fs.writeFileSync(file, opts.initial);
  const changes = [];
  const n = createNotifs({ file, pollMs: 60000, onChange: (c) => changes.push(c), ...opts.create });
  if (opts.start !== false) await n.start();
  try {
    await fn({ n, file, dir, changes });
  } finally {
    n.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("notifs: bir o'qishda bir nechta qo'shilgan qator — bitta onChange, tartib saqlanadi", async () => {
  await withNotifs({ initial: line(1) }, async ({ n, file, changes }) => {
    fs.appendFileSync(file, line(2));
    fs.appendFileSync(file, line(3));
    fs.appendFileSync(file, line(4));
    await n.check();
    assert.strictEqual(changes.length, 1);
    assert.deepStrictEqual(changes[0], { added: [rec(2), rec(3), rec(4)], reset: false });
    assert.deepStrictEqual(ids(n.items()), [1, 2, 3, 4]);
    await n.check();
    assert.strictEqual(changes.length, 1, "o'zgarishsiz o'qish — onChange yo'q");
  });
});

test("notifs: CRLF qatorlar, bo'sh qatorlar va buzilgan JSON aralash — faqat to'g'rilari olinadi", async () => {
  await withNotifs({ initial: "" }, async ({ n, file, changes }) => {
    const crlf = (id) => JSON.stringify(raw(id)) + "\r\n";
    fs.appendFileSync(file, crlf(1) + "\n   \n{buzilgan\n" + crlf(2) + "\r\n" + "[1,2\n" + line(3));
    await n.check();
    assert.strictEqual(changes.length, 1);
    assert.deepStrictEqual(changes[0].added, [rec(1), rec(2), rec(3)]);
    assert.deepStrictEqual(ids(n.items()), [1, 2, 3]);
  });
});

test("notifs: yarim qator bir necha qo'shishda yig'iladi; UTF-8 belgi baytlar orasida bo'linsa ham buzilmaydi", async () => {
  await withNotifs({ initial: "" }, async ({ n, file, changes }) => {
    const buf = Buffer.from(JSON.stringify({ id: 1, msg: "salom 🙂 o'zbek" }) + "\n", "utf8");
    const emoji = buf.indexOf(Buffer.from("🙂", "utf8"));
    // emoji (4 bayt) o'rtasidan bo'lamiz
    fs.appendFileSync(file, buf.subarray(0, emoji + 2));
    await n.check();
    fs.appendFileSync(file, buf.subarray(emoji + 2, buf.length - 1));
    await n.check();
    assert.strictEqual(changes.length, 0, "qator tugamaguncha yuborilmaydi");
    fs.appendFileSync(file, buf.subarray(buf.length - 1));
    await n.check();
    assert.deepStrictEqual(changes.pop().added, [{ id: 1, msg: "salom 🙂 o'zbek", kind: "done", key: "::done" }]);
  });
});

test("notifs: fayl bo'shatilsa (truncate) reset bo'sh ro'yxat bilan, keyingi qo'shish oddiy added", async () => {
  await withNotifs({ initial: line(1) + line(2) }, async ({ n, file, changes }) => {
    fs.truncateSync(file, 0);
    await n.check();
    assert.deepStrictEqual(changes.pop(), { added: [], reset: true });
    assert.deepStrictEqual(n.items(), []);
    fs.appendFileSync(file, line(7));
    await n.check();
    assert.deepStrictEqual(changes.pop(), { added: [rec(7)], reset: false });
    assert.deepStrictEqual(ids(n.items()), [7]);
  });
});

test("notifs: reset payload'idagi added — to'liq yangi ro'yxat (items bilan bir xil)", async () => {
  await withNotifs({ initial: lines(1, 5), create: { max: 2 } }, async ({ n, file, changes }) => {
    fs.writeFileSync(file, lines(20, 22)); // qisqaroq — rotate
    await n.check();
    const r = changes.pop();
    assert.strictEqual(r.reset, true);
    assert.deepStrictEqual(ids(r.added), [21, 22]);
    assert.deepStrictEqual(r.added, n.items());
  });
});

test("notifs: fayl o'chirilsa ro'yxat saqlanadi, onChange yo'q; qayta yaratilsa — reset", async () => {
  await withNotifs({ initial: lines(1, 6) }, async ({ n, file, changes }) => {
    fs.unlinkSync(file);
    await n.check();
    assert.strictEqual(changes.length, 0);
    assert.deepStrictEqual(ids(n.items()), [1, 2, 3, 4, 5, 6]);
    // offsetdan qisqaroq — inode qayta ishlatilsa ham reset aniqlanadi
    fs.writeFileSync(file, line(50));
    await n.check();
    const r = changes.pop();
    assert.strictEqual(r.reset, true);
    assert.deepStrictEqual(ids(n.items()), [50]);
  });
});

test("notifs: odatiy max = 200 — boshlang'ich o'qishda ham, katta qo'shishda ham oxirgi 200 ta", async () => {
  await withNotifs({ initial: lines(1, 250) }, async ({ n, file, changes }) => {
    assert.strictEqual(n.items().length, 200);
    assert.strictEqual(n.items()[0].id, 51);
    fs.appendFileSync(file, lines(251, 560));
    await n.check();
    const c = changes.pop();
    assert.strictEqual(c.reset, false);
    assert.strictEqual(c.added.length, 200, "added ham max bilan cheklangan");
    assert.strictEqual(c.added[0].id, 361);
    assert.strictEqual(n.items().length, 200);
    assert.deepStrictEqual([n.items()[0].id, n.items()[199].id], [361, 560]);
  });
});

test("notifs: katta fayl (> 512 KB) — faqat oxiri o'qiladi, yarim birinchi qator tashlanadi, offset to'g'ri", async () => {
  const pad = "x".repeat(1000);
  const big = (id) => JSON.stringify({ id, pad }) + "\n"; // ~1 KB qator
  let s = "";
  for (let i = 1; i <= 700; i++) s += big(i); // ~720 KB
  await withNotifs({ initial: s, create: { max: 1000 } }, async ({ n, file, changes }) => {
    const got = ids(n.items());
    assert.ok(got.length > 400 && got.length < 600, `faqat ~512 KB oxiri: ${got.length}`);
    assert.strictEqual(got[got.length - 1], 700);
    // ketma-ket, buzilgan yarim qatorsiz
    for (let i = 1; i < got.length; i++) assert.strictEqual(got[i], got[i - 1] + 1);
    fs.appendFileSync(file, big(701));
    await n.check();
    assert.deepStrictEqual(ids(changes.pop().added), [701], "keyingi o'qish faqat yangi baytlar");
  });
});

test("notifs: papka yo'q (fs.watch ishlamaydi) — poll fallback faylni topadi", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "co-notifx-"));
  const dir = path.join(root, "late");
  const file = path.join(dir, "n.jsonl");
  const changes = [];
  const n = createNotifs({ file, pollMs: 20, onChange: (c) => changes.push(c) });
  await n.start();
  try {
    assert.deepStrictEqual(n.items(), []);
    fs.mkdirSync(dir);
    fs.writeFileSync(file, line(1) + line(2));
    for (let i = 0; i < 100 && !changes.length; i++) await sleep(10);
    assert.deepStrictEqual(changes[0], { added: [rec(1), rec(2)], reset: false });
    // poll keyingi qo'shishlarni ham oladi (watch qayta ulangan bo'lishi ham mumkin)
    fs.appendFileSync(file, line(3));
    for (let i = 0; i < 100 && changes.length < 2; i++) await sleep(10);
    assert.deepStrictEqual(ids(changes[1].added), [3]);
  } finally {
    n.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("notifs: stop() dan keyin onChange chaqirilmaydi, poll to'xtaydi", async () => {
  await withNotifs({ initial: line(1), create: { pollMs: 15 } }, async ({ n, file, changes }) => {
    n.stop();
    fs.appendFileSync(file, line(2));
    await sleep(80);
    assert.strictEqual(changes.length, 0, "watch/poll ham to'xtagan");
    await n.check();
    assert.strictEqual(changes.length, 0, "to'xtagan holatda qo'lda check ham xabar bermaydi");
  });
});

test("notifs: bir vaqtdagi check() lar ketma-ket — yozuvlar takrorlanmaydi", async () => {
  await withNotifs({ initial: line(1) }, async ({ n, file, changes }) => {
    fs.appendFileSync(file, line(2) + line(3));
    await Promise.all([n.check(), n.check(), n.check()]);
    // ikkinchi/uchinchi chaqiruv `again` orqali birinchisining tsiklida bajariladi
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    const all = changes.flatMap((c) => ids(c.added));
    assert.deepStrictEqual(all, [2, 3]);
    assert.deepStrictEqual(ids(n.items()), [1, 2, 3]);
  });
});

// Fayl o'sha inode'da bo'shatilib (`> file`, fs.writeFileSync), ikki o'qish orasida eski offsetga teng yoki kattaroq
// qilib qayta yozilsa — fayl boshidagi baytlar (64 bayt) o'zgargani reset sifatida aniqlanadi
test("notifs: o'sha inode'da truncate + offsetdan katta/teng qayta yozish (ikki o'qish orasida) — reset aniqlanadi", async () => {
  await withNotifs({ initial: lines(1, 3) }, async ({ n, file, changes }) => {
    const ino = fs.statSync(file).ino;
    fs.writeFileSync(file, lines(10, 14)); // kattaroq
    assert.strictEqual(fs.statSync(file).ino, ino, "inode o'zgarmadi");
    await n.check();
    assert.deepStrictEqual(changes.pop(), { added: [10, 11, 12, 13, 14].map(rec), reset: true });
    assert.deepStrictEqual(ids(n.items()), [10, 11, 12, 13, 14]);
    // teng hajm (mtime farq qilishi uchun biroz kutamiz)
    const size = fs.statSync(file).size;
    await sleep(20);
    fs.writeFileSync(file, lines(20, 24));
    assert.strictEqual(fs.statSync(file).size, size);
    await n.check();
    assert.deepStrictEqual(changes.pop(), { added: [20, 21, 22, 23, 24].map(rec), reset: true });
    // keyingi qo'shish oddiy added
    fs.appendFileSync(file, line(25));
    await n.check();
    assert.deepStrictEqual(changes.pop(), { added: [rec(25)], reset: false });
    assert.strictEqual(changes.length, 0);
  });
});

test("notifs: binar axlat va obyekt bo'lmagan JSON qatorlar tashlanadi; noto'g'ri UTF-8 yiqitmaydi", async () => {
  await withNotifs({ initial: line(1) }, async ({ n, file, changes }) => {
    fs.appendFileSync(file, Buffer.from([0x00, 0xff, 0xfe, 0x0a, 0x1b, 0x5b, 0x0a, 0x80, 0x81, 0xc3, 0x0a]));
    fs.appendFileSync(file, '42\n"satr"\nnull\ntrue\n[1,2]\n{"id":\n');
    fs.appendFileSync(file, Buffer.concat([Buffer.from('{"id":3,"msg":"'), Buffer.from([0xc3, 0x28, 0xff, 0xed, 0xa0, 0x80]), Buffer.from('"}\n')]));
    fs.appendFileSync(file, line(4));
    await n.check();
    const added = changes.pop().added;
    assert.deepStrictEqual(ids(added), [3, 4]);
    assert.ok(added[0].msg.includes("\ufffd"), "noto'g'ri baytlar U+FFFD bo'ldi");
    assert.ok(n.items().every((x) => x && typeof x === "object" && !Array.isArray(x)));
    assert.deepStrictEqual(ids(n.items()), [1, 3, 4]);
  });
});

test("notifs: yangi qatorsiz juda uzun qator — chegaradan oshsa bitta warn bilan tashlanadi, keyingi qatorlar o'qiladi", async () => {
  const warns = [];
  await withNotifs({ initial: line(1), create: { maxPartial: 1000, warn: (w) => warns.push(w) } }, async ({ n, file, changes }) => {
    fs.appendFileSync(file, "x".repeat(600));
    await n.check();
    assert.strictEqual(warns.length, 0, "chegaradan kichik — hali kutiladi");
    fs.appendFileSync(file, "y".repeat(600));
    await n.check();
    assert.strictEqual(warns.length, 1);
    fs.appendFileSync(file, "z".repeat(5000));
    await n.check();
    fs.appendFileSync(file, "z".repeat(5000));
    await n.check();
    assert.strictEqual(warns.length, 1, "o'sha qatorning davomi — yana warn yo'q");
    assert.strictEqual(changes.length, 0);
    // qator tugaydi (davomi tashlanadi), keyingisi o'qiladi
    fs.appendFileSync(file, '"}\n' + line(2) + line(3));
    await n.check();
    assert.deepStrictEqual(ids(changes.pop().added), [2, 3]);
    assert.deepStrictEqual(ids(n.items()), [1, 2, 3]);
  });
});

test("notifs: birdan juda ko'p qo'shilsa (> 4 MB) faqat oxiri o'qiladi, oxirgi max yozuv olinadi", async () => {
  await withNotifs({ initial: line(1) }, async ({ n, file, changes }) => {
    const big = lines(2, 150001);
    assert.ok(big.length > 4 << 20);
    fs.appendFileSync(file, big);
    await n.check();
    const r = changes.pop();
    assert.strictEqual(r.reset, false);
    assert.strictEqual(ids(r.added).pop(), 150001);
    assert.deepStrictEqual(ids(n.items()), Array.from({ length: 200 }, (_, i) => 149802 + i));
    fs.appendFileSync(file, line(7));
    await n.check();
    assert.deepStrictEqual(changes.pop().added, [rec(7)]);
  });
});

test("notifs: onChange throw qilsa (sinxron yoki async) — unhandled rejection yo'q, kuzatish davom etadi", async (t) => {
  const rej = [];
  const onRej = (e) => rej.push(e);
  process.on("unhandledRejection", onRej);
  t.after(() => process.off("unhandledRejection", onRej));
  const warns = [];
  const got = [];
  let k = 0;
  const onChange = (c) => {
    got.push(...ids(c.added));
    if (++k % 2) throw new Error("broadcast yiqildi");
    return Promise.reject(new Error("async yiqildi"));
  };
  await withNotifs({ initial: "", create: { pollMs: 15, onChange, warn: (w) => warns.push(w) } }, async ({ file }) => {
    for (let i = 1; i <= 3; i++) {
      fs.appendFileSync(file, line(i));
      for (let j = 0; j < 100 && !got.includes(i); j++) await sleep(10);
    }
    await sleep(20);
  });
  assert.deepStrictEqual(got, [1, 2, 3]);
  assert.ok(warns.some((w) => /broadcast yiqildi/.test(w)) && warns.some((w) => /async yiqildi/.test(w)), warns.join("\n"));
  assert.deepStrictEqual(rej, []);
});

// ---- normalizatsiya va add() ----

test("notifs normalize: office = sess, warn -> permission, aks holda done; ts (soniya) va asl maydonlar o'zgarmaydi", async () => {
  const hook = { id: "1764.123%3", ts: 1764000000.123, sess: "cp-a", pane: "%3", role: "dev", msg: "⚠ ruxsat", warn: true };
  const done = { id: "1764.5%4", ts: 1764000001.5, sess: "cp-a", pane: "%4", role: "qa", msg: "tugatdi", warn: false };
  await withNotifs({ initial: JSON.stringify(hook) + "\n" }, async ({ n, file, changes }) => {
    assert.deepStrictEqual(n.items(), [{ ...hook, kind: "permission", key: "cp-a:dev:permission", office: "cp-a" }]);
    fs.appendFileSync(file, JSON.stringify(done) + "\n");
    await n.check();
    const [x] = changes.pop().added;
    assert.deepStrictEqual(x, { ...done, kind: "done", key: "cp-a:qa:done", office: "cp-a" });
    assert.strictEqual(x.ts, 1764000001.5, "ts soniyada qoladi");
    assert.strictEqual(x.sess, "cp-a");
  });
});

test("notifs normalize: mavjud kind (permission/done/error) saqlanadi, noma'lumi warn bo'yicha; service key'da", () => {
  assert.strictEqual(normalize({ kind: "error", warn: true, sess: "s", service: "app" }).kind, "error");
  assert.strictEqual(normalize({ kind: "error", sess: "s", service: "app" }).key, "s:app:error");
  assert.strictEqual(normalize({ kind: "done", warn: true }).kind, "done");
  assert.strictEqual(normalize({ kind: "permission" }).kind, "permission");
  assert.strictEqual(normalize({ kind: "boshqa", warn: true }).kind, "permission");
  assert.strictEqual(normalize({ kind: "boshqa", warn: "ha" }).kind, "done", "faqat warn === true");
  assert.strictEqual(normalize({ sess: "s", office: "o", role: "r" }).office, "o", "bor office saqlanadi");
  assert.ok(!("office" in normalize({ id: 1 })), "sess yo'q — office yo'q");
});

test("notifs.add: normalizatsiya, onChange (added), max bo'yicha kesish, id'lar noyob; faylga yozilmaydi", async () => {
  await withNotifs({ initial: line(1) + line(2), create: { max: 3 } }, async ({ n, file, changes }) => {
    const ev = { ts: 1764000002.25, sess: "cp-b", role: "", service: "web", kind: "error", msg: "web to'xtadi", warn: false };
    const out = n.add([ev, { ...ev, service: "db", msg: "db to'xtadi" }]);
    assert.strictEqual(changes.length, 1);
    assert.deepStrictEqual(changes[0].added, out);
    assert.strictEqual(changes[0].reset, false);
    assert.strictEqual(out[0].key, "cp-b:web:error");
    assert.strictEqual(out[0].office, "cp-b");
    assert.strictEqual(out[0].ts, 1764000002.25);
    assert.ok(typeof out[0].id === "string" && out[0].id !== out[1].id);
    assert.deepStrictEqual(ids(n.items()), [2, out[0].id, out[1].id], "oxirgi max ta");
    assert.strictEqual(fs.readFileSync(file, "utf8"), line(1) + line(2), "fayl o'zgarmaydi");
    const many = n.add(Array.from({ length: 5 }, () => ({ ...ev })));
    assert.strictEqual(many.length, 3, "added ham max bilan kesiladi");
    assert.strictEqual(new Set([...ids(many), ...ids(out)]).size, 5, "id'lar noyob");
    assert.strictEqual(n.items().length, 3);
    assert.deepStrictEqual(n.add([]), []);
    assert.deepStrictEqual(n.add([null, 5, [1]]), []);
    assert.strictEqual(changes.length, 2, "bo'sh add — onChange yo'q");
    // fayl almashsa (reset) server yozuvlari saqlanadi, ts bo'yicha joyida
    fs.writeFileSync(file, JSON.stringify({ id: 9, msg: "m9", ts: 1764000003 }) + "\n");
    await n.check();
    assert.strictEqual(changes.pop().reset, true);
    assert.deepStrictEqual(ids(n.items()), [...ids(many).slice(-2), 9]);
  });
});

// ---- ws.broadcastNotifs ----

test("broadcastNotifs: v2 ga faqat yangilari, v1 ga to'liq; JSON har tur uchun bir marta quriladi", (t) => {
  const v1a = fakeClient(), v1b = fakeClient(), v2a = fakeClient({ v: 2 }), v2b = fakeClient({ v: 2 });
  const items = [rec(1), rec(2), rec(3)];
  const spy = t.mock.method(JSON, "stringify");
  broadcastNotifs([v1a, v2a, v1b, v2b], { added: [rec(3)], reset: false }, items);
  assert.strictEqual(spy.mock.callCount(), 2, "notif-add va notifs — bittadan");
  spy.mock.restore();
  assert.strictEqual(v2a.sent[0], v2b.sent[0]);
  assert.strictEqual(v1a.sent[0], v1b.sent[0]);
  assert.deepStrictEqual(JSON.parse(v2a.sent[0]), { t: "notif-add", items: [rec(3)] });
  assert.deepStrictEqual(JSON.parse(v1a.sent[0]), { t: "notifs", items });
});

test("broadcastNotifs: faqat v2 klientlar bo'lsa to'liq ro'yxat qurilmaydi", (t) => {
  const v2 = fakeClient({ v: 2 });
  const spy = t.mock.method(JSON, "stringify");
  broadcastNotifs([v2], { added: [rec(9)], reset: false }, [rec(8), rec(9)]);
  const payloads = spy.mock.calls.map((c) => c.arguments[0].t);
  spy.mock.restore();
  assert.deepStrictEqual(payloads, ["notif-add"]);
});

test("broadcastNotifs: reset — hammaga (v1 va v2) bir xil to'liq notifs", (t) => {
  const v1 = fakeClient(), v2 = fakeClient({ v: 2 }), v3 = fakeClient({ v: 3 });
  const items = [rec(5)];
  const spy = t.mock.method(JSON, "stringify");
  broadcastNotifs([v1, v2, v3], { added: items, reset: true }, items);
  assert.strictEqual(spy.mock.callCount(), 1);
  spy.mock.restore();
  for (const c of [v1, v2, v3]) assert.deepStrictEqual(c.msgs(), [{ t: "notifs", items }]);
  assert.strictEqual(v1.sent[0], v2.sent[0]);
});

test("broadcastNotifs: mehmon, yopilgan/ochilayotgan socket va ws'siz klient o'tkazib yuboriladi", () => {
  const ok = fakeClient({ v: 2 });
  const guest = fakeClient({ guest: true, v: 2 });
  const closing = fakeClient({ v: 2 }); closing.ws.readyState = 2;
  const closed = fakeClient(); closed.ws.readyState = 3;
  const connecting = fakeClient(); connecting.ws.readyState = 0;
  const noWs = fakeClient(); noWs.ws = null;
  broadcastNotifs([guest, closing, closed, connecting, noWs, ok], { added: [rec(1)], reset: false }, [rec(1)]);
  assert.deepStrictEqual(ok.msgs(), [{ t: "notif-add", items: [rec(1)] }]);
  for (const c of [guest, closing, closed, connecting]) assert.deepStrictEqual(c.sent, []);
  assert.deepStrictEqual(noWs.sent, []);
});

test("broadcastNotifs: klient bo'lmasa hech narsa qurilmaydi", (t) => {
  const spy = t.mock.method(JSON, "stringify");
  broadcastNotifs(new Set(), { added: [rec(1)], reset: false }, [rec(1)]);
  broadcastNotifs([fakeClient({ guest: true })], { added: [rec(1)], reset: true }, [rec(1)]);
  assert.strictEqual(spy.mock.callCount(), 0);
});

test("notifs: 16 KiB'dan uzun qator tashlanadi (bitta warn), satr maydonlari 2048 belgigacha qisqartiriladi", async () => {
  const warns = [];
  await withNotifs({ initial: line(1), create: { warn: (m) => warns.push(m) } }, async ({ n, file }) => {
    const big = JSON.stringify({ id: 2, ts: 1, msg: "x".repeat(17 * 1024) }) + "\n";
    const mid = JSON.stringify({ id: 3, ts: 1, msg: "y".repeat(10 * 1024), role: "r" }) + "\n";
    fs.appendFileSync(file, big + big + mid + line(4));
    await n.check();
    assert.deepStrictEqual(ids(n.items()), [1, 3, 4]);
    const m = n.items().find((x) => x.id === 3).msg;
    assert.strictEqual(m.length, 2049);
    assert.ok(m.endsWith("…"));
    assert.strictEqual(warns.filter((w) => w.includes("uzun")).length, 1);
  });
});

test("notifs: yangi qatorsiz 16 KiB'dan uzun qism ham tashlanadi (standart maxPartial)", async () => {
  await withNotifs({ initial: line(1), create: { warn: () => {} } }, async ({ n, file }) => {
    fs.appendFileSync(file, "z".repeat(20 * 1024));
    await n.check();
    fs.appendFileSync(file, "\n" + line(2));
    await n.check();
    assert.deepStrictEqual(ids(n.items()), [1, 2]);
  });
});
