// Mebel: Kenney Furniture Pack (CC0) GLB (tools/assets furniture batch) → slot bo'yicha birlashtirilgan statik mesh'lar
// (palitra sloti boshiga 1 draw call; nechta stol/model bo'lishidan qat'i nazar). GLB'dagi material nomi — palitra sloti.
// Pol uchun kontakt-AO shu yerda bake qilinadi (mebel izlari + devor tutashgan joylar, GTAO o'rniga).
import * as THREE from "three";
import { C } from "../world/palette.js";
import { canvasTex } from "../world/textures.js";
import { mat } from "../world/room.js";
import { loadGLB } from "../assets.js";
import { DEVICE_MODELS, DEVICE_SETS, PACK_DEVICE_MODELS } from "../world/layout.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const MODELS = ["desk", "chairOffice", "computerScreen", "computerKeyboard", "computerMouse", "keyboardWhite", "laptop", "pottedPlant", "plantSmall1", "plantSmall2", "plantSmall3",
  "bookcaseOpen", "bookcaseClosedWide", "loungeSofa", "loungeChair", "tableCoffee", "kitchenCoffeeMachine", "kitchenFridge", "lampRoundFloor", "trashcan",
  "cardboardBoxClosed", "coatRackStanding", "books", "stoolBar", "tableRound", "kitchenCabinet", "kitchenBar", "lampRoundTable",
  // props/decor.js (zonalarni bezash, stol bezaklari)
  "bookcaseOpenLow", "loungeChairRelax", "lampSquareFloor", "pillow", "lampSquareTable", "speakerSmall", "cabinetTelevision", "televisionModern",
  "loungeSofaOttoman", "table", "chairCushion"];

// Material nomi = palitra sloti (tools/assets/furniture.json → catalog.json "palette"). Slot boshiga bitta material —
// butun mebel ~23 ta material bilan chiziladi. catalog.json yuklanmasa shu standart qiymatlar ishlatiladi.
const DEFAULT_PALETTE = {
  deskTop: { color: C.deskTop, roughness: 0.55 }, woodDark: { color: "#8A6A4F", roughness: 0.6 }, walnut: { color: "#A07E5E", roughness: 0.6 },
  aluminium: { color: "#B9BEC6", roughness: 0.35, metalness: 0.6 }, graphite: { color: C.graphite, roughness: 0.5, metalness: 0.2 },
  metalDark: { color: "#1A1D23", roughness: 0.45, metalness: 0.2 }, metalLight: { color: "#E4E2DE", roughness: 0.4, metalness: 0.1 },
  macbookSilver: { color: "#A9ADB3", roughness: 0.62, metalness: 0.25 },
  screen: { color: "#0E1116", roughness: 0.2, metalness: 0.1 }, fabric: { color: C.fabric, roughness: 0.95 }, fabricDark: { color: "#3B3F48", roughness: 0.9 },
  sofa: { color: "#56706C", roughness: 0.95 }, white: { color: C.wall, roughness: 0.75 }, accent: { color: C.accent, roughness: 0.85 },
  plant: { color: C.plant, roughness: 0.8 }, plantDark: { color: C.plantDark, roughness: 0.8 }, pot: { color: C.pot, roughness: 0.8 }, soil: { color: "#3C2F26", roughness: 0.95 },
  bookTeal: { color: "#4E7F78", roughness: 0.8 }, bookLav: { color: "#6D5BA8", roughness: 0.8 },
  cardboard: { color: "#C8A27A", roughness: 0.9 }, cardboardDark: { color: "#A8865F", roughness: 0.9 },
  lamp: { color: "#FFF3E0", roughness: 0.6, emissive: C.lamp },
};

export function createFurnitureMaterials(glassMat) {
  const mats = new Map();
  let palette = DEFAULT_PALETTE;
  const fallback = mat(C.graphite, 0.6);
  const make = (slot) => {
    const p = palette[slot];
    if (!p) return fallback;
    const m = mat(p.color, p.roughness ?? 0.7, p.metalness ?? 0, p.emissive ? { emissive: p.emissive, emissiveIntensity: 0 } : {});
    m.name = slot;
    return m;
  };
  const get = (model, slot) => {
    if (slot === "glass") return glassMat;
    if (!mats.has(slot)) mats.set(slot, make(slot));
    return mats.get(slot);
  };
  get.setPalette = (p) => { if (p) palette = { ...DEFAULT_PALETTE, ...p }; for (const [slot, m] of mats) { const q = palette[slot]; if (q) { m.color.set(q.color); m.roughness = q.roughness ?? m.roughness; m.metalness = q.metalness ?? m.metalness; } } };
  get.lamp = get(null, "lamp");
  get.all = () => [...mats.values(), fallback];
  return get;
}

/** GLB → mesh bo'laklari [{geo, mat (palitra sloti), local}] (bitta model). */
async function loadParts(url) {
  const g = await loadGLB(url);
  g.scene.updateMatrixWorld(true);
  const parts = [];
  // quantization dekvantlash matritsasi node transformida — instance matritsasiga ko'paytiriladi
  g.scene.traverse((o) => { if (o.isMesh) parts.push({ geo: o.geometry, mat: o.material.name, local: o.matrixWorld.clone() }); });
  return parts;
}

const COMMON = ["computerScreen", "keyboardWhite", "laptop"];   // barcha paketlarda umumiy qurilmalar (commonBase)

/**
 * Mebel GLB'larini yuklaydi. Topilmagan model o'tkazib yuboriladi (sahna baribir ishlaydi).
 * devicesBase — personaj paketining ish joyi qurilmalari papkasi (pack.json "devices"; string, null yoki Promise — paket hali
 * aniqlanayotgan bo'lsa qolgan mebel parallel yuklanadi): klaviatura/sichqoncha shu yerdan, ikkalasi yoki hech biri —
 * catalog.json "set" (layout.js DEVICE_SETS kaliti) noma'lum yoki biror GLB yuklanmasa, sukut (Kenney) qurilmalari olinadi
 * (aralash to'plam qo'l kontaktini buzadi). Natija: lib.__devices — ishlatilgan to'plam kaliti.
 * commonBase — barcha paketlarda umumiy qurilmalar papkasi (COMMON: monitor — layout.js MONITOR, oq klaviatura — KEYBOARD_WHITE,
 * noutbuk — LEAD_LAPTOP);
 * yuklanmasa boshqa mebel kabi o'tkaziladi.
 */
export async function loadFurniture(base, onError, onProgress, devicesBase = null, commonBase = `${base}../devices/`) {
  let done = 0;
  const lib = { __devices: "kenney" };
  const tick = (k = 1) => { done += k; onProgress && onProgress(done, MODELS.length); };
  const load = (names, from = base) => Promise.all(names.map(async (n) => {
    try { lib[n] = await loadParts(`${from}${n}.glb`); } catch (err) { onError && onError(n, err); }
    tick();
  }));
  const devices = Promise.resolve(devicesBase).catch(() => null)
    .then((b) => (b ? loadDeviceSet(b, onError) : null))
    .then((set) => { if (!set) return load(PACK_DEVICE_MODELS); Object.assign(lib, set.parts); lib.__devices = set.id; tick(PACK_DEVICE_MODELS.length); });
  try { const r = await fetch(`${base}catalog.json`); if (r.ok) lib.__catalog = await r.json(); } catch (err) { onError && onError("catalog.json", err); }
  lib.__catalog ??= null;
  onProgress && onProgress(done, MODELS.length);
  await Promise.all([load(MODELS.filter((n) => !DEVICE_MODELS.includes(n) && !COMMON.includes(n))), load(COMMON, commonBase), devices]);
  lib.wallSconce = wallSconceParts();
  return lib;
}

/** Paket qurilmalari: {id, parts: {computerKeyboard, computerMouse}} yoki null (to'plam noma'lum / fayl yetishmaydi). */
async function loadDeviceSet(base, onError) {
  try {
    const r = await fetch(`${base}catalog.json`, { credentials: "same-origin" });
    const cat = r.ok ? await r.json() : null;
    const id = cat && cat.set;
    if (!id || !Object.hasOwn(DEVICE_SETS, id)) throw new Error(`qurilmalar to'plami noma'lum: ${id}`);
    const parts = {};
    await Promise.all(PACK_DEVICE_MODELS.map(async (n) => { parts[n] = await loadParts(`${base}${n}.glb`); }));
    return { id, parts };
  } catch (err) { onError && onError(`qurilmalar (${base})`, err); return null; }
}

/** Devor chirog'i: grafit taglik + abajur ("lamp" sloti). Kod geometriyasi (Kenney'da devor chirog'i yo'q).
 *  Pivot — pastki markaz, orqasi devorga (lokal −z tomon… old +z bo'lishi uchun joylashuvda ry=π). */
function wallSconceParts() {
  const plate = new THREE.BoxGeometry(0.12, 0.22, 0.03).translate(0, 0.11, 0.045);
  const arm = new THREE.BoxGeometry(0.03, 0.03, 0.1).translate(0, 0.12, 0);
  const shade = new THREE.CylinderGeometry(0.07, 0.1, 0.16, 12).translate(0, 0.14, -0.04);
  const I = new THREE.Matrix4();
  return [{ geo: mergeGeometries([plate, arm]), mat: "graphite", local: I }, { geo: shade, mat: "lamp", local: I }];
}

const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/**
 * Joylashuvdagi barcha mebelni material (palitra sloti) bo'yicha BITTA statik mesh'ga birlashtiradi: butun mebel
 * ~21 draw call (har pass'da), model turi va nusxalar sonidan qat'i nazar. Mebel qimirlamaydi (hech bir modul
 * instance'larga tegmaydi), shuning uchun instancing o'rniga merge — call soni model×slot (≈72) dan slot (≈21) ga tushadi.
 * Kvantlangan (int16/int8) atributlar dekvantlanib float'ga o'tadi; uchburchaklar soni o'zgarmaydi (~11k).
 */
export function buildFurniture(lib, placements, kmat) {
  const group = new THREE.Group();
  group.name = "furniture";
  const byMat = new Map(), m4 = new THREE.Matrix4();
  for (const [name, x, z, ry, y, s] of placements) {
    if (!lib[name] || name.startsWith("__")) continue;
    const world = new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, ry), _s.set(s, s, s));
    for (const part of lib[name]) {
      const m = kmat(name, part.mat);
      if (!byMat.has(m)) byMat.set(m, []);
      byMat.get(m).push(bakePart(part, m4.multiplyMatrices(world, part.local)));
    }
  }
  const geos = [];
  for (const [m, list] of byMat) {
    const g = mergeGeometries(list, false);
    list.forEach((x) => x.dispose());
    geos.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = `furniture:${m.name || "glass"}`;
    mesh.castShadow = !m.transparent;
    mesh.receiveShadow = true;
    if (m.transparent) mesh.renderOrder = 2;
    group.add(mesh);
  }
  return { group, dispose() { geos.forEach((g) => g.dispose()); group.removeFromParent(); } };
}

/** GLB qismi → dunyo koordinatalaridagi float geometriya (position + normal + index). */
function bakePart(part, matrix) {
  const src = part.geo, pos = src.attributes.position, nrm = src.attributes.normal, n = pos.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i);   // getX normalized/int'ni hisobga oladi
    if (nrm) { N[i * 3] = nrm.getX(i); N[i * 3 + 1] = nrm.getY(i); N[i * 3 + 2] = nrm.getZ(i); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  const idx = src.index ? src.index.array : null;
  g.setIndex(idx ? Array.from(idx) : [...Array(n).keys()]);
  g.applyMatrix4(matrix);   // normal'lar normal matritsa bilan; manfiy masshtab yo'q
  if (!nrm) g.computeVertexNormals();
  return g;
}

// Mebel turi → lokal bbox (lib o'zgarmaydi, har bake'da computeBoundingBox qilinmasin)
const BOX_CACHE = new WeakMap();
function libBoxes(lib) {
  let boxes = BOX_CACHE.get(lib);
  if (boxes) return boxes;
  const bb = new THREE.Box3(), tmp = new THREE.Box3();
  boxes = {};
  for (const [name, list] of Object.entries(lib)) {
    if (name.startsWith("__")) continue;
    bb.makeEmpty();
    for (const part of list) { if (!part.geo.boundingBox) part.geo.computeBoundingBox(); bb.union(tmp.copy(part.geo.boundingBox).applyMatrix4(part.local)); }
    boxes[name] = bb.clone();
  }
  BOX_CACHE.set(lib, boxes);
  return boxes;
}

// Izlar balandlik bo'yicha 3 guruhga bo'linadi, har guruhga bitta blur (avval har izga alohida filtr edi: ~150 blur).
// k = min(1, h/1.2); blur avvalgi (3 + 8k) formulasining guruh o'rtasidagi qiymati.
const AO_GROUPS = [{ upTo: 1 / 3, blur: 4 }, { upTo: 2 / 3, blur: 7 }, { upTo: Infinity, blur: 10 }];

/**
 * Pol uchun kontakt-AO (0 runtime narx): har mebel izining xiralashtirilgan soyasi + 4 devor bo'ylab gradient.
 * Izlar filtrsiz guruh qatlamlariga chiziladi, qatlam asosiy canvas'ga bitta `blur()` bilan qo'shiladi.
 * GTAO o'rniga — artefaktsiz va arzon.
 */
export function bakeFloorAO(L, lib, extra = []) {
  const { x0, z0, W, D } = L.room;
  const PPM = 48, cw = Math.round(W * PPM), ch = Math.round(D * PPM);
  return canvasTex(cw, ch, (g) => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch);
    const X = (x) => (x - x0) * PPM, Z = (z) => (z - z0) * PPM, e = 0.6 * PPM;
    const edge = (x, y, w, h, x1, y1, x2, y2) => {
      const gr = g.createLinearGradient(x1, y1, x2, y2);
      gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(x, y, w, h);
    };
    edge(0, 0, cw, e, 0, 0, 0, e);                 // N
    edge(0, ch - e, cw, e, 0, ch, 0, ch - e);      // S
    edge(0, 0, e, ch, 0, 0, e, 0);                 // W
    edge(cw - e, 0, e, ch, cw, 0, cw - e, 0);      // E

    const boxes = libBoxes(lib);
    const groups = AO_GROUPS.map(() => []);
    const blob = (x, z, ry, minx, maxx, minz, maxz, h) => {
      const k = Math.min(1, h / 1.2);
      groups[AO_GROUPS.findIndex((gr) => k < gr.upTo)].push([X(x), Z(z), -ry, minx * PPM - 3, minz * PPM - 3, (maxx - minx) * PPM + 6, (maxz - minz) * PPM + 6, 0.35 + 0.3 * k]);
    };
    for (const [name, x, z, ry, y, s] of L.placements) {
      const b = boxes[name];
      if (!b || y > 0.3) continue;                 // stol ustidagi buyumlar AO bermaydi
      const h = (b.max.y - b.min.y) * s;
      if (h < 0.08) continue;
      blob(x, z, ry, b.min.x * s, b.max.x * s, b.min.z * s, b.max.z * s, h);
    }
    for (const r of extra) blob(r.x, r.z, 0, -r.w / 2, r.w / 2, -r.d / 2, r.d / 2, r.h);   // rack va boshqa kod geometriyasi

    let layer = null, lg = null;
    groups.forEach((list, i) => {
      if (!list.length) return;
      if (!layer) { layer = document.createElement("canvas"); layer.width = cw; layer.height = ch; lg = layer.getContext("2d"); }
      else lg.clearRect(0, 0, cw, ch);
      for (const [tx, tz, rot, rx, rz, rw, rd, a] of list) {
        lg.setTransform(1, 0, 0, 1, tx, tz); lg.rotate(rot);
        lg.fillStyle = `rgba(0,0,0,${a})`;
        lg.fillRect(rx, rz, rw, rd);
      }
      lg.setTransform(1, 0, 0, 1, 0, 0);
      g.filter = `blur(${AO_GROUPS[i].blur}px)`;
      g.drawImage(layer, 0, 0);
      g.filter = "none";
    });
  }, false);
}
