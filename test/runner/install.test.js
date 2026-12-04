"use strict";
// tools/install-cpanel.sh: sukut dry-run, --apply (zaxira + o'rnatish), noma'lum argument; hammasi sandbox CPANEL_BIN_DIR da
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { CPANEL, FILES, runInstaller } = require("./helpers");

function binDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cpanel-bin-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "bin");
}
const lastLine = (s) => s.trimEnd().split("\n").pop();
const today = () => execFileSync("date", ["+%F"], { encoding: "utf8" }).trim();

test("dry-run: bo'sh papka — hammasi \"yo'q (yangi)\", hech narsa yaratilmaydi", (t) => {
  const bin = binDir(t);
  const r = runInstaller([], bin);
  assert.equal(r.code, 0, r.stderr);
  for (const f of FILES) assert.match(r.stdout, new RegExp(`yo'q \\(yangi\\)\\s+${f}\\n`));
  assert.match(lastLine(r.stdout), /jami farq: 19 ta/);
  assert.ok(!fs.existsSync(bin), "dry-run papka yaratmasligi kerak");
});

test("--apply hammasini o'rnatadi, keyin dry-run \"farq yo'q\"; o'zgargan fayl — \"farq bor\", zaxira va tiklash", (t) => {
  const bin = binDir(t);
  let r = runInstaller(["--apply"], bin);
  assert.equal(r.code, 0, r.stderr);
  for (const f of FILES) {
    assert.deepEqual(fs.readFileSync(path.join(bin, f)), fs.readFileSync(path.join(CPANEL, f)), f);
    assert.equal(fs.statSync(path.join(bin, f)).mode & 0o777, fs.statSync(path.join(CPANEL, f)).mode & 0o777, `${f} rejimi`);
  }
  assert.deepEqual(fs.readdirSync(bin).filter((n) => n.includes(".bak")), [], "yangi fayllar uchun zaxira kerak emas");
  r = runInstaller([], bin);
  assert.equal(r.code, 0);
  assert.equal(lastLine(r.stdout), "farq yo'q");

  const target = path.join(bin, "cpanel-team");
  fs.appendFileSync(target, "# mahalliy o'zgarish\n");
  const changed = fs.readFileSync(target);
  r = runInstaller([], bin);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /farq bor\s+cpanel-team\n/);
  assert.match(lastLine(r.stdout), /jami farq: 1 ta \(farq bor: 1, yo'q: 0\)/);
  assert.deepEqual(fs.readFileSync(target), changed, "dry-run faylga tegmasligi kerak");

  r = runInstaller(["--apply"], bin);
  assert.equal(r.code, 0, r.stderr);
  const bak = `${target}.bak-${today()}`;
  assert.deepEqual(fs.readFileSync(bak), changed, "zaxira — o'zgargan nusxa");
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(path.join(CPANEL, "cpanel-team")), "tiklandi");

  // ikkinchi marta shu kuni: mavjud zaxira ustidan yozilmaydi, -HHMMSS qo'shiladi
  fs.appendFileSync(target, "# yana\n");
  r = runInstaller(["--apply"], bin);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(fs.readFileSync(bak), changed, "birinchi zaxira o'zgarmadi");
  const baks = fs.readdirSync(bin).filter((n) => n.startsWith("cpanel-team.bak-"));
  assert.equal(baks.length, 2);
  assert.ok(baks.some((n) => /^cpanel-team\.bak-\d{4}-\d{2}-\d{2}-\d{6}$/.test(n)), baks.join(","));
  assert.equal(lastLine(runInstaller([], bin).stdout), "farq yo'q");
});

test("symlink maqsad: dry-run ko'rsatadi, --apply link ko'rsatgan faylga yozmaydi", (t) => {
  const bin = binDir(t);
  runInstaller(["--apply"], bin);
  const other = path.join(path.dirname(bin), "boshqa-fayl");
  fs.writeFileSync(other, "boshqa\n");
  const target = path.join(bin, "cpanel-kind");
  fs.rmSync(target);
  fs.symlinkSync(other, target);
  let r = runInstaller([], bin);
  assert.match(r.stdout, /farq bor\s+cpanel-kind \(symlink -> /);
  r = runInstaller(["--apply"], bin);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(fs.readFileSync(other, "utf8"), "boshqa\n");
  assert.ok(!fs.lstatSync(target).isSymbolicLink());
  assert.ok(fs.lstatSync(`${target}.bak-${today()}`).isSymbolicLink(), "zaxira — link o'zi");
});

test("--help 0; noma'lum argument — usage va 2", (t) => {
  const bin = binDir(t);
  assert.equal(runInstaller(["--help"], bin).code, 0);
  const r = runInstaller(["--bad"], bin);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /noma'lum argument: --bad/);
  assert.match(r.stderr, /Foydalanish:/);
  assert.ok(!fs.existsSync(bin));
});

test("jonli ~/.local/bin bilan solishtirish (faqat o'qish)", { skip: process.env.CPANEL_COMPARE_LIVE !== "1" && "CPANEL_COMPARE_LIVE=1 berilmagan" }, () => {
  const r = runInstaller([], path.join(os.homedir(), ".local/bin"));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(lastLine(r.stdout), "farq yo'q", r.stdout);
});
