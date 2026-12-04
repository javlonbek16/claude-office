// Bosh aksessuarlari (look.acc): quloqchin, kepka. Sukut kamerada siluetni o'zgartiradi (~70 px odamda ham ko'rinadi).
// Geometriya bind pozada (T-poza, model koordinatalari, metr, +z — old) quriladi va Head suyagiga attach qilinadi:
// bosh burilsa/egilsa birga harakatlanadi, HEAD_SCALE ham ta'sir qiladi. Geometriya va material turlari umumiy (kesh).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// bosh markazi va o'lchami (bind poza): erkak/ayol — tana GLB'sidan o'lchangan (neck/Head zonasi)
const HEAD = { male: { y: 1.705, top: 1.81, r: 0.118, z: -0.004 }, female: { y: 1.662, top: 1.767, r: 0.115, z: -0.001 } };

const geoCache = new Map(), matCache = new Map();
function geo(key, make) { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); }
function mat(color, rough = 0.6) {
  const k = color + "|" + rough;
  if (!matCache.has(k)) { const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }); m.userData.shared = true; matCache.set(k, m); }
  return matCache.get(k);
}

// Har aksessuar 1–2 draw call: bir materialdagi qismlar bitta geometriyaga birlashtiriladi (jins bo'yicha keshlanadi)
function part(g, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
  return g.clone().applyMatrix4(m);
}

// soch hajmi (bosh tepasidan): quloqchin bandi soch ustidan o'tsin, ichiga kirmasin
const HAIR_VOL = { quiff: 1.13, curly: 1.1, afro: 1.28, bunTop: 1.06, ponytail: 1.04, long: 1.05, bob: 1.06, parted: 1.06, buzz: 1.02, bald: 1.0 };

function headphones(h, key, accent, vol = 1.04) {
  const shell = geo(`hp-${key}-${vol}`, () => {
    const cup = new THREE.CylinderGeometry(0.042, 0.046, 0.034, 14).rotateZ(Math.PI / 2);
    return mergeGeometries([
      part(new THREE.TorusGeometry(1, 0.11, 6, 18, Math.PI), 0, h.y - 0.005, h.z, h.r * 1.02, h.r * 1.02 * vol, h.r),
      part(cup, -h.r * 0.93, h.y - 0.02, h.z + 0.005), part(cup, h.r * 0.93, h.y - 0.02, h.z + 0.005),
    ].map((g) => g.toNonIndexed()));
  });
  const pads = geo(`hp-pad-${key}`, () => {
    const pad = new THREE.CylinderGeometry(0.03, 0.03, 0.01, 12).rotateZ(Math.PI / 2);
    return mergeGeometries([part(pad, -(h.r * 0.93 + 0.019), h.y - 0.02, h.z + 0.005), part(pad, h.r * 0.93 + 0.019, h.y - 0.02, h.z + 0.005)]);
  });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(shell, mat("#24272e", 0.45)), new THREE.Mesh(pads, mat(accent, 0.5)));
  return g;
}

function cap(h, key, color) {
  const base = h.y + 0.032;                                  // qosh ustidan
  const g = geo(`cap-${key}`, () => mergeGeometries([
    // bosh tor (yarim eni ~0.09) va chuqur
    part(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, base, h.z - 0.004, h.r * 0.86, h.top - base + 0.016, h.r * 1.06),
    part(new THREE.CylinderGeometry(1, 1, 0.007, 18, 1, false, -Math.PI * 0.36, Math.PI * 0.72), 0, base + 0.004, h.z, h.r * 0.8, 1, h.r * 1.75, 0.1),
  ].map((x) => x.toNonIndexed())));
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(g, mat(color, 0.8)));
  return grp;
}

/**
 * @param H makeHuman natijasi (bind pozada, sahnaga qo'shilmagan) · look.acc · shirt (Color)
 * @returns {{ meshes: THREE.Mesh[], hidesHair: boolean }}
 */
export function addAccessories(H, look, shirt) {
  const key = H.female ? "female" : "male", acc = look.acc || [], h = HEAD[key], parts = [];
  const accent = "#" + shirt.getHexString();
  if (acc.includes("headphones")) parts.push(headphones(h, key, accent, HAIR_VOL[look.hairStyle] || 1.04));
  if (acc.includes("cap")) parts.push(cap(h, key, look.capColor || "#2f3540"));
  const meshes = [];
  for (const p of parts) {
    H.model.add(p);
    p.updateMatrixWorld(true);
    H.bones.Head.attach(p);                 // dunyo (bind) holati saqlanadi — keyin suyak bilan harakatlanadi
    p.traverse((o) => { if (o.isMesh) meshes.push(o); });
  }
  return { meshes, hidesHair: acc.includes("cap") };
}
