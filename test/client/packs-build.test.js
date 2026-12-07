// build.sh paketlar bilan (ADR-0029): tijoriy build'da OW (license.commercial=false) fayllari va manifesti yo'q,
// oddiy build'da sukut faol paket UBC, CO_CHARACTER_PACK=ow — shaxsiy jonli uchun. Tijoriy build'da eski sahna, OW kodi va
// THIRD_PARTY_NOTICES dagi OW bo'limi ham yo'q (decisions.md 2026-12-05), shaxsiy build'da qoladi.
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
  assert.deepEqual(ix.packs, ["quaternius-ubc", "kenney-furniture", "desk-devices", "rohr-mocap"]);   // monitor, oq klaviatura (CC BY), mocap yozish (tijoriy ruxsat) qoladi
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
  assert.equal(readJSON(path.join(ROOT, "public/packs/index.json")).packs.length, 5);
  assert.ok(fs.existsSync(path.join(ROOT, "public", owFiles[0])));
  assert.equal(execFileSync("git", ["-C", ROOT, "status", "--porcelain", "--", "public/packs", "public/models"], { encoding: "utf8" }), "");
});

// Tijoriy artefaktdan olinadigan kod va matn (build.sh --commercial)
const LEGACY = "public/src/scene/legacy";
const OW_CODE = ["public/src/scene/characters/humans-ow.js", "public/src/scene/characters/ow-roles.js"];
const OW_TEXT = /Office Worker|www\.fab\.com|Tony Flanagan|Ready Player|"ow" paketi/;
// statik importlar: import ... from "./x", import "./x", export ... from "./x" (dinamik import() — ixtiyoriy modul, tekshirilmaydi)
const staticImports = (src) => [...src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s*["'](\.{1,2}\/[^"']+)["']|^\s*import\s*["'](\.{1,2}\/[^"']+)["']/gm)].map((m) => m[1] || m[2]);

test("tijoriy build: eski sahna, OW kodi va NOTICES'dagi OW bo'limi yo'q, \"ISHONCH\" hech qayerda yo'q, statik importlar butun", () => {
  const b = build("commercial-clean", ["--commercial"]);
  assert.equal(b.status, 0, b.stderr);
  assert.ok(!fs.existsSync(path.join(b.out, LEGACY)), "legacy papkasi qoldi");
  for (const f of OW_CODE) assert.ok(!fs.existsSync(path.join(b.out, f)), `qoldi: ${f}`);
  const files = walk(b.out);
  assert.deepEqual(files.filter((f) => fs.readFileSync(f).includes("ISHONCH")).map((f) => path.relative(b.out, f)), [], "\"ISHONCH\" qoldi");
  const notices = fs.readFileSync(path.join(b.out, "THIRD_PARTY_NOTICES"), "utf8");
  assert.doesNotMatch(notices, OW_TEXT);
  assert.match(notices, /1\. three\.js/);                                  // qolgan bo'limlar joyida
  assert.match(notices, /CC BY 4\.0/);                                     // desk-devices (tijoriy, qoladi)
  // olib tashlangan fayllarga statik import qolmagan: har relative import artefaktda bor
  for (const f of files.filter((f) => f.startsWith(path.join(b.out, "public/src")) && f.endsWith(".js")))
    for (const spec of staticImports(fs.readFileSync(f, "utf8")))
      assert.ok(fs.existsSync(path.resolve(path.dirname(f), spec)), `${path.relative(b.out, f)}: "${spec}" artefaktda yo'q`);
});

test("shaxsiy build (CO_CHARACTER_PACK=ow + brend): eski sahna, OW kodi va NOTICES'dagi OW bo'limi qoladi", () => {
  const b = build("personal-full", [], { CO_CHARACTER_PACK: "ow", CO_BRAND_NAME: "ISHONCH IT" });
  assert.equal(b.status, 0, b.stderr);
  for (const f of ["adapter.js", "office3d.js", "humans.js"]) assert.ok(fs.existsSync(path.join(b.out, LEGACY, f)), `yo'q: legacy/${f}`);
  for (const f of OW_CODE) assert.ok(fs.existsSync(path.join(b.out, f)), `yo'q: ${f}`);
  assert.equal(fs.readFileSync(path.join(b.out, "THIRD_PARTY_NOTICES"), "utf8"), fs.readFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES"), "utf8"));
  assert.equal(readJSON(path.join(b.out, "public/config/brand.json")).name, "ISHONCH IT");
});

test("notices-filter: notijoriy bo'lim topilmasa xato (matn jimgina tijoriy artefaktga o'tmasin)", () => {
  const f = path.join(tmp, "NOTICES-no-mark");
  fs.writeFileSync(f, "x\n=====================\n1. a\n=====================\nmatn\n");
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/notices-filter.mjs"), f], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /topilmadi/);
});
