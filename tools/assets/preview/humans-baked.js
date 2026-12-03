// TEKSHIRUV UCHUN NUSXA (runtime emas): public/humans.js, faqat loadHumanKit bake qilingan formatga o'tkazilgan,
// prepBody/lengthenHair va yordamchilari olib tashlangan. humans.js'ni yangi formatga o'tkazish uchun namuna
// (docs/build-additions.md §Odamlar). preview/*.html import map orqali ../public/humans.js o'rniga shuni yuklaydi.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

// O'tirish animatsiyasida chanoq ildizdan 0.33 m orqada va stul o'rindig'i ~7 sm balandroq
export const SIT_BACK = 0.331, SIT_LIFT = 0.07;
export const WALK_SPEED = 1.45;   // Walk_Loop qadamiga mos (m/s)

// base — public/models/humans/; lod 1 — uzoq kadr uchun soddalashtirilgan tana/soch (anims umumiy)
export async function loadHumanKit(_legacyBase, { lod = +(new URLSearchParams(location.search).get("lod") || 0), base = "/public/models/humans/" } = {}) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const sfx = lod ? "_lod1" : "";
  const [m, f, h, a] = await Promise.all([`male${sfx}`, `female${sfx}`, `hair${sfx}`, "anims"].map((n) => loader.loadAsync(`${base}${n}.glb`)));
  const kit = { male: useBaked(m.scene), female: useBaked(f.scene), hair: {}, clips: {} };
  h.scene.traverse((o) => { if (o.isSkinnedMesh) kit.hair[o.name] = o; });
  for (const c of a.animations) kit.clips[c.name] = c;
  return kit;
}

// Bake qilingan tana: COLOR_0 = kiyim ulushlari (x ko'ylak, y shim, z tufli) → aCloth; vertex rang sifatida ishlatilmaydi.
// Ko'ylak/shim tana primitive'ining ichida (alohida shell mesh yo'q). Node extras { body: true } → userData.body.
function useBaked(scene) {
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || !o.userData.body) return;
    const g = o.geometry;
    g.setAttribute("aCloth", g.getAttribute("color"));
    g.deleteAttribute("color");
    o.material.vertexColors = false;
  });
  return scene;
}

function clothMaterial(src, look, shirt, female) {
  const m = src.clone();
  const u = {
    uShirt: { value: new THREE.Color(shirt) },
    uPants: { value: new THREE.Color(look.pants || "#2b2f3a") },
    uShoes: { value: new THREE.Color("#1b1b20") },
    uSkin: { value: new THREE.Color(look.skin || "#d9a77c") },
    // teksturaning o'rtacha (chiziqli) rangi: ayollarda aniq o'lchangan — teri berilgan rangda chiqadi
    uSkinRef: { value: female ? new THREE.Vector3(0.37, 0.2, 0.1) : new THREE.Vector3(0.8, 0.6, 0.47) },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aCloth;\nvarying vec3 vCloth;\nvarying vec3 vObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCloth = aCloth;\nvObj = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uShirt, uPants, uShoes, uSkin, uSkinRef;\nvarying vec3 vCloth;\nvarying vec3 vObj;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float clothAmt = clamp(vCloth.x + vCloth.y + vCloth.z, 0.0, 1.0);
        vec3 cw = pow(vCloth / max(clothAmt, 1e-3), vec3(6.0));   // chegaralar keskin (kamar, yeng uchi)
        cw /= max(cw.x + cw.y + cw.z, 1e-4);
        // mato: mayda to'qima va choklar uchun sezilar-sezilmas shovqin
        float weave = 0.93 + 0.07 * fract(sin(dot(floor(vObj * 260.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vec3 clothCol = (uShirt * cw.x + uPants * cw.y + uShoes * cw.z) * weave;
        vec3 skinCol = diffuseColor.rgb * uSkin / uSkinRef;
        // choklar: yoqa, yeng uchi, kamar, pocha — kiyim chegarasida to'qroq tasma (kiyim terida "bo'yalgan"dek ko'rinmasin)
        float edge = smoothstep(0.5, 0.6, clothAmt) * (1.0 - smoothstep(0.62, 0.82, clothAmt));
        float waist = 1.0 - abs(cw.x - cw.y) * 1.0;
        clothCol *= 1.0 - 0.38 * edge - 0.3 * smoothstep(0.55, 0.95, waist) * step(0.6, clothAmt);
        diffuseColor.rgb = mix(skinCol, clothCol, smoothstep(0.42, 0.58, clothAmt));
        vec3 skinGlow = skinCol * 0.10 * (1.0 - smoothstep(0.42, 0.58, clothAmt));   // terining yorug'lik o'tkazishi (soyada qoraymasin)`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += skinGlow;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, smoothstep(0.35, 0.65, clamp(vCloth.x + vCloth.y + vCloth.z, 0.0, 1.0)));")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, smoothstep(0.35, 0.65, clamp(vCloth.x + vCloth.y + vCloth.z, 0.0, 1.0))));");
  };
  m.customProgramCacheKey = () => "office-cloth-v4";
  return m;
}

// ---------- odam ----------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const FINGERS = ["index", "middle", "ring", "pinky"];

export function makeHuman(kit, look, shirt, seed = 0) {
  const female = look.style === "long" || look.style === "bun";
  const model = SkeletonUtils.clone(female ? kit.female : kit.male);
  const root = new THREE.Group();
  root.add(model);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  let body = null;
  const shells = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;   // skinned mesh chegarasi bind pozadan olinadi — o'tirganda kesilib qolmasin
    if (o.userData.shell) shells.push(o);
    else if (o.userData.body) { body = o; o.material = clothMaterial(o.material, look, shirt, female); }
    else if (/Hair/.test(o.material.name)) { o.material = o.material.clone(); o.material.color.set(look.hair || "#2b1d14").multiplyScalar(2.1); }
  });
  for (const sh of shells) sh.material = body.material;
  // soch turmagi (va soqol) — skelet suyaklariga nom bo'yicha ulanadi
  const hairName = female ? "Hair_Long" : (seed % 3 === 0 ? "Hair_Buzzed" : "Hair_SimpleParted");
  const extras = [hairName];
  if ((look.acc || []).includes("beard")) extras.push("Hair_Beard");
  for (const name of extras) {
    const src = kit.hair[name];
    if (!src) continue;
    const mapped = src.skeleton.bones.map((b) => bones[b.name] || bones[b.name.replace(/_\d+$/, "")] || bones.Head);
    const mesh = new THREE.SkinnedMesh(src.geometry, src.material.clone());
    mesh.material.color.set(look.hair || "#2b1d14").multiplyScalar(2.1);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(new THREE.Skeleton(mapped, src.skeleton.boneInverses), src.bindMatrix);
    body.parent.add(mesh);
  }
  model.updateMatrixWorld(true);
  const H = { root, model, bones, body, female, shirt: body.material.userData.u.uShirt.value, mixer: new THREE.AnimationMixer(model), actions: {}, cur: null, human: true };
  for (const [n, c] of Object.entries(kit.clips)) H.actions[n] = H.mixer.clipAction(c);
  H.rest = new Map(Object.values(bones).map((b) => [b, b.quaternion.clone()]));   // bog'lanish pozasi (barmoqlar tekis)
  // bind pozada (T-poza) model o'qlariga tekislab, suyakka qattiq biriktirish
  H.attach = (boneName, obj, x, y, z) => {
    const b = bones[boneName];
    model.updateMatrixWorld(true);
    obj.position.copy(b.worldToLocal(_v1.set(x, y, z).applyMatrix4(root.matrixWorld)));
    b.getWorldQuaternion(_q1).invert();
    obj.quaternion.copy(_q1.multiply(root.getWorldQuaternion(_q2)));
    b.add(obj);
    return obj;
  };
  H.handPos = (side) => bones["hand_" + side].getWorldPosition(new THREE.Vector3());
  return H;
}

// Animatsiyani almashtirish (silliq o'tish bilan)
export function play(H, name, fade = 0.35, timeScale = 1) {
  const a = H.actions[name];
  if (!a) return;
  a.timeScale = timeScale;
  if (H.cur === a) return;
  a.reset().setEffectiveWeight(1).fadeIn(fade).play();
  if (H.cur) H.cur.fadeOut(fade);
  H.cur = a;
  H.curName = name;
}

// Animatsiyani yangilash. MUHIM: AnimationMixer qiymati o'zgarmagan suyakni qayta yozmaydi (o'tirganda bel, bosh
// qimirlamaydi) — shuning uchun oldingi kadrdagi IK/engashish tuzatishlari ustma-ust yig'ilib, odam "pirildoq"
// bo'lib aylanib ketadi. Har kadr boshida suyaklarni animatsiya holatiga qaytaramiz.
export function updateAnim(H, dt) {
  if (H.base) H.base.forEach(([q, p], b) => { b.quaternion.copy(q); b.position.copy(p); });
  H.mixer.update(dt);
  if (!H.base) H.base = new Map(Object.values(H.bones).map((b) => [b, [b.quaternion.clone(), b.position.clone()]]));
  else H.base.forEach(([q, p], b) => { q.copy(b.quaternion); p.copy(b.position); });
  // yelka torroq (superqahramon emas): qo'l bo'g'imi o'mrov suyagiga yaqinroq
  for (const s of ["l", "r"]) H.bones["upperarm_" + s].position.multiplyScalar(H.female ? 0.8 : 0.9);
}

// Suyakni dunyo koordinatalarida aylantirish
const _rq1 = new THREE.Quaternion(), _rq2 = new THREE.Quaternion();   // faqat rotateWorld uchun (q bilan aralashmasin)
// Yurishda butun gavda: qo'llar kengroq silkinadi (qarama-qarshi oyoq bilan), yelkalar qadam bilan ozgina buriladi,
// bosh oldinga qarab qoladi, mushtlar bo'shashadi. s ∈ [-1, 1] — chap oyoq oldinda bo'lsa musbat.
export function walkSway(H, s) {
  const side = _v1.set(1, 0, 0).applyQuaternion(H.root.quaternion), up = _v2.set(0, 1, 0);
  rotateWorld(H.bones.upperarm_r, _q1.setFromAxisAngle(side, -0.32 * s));
  rotateWorld(H.bones.upperarm_l, _q1.setFromAxisAngle(side, 0.32 * s));
  // oldinga ketgan qo'l tirsakda biroz bukiladi
  rotateWorld(H.bones.lowerarm_r, _q1.setFromAxisAngle(side, -0.25 * Math.max(0, s)));
  rotateWorld(H.bones.lowerarm_l, _q1.setFromAxisAngle(side, -0.25 * Math.max(0, -s)));
  rotateWorld(H.bones.spine_02, _q1.setFromAxisAngle(up, 0.05 * s));
  rotateWorld(H.bones.spine_03, _q1.setFromAxisAngle(up, 0.07 * s));
  rotateWorld(H.bones.neck_01, _q1.setFromAxisAngle(up, -0.1 * s));
  // animatsiyada barmoqlar musht — tekis holatdan boshlab yengil bukamiz (bo'shashgan qo'l)
  for (const [b, q] of H.rest) if (/^(index|middle|ring|pinky|thumb)_0[123]_/.test(b.name)) b.quaternion.copy(q);
  for (const sd of ["l", "r"]) curlFingers(H, sd, (i) => 0.45 + i * 0.12, 0.1);
}

function rotateWorld(bone, q) {
  bone.parent.getWorldQuaternion(_rq1);
  bone.getWorldQuaternion(_rq2);
  _rq2.premultiply(q);
  bone.quaternion.copy(_rq1.invert().multiply(_rq2));
  bone.updateMatrixWorld(true);
}
function wpos(b, out) { return b.getWorldPosition(out); }

// Ikki bo'g'inli IK (yelka → tirsak → bilak): bilak nishonga, tirsak "pole" tomonga qaraydi. w — ta'sir (0..1)
export function armIK(H, side, target, pole, w = 1) {
  const a = H.bones["upperarm_" + side], b = H.bones["lowerarm_" + side], c = H.bones["hand_" + side];
  const A = wpos(a, new THREE.Vector3()), B = wpos(b, new THREE.Vector3()), C = wpos(c, new THREE.Vector3());
  const T = new THREE.Vector3().lerpVectors(C, target, w);
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
  const d = Math.min(l1 + l2 - 1e-3, Math.max(0.05, A.distanceTo(T)));
  // 1) tirsakni kerakli burchakkacha bukish
  const cur = _v1.copy(A).sub(B).angleTo(_v2.copy(C).sub(B));
  const want = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
  const axis = _v3.copy(B).sub(A).cross(_v4.copy(C).sub(B));
  if (axis.lengthSq() < 1e-8) axis.copy(T).sub(A).cross(pole);
  axis.normalize();
  if (Math.abs(want - cur) > 1e-4) {
    rotateWorld(b, _q1.setFromAxisAngle(axis, cur - want));
    wpos(c, C);
    if (Math.abs(A.distanceTo(C) - d) > 0.01) {   // noto'g'ri tomonga bukilgan bo'lsa — teskarisi
      rotateWorld(b, _q1.setFromAxisAngle(axis, 2 * (want - cur)));
      wpos(c, C);
    }
  }
  // 2) butun qo'lni nishonga burish
  rotateWorld(a, _q1.setFromUnitVectors(_v1.copy(C).sub(A).normalize(), _v2.copy(T).sub(A).normalize()));
  // 3) tirsakni pole tomonga aylantirish (qo'l o'qi atrofida)
  wpos(b, B);
  const ax = _v1.copy(T).sub(A).normalize();
  const eb = _v2.copy(B).sub(A); eb.sub(_v3.copy(ax).multiplyScalar(eb.dot(ax))).normalize();
  const ep = _v3.copy(pole); ep.sub(_v4.copy(ax).multiplyScalar(ep.dot(ax))).normalize();
  if (eb.lengthSq() > 0.5 && ep.lengthSq() > 0.5) {
    let ang = eb.angleTo(ep);
    if (_v4.copy(eb).cross(ep).dot(ax) < 0) ang = -ang;
    rotateWorld(a, _q1.setFromAxisAngle(ax, ang));
  }
}

// Kaftni yo'naltirish: barmoqlar fwd tomonga, kaft ichi palm tomonga (masalan klaviaturada — pastga)
export function orientHand(H, side, fwd, palm, w = 1) {
  const h = H.bones["hand_" + side];
  const P = wpos(h, new THREE.Vector3());
  const f = wpos(H.bones["middle_01_" + side], new THREE.Vector3()).sub(P).normalize();
  _q1.setFromUnitVectors(f, _v1.copy(fwd).normalize());
  if (w < 1) _q1.slerp(_q2.identity(), 1 - w);
  rotateWorld(h, _q1);
  const n = palmNormal(H, side, P);
  const fw = wpos(H.bones["middle_01_" + side], new THREE.Vector3()).sub(P).normalize();
  const pa = _v2.copy(palm); pa.sub(_v3.copy(fw).multiplyScalar(pa.dot(fw))).normalize();
  n.sub(_v3.copy(fw).multiplyScalar(n.dot(fw))).normalize();
  let ang = n.angleTo(pa);
  if (_v4.copy(n).cross(pa).dot(fw) < 0) ang = -ang;
  rotateWorld(h, _q1.setFromAxisAngle(fw, ang * w));
}
function palmNormal(H, side, P) {
  const f = wpos(H.bones["middle_01_" + side], new THREE.Vector3()).sub(P);
  const across = wpos(H.bones["index_01_" + side], new THREE.Vector3()).sub(wpos(H.bones["pinky_01_" + side], _v4));
  return side === "l" ? f.cross(across).normalize() : across.cross(f).normalize();
}

// Barmoqlarni bukish: curl(i) — har barmoq uchun burchak (radian, 3 bo'g'inga taqsimlanadi), thumb — bosh barmoq
export function curlFingers(H, side, curl, thumb = 0.3) {
  const P = wpos(H.bones["hand_" + side], new THREE.Vector3());
  const n = palmNormal(H, side, P);
  FINGERS.forEach((name, i) => {
    const c = curl(i);
    for (let s = 1; s <= 3; s++) {
      const b = H.bones[`${name}_0${s}_${side}`];
      const B = wpos(b, new THREE.Vector3());
      const f = wpos(H.bones[`${name}_0${s + 1}${s === 3 ? "_leaf" : ""}_${side}`] || b, _v2).sub(B).normalize();
      const axis = _v3.copy(f).cross(n).normalize();
      rotateWorld(b, _q1.setFromAxisAngle(axis, c * (s === 1 ? 0.45 : 0.3)));
    }
  });
  const t = H.bones["thumb_02_" + side];
  if (t) {
    const B = wpos(t, new THREE.Vector3());
    const f = wpos(H.bones["thumb_03_" + side], _v2).sub(B).normalize();
    rotateWorld(t, _q1.setFromAxisAngle(_v3.copy(f).cross(n).normalize(), thumb));
  }
}

// Bosh (va bo'yin) nishonga qaraydi
export function lookAt(H, target, w = 0.7) {
  for (const [name, k] of [["neck_01", 0.4], ["Head", 0.6]]) {
    const b = H.bones[name];
    const P = wpos(b, new THREE.Vector3());
    const fwd = _v1.set(0, 0, 1).applyQuaternion(H.root.quaternion);
    // boshning hozirgi "oldi" — modelning oldi bo'yicha (bosh suyagi o'qlari noma'lum)
    const want = _v2.copy(target).sub(P).normalize();
    const cur = _v3.copy(fwd).add(_v4.set(0, want.y, 0)).normalize();
    _q1.setFromUnitVectors(cur, want);
    _q1.slerp(_q2.identity(), 1 - w * k);
    rotateWorld(b, _q1);
  }
}

// Tananing yuqori qismini oldinga engashtirish (radian)
export function leanForward(H, ang) {
  const right = _v1.set(1, 0, 0).applyQuaternion(H.root.quaternion);
  for (const [name, k] of [["spine_01", 0.3], ["spine_02", 0.4], ["spine_03", 0.3]]) rotateWorld(H.bones[name], _q1.setFromAxisAngle(right, ang * k));
}
