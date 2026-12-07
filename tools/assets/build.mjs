// Asset pipeline (offline, internetsiz). Repo ildizidan:
//   (cd tools/assets && npm ci)        — bir marta: @gltf-transform, meshoptimizer, gltfpack (wasm), three@0.171
//   node tools/assets/build.mjs        — hammasi
//   node tools/assets/build.mjs humans — faqat odamlar (yoki: furniture, devices, garments, mocap)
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
// Kiyim katalogi (looks.json): slot, yashiriladigan tana zonalari (TA-1 shader nomlari), LOD1 node'i.
// Zonalar: torso | upperarm | forearm | thigh | shin | foot. Chegaralar landmarks'da (bind poza, metr, y yuqori).
// Tepa kiyimda torso faqat y < neckCullY yoki |x| > neckHalfW bo'lsa yashiriladi (old tomonda yoqa pastroq, bo'yin oldi teri qoladi).
function GARMENTS(m) {
  const it = (slot, cull, extra = {}) => ({ slot, cull, ...extra });
  return {
    top_blazer: it("top", ["torso", "upperarm", "forearm"], { hemY: m.hemY.top_blazer, keepFrontV: true, with: ["collar_shirt"] }),
    top_hoodie: it("top", ["torso", "upperarm", "forearm"], { hemY: m.hemY.top_hoodie, with: ["hood_hoodie"] }),
    top_long: it("top", ["torso", "upperarm", "forearm"], { hemY: m.hemY.top_long }),
    top_tee: it("top", ["torso", "upperarm"], { hemY: m.hemY.top_tee, sleeveEndX: m.teeSleeveX }),
    hood_hoodie: it("top_extra", []),
    collar_shirt: it("top_extra", []),
    pants: it("bottom", ["thigh", "shin"], { topY: m.beltY, bottomY: m.ankleY, with: ["belt"] }),
    belt: it("bottom_extra", [], { hideUnder: ["top_hoodie", "top_long", "top_tee", "top_blazer"], note: "faqat ustki kiyimsiz ko'rinadi (blazer orqasidan chiqib turardi)" }),
    shoes_sneaker: it("shoes", ["foot"]),
  };
}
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

if (what === "all" || what === "garments") {
  // Kiyimlar: src/garments (garments.mjs — Blender bilan yasalgan, repoda) → gltfpack → public/models/humans/garments/
  const src = join(HERE, "src/garments"), dst = join(ROOT, "public/models/humans/garments");
  mkdirSync(dst, { recursive: true });
  const looks = { version: 1, colors: "COLOR_0: r asosiy mato, g aksent (lacan, rezinka, taglik, kamar), b oq detal (manjet, bog'ich, to'qa)", genders: {} };
  report.garments = { files: {} };
  for (const g of ["male", "female"]) {
    pack(join(src, `${g}.glb`), join(dst, `${g}.glb`), ["-vpf"]);
    const meta = JSON.parse(readFileSync(join(src, `${g}.json`), "utf8"));
    looks.genders[g] = { file: `garments/${g}.glb`, landmarks: meta, items: GARMENTS(meta) };
    report.garments.files[`garments/${g}.glb`] = await stats(join(dst, `${g}.glb`));
  }
  // sochlar: src/hair → public/models/humans/hair/{male,female}.glb; tint runtime'da (COLOR_0.g tola izi, b rezinka)
  const hdst = join(ROOT, "public/models/humans/hair"); mkdirSync(hdst, { recursive: true });
  for (const g of ["male", "female"]) {
    pack(join(HERE, "src/hair", `${g}.glb`), join(hdst, `${g}.glb`), ["-vpf"]);
    const meta = JSON.parse(readFileSync(join(HERE, "src/hair", `${g}.json`), "utf8"));
    looks.genders[g].hair = { file: `hair/${g}.glb`, bone: "Head", styles: meta.styles, tris: meta.tris };
    report.garments.files[`hair/${g}.glb`] = await stats(join(hdst, `${g}.glb`));
  }
  looks.hairColors = { black: "#1c1714", darkBrown: "#3b2417", brown: "#5a3a22", blond: "#c9a55a", auburn: "#8a3a22", grey: "#9a9690" };
  looks.hairShading = "rang = tint × (0.62 + 0.38 × COLOR_0.g); COLOR_0.b > 0.5 — rezinka (to'q)";
  writeFileSync(join(hdst, "LICENSE.txt"), "Sochlar: claude-office loyihasida protsedurali yasalgan (tools/assets/blender/hair.py), " +
    "Quaternius Universal Base Characters (CC0 1.0) boshiga moslangan. Litsenziya: CC0 1.0.\n");
  writeFileSync(join(ROOT, "public/models/humans/looks.json"), JSON.stringify(looks, null, 1) + "\n");
  writeFileSync(join(dst, "LICENSE.txt"), "Kiyimlar: claude-office loyihasida protsedurali yasalgan (tools/assets/blender/garments.py), " +
    "Quaternius Universal Base Characters (CC0 1.0) tanasi va skeletiga moslangan. Litsenziya: CC0 1.0.\n");
}

if (what === "all" || what === "furniture") {
  const { buildFurniture } = await import("./furniture.mjs");
  report.furniture = await buildFurniture({ root: ROOT, here: HERE, out: OUT, pack, stats });
}

if (what === "all" || what === "devices") {
  const { buildDevices } = await import("./devices.mjs");
  report.devices = await buildDevices({ root: ROOT, here: HERE, out: OUT, pack, stats });
}

// Real mocap kliplari (UBC skeletida, tools/assets/blender/mocap_retarget.py natijasi) — alohida paket (rohr-mocap):
// litsenziyasi CC0 emas, shuning uchun anims.glb'ga qo'shilmaydi. Xom src/mocap/ repoda yo'q (.gitignore) —
// ~/Desktop/claude-office-assets/mocap/typing.glb dan nusxa oling yoki mocap_retarget.py bilan qayta yarating.
// -ac: o'zgarmas treklar (chanoq/oyoq, translation) saqlanadi.
if (what === "all" || what === "mocap") {
  const dst = join(ROOT, "public/models/mocap");
  mkdirSync(dst, { recursive: true });
  pack(join(HERE, "src/mocap/typing.glb"), join(dst, "typing.glb"), ["-ac"]);
  report.mocap = { files: { "typing.glb": await stats(join(dst, "typing.glb")) } };
}

writeFileSync(join(HERE, "report.json"), JSON.stringify(report, null, 1) + "\n");
const kb = (b) => (b / 1024).toFixed(0).padStart(6) + " KB";
for (const [grp, r] of Object.entries(report)) {
  if (!r.files) continue;
  console.log(`\n${grp}:`);
  for (const [f, s] of Object.entries(r.files)) console.log(`  ${f.padEnd(28)} ${kb(s.bytes)}  ${Object.values(s.tris).reduce((a, b) => a + b, 0)} tri`);
}
