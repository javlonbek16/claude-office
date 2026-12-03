"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createGuestShare, normalize } = require("../../server/guest-share");

test("guest-share: fayl yo'q — null; mavjud — normallashgan; mtime o'zgarmasa qayta o'qilmaydi", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-gs-"));
  const file = path.join(dir, "g.json");
  const gs = createGuestShare({ file, warn: () => {} });
  assert.strictEqual(gs.read(), null);
  fs.writeFileSync(file, JSON.stringify({ enabled: true, port: 7797, offices: ["cp-a", "cp-a", "bad name", 5, "cp-b"], showBranch: false, since: 1 }));
  assert.deepStrictEqual(gs.read(), { enabled: true, offices: ["cp-a", "cp-b"], showBranch: false });
  // keshdan: bir xil obyekt
  assert.strictEqual(gs.read(), gs.read());
  fs.writeFileSync(file, JSON.stringify({ enabled: false, offices: [] }));
  const t = new Date(Date.now() + 5000);
  fs.utimesSync(file, t, t);
  assert.deepStrictEqual(gs.read(), { enabled: false, offices: [], showBranch: false });
  fs.rmSync(file);
  assert.strictEqual(gs.read(), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("guest-share: buzilgan JSON — null va bitta warn; katta fayl — null", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-gs-"));
  const file = path.join(dir, "g.json");
  const warns = [];
  const gs = createGuestShare({ file, warn: (m) => warns.push(m) });
  fs.writeFileSync(file, "{oops");
  assert.strictEqual(gs.read(), null);
  fs.writeFileSync(file, "{oops2");
  fs.utimesSync(file, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
  assert.strictEqual(gs.read(), null);
  assert.strictEqual(warns.length, 1);
  fs.writeFileSync(file, JSON.stringify({ enabled: true, offices: ["cp-a"], pad: "x".repeat(70 * 1024) }));
  fs.utimesSync(file, new Date(Date.now() + 9000), new Date(Date.now() + 9000));
  assert.strictEqual(gs.read(), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("guest-share normalize: faqat ruxsat etilgan maydonlar, turlar qat'iy", () => {
  assert.strictEqual(normalize(null), null);
  assert.strictEqual(normalize([1]), null);
  assert.deepStrictEqual(normalize({ enabled: "yes", offices: "cp-a", showBranch: 1, port: 1, extra: "x" }), { enabled: false, offices: [], showBranch: false });
});
