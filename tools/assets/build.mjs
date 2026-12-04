// Asset pipeline (offline, internetsiz). Repo ildizidan:
//   (cd tools/assets && npm ci)        — bir marta: @gltf-transform, meshoptimizer, gltfpack (wasm), three@0.171
//   node tools/assets/build.mjs        — hammasi
//   node tools/assets/build.mjs humans — faqat odamlar (yoki: furniture)
// Natija: public/models/humans/*.glb, public/models/furniture/*.glb, hisobot: tools/assets/report.json
// Deterministik: bir xil manba → bayt-bayt bir xil natija.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, readdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { bakeHumans, trimAnims, LOD0P } from "./bake-humans.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const OUT = join(HERE, ".out");
const GLTFPACK = join(HERE, "node_modules/.bin/gltfpack");
const what = process.argv[2] || "all";

// Odam LOD0: bake'da meshopt dekimatsiya (LOD0P, jami 3–6k/odam). LOD1: umumiy kadr, ~2–2.5k tana+kiyim.
// -se: ruxsat etilgan xato (model o'lchamiga nisbatan).
const LOD1 = { body: 0.17, hair: 0.4, error: 0.03 };

function pack(src, dst, extra = []) {
  // -vpf: pozitsiya float (kiyim shader'i object-space pozitsiyadan mato shovqinini oladi; kvantlash buzadi)
  // -kn/-km/-ke: suyak va mesh nomlari, material nomlari, extras (body: true) saqlanadi
  execFileSync(GLTFPACK, ["-i", src, "-o", dst, "-cc", "-kn", "-km", "-ke", ...extra], { stdio: ["ignore", "ignore", "inherit"] });
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
async function stats(file) {
  const doc = await io.read(file);
  const meshes = {};
  for (const n of doc.getRoot().listNodes()) {
    const m = n.getMesh();
    if (!m) continue;
    // gltfpack -kn: nomli node ichida nomsiz mesh node'i bo'lishi mumkin (kvantlash transformi bilan)
    const key = n.getName() || n.getParentNode()?.getName() || `#${Object.keys(meshes).length}`;
    meshes[key] = (meshes[key] || 0) + m.listPrimitives().reduce((t, p) => t + p.getIndices().getCount() / 3, 0);
  }
  return { bytes: statSync(file).size, tris: meshes, clips: doc.getRoot().listAnimations().map((a) => a.getName()) };
}

const report = existsJSON(join(HERE, "report.json"));
function existsJSON(f) { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } }

if (what === "all" || what === "humans") {
  const src = join(HERE, "src/humans"), dst = join(ROOT, "public/models/humans");
  rmSync(join(OUT, "humans"), { recursive: true, force: true });
  for (const d of ["lod0", "lod1"]) mkdirSync(join(OUT, "humans", d), { recursive: true });
  mkdirSync(dst, { recursive: true });
  const t0 = Date.now();
  // LOD0: kiyim osti olib tashlanadi + zonali dekimatsiya (bosh zichroq), ko'z/qosh saqlanadi.
  // LOD1: kiyim ostidagi ko'rinmas tana olib tashlanadi + gltfpack soddalashtirish, ko'z/qoshsiz.
  const bake0 = await bakeHumans(src, join(OUT, "humans/lod0"), { lod0p: LOD0P });
  const bake1 = await bakeHumans(src, join(OUT, "humans/lod1"), { lod1: true });
  for (const n of ["male", "female"]) {
    pack(join(OUT, "humans/lod0", `${n}.glb`), join(dst, `${n}.glb`), ["-vpf"]);
    pack(join(OUT, "humans/lod1", `${n}.glb`), join(dst, `${n}_lod1.glb`), ["-vpf", "-si", String(LOD1.body), "-se", String(LOD1.error)]);
  }
  pack(join(OUT, "humans/lod0/hair.glb"), join(dst, "hair.glb"), ["-vpf"]);
  pack(join(OUT, "humans/lod1/hair.glb"), join(dst, "hair_lod1.glb"), ["-vpf", "-si", String(LOD1.hair), "-se", String(LOD1.error)]);
  // -ac: o'zgarmas track'lar saqlanadi (anims skeleti dam holati modellarnikidan farq qiladi — ularsiz poza buziladi);
  // modellar dam holatiga teng bo'lganlari trimAnims'da olib tashlangan
  const animTrim = await trimAnims(src, join(OUT, "humans/anims.glb"));
  pack(join(OUT, "humans/anims.glb"), join(dst, "anims.glb"), ["-ac"]);
  writeFileSync(join(dst, "LICENSE.txt"), readFileSync(join(src, "LICENSE.txt"), "utf8") +
    "Offline bake (tools/assets/bake-humans.mjs: kiyim qobiqlari, tana shakli, uzun soch) va gltfpack -cc (meshopt) bilan siqilgan.\n");
  console.log(`humans: ${Date.now() - t0} ms`);
  report.humans = { bake: { lod0: bake0, lod1: bake1, animTracks: animTrim }, lod0: LOD0P, lod1: LOD1, files: {} };
  for (const f of readdirSync(dst).filter((f) => f.endsWith(".glb")).sort()) report.humans.files[f] = await stats(join(dst, f));
}

if (what === "all" || what === "furniture") {
  const { buildFurniture } = await import("./furniture.mjs");
  report.furniture = await buildFurniture({ root: ROOT, here: HERE, out: OUT, pack, stats });
}

writeFileSync(join(HERE, "report.json"), JSON.stringify(report, null, 1) + "\n");
const kb = (b) => (b / 1024).toFixed(0).padStart(6) + " KB";
for (const [grp, r] of Object.entries(report)) {
  if (!r.files) continue;
  console.log(`\n${grp}:`);
  for (const [f, s] of Object.entries(r.files)) console.log(`  ${f.padEnd(28)} ${kb(s.bytes)}  ${Object.values(s.tris).reduce((a, b) => a + b, 0)} tri`);
}
