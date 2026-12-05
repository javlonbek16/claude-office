// Mebel batch: Kenney OBJ/MTL → normallashtirilgan GLB → gltfpack (meshopt). build.mjs chaqiradi.
// Qoidalar (docs/scene-plan.md §9): 1 birlik = 1 m (furniture.json scale), pivot pastki markazda (x/z markaz, y = 0),
// old tomon −Z (Kenney asl orientatsiyasi), material nomi = palitra sloti (furniture.json palette).
// Bir modelda bir xil slotga tushgan qismlar bitta mesh'ga birlashadi → model × slot boshiga 1 draw call (instancing bilan).
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// GLTFExporter (binary) Node'da FileReader talab qiladi
globalThis.FileReader ??= class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = "data:application/octet-stream;base64," + Buffer.from(r).toString("base64"); this.onloadend?.(); }); }
};

function material(slot, p) {
  const m = new THREE.MeshStandardMaterial({ name: slot, color: p.color, roughness: p.roughness ?? 0.7, metalness: p.metalness ?? 0 });
  if (p.opacity != null) { m.transparent = true; m.opacity = p.opacity; }
  if (p.emissive) m.emissive.set(p.emissive);   // intensivlikni sahna boshqaradi (kunduz 0, kech 2.4)
  return m;
}

/** Bitta model: OBJ/MTL → slot bo'yicha birlashtirilgan, metrdagi, pivoti pastki markazdagi THREE.Group */
export function convert(srcDir, name, manifest) {
  const mtl = new MTLLoader().parse(fs.readFileSync(path.join(srcDir, name + ".mtl"), "utf8"), "");
  mtl.preload();
  const obj = new OBJLoader().setMaterials(mtl).parse(fs.readFileSync(path.join(srcDir, name + ".obj"), "utf8"));
  obj.updateMatrixWorld(true);
  const over = manifest.models[name] || {};
  const bySlot = new Map();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const g0 = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const groups = g0.groups.length ? g0.groups : [{ start: 0, count: g0.attributes.position.count, materialIndex: 0 }];
    for (const gr of groups) {
      const src = (mats[gr.materialIndex] || mats[0]).name;
      const slot = (src.startsWith("_") ? null : over[src]) || manifest.defaults[src] || (manifest.palette[src] ? src : null);
      if (!slot || !manifest.palette[slot]) throw new Error(`${name}: '${src}' materiali uchun palitra sloti yo'q`);
      const g = new THREE.BufferGeometry();
      for (const k of ["position", "normal"]) {
        const a = g0.attributes[k];
        if (a) g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * 3, (gr.start + gr.count) * 3), 3));
      }
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot).push(g);
    }
  });
  const box = new THREE.Box3(), parts = [];
  for (const [slot, geos] of [...bySlot].sort(([a], [b]) => a.localeCompare(b))) {
    const g = mergeGeometries(geos, false).toNonIndexed();
    g.computeBoundingBox();
    box.union(g.boundingBox);
    parts.push([slot, g]);
  }
  // _scale: modelga xos real o'lcham tuzatishi (son yoki [x, y, z]) umumiy Kenney → metr scale ustidan
  const k = over._scale ?? 1, [kx, ky, kz] = Array.isArray(k) ? k : [k, k, k];
  // _unit: manba birligi → metr (sukut — Kenney scale); _pivot "origin": x/z markazlashtirilmaydi (o'z modellarimizda pivot
  // ataylab qo'yilgan — ofis stulida Kenney chairDesk pivotiga mos, o'tirish kalibrlashi o'zgarmaydi), y baribir pol (min y = 0)
  const S = new THREE.Vector3(kx, ky, kz).multiplyScalar(over._unit ?? manifest.scale), c = box.getCenter(new THREE.Vector3());
  if (over._pivot === "origin") c.x = c.z = 0;
  const root = new THREE.Group();
  root.name = name;
  for (const [slot, g] of parts) {
    g.translate(-c.x, -box.min.y, -c.z).scale(S.x, S.y, S.z);
    const mesh = new THREE.Mesh(g, material(slot, manifest.palette[slot]));
    mesh.name = `${name}_${slot}`;
    root.add(mesh);
  }
  const size = box.getSize(new THREE.Vector3()).multiply(S);
  const out = { root, size: size.toArray().map((v) => +v.toFixed(3)), slots: parts.map(([slot]) => slot), tris: parts.reduce((t, [, g]) => t + g.attributes.position.count / 3, 0) };
  const scr = parts.find(([slot]) => slot === "screen");
  if (scr) out.display = displayOf(scr[1]);
  return out;
}

/** "screen" slotli yuzaning old (−Z ga qaragan) tekis to'rtburchagi — displey: markaz [x, y, z] (model lokal, metr), eni,
 *  qiya balandligi, qiyaligi (rad, + — tepa chekka orqaga, +Z). Faqat old tomonga qaragan uchburchaklar olinadi (slot quti
 *  bo'lsa ham — Kenney monitorida displey paneli butun quti). Sahna kod ekranini shu tekislikka qo'yadi (layout.js SCREEN_PANEL,
 *  test tenglikni tekshiradi). */
function displayOf(g) {
  const p = g.attributes.position, pts = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i + 2 < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
    n.subVectors(C, B).cross(new THREE.Vector3().subVectors(A, B)).normalize();
    if (n.z < -0.5) pts.push(A.clone(), B.clone(), C.clone());
  }
  if (!pts.length) throw new Error("screen: old tomonga qaragan yuza topilmadi");
  const ys = pts.map((v) => v.y), y0 = Math.min(...ys), y1 = Math.max(...ys), xs = pts.map((v) => v.x);
  const avg = (a) => a.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / a.length);
  const top = avg(pts.filter((v) => v.y > y1 - 1e-4)), bot = avg(pts.filter((v) => v.y < y0 + 1e-4)), c = top.clone().add(bot).multiplyScalar(0.5);
  const r = (v) => +v.toFixed(4);
  return { center: [r(c.x), r(c.y), r(c.z)], w: r(Math.max(...xs) - Math.min(...xs)), h: r(Math.hypot(top.y - bot.y, top.z - bot.z)), tilt: r(Math.atan2(top.z - bot.z, top.y - bot.y)) };
}

export async function buildFurniture({ root, here, out, pack, stats }) {
  const manifest = JSON.parse(fs.readFileSync(path.join(here, "furniture.json"), "utf8"));
  const src = path.join(here, "src/kenney-furniture"), tmp = path.join(out, "furniture"), dst = path.join(root, "public/models/furniture");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.mkdirSync(dst, { recursive: true });
  const names = Object.keys(manifest.models).filter((n) => !n.startsWith("_"));
  const index = { _doc: "Mebel katalogi (tools/assets/build.mjs furniture). size — [x, y, z] metr, pivot pastki markazda, old tomon −Z. slots — material nomlari (palette kalitlari).", palette: manifest.palette, models: {} };
  const files = {};
  const warn = console.warn;
  console.warn = (m, ...a) => { if (!/usemap|already non-indexed/.test(String(m))) warn(m, ...a); };
  for (const name of names) {
    const own = manifest.models[name]._src;          // boshqa manba papkasi (src/<_src>), sukut — Kenney
    const r = convert(own ? path.join(here, "src", own) : src, name, manifest);
    const glb = await new GLTFExporter().parseAsync(r.root, { binary: true });
    fs.writeFileSync(path.join(tmp, name + ".glb"), Buffer.from(glb));
    // -cc: meshopt + kvantlash (statik model; sahna instance matritsasiga mesh.matrixWorld'ni ko'paytiradi)
    pack(path.join(tmp, name + ".glb"), path.join(dst, name + ".glb"));
    index.models[name] = { size: r.size, slots: r.slots, tris: r.tris, ...(r.display ? { display: r.display } : {}) };
    files[name + ".glb"] = await stats(path.join(dst, name + ".glb"));
  }
  console.warn = warn;
  fs.writeFileSync(path.join(dst, "catalog.json"), JSON.stringify(index, null, 1) + "\n");
  fs.writeFileSync(path.join(dst, "LICENSE.txt"), `Mebel va dekor: Kenney — Furniture Pack 1.0 (www.kenney.nl)
Manba: https://opengameart.org/content/furniture-kit (Kenney tomonidan yuklangan), kenney_furniturePack.zip (5.6 MB,
sha256 68afa4e6dc8a53942379fb47f1e84ec735d46b77bb1c1ceb968e245693dde067). Asl License.txt: tools/assets/src/kenney-furniture/License.txt
Litsenziya: CC0 1.0 Universal (public domain) — http://creativecommons.org/publicdomain/zero/1.0/ (atributsiya majburiy emas).
Qayta ishlash: tools/assets/furniture.mjs — OBJ/MTL → GLB, metrga (×${manifest.scale}), pivot pastki markazda, material = palitra sloti,
gltfpack -cc (EXT_meshopt_compression). Modellar (${names.length}): ${names.join(", ")}.

Ofis stuli (chairOffice): Kenney emas — claude-office loyihasining o'zi yasagan (tools/assets/blender/office_chair.py, Blender
protsedural geometriya, uchinchi tomon asseti yo'q). Litsenziya: CC0 1.0 (tools/assets/src/claude-chairs/LICENSE.txt).

`);
  const total = Object.values(files).reduce((s, f) => s + f.bytes, 0);
  return { count: names.length, bytes: total, files };
}
