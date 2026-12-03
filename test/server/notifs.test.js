"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createNotifs } = require("../../server/notifs");

const line = (id) => JSON.stringify({ id, msg: "m" + id, ts: 1 }) + "\n";

test("notifs tail: qo'shilgan qatorlar, yarim qator, rotate/truncate", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-notif-"));
  const file = path.join(dir, "n.jsonl");
  fs.writeFileSync(file, line(1) + line(2));
  const changes = [];
  const n = createNotifs({ file, max: 3, pollMs: 60000, onChange: (c) => changes.push(c) });
  await n.start();
  try {
    assert.deepStrictEqual(n.items().map((x) => x.id), [1, 2]);
    assert.strictEqual(changes.length, 0, "birinchi o'qish yuborilmaydi");

    fs.appendFileSync(file, line(3));
    await n.check();
    assert.deepStrictEqual(changes.pop(), { added: [{ id: 3, msg: "m3", ts: 1, kind: "done", key: "::done" }], reset: false });

    const l4 = line(4);
    fs.appendFileSync(file, l4.slice(0, 10));
    await n.check();
    assert.strictEqual(changes.length, 0, "yarim qator kutadi");
    fs.appendFileSync(file, l4.slice(10) + line(5));
    await n.check();
    assert.deepStrictEqual(changes.pop().added.map((x) => x.id), [4, 5]);
    assert.deepStrictEqual(n.items().map((x) => x.id), [3, 4, 5], "oxirgi max ta");

    fs.appendFileSync(file, "not json\n");
    await n.check();
    assert.strictEqual(changes.length, 0);

    fs.writeFileSync(file, line(9));
    await n.check();
    const r = changes.pop();
    assert.strictEqual(r.reset, true);
    assert.deepStrictEqual(n.items().map((x) => x.id), [9]);

    fs.renameSync(file, file + ".1");
    fs.writeFileSync(file, line(10) + line(11) + line(12) + line(13));
    await n.check();
    assert.strictEqual(changes.pop().reset, true, "yangi inode — rotate");
    assert.deepStrictEqual(n.items().map((x) => x.id), [11, 12, 13]);
  } finally {
    n.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("notifs: fayl keyin paydo bo'lsa yozuvlar yangi hisoblanadi; fs.watch ishlaydi", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-notif-"));
  const file = path.join(dir, "n.jsonl");
  const changes = [];
  const n = createNotifs({ file, pollMs: 60000, onChange: (c) => changes.push(c) });
  await n.start();
  try {
    assert.deepStrictEqual(n.items(), []);
    fs.writeFileSync(file, line(1));
    for (let i = 0; i < 40 && !changes.length; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepStrictEqual(changes[0].added.map((x) => x.id), [1]);
  } finally {
    n.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
