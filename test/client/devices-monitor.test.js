// Monitor — barcha build va paketlarda bitta (decisions.md 2026-12-05, feat-monitor-dell): Dell P2314H (dub12, CC BY 4.0,
// o'zgartirilgan) → public/models/devices/, paket desk-devices (tijoriy — commercial build'da qoladi). layout.js MONITOR
// o'lchami va displeyi katalog bilan teng; GLB'da tekstura yo'q (logotip teksturada edi), materiallar — palitra slotlari, ≤ 1.5k tri.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MONITOR, DEVICE_SETS } from "../../public/src/scene/world/layout.js";

const PUB = new URL("../../public/", import.meta.url).pathname;
const readJSON = (f) => JSON.parse(fs.readFileSync(PUB + f, "utf8"));
const pack = readJSON("packs/desk-devices/pack.json");
const cat = readJSON("models/devices/catalog.json").models.computerScreen;
const palette = readJSON("models/furniture/catalog.json").palette;
const EPS = 1e-3;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < EPS, `${m}: ${a} ≠ ${b}`);

/** GLB JSON chunk'i (12 bayt sarlavha + 8 bayt chunk sarlavhasi). */
function glbJSON(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.readUInt32LE(0), 0x46546c67, "glTF magic");
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
}

test("desk-devices paketi (monitor): index'da, tijoriy, CC BY 4.0 atributsiyasi (muallif, havola, o'zgartirilgan), fayllar mavjud", () => {
  assert.ok(readJSON("packs/index.json").packs.includes("desk-devices"));
  assert.equal(pack.kind, "props");
  assert.equal(pack.license.commercial, true);
  assert.equal(pack.license.spdx, "CC-BY-4.0");
  const [a] = pack.license.attribution;
  assert.match(a.author, /dub12/);
  assert.match(a.url, /^https:\/\/sketchfab\.com\/3d-models\/dell-p2314h-23-led-monitor-/);
  assert.match(a.changes, /o'zgartirilgan/);
  for (const f of pack.files) assert.ok(fs.statSync(PUB + f).size > 0, `yo'q: ${f}`);
  assert.ok(pack.files.includes(pack.license.file));
  const lic = fs.readFileSync(PUB + pack.license.file, "utf8");
  for (const s of ["dub12", "CC BY 4.0", "O'ZGARTIRILGAN"]) assert.ok(lic.includes(s), `LICENSE.txt: ${s}`);
});

test("MONITOR o'lchami va displeyi devices/catalog.json bilan teng, hamma to'plamda bitta", () => {
  assert.deepEqual(MONITOR.computerScreen.size, cat.size);
  const d = cat.display, P = MONITOR.panel;
  near(P.y, d.center[1], "panel y"); near(P.z, d.center[2], "panel z"); near(P.w, d.w, "panel w"); near(P.h, d.h, "panel h"); near(P.tilt, d.tilt, "panel tilt");
  for (const set of Object.values(DEVICE_SETS)) assert.equal(set.computerScreen, MONITOR.computerScreen);
  // displey 23" (16:9): eni 0.50–0.53 m, orqaga qiya 0–10°
  assert.ok(d.w > 0.5 && d.w < 0.53 && d.tilt > 0 && d.tilt < 0.18, `displey ${d.w} m, ${d.tilt} rad`);
});

test("computerScreen.glb: ≤ 1.5k tri, teksturasiz (logotip yo'q), materiallar — palitra slotlari, meshopt", () => {
  const g = glbJSON(PUB + "models/devices/computerScreen.glb");
  assert.ok(cat.tris <= 1500, `${cat.tris} tri`);
  assert.ok(!g.images?.length && !g.textures?.length, "GLB'da tekstura bo'lmasligi kerak");
  for (const m of g.materials) assert.ok(palette[m.name], `palitrada yo'q slot: ${m.name}`);
  assert.deepEqual(g.materials.map((m) => m.name).sort(), [...cat.slots].sort());
  assert.ok(g.extensionsUsed.includes("EXT_meshopt_compression"));
});
