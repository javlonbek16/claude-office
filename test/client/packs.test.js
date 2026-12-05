// Paket manifestlari (ADR-0029): sxema, fayllar mavjud, har model fayli biror paketda (litsenziyasiz asset yo'q),
// sukut personaj paketi tijoriy (CC0), OW — faqat ixtiyoriy (commercial=false).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validatePack, validateIndex } from "../../domain/pack.js";

const PUB = new URL("../../public/", import.meta.url).pathname;
const read = (rel) => JSON.parse(fs.readFileSync(path.join(PUB, rel), "utf8"));
const index = read("packs/index.json");
const packs = Object.fromEntries(index.packs.map((id) => [id, read(`packs/${id}/pack.json`)]));

test("index.json to'g'ri, sukut va faol paket — quaternius-ubc", () => {
  assert.deepEqual(validateIndex(index), []);
  assert.equal(index.default, "quaternius-ubc");
  assert.equal(index.active, "quaternius-ubc");
  const dirs = fs.readdirSync(path.join(PUB, "packs"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  assert.deepEqual(dirs, [...index.packs].sort(), "public/packs/ papkalari index.packs bilan bir xil");
});

for (const [id, p] of Object.entries(packs)) {
  test(`${id}: sxema, id papka nomi bilan bir xil, fayllar va litsenziya matni mavjud`, () => {
    assert.deepEqual(validatePack(p), []);
    assert.equal(p.id, id);
    for (const f of [...p.files, p.license.file]) assert.ok(fs.statSync(path.join(PUB, f)).isFile(), `yo'q: ${f}`);
    assert.ok(p.files.includes(p.license.file), "litsenziya fayli paket fayllarida bo'lsin");
    if (p.looks && !p.looks.startsWith("builtin:")) assert.ok(p.files.includes(p.looks), "looks fayli paketda");
  });
}

test("sukut personaj paketi tijoriy (CC0), OW faqat ixtiyoriy shaxsiy (commercial=false)", () => {
  const def = packs[index.default];
  assert.equal(def.kind, "character"); assert.equal(def.license.commercial, true); assert.equal(def.license.spdx, "CC0-1.0");
  assert.equal(packs.ow.license.commercial, false);
  assert.notEqual(index.active, "ow");
});

test("public/models dagi har fayl aynan bitta paketda (litsenziyasiz asset yo'q)", () => {
  const owner = new Map();
  for (const p of Object.values(packs)) for (const f of p.files) {
    assert.ok(!owner.has(f), `${f}: ${owner.get(f)} va ${p.id} — ikki paketda`);
    owner.set(f, p.id);
  }
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const missing = walk(path.join(PUB, "models")).map((f) => path.relative(PUB, f)).filter((f) => !owner.has(f));
  assert.deepEqual(missing, [], "paketga kirmagan model fayllari");
});

test("ish joyi qurilmalari tijoriy paketda va Fab/CC BY eslatmasi yo'q", () => {
  const k = packs["kenney-furniture"];
  for (const n of ["computerKeyboard", "computerMouse"]) assert.ok(k.files.includes(`models/furniture/${n}.glb`));
  assert.ok(!k.files.includes("models/furniture/computerScreen.glb"), "Kenney monitori olib tashlangan (monitor — desk-devices, layout.js MONITOR)");
  assert.ok(packs["desk-devices"].files.includes("models/devices/computerScreen.glb"));
  assert.equal(k.license.commercial, true);
  const lic = fs.readFileSync(path.join(PUB, k.license.file), "utf8");
  assert.ok(!/Flanagan|Fab|CC BY/i.test(lic), "furniture/LICENSE.txt da Fab (CC BY) qurilmalari qolmasin");
});

test("validator xatolarni topadi: litsenziya yo'q, attribution massiv emas, '..' yo'l", () => {
  const ok = packs["quaternius-ubc"];
  assert.ok(validatePack({ ...ok, license: undefined }).some((m) => m.startsWith("license")));
  assert.ok(validatePack({ ...ok, license: { ...ok.license, attribution: { title: "x" } } }).some((m) => m.startsWith("license.attribution")));
  assert.ok(validatePack({ ...ok, license: { ...ok.license, commercial: "yes" } }).some((m) => m.startsWith("license.commercial")));
  assert.ok(validatePack({ ...ok, files: ["../server.js"] }).some((m) => m.startsWith("files[0]")));
  assert.ok(validatePack({ ...ok, loader: "rpm" }).some((m) => m.startsWith("loader")));
});
