// build.sh paketlar bilan (ADR-0029): tijoriy build'da OW (license.commercial=false) fayllari va manifesti yo'q,
// oddiy build'da sukut faol paket UBC, CO_CHARACTER_PACK=ow — shaxsiy jonli uchun.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const ROOT = new URL("../../", import.meta.url).pathname;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "co-packs-build-"));
const build = (name, args = [], env = {}) => {
  const out = path.join(tmp, name);
  const r = spawnSync(path.join(ROOT, "build.sh"), [...args, out], { env: { ...process.env, COMMERCIAL: "", CO_CHARACTER_PACK: "", ...env }, encoding: "utf8" });
  return { out, ...r };
};
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const readJSON = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const owFiles = readJSON(path.join(ROOT, "public/packs/ow/pack.json")).files;

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("tijoriy build (--commercial): OW fayllari, models/ow va packs/ow yo'q; qolgan paketlar to'liq", () => {
  const b = build("commercial", ["--commercial"]);
  assert.equal(b.status, 0, b.stderr);
  const pub = path.join(b.out, "public");
  for (const f of owFiles) assert.ok(!fs.existsSync(path.join(pub, f)), `tijoriy build'da qoldi: ${f}`);
  assert.ok(!fs.existsSync(path.join(pub, "models/ow")), "models/ow papkasi qoldi");
  assert.ok(!fs.existsSync(path.join(pub, "packs/ow")), "packs/ow papkasi qoldi");
  const all = walk(pub).map((f) => path.relative(pub, f));
  assert.deepEqual(all.filter((f) => /(^|\/)ow\d|office.?worker/i.test(f)), [], "OW nomli fayl qoldi");
  const ix = readJSON(path.join(pub, "packs/index.json"));
  assert.deepEqual(ix.packs, ["quaternius-ubc", "kenney-furniture", "desk-devices"]);   // monitor, oq klaviatura (CC BY, tijoriy) qoladi
  assert.equal(ix.active, "quaternius-ubc");
  for (const id of ix.packs) for (const f of readJSON(path.join(pub, "packs", id, "pack.json")).files) assert.ok(fs.existsSync(path.join(pub, f)), `yo'q: ${f}`);
});

test("COMMERCIAL=1 muhit o'zgaruvchisi ham OW'ni chiqaradi; CO_CHARACTER_PACK=ow bilan tijoriy build rad etiladi", () => {
  const a = build("env", [], { COMMERCIAL: "1" });
  assert.equal(a.status, 0, a.stderr);
  assert.ok(!fs.existsSync(path.join(a.out, "public/models/ow")));
  const b = build("bad", ["--commercial"], { CO_CHARACTER_PACK: "ow" });
  assert.notEqual(b.status, 0, "notijoriy faol paket bilan tijoriy build o'tmasligi kerak");
  assert.match(b.stderr, /tijoriy emas/);
});

test("oddiy build: barcha paketlar, faol — UBC; CO_CHARACTER_PACK=ow — faol ow (shaxsiy jonli)", () => {
  const a = build("plain");
  assert.equal(a.status, 0, a.stderr);
  const ix = readJSON(path.join(a.out, "public/packs/index.json"));
  assert.equal(ix.active, "quaternius-ubc");
  assert.ok(ix.packs.includes("ow") && fs.existsSync(path.join(a.out, "public", owFiles[0])));
  const b = build("personal", [], { CO_CHARACTER_PACK: "ow" });
  assert.equal(b.status, 0, b.stderr);
  assert.equal(readJSON(path.join(b.out, "public/packs/index.json")).active, "ow");
  const c = build("unknown", [], { CO_CHARACTER_PACK: "rpm" });
  assert.notEqual(c.status, 0);
});

test("repo public/ build'dan keyin o'zgarmagan (filtr faqat artefaktda ishlaydi)", () => {
  assert.equal(readJSON(path.join(ROOT, "public/packs/index.json")).packs.length, 4);
  assert.ok(fs.existsSync(path.join(ROOT, "public", owFiles[0])));
  assert.equal(execFileSync("git", ["-C", ROOT, "status", "--porcelain", "--", "public/packs", "public/models"], { encoding: "utf8" }), "");
});
