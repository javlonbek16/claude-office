// Odam modellarini offline tayyorlash (bake): public/humans.js runtime'da har yuklanishda qiladigan ishni
// (prepBody: kiyim ulushlari, tana shakli, silliqlash, ko'ylak/shim qobiqlari; lengthenHair) bir marta bajarib,
// natijani GLB'ga yozadi. Texture'lar (webp) bayt-bayt o'zgarmaydi — fayl @gltf-transform bilan o'qib-yoziladi.
//
// Chiqish formati (runtime bilan kelishilgan, docs/build-additions.md §Odamlar):
//  - tana (material nomida "Superhero"): shakl/silliqlash/2 sm ichkariga surish qo'llangan, ko'ylak va shim
//    qobiqlari shu primitive'ga qo'shilgan (1 material, 1 skin → 1 draw call). Node extras: { body: true }.
//  - COLOR_0 (VEC3): x — ko'ylak, y — shim, z — tufli ulushi (humans.js'dagi aCloth). Custom `_CLOTH` atributini
//    gltfpack tashlab yuboradi, shuning uchun COLOR_0 ishlatiladi. Tananing asl COLOR_0 i hammasi oq edi (tekshiriladi),
//    ya'ni yo'qotish yo'q. Runtime: Superhero mesh'idagi `color` → aCloth, material.vertexColors = false.
//  - Hair_Long uzaytirilgan; ishlatilmaydigan Eyebrows_* (tana fayllarida bor) olib tashlanadi.
//
// Ishlatish: node bake-humans.mjs <src dir> <out dir> [--cull-hidden] [--lod1]  (odatda build.mjs chaqiradi)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";
import { prepBody, lengthenHair } from "./lib/human-prep.mjs";

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// glTF semantikasi ↔ three.js atribut nomi (GLTFLoader bilan bir xil)
const SEM = { POSITION: "position", NORMAL: "normal", TEXCOORD_0: "uv", COLOR_0: "color", JOINTS_0: "skinIndex", WEIGHTS_0: "skinWeight" };
const THREE_TO_SEM = { ...Object.fromEntries(Object.entries(SEM).map(([k, v]) => [v, k])), aCloth: "COLOR_0" };

/** glTF skinned node → three.js SkinnedMesh (faqat hisob uchun: geometriya, skelet, bind matritsa). */
function toThree(node) {
  const prim = node.getMesh().listPrimitives()[0];
  const g = new THREE.BufferGeometry();
  for (const sem of prim.listSemantics()) {
    const a = prim.getAttribute(sem);
    if (!SEM[sem]) throw new Error(`kutilmagan atribut ${sem}`);
    g.setAttribute(SEM[sem], new THREE.BufferAttribute(a.getArray().slice(), a.getElementSize(), a.getNormalized()));
  }
  g.setIndex(new THREE.BufferAttribute(prim.getIndices().getArray().slice(), 1));
  const skin = node.getSkin();
  const ibm = skin.getInverseBindMatrices().getArray();
  const bones = skin.listJoints().map((j) => Object.assign(new THREE.Bone(), { name: j.getName() }));
  const inv = bones.map((_, i) => new THREE.Matrix4().fromArray(ibm, i * 16));
  const mesh = new THREE.SkinnedMesh(g, { name: prim.getMaterial().getName() });
  mesh.name = node.getName();
  mesh.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4().fromArray(node.getWorldMatrix()));
  return { mesh, prim };
}

/** three.js atributi → glTF accessor (asl komponent turini saqlab) */
function setAttr(doc, prim, sem, array, size) {
  const old = prim.getAttribute(sem);
  const acc = doc.createAccessor(sem).setType(size === 4 ? "VEC4" : size === 3 ? "VEC3" : "VEC2").setArray(array).setBuffer(doc.getRoot().listBuffers()[0]);
  if (old && !(array instanceof Float32Array)) acc.setNormalized(old.getNormalized());
  prim.setAttribute(sem, acc);
  return acc;
}

function bakeBody(doc, node, female, cullHidden) {
  const { mesh, prim } = toThree(node);
  const parent = new THREE.Group();
  parent.add(mesh);
  // asl COLOR_0 oq bo'lishi kerak — aks holda olib tashlash rangni o'zgartiradi
  const col = mesh.geometry.attributes.color;
  if (col) { for (const v of col.array) if (v !== 255) throw new Error("tana COLOR_0 oq emas"); mesh.geometry.deleteAttribute("color"); }
  prepBody(parent, female);
  const shells = parent.children.filter((o) => o.userData.shell);
  if (shells.length !== 2) throw new Error(`2 ta qobiq kutilgan, ${shells.length} ta`);

  // tana + qobiqlar → bitta primitive (qobiqning ishlatilgan uchlari zichlanadi)
  const parts = [{ g: mesh.geometry, used: null }, ...shells.map((s) => ({ g: s.geometry, used: s.userData.keep }))];
  const names = Object.keys(mesh.geometry.attributes);
  const remaps = parts.map(({ g, used }) => {
    const n = g.attributes.position.count, map = new Int32Array(n).fill(-1);
    let k = 0;
    for (let i = 0; i < n; i++) if (!used || used[i]) map[i] = k++;
    return { map, count: k };
  });
  const total = remaps.reduce((s, r) => s + r.count, 0);
  if (total > 65535) throw new Error("uchlar soni 65535 dan oshdi");
  for (const name of names) {
    const src = mesh.geometry.attributes[name], size = src.itemSize;
    const out = new src.array.constructor(total * size);
    let off = 0;
    parts.forEach(({ g }, p) => {
      const a = g.attributes[name].array, { map } = remaps[p];
      for (let i = 0; i < map.length; i++) if (map[i] >= 0) out.set(a.subarray(i * size, i * size + size), (off + map[i]) * size);
      off += remaps[p].count;
    });
    setAttr(doc, prim, THREE_TO_SEM[name], out, size);
  }
  // indekslar: tana (ixtiyoriy: kiyim ostidagi ko'rinmas uchburchaklarsiz) + qobiqlar
  const cloth = mesh.geometry.attributes.aCloth.array;
  // ko'rinmas: uchburchakning uchala uchi bitta qobiq (ko'ylak yoki shim) ostida chuqur — ulush > CULL. Chegara yaqinida
  // (ko'ylak etagi tashqariga osiladi, belda ko'ylak-shim tutashuvi) tana qoladi, aks holda tirqish ko'rinadi.
  const CULL = 0.9;
  const under = (i, k) => cloth[i * 3 + k] > CULL;
  const hiddenTri = (a, b, c) => (under(a, 0) && under(b, 0) && under(c, 0)) || (under(a, 1) && under(b, 1) && under(c, 1));
  const idx = [];
  let off = 0, culled = 0;
  parts.forEach(({ g }, p) => {
    const ix = g.index.array, { map } = remaps[p];
    for (let f = 0; f < ix.length; f += 3) {
      if (p === 0 && cullHidden && hiddenTri(ix[f], ix[f + 1], ix[f + 2])) { culled++; continue; }
      idx.push(off + map[ix[f]], off + map[ix[f + 1]], off + map[ix[f + 2]]);
    }
    off += remaps[p].count;
  });
  prim.setIndices(doc.createAccessor("indices").setType("SCALAR").setArray(new Uint16Array(idx)).setBuffer(doc.getRoot().listBuffers()[0]));
  node.setExtras({ ...node.getExtras(), body: true });
  return { verts: total, tris: idx.length / 3, culled };
}

function bakeHair(doc, node) {
  const { mesh, prim } = toThree(node);
  lengthenHair(mesh);
  const a = mesh.geometry.attributes;
  for (const n of ["position", "normal", "skinIndex", "skinWeight"]) setAttr(doc, prim, THREE_TO_SEM[n], a[n].array, a[n].itemSize);
}

const tris = (doc) => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + p.getIndices().getCount() / 3, 0), 0);

// ---------- dekimatsiya (meshopt, bind pozada) ----------
// Uchburchaklar zonalarga bo'linadi (masalan bosh / qolgan tana), har zona o'z byudjetiga alohida soddalashtiriladi.
// LockBorder: zonalar tutashgan chegara (bo'yin) qulflanadi — tirqish chiqmaydi. Atributlar (kiyim ulushi, UV) og'irlik
// bilan hisobga olinadi: yeng uchi, kamar, yuz teksturasi chegaralari saqlanadi.
function attrStream(prim, sems) {
  const n = prim.getAttribute("POSITION").getCount(), parts = sems.map(([s, w]) => [prim.getAttribute(s), w]).filter(([a]) => a);
  const stride = parts.reduce((k, [a]) => k + a.getElementSize(), 0), out = new Float32Array(n * stride), weights = [];
  let off = 0;
  for (const [a, w] of parts) {
    const size = a.getElementSize(), el = [];
    for (let i = 0; i < n; i++) { a.getElement(i, el); for (let k = 0; k < size; k++) out[i * stride + off + k] = el[k] / (a.getNormalized() || !(a.getArray() instanceof Float32Array) ? 255 : 1); }
    for (let k = 0; k < size; k++) weights.push(w);
    off += size;
  }
  return { data: out, stride, weights };
}

/** @param zones [{ test(triCentroidY) → bool, ratio, error }] — birinchi mos zona olinadi */
export function decimatePrim(doc, prim, zones, attrs = [["COLOR_0", 2], ["TEXCOORD_0", 0.5]]) {
  const pos = prim.getAttribute("POSITION").getArray(), src = prim.getIndices().getArray();
  const { data, stride, weights } = attrStream(prim, attrs);
  const buckets = zones.map(() => []);
  for (let f = 0; f < src.length; f += 3) {
    const cy = (pos[src[f] * 3 + 1] + pos[src[f + 1] * 3 + 1] + pos[src[f + 2] * 3 + 1]) / 3;
    const z = zones.findIndex((zn) => zn.test(cy));
    buckets[z < 0 ? zones.length - 1 : z].push(src[f], src[f + 1], src[f + 2]);
  }
  const out = [];
  zones.forEach((zn, i) => {
    const ix = new Uint32Array(buckets[i]);
    if (!ix.length) return;
    const target = Math.max(3, Math.floor((ix.length / 3) * zn.ratio) * 3);
    const flags = zones.length > 1 ? ["LockBorder"] : [];
    const [res] = stride
      ? MeshoptSimplifier.simplifyWithAttributes(ix, pos, 3, data, stride, weights, null, target, zn.error ?? 0.02, flags)
      : MeshoptSimplifier.simplify(ix, pos, 3, target, zn.error ?? 0.02, flags);
    out.push(...res);
  });
  const Ctor = prim.getAttribute("POSITION").getCount() > 65535 ? Uint32Array : Uint16Array;
  prim.setIndices(doc.createAccessor("indices").setType("SCALAR").setArray(new Ctor(out)).setBuffer(doc.getRoot().listBuffers()[0]));
  return out.length / 3;
}

// Yangi LOD0 (prototip, reliz D): jami 3–6k uchburchak/odam. Bosh yuqoriroq zichlikda (yaqin kadrda yuz o'qilsin).
// Qiymatlar o'lchab tanlangan — report.json'da natija.
export const LOD0P = {
  headY: 1.53,                                    // bind pozada bo'yin (shundan yuqorisi — bosh zonasi)
  body: { head: 0.42, rest: 0.26, error: 0.03 },
  eyes: 0.5, brows: 0.3, hair: 0.5,
};

// lod1: kiyim ostidagi ko'rinmas tana uchburchaklari olib tashlanadi, ko'z va qoshlar ham (umumiy kadrda ko'rinmaydi)
// lod0p: kiyim osti olib tashlanadi + meshopt dekimatsiya (LOD0P), ko'z va qosh saqlanadi (soddalashtirilgan)
export async function bakeHumans(srcDir, outDir, { cullHidden = false, lod1 = false, lod0p = null } = {}) {
  if (lod1 || lod0p) cullHidden = true;
  if (lod0p) await MeshoptSimplifier.ready;
  const report = {};
  for (const [name, female] of [["male", false], ["female", true]]) {
    const doc = await io.read(`${srcDir}/${name}.glb`);
    const bodies = doc.getRoot().listNodes().filter((n) => n.getMesh() && n.getSkin() && /Superhero/i.test(n.getMesh().listPrimitives()[0].getMaterial().getName()));
    if (bodies.length !== 1) throw new Error(`${name}: tana topilmadi`);
    const r = bakeBody(doc, bodies[0], female, cullHidden);
    if (lod1) for (const n of doc.getRoot().listNodes()) if (n.getMesh() && /^(Eyes|Eyebrows)$/.test(n.getName())) n.dispose();
    if (lod0p) {
      const P = lod0p;
      const bodyPrim = bodies[0].getMesh().listPrimitives()[0];
      r.tris = decimatePrim(doc, bodyPrim, [
        { test: (y) => y > P.headY, ratio: P.body.head, error: P.body.error },
        { test: () => true, ratio: P.body.rest, error: P.body.error },
      ]);
      for (const n of doc.getRoot().listNodes()) {
        if (!n.getMesh() || !/^(Eyes|Eyebrows)$/.test(n.getName())) continue;
        const ratio = n.getName() === "Eyes" ? P.eyes : P.brows;
        r[n.getName()] = decimatePrim(doc, n.getMesh().listPrimitives()[0], [{ test: () => true, ratio, error: 0.01 }], [["TEXCOORD_0", 1]]);
      }
    }
    await doc.transform(prune());
    await io.write(`${outDir}/${name}.glb`, doc);
    report[name] = { ...r, totalTris: tris(doc) };
  }
  {
    const doc = await io.read(`${srcDir}/hair.glb`);
    const nodes = Object.fromEntries(doc.getRoot().listNodes().filter((n) => n.getMesh()).map((n) => [n.getName(), n]));
    if (!nodes.Hair_Long) throw new Error("Hair_Long topilmadi");
    bakeHair(doc, nodes.Hair_Long);
    if (lod0p) for (const [name, n] of Object.entries(nodes)) {
      if (/^Hair_/.test(name)) decimatePrim(doc, n.getMesh().listPrimitives()[0], [{ test: () => true, ratio: lod0p.hair, error: 0.02 }], [["TEXCOORD_0", 0.5]]);
    }
    // qoshlar tana fayllarida bor; bu yerdagilari ishlatilmaydi. Armature'si bilan birga olib tashlanadi.
    for (const n of ["Eyebrows_Regular", "Eyebrows_Female"]) if (nodes[n]) {
      const root = doc.getRoot().listScenes()[0].listChildren().find((c) => { let hit = false; c.traverse((x) => { if (x === nodes[n]) hit = true; }); return hit; });
      const all = [];
      root.traverse((x) => all.push(x));
      if (all.filter((x) => x.getMesh()).length !== 1) throw new Error(`${n}: armature boshqa mesh bilan umumiy`);
      for (const x of all.reverse()) x.dispose();
    }
    await doc.transform(prune());
    await io.write(`${outDir}/hair.glb`, doc);
    report.hair = { totalTris: tris(doc) };
  }
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [src, out] = process.argv.slice(2);
  console.log(await bakeHumans(src, out, { cullHidden: process.argv.includes("--cull-hidden"), lod1: process.argv.includes("--lod1") }));
}

// Animatsiya: klipda o'zgarmas (constant) va qiymati ikkala modelning (male, female) dam holatiga teng bo'lgan
// track'lar olib tashlanadi — natija bir xil (mixer bu suyakka tegmaydi, u o'z holatida qoladi). Qolgan o'zgarmas
// track'lar SAQLANADI (gltfpack -ac): ular modelning bind pozasini anims skeletiga moslaydi; ularsiz poza buziladi.
export async function trimAnims(srcDir, outFile, eps = 1e-4) {
  const doc = await io.read(`${srcDir}/anims.glb`);
  const rest = [];
  for (const n of ["male", "female"]) {
    const m = await io.read(`${srcDir}/${n}.glb`), map = new Map();
    for (const node of m.getRoot().listNodes()) map.set(node.getName(), { translation: node.getTranslation(), rotation: node.getRotation(), scale: node.getScale() });
    rest.push(map);
  }
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= eps);
  let removed = 0, kept = 0;
  for (const anim of doc.getRoot().listAnimations()) {
    for (const ch of anim.listChannels()) {
      const s = ch.getSampler(), out = s.getOutput(), n = out.getElementSize(), arr = out.getArray();
      const first = Array.from(arr.slice(0, n));
      let constant = true;
      for (let i = n; i < arr.length && constant; i += n) constant = same(Array.from(arr.slice(i, i + n)), first);
      const path = ch.getTargetPath(), name = ch.getTargetNode()?.getName();
      const atRest = constant && rest.every((map) => {
        const r = map.get(name)?.[path];
        if (!r) return false;
        // kvaternion q va -q bir xil aylanish
        return same(first, r) || (path === "rotation" && same(first.map((v) => -v), r));
      });
      if (atRest) { ch.dispose(); s.dispose(); removed++; } else kept++;
    }
  }
  await doc.transform(prune());
  await io.write(outFile, doc);
  return { removed, kept };
}
