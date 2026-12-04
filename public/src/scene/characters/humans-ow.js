// Office Worker (Fab, Tony Flanagan, CC-BY; Mixamo rig, RPM ARKit yuz) — makeHuman() bilan bir xil H interfeysi.
// Suyaklar yuklashda UBC nomlariga o'tkaziladi (rig-map.js) — agents.js IK/idle/poza kodi o'zgarmaydi.
// Klip treklari ham shu nomlarga. Yuz ifodasi — ARKit morph'lar (qovoq: eyeBlink, qosh: browDown/browInnerUp/browOuterUp).
import * as THREE from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { loadGLB } from "../assets.js";
import { renameMixamo, ubcName } from "./rig-map.js";

// UBC tanasi ~1.75 m; OW ~1.85 m — bir xil stol/stul uchun kichraytiriladi
export const OW_SCALE = 0.95;
// Klipdagi o'tirish: chanoq o'rindiq tepasidan shuncha yuqorida va o'rindiq markazidan shuncha oldinda bo'lsin (m)
const PELVIS_ABOVE_SEAT = 0.085, PELVIS_FWD = -0.06;

/** GLB → kit: sahna (klonlanadi), kliplar (treklar UBC nomlarida), "o'tirish" kalibrlashi. */
export async function loadOWKit(url) {
  const g = await loadGLB(url);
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
  return { scene, clips, report };
}

/**
 * @param ow loadOWKit natijasi
 * @param look lookFor(role) — hozircha bo'y (height) ishlatiladi; kiyim/rang OW teksturasidan
 */
export function makeHumanOW(ow, look, shirt) {
  const model = SkeletonUtils.clone(ow.scene);
  const root = new THREE.Group();
  root.add(model);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const meshes = [], morphs = [];
  let head = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    meshes.push(o);
    if (o.material && o.material.name === "head") head = o;
    if (o.morphTargetDictionary) morphs.push(o);
  });
  model.scale.setScalar(OW_SCALE * (look.height || 1));
  model.updateMatrixWorld(true);
  const H = { kind: "ow", root, model, bones, body: head, female: false, shirt: new THREE.Color(shirt), mixer: new THREE.AnimationMixer(model), actions: {}, cur: null, lod: 0 };
  // bitta klip (stulda yozish) — agents.js nomlari bilan
  const clip = ow.clips[0];
  if (clip) for (const n of ["Sitting_Idle_Loop", "Sitting_Talking_Loop", "Sitting_Typing"]) H.actions[n] = H.mixer.clipAction(clip);
  H.rest = new Map(Object.values(bones).map((b) => [b, b.quaternion.clone()]));
  H.sit = sitCalibration(H);
  H.setLod = () => {};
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
  H.setShirt = (c) => { H.shirt.set(c); };     // OW kiyimi teksturali — rol rangi halqa/yorliqda
  H.setBreath = () => {};
  H.setShadow = (on) => meshes.forEach((m) => { m.castShadow = on; m.receiveShadow = true; });
  H.materials = () => [...new Set(meshes.map((m) => m.material))];
  return H;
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
  return { pelvisY: p.y, pelvisZ: p.z, above: PELVIS_ABOVE_SEAT, fwd: PELVIS_FWD };
}
