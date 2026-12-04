// Bosh aksessuarlari (look.acc): quloqchin, kepka. Sukut kamerada siluetni o'zgartiradi (~70 px odamda ham ko'rinadi).
// Geometriya bind pozada (T-poza, model koordinatalari, metr, +z — old) quriladi va Head suyagiga attach qilinadi:
// bosh burilsa/egilsa birga harakatlanadi, HEAD_SCALE ham ta'sir qiladi. Geometriya va material turlari umumiy (kesh).
import * as THREE from "three";

// bosh markazi va o'lchami (bind poza): erkak/ayol — tana GLB'sidan o'lchangan (neck/Head zonasi)
const HEAD = { male: { y: 1.705, top: 1.81, r: 0.118, z: -0.004 }, female: { y: 1.662, top: 1.767, r: 0.115, z: -0.001 } };

const geoCache = new Map(), matCache = new Map();
function geo(key, make) { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); }
function mat(color, rough = 0.6) {
  const k = color + "|" + rough;
  if (!matCache.has(k)) { const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }); m.userData.shared = true; matCache.set(k, m); }
  return matCache.get(k);
}

function headphones(h, accent) {
  const g = new THREE.Group();
  const band = new THREE.Mesh(geo("hp-band", () => new THREE.TorusGeometry(1, 0.11, 6, 18, Math.PI)), mat("#24272e", 0.5));
  band.scale.set(h.r * 1.02, h.r * 1.06, h.r * 1.0);
  band.position.set(0, h.y - 0.005, h.z);
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = new THREE.Mesh(geo("hp-cup", () => new THREE.CylinderGeometry(0.042, 0.046, 0.034, 14).rotateZ(Math.PI / 2)), mat("#24272e", 0.45));
    cup.position.set(s * (h.r * 0.93), h.y - 0.02, h.z + 0.005);
    const pad = new THREE.Mesh(geo("hp-pad", () => new THREE.CylinderGeometry(0.03, 0.03, 0.01, 12).rotateZ(Math.PI / 2)), mat(accent, 0.5));
    pad.position.set(s * (h.r * 0.93 + 0.019), h.y - 0.02, h.z + 0.005);
    g.add(cup, pad);
  }
  return g;
}

function cap(h, color) {
  const g = new THREE.Group();
  const crown = new THREE.Mesh(geo("cap-crown", () => new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)), mat(color, 0.8));
  const base = h.y + 0.032;                                  // qosh ustidan
  crown.scale.set(h.r * 0.86, h.top - base + 0.016, h.r * 1.06);       // bosh tor (yarim eni ~0.09) va chuqur
  crown.position.set(0, base, h.z - 0.004);
  const brim = new THREE.Mesh(geo("cap-brim", () => new THREE.CylinderGeometry(1, 1, 0.007, 18, 1, false, -Math.PI * 0.36, Math.PI * 0.72)), mat(color, 0.8));
  brim.scale.set(h.r * 0.8, 1, h.r * 1.75);
  brim.position.set(0, base + 0.004, h.z);
  brim.rotation.x = 0.1;
  g.add(crown, brim);
  return g;
}

/**
 * @param H makeHuman natijasi (bind pozada, sahnaga qo'shilmagan) · look.acc · shirt (Color)
 * @returns {{ meshes: THREE.Mesh[], hidesHair: boolean }}
 */
export function addAccessories(H, look, shirt) {
  const acc = look.acc || [], h = HEAD[H.female ? "female" : "male"], parts = [];
  const accent = "#" + shirt.getHexString();
  if (acc.includes("headphones")) parts.push(headphones(h, accent));
  if (acc.includes("cap")) parts.push(cap(h, look.capColor || "#2f3540"));
  const meshes = [];
  for (const p of parts) {
    H.model.add(p);
    p.updateMatrixWorld(true);
    H.bones.Head.attach(p);                 // dunyo (bind) holati saqlanadi — keyin suyak bilan harakatlanadi
    p.traverse((o) => { if (o.isMesh) meshes.push(o); });
  }
  return { meshes, hidesHair: acc.includes("cap") };
}
