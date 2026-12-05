"use strict";
// server/safe-fs.js: O_NOFOLLOW yozuvlari — symlink orqali yozilmaydi, fayl 0600 (S-10)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { appendNoFollow, copyNoFollow } = require("../../server/safe-fs");

test("safe-fs: appendNoFollow papka va 0600 fayl ochadi, symlink — ELOOP, nishon o'zgarmaydi", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-safefs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, "sub", "a.log");
  appendNoFollow(f, "1\n");
  appendNoFollow(f, "2\n");
  assert.strictEqual(fs.readFileSync(f, "utf8"), "1\n2\n");
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  const victim = path.join(dir, "victim");
  fs.writeFileSync(victim, "v");
  const link = path.join(dir, "link");
  fs.symlinkSync(victim, link);
  assert.throws(() => appendNoFollow(link, "x"), { code: "ELOOP" });
  assert.strictEqual(fs.readFileSync(victim, "utf8"), "v");
});

test("safe-fs: copyNoFollow 0600 nusxa; dst yoki src symlink — ELOOP, hech narsa yozilmaydi", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-safefs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, "src");
  fs.writeFileSync(src, "data");
  const dst = path.join(dir, "dst");
  copyNoFollow(src, dst);
  assert.strictEqual(fs.readFileSync(dst, "utf8"), "data");
  assert.strictEqual(fs.statSync(dst).mode & 0o777, 0o600);
  const victim = path.join(dir, "victim");
  fs.writeFileSync(victim, "v");
  const link = path.join(dir, "link");
  fs.symlinkSync(victim, link);
  assert.throws(() => copyNoFollow(src, link), { code: "ELOOP" });
  assert.strictEqual(fs.readFileSync(victim, "utf8"), "v");
  assert.throws(() => copyNoFollow(link, path.join(dir, "out")), { code: "ELOOP" });
  assert.ok(!fs.existsSync(path.join(dir, "out")));
});
