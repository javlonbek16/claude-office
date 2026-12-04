// Office Worker (Fab, Tony Flanagan, CC-BY; Mixamo rig, RPM ARKit yuz) — makeHuman() bilan bir xil H interfeysi.
// Suyaklar yuklashda UBC nomlariga o'tkaziladi (rig-map.js) — agents.js IK/idle/poza kodi o'zgarmaydi.
// Klip treklari ham shu nomlarga. Yuz ifodasi — ARKit morph'lar (qovoq: eyeBlink, qosh: browDown/browInnerUp/browOuterUp).
import * as THREE from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { loadGLB } from "../assets.js";
import { renameMixamo, ubcName } from "./rig-map.js";

// Asoslarning bind bo'yi har xil (OW2 ~1.85 m, OW6 ~1.81 m) — stol/stul uchun bo'y shu qiymatlarga keltiriladi
// (keyin look.height bilan ±4 % variatsiya). 1.76 m = oldingi OW2 × 0.95 kalibrlashi.
export const OW_HEIGHT = { male: 1.76, female: 1.66 };
/** Sukut asoslar (models/ow/): erkak — xodimga seed bo'yicha, ayol — look.style long/bun rollari. Birinchi klipli asos
 *  (OW2, "stulda yozish") klipsiz asoslarga (OW3, OW6) donor bo'ladi — tartib muhim. */
export const OW_FILES = { male: ["ow2", "ow1", "ow3"], female: ["ow6"] };

/**
 * Hamma asoslarni yuklaydi: { ow: [erkak kitlar], owF: [ayol kitlar] }. Klipsiz asoslar klipni boshqasidan oladi.
 * @param male/female URL ro'yxatlari
 */
export async function loadOWKits(male, female = [], onProgress) {
  let done = 0;
  const total = male.length + female.length;
  const one = (u) => loadOWKit(u).then((k) => { onProgress && onProgress(++done, total); return k; });
  const [m, f] = await Promise.all([Promise.all(male.map(one)), Promise.all(female.map(one))]);
  shareOWClips([...m, ...f]);
  return { ow: m, owF: f };
}
// Klipdagi o'tirish: chanoq o'rindiq tepasidan shuncha yuqorida va o'rindiq markazidan shuncha oldinda bo'lsin (m)
const PELVIS_ABOVE_SEAT = 0.085, PELVIS_FWD = -0.06;
// Qo'l uzunligi (yelka→tirsak→bilak, masshtab bilan) shundan kalta bo'lsa chanoq farq qadar oldinga suriladi — klaviaturaga
// tik cho'zilmaydi (OW6: ~0.42 m, erkak asoslar ~0.47–0.52 m)
const ARM_REF = 0.49;

/** GLB → kit: sahna (klonlanadi), kliplar (treklar UBC nomlarida), "o'tirish" kalibrlashi. LOD1 — "<nom>-lod1.glb" (ixtiyoriy). */
export async function loadOWKit(url) {
  const [g, l] = await Promise.all([loadGLB(url), loadGLB(url.replace(/\.glb$/, "-lod1.glb")).catch(() => null)]);
  let lod1 = null;
  if (l) {
    renameMixamo(l.scene);
    l.scene.traverse((o) => { if (o.isSkinnedMesh && !lod1) lod1 = o; });
  }
  const scene = g.scene;
  scene.traverse((o) => { if (o.isMesh) o.material.userData.shared = true; });   // klonlar materialni bo'lishadi — disposeHuman o'chirmasin
  const report = renameMixamo(scene);
  if (report.missing.length) console.warn("[ow] yetishmayotgan suyaklar:", report.missing.join(", "));
  const clips = g.animations.map((c) => {
    const k = c.clone();
    for (const t of k.tracks) {
      const i = t.name.lastIndexOf(".");
      const u = ubcName(t.name.slice(0, i));
      if (u) t.name = u + t.name.slice(i);
    }
    return k;
  });
  return { scene, clips, report, lod1, partStep: partStep(scene), height: bindHeight(scene) };
}

/**
 * Klipsiz asoslar (masalan OW3: asl klipi sm birligida va tik turgan) klipni boshqa asosdan oladi (treklar UBC nomlarida).
 * Suyak lokal o'qlari asoslarda farq qiladi (OW3 Mixamo'dan qayta eksport: bo'yin/bosh ~19°, yelka ~25°), tinch pozaning
 * shakli esa bir xil — shuning uchun lokal kvaternion to'g'ridan-to'g'ri ko'chirilsa bosh oldinga egiladi. Retarget: dunyo
 * tizimida tinch pozaga nisbatan bir xil burilish: q_B = C_p⁻¹ · q_A · C, C = W_A⁻¹ · W_B (tinch dunyo kvaternionlari,
 * p — ota-suyak). Asosda yo'q suyak treklari (ko'z, *_end) tashlanadi.
 */
export function shareOWClips(kits) {
  const donor = kits.find((k) => k.clips.length);
  if (!donor) return kits;
  const RA = restWorld(donor.scene);
  for (const k of kits) {
    if (k.clips.length) continue;
    const RB = restWorld(k.scene), C = new Map();
    for (const [n, b] of RB) {
      const a = RA.get(n);
      if (a) C.set(n, { c: a.q.clone().invert().multiply(b.q), cpi: a.pq.clone().invert().multiply(b.pq).invert() });
    }
    const q = new THREE.Quaternion(), v = new THREE.Vector3();
    k.clips = donor.clips.map((clip) => {
      const x = clip.clone();
      x.tracks = x.tracks.filter((t) => C.has(t.name.slice(0, t.name.lastIndexOf("."))));
      for (const t of x.tracks) {
        const r = C.get(t.name.slice(0, t.name.lastIndexOf("."))), V = t.values;
        if (t.name.endsWith(".quaternion")) {
          for (let i = 0; i < V.length; i += 4) {
            q.fromArray(V, i).premultiply(r.cpi).multiply(r.c).normalize();
            q.toArray(V, i);
          }
        } else if (t.name.endsWith(".position")) {
          for (let i = 0; i < V.length; i += 3) v.fromArray(V, i).applyQuaternion(r.cpi).toArray(V, i);
        }
      }
      return x;
    });
  }
  return kits;
}

// Bind (tinch) pozadagi suyaklarning dunyo kvaternionlari: q — suyak, pq — ota-ona
function restWorld(scene) {
  scene.updateMatrixWorld(true);
  const m = new Map();
  scene.traverse((o) => { if (o.isBone) m.set(o.name, { q: o.getWorldQuaternion(new THREE.Quaternion()), pq: o.parent.getWorldQuaternion(new THREE.Quaternion()) }); });
  return m;
}

/**
 * @param ow loadOWKit natijasi
 * @param look lookFor(role) — bo'y (height)
 * @param shirt rol rangi (UI rangi; H.shirt — indikatorlar uchun)
 * @param cloth owRoleLook(role): { shirt, pants, tie } — atlasdagi neytral kulrang qismlar shu ranglarga tint qilinadi
 */
export function makeHumanOW(ow, look, shirt, cloth, female = false) {
  const model = SkeletonUtils.clone(ow.scene);
  const root = new THREE.Group();
  root.add(model);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const meshes = [], morphs = [], mats = new Map();
  let head = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    meshes.push(o);
    // v2 (atlas): bosh = morph'li mesh; v1: "head" materiali
    if (o.morphTargetDictionary && (!head || o.material.name === "head")) head = o;
    if (o.morphTargetDictionary) morphs.push(o);
    if (o.geometry.attributes.uv1) {          // atlas + qism id (TEXCOORD_1.x = id/8): rol rangi ko'ylakka
      if (!mats.has(o.material)) mats.set(o.material, tintMaterial(o.material, cloth, ow.partStep));
      o.material = mats.get(o.material);
    }
  });
  // LOD1: bitta mesh, shu skeletga nom bo'yicha bog'lanadi, LOD0 materiali (atlas va UV bir xil)
  const lod0 = [...meshes], lod1 = [];
  if (ow.lod1 && mats.size) {
    const src = ow.lod1, mesh = new THREE.SkinnedMesh(src.geometry, [...mats.values()][0]);
    mesh.frustumCulled = false;
    mesh.bind(new THREE.Skeleton(src.skeleton.bones.map((b) => bones[b.name] || bones.Head), src.skeleton.boneInverses), src.bindMatrix);
    head.parent.add(mesh);
    mesh.visible = false;
    lod1.push(mesh); meshes.push(mesh);
  }
  model.scale.setScalar((OW_HEIGHT[female ? "female" : "male"] / (ow.height || 1.85)) * (look.height || 1));
  model.updateMatrixWorld(true);
  const ankleH = ankleHeight(model, bones, lod0);
  const H = { kind: "ow", root, model, bones, body: head, female, shirt: new THREE.Color(shirt), mixer: new THREE.AnimationMixer(model), actions: {}, cur: null, lod: 0, ankleH };
  // bitta klip (stulda yozish) — agents.js nomlari bilan
  const clip = ow.clips[0];
  if (clip) for (const n of ["Sitting_Idle_Loop", "Sitting_Talking_Loop", "Sitting_Typing"]) H.actions[n] = H.mixer.clipAction(clip);
  H.rest = new Map(Object.values(bones).map((b) => [b, b.quaternion.clone()]));
  H.sit = sitCalibration(H);
  H.setLod = (l) => {
    l = l && lod1.length ? 1 : 0;
    if (l === H.lod) return;
    H.lod = l;
    lod0.forEach((m) => (m.visible = !l));
    lod1.forEach((m) => (m.visible = !!l));
  };
  // lid 0..1, brow/browIn metrda (UBC shader shkalasi, ±0.004 atrofida) → ARKit 0..1
  const set = (name, v) => { for (const m of morphs) { const i = m.morphTargetDictionary[name]; if (i !== undefined) m.morphTargetInfluences[i] = v; } };
  H.setFace = (lid, brow = 0, browIn = 0) => {
    const l = THREE.MathUtils.clamp(lid, 0, 1);
    set("eyeBlinkLeft", l); set("eyeBlinkRight", l);
    const up = THREE.MathUtils.clamp(brow / 0.003, -1, 1), inn = THREE.MathUtils.clamp(browIn / 0.003, -1, 1);
    set("browOuterUpLeft", Math.max(0, up)); set("browOuterUpRight", Math.max(0, up));
    set("browInnerUp", Math.max(0, up, inn));
    set("browDownLeft", Math.max(0, -up, -inn)); set("browDownRight", Math.max(0, -up, -inn));
  };
  H.setShirt = (c) => { H.shirt.set(c); };   // kiyim rangi rol jadvalidan (ow-roles.js), UI rangi o'zgarsa ham o'zgarmaydi
  H.setBreath = () => {};
  H.setShadow = (on) => meshes.forEach((m) => { m.castShadow = on; m.receiveShadow = true; });
  H.materials = () => [...new Set(meshes.map((m) => m.material))];
  return H;
}

// Bind pozadagi bo'y (m): skinlangan mesh'larning balandligi (taglikdan tepagacha)
function bindHeight(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  scene.traverse((o) => { if (o.isSkinnedMesh) box.union(new THREE.Box3().setFromObject(o, true)); });
  return Number.isFinite(box.min.y) ? box.max.y - box.min.y : 0;
}

// To'piq (foot suyagi) poldan qancha balandda — bind pozada (tik), dunyo metrida (model masshtabi bilan). Taglik = tana
// mesh'ining eng pastki cho'qqisi (skinlangan holda).
function ankleHeight(model, bones, meshes) {
  const box = new THREE.Box3();
  for (const m of meshes) box.union(new THREE.Box3().setFromObject(m, true));
  const f = bones.foot_l || bones.foot_r;
  return f && Number.isFinite(box.min.y) ? f.getWorldPosition(new THREE.Vector3()).y - box.min.y : 0;
}

// Qism id qadami: TA-2 id/8 yozadi, lekin gltfpack TEXCOORD_1'ni qayta kvantlashi mumkin (amalda id/128 keladi).
// Qadam = uv1.x'ning turli qiymatlari orasidagi eng kichik farq (id'lar ketma-ket butun sonlar).
function partStep(scene) {
  const vals = new Set();
  scene.traverse((o) => { const a = o.isMesh && o.geometry.attributes.uv1; if (a) for (let i = 0; i < a.count; i++) vals.add(Math.round(a.getX(i) * 1e5)); });
  const v = [...vals].sort((a, b) => a - b);
  let d = Infinity;
  for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] > 10) d = Math.min(d, v[i] - v[i - 1]);
  return Number.isFinite(d) ? d / 1e5 : 1 / 8;
}

// Kiyim tinti (TA-2, ow-roles.js): atlasda ko'ylak (id 1) va shim (id 2) neytral kulrang, galstuk (id 8) o'z naqshida —
// rang × yorqinlik (burma/soya saqlanadi). Bir xil shader (customProgramCacheKey) — odamlarda faqat uniform farq qiladi.
export const OW_PART = { shirt: 1, pants: 2, shoes: 3, hair: 4, skin: 5, eyes: 6, teeth: 7, tie: 8, glasses: 9 };
function tintMaterial(src, cloth, step) {
  const m = src.clone();
  const u = { uShirt: { value: new THREE.Color(cloth.shirt) }, uPants: { value: new THREE.Color(cloth.pants) }, uTie: { value: new THREE.Color(cloth.tie || cloth.shirt) } };
  m.userData.u = u;
  m.userData.shared = false;          // odamga xos klon — disposeHuman o'chiradi (teksturalar umumiy qoladi)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\n#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\nvarying float vPart;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvPart = floor(uv1.x * ${(1 / step).toFixed(3)} + 0.5);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uShirt, uPants, uTie;\nvarying float vPart;")
      .replace("#include <map_fragment>", `#include <map_fragment>
      {
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        if (abs(vPart - 1.0) < 0.5) diffuseColor.rgb = uShirt * (0.3 + 0.8 * lum);
        else if (abs(vPart - 2.0) < 0.5) diffuseColor.rgb = uPants * (0.45 + 1.1 * lum);
        else if (abs(vPart - 8.0) < 0.5) diffuseColor.rgb = uTie * (0.35 + 0.9 * lum);
      }`);
  };
  m.customProgramCacheKey = () => "ow-cloth-" + step.toFixed(5);
  return m;
}

// Klipning 0-kadrida chanoq model ildiziga nisbatan qayerda — agents.js model.position'ni shunga qarab qo'yadi:
// back = −(chanoq z) + PELVIS_FWD, lift = o'rindiq + PELVIS_ABOVE_SEAT − chanoq y (o'rindiq balandligi agents'dan, sukut 0.458).
function sitCalibration(H) {
  const a = H.actions.Sitting_Idle_Loop;
  if (!a) return null;
  const saved = Object.values(H.bones).map((b) => [b, b.quaternion.clone(), b.position.clone()]);
  a.play(); H.mixer.update(0); H.model.updateMatrixWorld(true);
  const p = H.bones.pelvis.getWorldPosition(new THREE.Vector3());
  a.stop();
  for (const [b, q, v] of saved) { b.quaternion.copy(q); b.position.copy(v); }   // skelet bind pozaga qaytadi
  H.model.updateMatrixWorld(true);
  const B = H.bones, w = (b) => b.getWorldPosition(new THREE.Vector3());
  const arm = w(B.upperarm_l).distanceTo(w(B.lowerarm_l)) + w(B.lowerarm_l).distanceTo(w(B.hand_l));
  return { pelvisY: p.y, pelvisZ: p.z, above: PELVIS_ABOVE_SEAT, fwd: PELVIS_FWD + Math.max(0, ARM_REF - arm), arm };
}
