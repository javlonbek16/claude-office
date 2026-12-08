// Office Worker (Fab, Tony Flanagan, CC-BY; Mixamo rig, RPM ARKit yuz) — makeHuman() bilan bir xil H interfeysi.
// Suyaklar yuklashda UBC nomlariga o'tkaziladi (rig-map.js) — agents.js IK/idle/poza kodi o'zgarmaydi.
// Klip treklari ham shu nomlarga. Yuz ifodasi — ARKit morph'lar (qovoq: eyeBlink, qosh: browDown/browInnerUp/browOuterUp).
import * as THREE from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { loadGLB } from "../assets.js";
import { renameMixamo, ubcName } from "./rig-map.js";
import { SKINS, FEMALE_SKINS } from "./looks.js";
import { owRoleLook } from "./ow-roles.js";

// Asoslarning bind bo'yi har xil (OW2 ~1.85 m, OW6 ~1.81 m) — stol/stul uchun bo'y shu qiymatlarga keltiriladi
// (keyin look.height bilan ±4 % variatsiya). 1.76 m = oldingi OW2 × 0.95 kalibrlashi.
export const OW_HEIGHT = { male: 1.76, female: 1.66 };
/** Sukut asoslar (models/ow/): erkak — xodimga seed bo'yicha, ayol — look.style long/bun rollari. Birinchi klipli asos
 *  (OW2, "stulda yozish") klipsiz asoslarga (OW3, OW6) donor bo'ladi — tartib muhim. */
export const OW_FILES = { male: ["ow2", "ow1", "ow3"], female: ["ow6"] };

/**
 * Hamma asoslarni yuklaydi: { ow: [erkak kitlar], owF: [ayol kitlar], makeOW }. Klipsiz asoslar klipni boshqasidan oladi.
 * makeOW(base, look, shirt, role, female, seed) — humans.js shu orqali quradi: OW kodi (bu fayl, ow-roles.js) faqat OW paketi
 * faol bo'lganda dinamik yuklanadi va tijoriy build'dan chiqariladi (build.sh --commercial).
 * @param male/female URL ro'yxatlari
 */
export async function loadOWKits(male, female = [], onProgress, { mocap } = {}) {
  let done = 0;
  const total = male.length + female.length;
  const one = (u) => loadOWKit(u).then((k) => { onProgress && onProgress(++done, total); return k; });
  const mp = mocap ? loadGLB(mocap).catch((err) => { console.warn("[ow] mocap kliplari yuklanmadi — yozish eski usulda", err); return null; }) : null;
  const [m, f] = await Promise.all([Promise.all(male.map(one)), Promise.all(female.map(one))]);
  shareOWClips([...m, ...f]);
  const src = await mp;
  if (src) {
    const S = sampleMocap(src);
    for (const k of [...m, ...f]) k.mocap = retargetMocap(S, k);
  }
  return { ow: m, owF: f, makeOW };
}
const makeOW = (base, look, shirt, role, female, seed) => makeHumanOW(base, look, shirt, owRoleLook(role, seed), female, seed);
// Klipdagi o'tirish: chanoq o'rindiq tepasidan shuncha yuqorida va o'rindiq markazidan shuncha oldinda bo'lsin (m)
const PELVIS_ABOVE_SEAT = 0.085, PELVIS_FWD = -0.06;
// Yetish uzunligi (yelka→tirsak→bilak + kaft→o'rta barmoq uchi, masshtab bilan) shundan kalta bo'lsa chanoq farq qadar
// oldinga suriladi — klaviatura va sichqonchaga tik cho'zilmaydi (OW6: ~0.59 m, erkak asoslar ~0.68–0.70 m)
const REACH_REF = 0.68;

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
  const step = partStep(scene);
  return { scene, clips, report, lod1, partStep: step, height: bindHeight(scene), ref: partRefs(scene, step), blinkGain: blinkGain(scene) };
}

/**
 * eyeBlink=1 qovoqni to'liq yumadimi: OW3/OW6 morph'lari OW2 boshidan ko'chirilgan — OW6 ko'zi kattaroq, 1 da ~3 mm tirqish
 * qoladi (ko'z oqi ko'rinadi). Yuqori qovoq chekkasi (eng ko'p pastga siljiydigan cho'qqi) va uning ostidagi pastki qovoq
 * chekkasi (yuqoriga siljiydigan — qimirlamaydigan ko'z olmasi emas, eng tepadagisi) qaysi t da uchrashadi — shu t (+4 % ustma-ust) qaytadi, [1, 1.35].
 * Pozitsiya va morph bir xil (kvantlangan) fazoda — nisbat masshtabga bog'liq emas. Morph yo'q bo'lsa 1.
 */
export function blinkGain(scene) {
  let m = null;
  scene.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && !m) m = o; });
  const k = m ? m.morphTargetDictionary.eyeBlinkLeft : undefined, a = k !== undefined && m.geometry.morphAttributes.position?.[k];
  if (!a) return 1;
  const p = m.geometry.attributes.position;
  let u = -1, ud = 0, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < a.count; i++) {
    y0 = Math.min(y0, p.getY(i)); y1 = Math.max(y1, p.getY(i));
    const dy = a.getY(i), d = Math.hypot(a.getX(i), dy, a.getZ(i));
    if (dy < 0 && d > ud) { ud = d; u = i; }
  }
  if (u < 0) return 1;
  const tol = 0.012 * (y1 - y0), ux = p.getX(u), uy = p.getY(u), uz = p.getZ(u), udy = a.getY(u);
  let l = -1;
  for (let i = 0; i < a.count; i++) {
    if (a.getY(i) < -0.05 * udy || Math.abs(p.getX(i) - ux) > tol || p.getY(i) >= uy || p.getZ(i) < uz - 2 * tol) continue;
    if (l < 0 || p.getY(i) > p.getY(l)) l = i;
  }
  if (l < 0) return 1;
  const t = (uy - p.getY(l)) / (a.getY(l) - udy);
  return Number.isFinite(t) ? THREE.MathUtils.clamp(t * 1.04, 1, 1.35) : 1;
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

// Real mocap (rohr-mocap paketi, UBC skeletida) → OW asosi. Mocap'dan faqat tananing yuqori qismi olinadi; chanoq, oyoqlar
// va barcha translation'lar — asosning o'z klipi 0-kadri (sitCalibration ham shu kadrdan, o'rindiq o'zgarmaydi).
// Yuqori suyak dunyo burilishi: G_B = G_A · W_A⁻¹ · W_B (W — tinch pozadagi dunyo kvaternionlari), lokal = ota_dunyo⁻¹ · G_B.
const UPPER = /^(spine_0[123]|neck_01|Head|(upperarm|lowerarm|hand)_[lr]|(thumb|index|middle|ring|pinky)_0[123]_[lr])$/;

/** Manba kliplarini bir marta namunalaydi: { rest: Map(nom → W_A), clips: [{ name, times, world: Map(nom → Float32Array xyzw…) }] } */
export function sampleMocap(gltf) {
  const scene = gltf.scene, rest = new Map(), clips = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => { if (UPPER.test(o.name)) rest.set(o.name, o.getWorldQuaternion(new THREE.Quaternion())); });
  const mixer = new THREE.AnimationMixer(scene), q = new THREE.Quaternion();
  for (const clip of gltf.animations) {
    const tr = clip.tracks.find((t) => t.name.endsWith(".quaternion") && UPPER.test(t.name.slice(0, t.name.lastIndexOf("."))));
    if (!tr) continue;
    const times = Float32Array.from(tr.times), world = new Map([...rest.keys()].map((n) => [n, new Float32Array(times.length * 4)]));
    const objs = [...world].map(([n, arr]) => [scene.getObjectByName(n), arr]);
    const a = mixer.clipAction(clip).play();
    times.forEach((t, i) => {
      a.time = t; mixer.update(0); scene.updateMatrixWorld(true);
      for (const [o, arr] of objs) o.getWorldQuaternion(q).toArray(arr, i * 4);
    });
    a.stop();
    clips.push({ name: clip.name, times, world });
  }
  mixer.uncacheRoot(scene);
  return { rest, clips };
}

/** sampleMocap natijasi → shu OW asosi uchun kliplar { Sitting_Typing, Sitting_Mouse } (asos klipi bo'lmasa — null). */
export function retargetMocap(S, kit) {
  const base = kit.clips[0];
  if (!base) return null;
  const model = SkeletonUtils.clone(kit.scene), bones = new Map();
  model.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  model.updateMatrixWorld(true);
  const WB = new Map([...bones].map(([n, b]) => [n, b.getWorldQuaternion(new THREE.Quaternion())]));
  // asos klipi 0-kadri: pastki qism (o'zgarmas) va ota-ona dunyo burilishlari
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(base).play(); mixer.update(0); model.updateMatrixWorld(true);
  const W0 = new Map([...bones].map(([n, b]) => [n, b.getWorldQuaternion(new THREE.Quaternion())]));
  mixer.uncacheRoot(model);
  // yuqori suyaklar ota-onadan oldin keladigan tartibda (traverse — chuqurlik bo'yicha)
  const upper = [];
  model.traverse((o) => { if (o.isBone && S.rest.has(o.name)) upper.push(o.name); });
  const C = new Map(upper.map((n) => [n, S.rest.get(n).clone().invert().multiply(WB.get(n))]));   // W_A⁻¹ · W_B
  const out = {}, G = new Map(), q = new THREE.Quaternion(), pq = new THREE.Quaternion();
  for (const c of S.clips) {
    const tracks = [], vals = new Map(upper.map((n) => [n, new Float32Array(c.times.length * 4)]));
    for (let i = 0; i < c.times.length; i++) {
      G.clear();
      for (const n of upper) {
        const g = new THREE.Quaternion().fromArray(c.world.get(n), i * 4).multiply(C.get(n));
        G.set(n, g);
        const p = bones.get(n).parent?.name;
        pq.copy(G.get(p) || W0.get(p) || q.identity()).invert();
        pq.multiply(g).normalize().toArray(vals.get(n), i * 4);
      }
    }
    for (const n of upper) {
      const v = vals.get(n);
      for (let i = 4; i < v.length; i += 4) if (v[i] * v[i - 4] + v[i + 1] * v[i - 3] + v[i + 2] * v[i - 2] + v[i + 3] * v[i - 1] < 0) for (let k = 0; k < 4; k++) v[i + k] *= -1;
      tracks.push(new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, c.times, v));
    }
    const end = c.times[c.times.length - 1];
    for (const t of base.tracks) {
      const n = t.name.slice(0, t.name.lastIndexOf("."));
      if (upper.includes(n) && t.name.endsWith(".quaternion")) continue;
      const k = t.getValueSize(), v = t.values.slice(0, k);
      tracks.push(new t.constructor(t.name, [0, end], [...v, ...v]));
    }
    out[c.name] = new THREE.AnimationClip(c.name, end, tracks);
  }
  return out;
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
export function makeHumanOW(ow, look, shirt, cloth, female = false, seed = 0) {
  const vary = owVariation(ow, seed);
  cloth = { ...cloth, shirt: shirtTone(shirt, cloth.pants) };   // asosiy kiyim — UI rol rangi (chip tokeni), teridan uzoq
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
      if (!mats.has(o.material)) mats.set(o.material, tintMaterial(o.material, cloth, ow.partStep, vary));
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
  const H = { kind: "ow", root, model, bones, body: head, female, blinkGain: ow.blinkGain || 1, shirt: new THREE.Color(shirt), mixer: new THREE.AnimationMixer(model), actions: {}, cur: null, lod: 0, ankleH };
  // bitta klip (stulda yozish) — agents.js nomlari bilan
  const clip = ow.clips[0];
  if (clip) for (const n of ["Sitting_Idle_Loop", "Sitting_Talking_Loop", "Sitting_Typing"]) H.actions[n] = H.mixer.clipAction(clip);
  // real mocap (bo'lsa): yozish va sichqoncha — agents.js busy shularni ishlatadi, engashtirmaydi
  if (ow.mocap?.Sitting_Typing) {
    for (const [n, c] of Object.entries(ow.mocap)) H.actions[n] = H.mixer.clipAction(c);
    H.mocap = true;
  }
  H.rest = new Map(Object.values(bones).map((b) => [b, b.quaternion.clone()]));
  H.sit = sitCalibration(H);
  H.setLod = (l) => {
    l = l && lod1.length ? 1 : 0;
    if (l === H.lod) return;
    H.lod = l;
    lod0.forEach((m) => (m.visible = !l));
    lod1.forEach((m) => (m.visible = !!l));
  };
  // lid 0..1 (× blinkGain — asos ko'zi 1 da to'liq yumilmasa), brow/browIn metrda (UBC shader shkalasi, ±0.004 atrofida) → ARKit 0..1
  const set = (name, v) => { for (const m of morphs) { const i = m.morphTargetDictionary[name]; if (i !== undefined) m.morphTargetInfluences[i] = v; } };
  H.setFace = (lid, brow = 0, browIn = 0) => {
    const l = THREE.MathUtils.clamp(lid, 0, 1) * H.blinkGain;
    set("eyeBlinkLeft", l); set("eyeBlinkRight", l);
    const up = THREE.MathUtils.clamp(brow / 0.003, -1, 1), inn = THREE.MathUtils.clamp(browIn / 0.003, -1, 1);
    set("browOuterUpLeft", Math.max(0, up)); set("browOuterUpRight", Math.max(0, up));
    set("browInnerUp", Math.max(0, up, inn));
    set("browDownLeft", Math.max(0, -up, -inn)); set("browDownRight", Math.max(0, -up, -inn));
  };
  H.setShirt = (c) => {                        // UI rangi o'zgarsa (tmux @color) ko'ylak ham o'zgaradi
    H.shirt.set(c);
    const t = shirtTone(c, cloth.pants);
    for (const m of mats.values()) m.userData.u.uShirt.value.set(t);
  };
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
function tintMaterial(src, cloth, step, vary) {
  const m = src.clone();
  const u = { uShirt: { value: new THREE.Color(cloth.shirt) }, uPants: { value: new THREE.Color(cloth.pants) }, uTie: { value: new THREE.Color(cloth.tie || cloth.shirt) },
    uSkinK: { value: vary.skinK }, uHair: { value: vary.hair }, uHairRef: { value: vary.hairRef }, uGlass: { value: vary.glasses ? 1 : 0 } };
  m.userData.u = u;
  m.userData.shared = false;          // odamga xos klon — disposeHuman o'chiradi (teksturalar umumiy qoladi)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\n#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\nvarying float vPart;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvPart = floor(uv1.x * ${(1 / step).toFixed(3)} + 0.5);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uShirt, uPants, uTie, uSkinK, uHair;\nuniform float uHairRef, uGlass;\nvarying float vPart;")
      .replace("#include <map_fragment>", `#include <map_fragment>
      {
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        if (abs(vPart - 1.0) < 0.5) diffuseColor.rgb = uShirt * (0.3 + 0.8 * lum);
        else if (abs(vPart - 2.0) < 0.5) diffuseColor.rgb = uPants * (0.45 + 1.1 * lum);
        else if (abs(vPart - 8.0) < 0.5) diffuseColor.rgb = uTie * (0.35 + 0.9 * lum);
        else if (abs(vPart - 5.0) < 0.5) diffuseColor.rgb *= uSkinK;                       // teri: kanal nisbati (lab/qosh tusi saqlanadi)
        else if (abs(vPart - 4.0) < 0.5 && uHairRef > 0.0) diffuseColor.rgb = uHair * clamp(lum / uHairRef, 0.0, ${HAIR_MAX.toFixed(2)});
        else if (abs(vPart - 9.0) < 0.5 && uGlass < 0.5) discard;                            // ko'zoynaksiz variant
      }`);
  };
  m.customProgramCacheKey = () => "ow-cloth2-" + step.toFixed(5);
  return m;
}

// Asosiy kiyim rangi = UI rol rangi (core/roles.js colorOf — yorliq chipi bilan bir xil token). Teri tuslariga (CIELAB
// ΔE76 < 25) yoki shimga (< 21) yaqin bo'lsa ton (h) saqlanadi, to'yinganlik/yorqinlik eng kam o'zgarish bilan suriladi
// (masalan sariq #e5c07b → #ecbf5f). Natija keshlanadi. Tekshiruv: docs/production/ow-role-palette.md.
let SKIN_ALL = null; const skinAll = () => (SKIN_ALL ||= [...OW_SKINS, ...SKINS, ...FEMALE_SKINS]);
const SKIN_DE = 25, PANTS_DE = 21;
const toneCache = new Map();
export function shirtTone(hex, pants) {
  const key = hex + "|" + pants;
  if (toneCache.has(key)) return toneCache.get(key);
  const skins = skinAll().map(labOf), pl = pants ? labOf(pants) : null;
  const ok = (l) => skins.every((s) => dE(l, s) >= SKIN_DE) && (!pl || dE(l, pl) >= PANTS_DE);
  const [L, a, b] = labOf(hex), C = Math.hypot(a, b), h = Math.atan2(b, a);
  let best = ok([L, a, b]) ? hex : null, cost = 0;
  if (!best) {
    cost = Infinity;
    for (let dL = -30; dL <= 10; dL++) for (let i = 0; i <= 20; i++) {
      const k = 1 + i * 0.05, c = C * k, x = labToHex(L + dL, c * Math.cos(h), c * Math.sin(h)), w = Math.abs(dL) + Math.abs(c - C) * 0.5;
      if (x && w < cost && ok(labOf(x))) { cost = w; best = x; }
    }
  }
  best = best || hex;
  toneCache.set(key, best);
  return best;
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
function labOf(hex) {
  const n = parseInt(String(hex).slice(1), 16), r = lin((n >> 16 & 255) / 255), g = lin((n >> 8 & 255) / 255), b = lin((n & 255) / 255);
  const x = fLab((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = fLab(0.2126 * r + 0.7152 * g + 0.0722 * b), z = fLab((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
function labToHex(L, a, b) {
  const fy = (L + 16) / 116, inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const x = inv(fy + a / 500) * 0.95047, y = inv(fy), z = inv(fy - b / 200) * 1.08883;
  const rgb = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
  if (rgb.some((c) => c < -1e-4 || c > 1 + 1e-4)) return null;      // sRGB gamutidan tashqarida
  return "#" + rgb.map((c) => { c = Math.min(1, Math.max(0, c)); c = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(c * 255).toString(16).padStart(2, "0"); }).join("");
}

// Tashqi ko'rinish variatsiyasi (seed=role, barqaror): bir asos bir necha xodimda takrorlanganda (masalan 4 ayol — bitta
// OW6) teri tusi, soch rangi va ko'zoynak farq qiladi. null — asosning o'z rangi. Teri: maqsad/asos median rangi nisbati
// (chiziqli), soch: maqsad rang × (yorqinlik / asos median yorqinligi) — tola izi saqlanadi.
export const OW_SKINS = ["#f1cdb0", "#deb08a", "#c48b5c", "#9a6844", "#6f4a33"];
export const OW_HAIRS = [null, "#151210", "#3a2818", "#5a3820", "#6a2e1e", "#9a7448"];
// Teri: asos tusidan uzoq ton olinmaydi — to'q asosni oqartirish teksturadagi shovqin/soyani kuchaytiradi (yuz "bo'r"dek),
// shuning uchun yorqinlik nisbati SKIN_RANGE ichidagi tonlar + asosning o'zi; kanal nisbati SKIN_K bilan cheklanadi.
const SKIN_RANGE = [0.6, 1.5], SKIN_K = [0.45, 1.6], HAIR_MAX = 1.6;
export function owVariation(ow, seed) {
  const s = seed >>> 0, ref = ow.ref || {};
  const skinK = new THREE.Vector3(1, 1, 1);
  let skin = null;
  if (ref.skin) {
    const ok = OW_SKINS.filter((c) => { const r = lumOf(new THREE.Color(c)) / Math.max(1e-3, lumOf(ref.skin)); return r >= SKIN_RANGE[0] && r <= SKIN_RANGE[1]; });
    const opts = [null, ...ok];
    skin = opts[(s >>> 3) % opts.length];
    if (skin) {
      // kanal nisbati yarmi yorqinlik nisbatiga tortiladi — asos tusi (pushti/sariq) ko'p siljimaydi, asosan yorug'lik o'zgaradi
      const t = new THREE.Color(skin), L = lumOf(t) / Math.max(1e-3, lumOf(ref.skin));
      const k = (a, b) => THREE.MathUtils.clamp(0.5 * (a / Math.max(b, 1e-3)) + 0.5 * L, SKIN_K[0], SKIN_K[1]);
      skinK.set(k(t.r, ref.skin.r), k(t.g, ref.skin.g), k(t.b, ref.skin.b));
    }
  }
  const hair = OW_HAIRS[(s >>> 11) % OW_HAIRS.length];
  const h = hair && ref.hair ? new THREE.Color(hair) : null;
  return { skin, hairName: hair, skinK, hair: h || new THREE.Color(0, 0, 0), hairRef: h ? Math.max(0.004, lumOf(ref.hair)) : 0,
    glasses: ((s >>> 17) & 1) === 0 };
}
const lumOf = (c) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;

// Asos atlasidan soch (id 4) va teri (id 5) median rangi (chiziqli) — variatsiya nisbatlari uchun. Atlas 256 px'ga
// kichraytirib o'qiladi (bir marta, kit yuklanganda). Brauzer bo'lmasa (node testlari) — null, variatsiya o'chadi.
function partRefs(scene, step) {
  let map = null;
  scene.traverse((o) => { if (o.isMesh && o.material.map && !map) map = o.material.map; });
  const img = map && map.image;
  if (!img || typeof OffscreenCanvas === "undefined") return {};
  const N = 256, cv = new OffscreenCanvas(N, N), g = cv.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, N, N);
  const px = g.getImageData(0, 0, N, N).data, acc = { 4: [[], [], []], 5: [[], [], []] };
  scene.traverse((o) => {
    const a = o.isMesh && o.geometry.attributes, uv = a && a.uv, id = a && a.uv1;
    if (!uv || !id) return;
    for (let i = 0; i < uv.count; i += 3) {
      const part = Math.round(id.getX(i) / step);
      if (!acc[part]) continue;
      const x = Math.min(N - 1, Math.max(0, Math.floor(uv.getX(i) * N))), y = Math.min(N - 1, Math.max(0, Math.floor(uv.getY(i) * N)));
      const k = (y * N + x) * 4;
      for (let c = 0; c < 3; c++) acc[part][c].push(px[k + c]);
    }
  });
  const med = (v) => { if (!v.length) return null; v.sort((a, b) => a - b); return v[v.length >> 1] / 255; };
  const col = (p) => { const r = med(p[0]), gg = med(p[1]), b = med(p[2]); return r == null ? null : new THREE.Color().setRGB(r, gg, b, THREE.SRGBColorSpace); };
  return { hair: col(acc[4]), skin: col(acc[5]) };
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
  const tip = B.middle_04_leaf_l || B.middle_03_l, hand = tip ? w(B.hand_l).distanceTo(w(tip)) : 0.19;
  return { pelvisY: p.y, pelvisZ: p.z, above: PELVIS_ABOVE_SEAT, fwd: PELVIS_FWD + Math.max(0, REACH_REF - arm - hand), arm, hand };
}
