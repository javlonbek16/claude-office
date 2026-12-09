// Odamlar runtime'i (Quaternius, CC0) — OFFLINE BAKE qilingan GLB'lar bilan ishlaydi (tools/assets/build.mjs humans).
// Runtime'da atribut o'qish/yozish yo'q: tana shakli, kiyim shell'lari, uzun soch oldindan tayyor; faqat clone + shader.
// Bake formati (docs/build-additions.md): tana node extras {body:true}; COLOR_0 = kiyim ulushi (x ko'ylak, y shim, z tufli)
// → aCloth; LOD1 — *_lod1.glb (faqat tana + soddalashtirilgan soch, skelet nomlari bir xil).
// Animatsiya yordamchilari (IK, barmoq, qarash, engashish) eski public/humans.js dan o'zgarishsiz ko'chirilgan.
import * as THREE from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { loadGLB } from "../assets.js";
import { addAccessories } from "./accessories.js";

// O'tirish animatsiyasida chanoq ildizdan 0.33 m orqada va stul o'rindig'i ~7 sm balandroq
export const SIT_BACK = 0.331, SIT_LIFT = 0.07;

function useBaked(scene) {
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (!o.userData.body && /Superhero/i.test(o.material.name)) o.userData.body = true;
    if (!o.userData.body) return;
    const g = o.geometry;
    if (g.getAttribute("color") && !g.getAttribute("aCloth")) { g.setAttribute("aCloth", g.getAttribute("color")); g.deleteAttribute("color"); }
    o.material.vertexColors = false;
  });
  return scene;
}

/**
 * @param {string} base — ".../models/humans/"
 * @param {{mocap?: string}} [opt] — mocap — real yozish/sichqoncha kliplari GLB'i (rohr-mocap paketi, UBC skeletida);
 *   yuklanmasa xodim eski usulda (idle klip + engashish) yozadi
 */
export async function loadHumanKit(base, onProgress, { mocap } = {}) {
  let done = 0;
  const tick = (p) => p.then((x) => { onProgress && onProgress(++done, 7); return x; });
  const mp = mocap ? loadGLB(mocap).catch((err) => { console.warn("[scene] mocap kliplari yuklanmadi — yozish eski usulda", err); return null; }) : null;
  const [m, f, h, a] = await Promise.all(["male", "female", "hair", "anims"].map((n) => tick(loadGLB(`${base}${n}.glb`))));
  const kit = { male: useBaked(m.scene), female: useBaked(f.scene), hair: {}, clips: {}, lod: null };
  h.scene.traverse((o) => { if (o.isSkinnedMesh) kit.hair[o.name] = o; });
  for (const c of a.animations) kit.clips[c.name] = c;
  for (const c of (await mp)?.animations || []) kit.clips[c.name] = c;
  // LOD1 ixtiyoriy: bo'lmasa odamlar doim LOD0 da
  try {
    const [lm, lf, lh] = await Promise.all(["male_lod1", "female_lod1", "hair_lod1"].map((n) => tick(loadGLB(`${base}${n}.glb`))));
    const body = (s) => { let b = null; useBaked(s).traverse((o) => { if (o.isSkinnedMesh && o.userData.body) b = o; }); return b; };
    kit.lod = { male: body(lm.scene), female: body(lf.scene), hair: {} };
    lh.scene.traverse((o) => { if (o.isSkinnedMesh) kit.lod.hair[o.name] = o; });
  } catch (err) { console.warn("[scene] odam LOD1 yuklanmadi — faqat LOD0", err); }
  kit.garments = await loadGarments(base);
  return kit;
}

// Kiyim turlari (look.outfit): bitta tana qobig'ida shader zonalari bilan — yangi geometriya/draw call yo'q.
// Zonalar bind pozadan (T-poza, metr, +z — old): qo'l |x| > 0.19, bo'yin asosi va bel balandligi jinsga qarab (uG).
export const OUTFITS = { sweater: 0, tshirt: 1, shirt: 2, blazer: 3, hoodie: 4 };
// Tana shakli va nafas — tana ham, ustidagi kiyim (garment) ham bir xil siljiydi (kiyim tanaga kirib qolmasin)
const BODY_VS = `
        // tana shakli va nafas: bind pozada normal bo'yicha (skinning'dan oldin) — kiyim qobig'i ham birga siljiydi
        float arm = smoothstep(0.17, 0.22, abs(position.x)) * step(uG.x - 0.3, position.y);
        float torso = (1.0 - arm) * smoothstep(0.8, 0.9, position.y) * (1.0 - smoothstep(uG.x - 0.02, uG.x + 0.03, position.y));
        float thigh = (1.0 - arm) * smoothstep(0.5, 0.6, position.y) * (1.0 - smoothstep(0.85, 0.95, position.y));
        float upper = arm * (1.0 - smoothstep(0.4, 0.62, abs(position.x)));
        float belly = torso * smoothstep(0.0, 0.07, position.z) * exp(-pow((position.y - uG.y - 0.13) / 0.13, 2.0)) * (1.0 - 0.6 * uG.w);
        float chest = torso * smoothstep(uG.y + 0.18, uG.y + 0.3, position.y) * (1.0 - smoothstep(uG.x - 0.1, uG.x - 0.02, position.y));
        transformed += normal * (uBuild * (0.55 * torso + 0.45 * upper + 0.5 * thigh + 1.5 * belly) + uBreath * chest);`;
const GEO = { male: [1.535, 1.0, 0.34, 0], female: [1.487, 0.97, 0.29, 1] };   // bo'yin asosi y, bel y, kalta yeng uchi |x|, ayol
const GEO2 = { male: [0.706, 0.108, 0.463, 0], female: [0.641, 0.094, 0.392, 0] };   // bilak |x|, tufli yuqori cheti y, tirsak |x|

// Kontrast: sukut kamerada (~30–70 px) ko'ylak teridan, shim ko'ylakdan ajralib tursin. Rol rangi (tani) saqlanadi —
// faqat yorug'ligi siljiydi: teriga yaqin ton (masalan clay #F0916B) chuqurroq qilinadi.
const _hs = {}, _hk = {};
/** Bir nechta OW asosi bo'lsa xodimga seed (rol xeshi) bo'yicha — har yuklashda bir xil */
export const owBaseFor = (bases, seed) => bases[(seed >>> 7) % bases.length];
export function clothTones(shirt, skin, pants) {
  const S = new THREE.Color(shirt), K = new THREE.Color(skin || "#d9a77c"), P = new THREE.Color(pants || "#2b2f3a");
  // 30 px'da pastel rol ranglari och-bej pol/stol bilan aralashib ketadi: ton saqlanadi, to'yinganlik oshadi, yorug'lik o'rtaga tushadi
  S.getHSL(_hs);
  if (_hs.s > 0.08) S.setHSL(_hs.h, Math.min(0.85, _hs.s * 1.1 + 0.1), THREE.MathUtils.clamp(_hs.l * 0.8, 0.25, 0.56));
  S.getHSL(_hs); K.getHSL(_hk);
  const dh = Math.min(Math.abs(_hs.h - _hk.h), 1 - Math.abs(_hs.h - _hk.h));
  if (dh < 0.07 && _hs.s > 0.15 && Math.abs(_hs.l - _hk.l) < 0.22) S.setHSL(_hs.h, Math.min(1, _hs.s * 1.1), Math.max(0.16, _hk.l - 0.3));
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;   // chiziqli
  if (Math.abs(lum(S) - lum(P)) < 0.05) P.multiplyScalar(lum(S) > 0.08 ? 0.45 : 3.2);
  return { shirt: S, pants: P };
}

// Kiyim geometriyasi (Reliz E, TA-2 bake): humans/looks.json → { genders: { male|female: { file, items: { id: { slot, cull, keepFrontV, with } } } } }.
// Har item — tana skeletiga nom bo'yicha bog'lanadigan SkinnedMesh (+ "<id>_lod1"); COLOR_0: r asosiy mato, g aksent, b oq detal.
async function loadGarments(base) {
  let cat;
  try { const r = await fetch(`${base}looks.json`); if (!r.ok) return null; cat = await r.json(); } catch { return null; }
  const out = {};
  for (const [sex, c] of Object.entries(cat.genders || {})) {
    try {
      const g = await loadGLB(base + c.file), meshes = {};
      g.scene.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        const geo = o.geometry;
        if (geo.getAttribute("color") && !geo.getAttribute("aGar")) { geo.setAttribute("aGar", geo.getAttribute("color")); geo.deleteAttribute("color"); }
        meshes[o.name] = o;
      });
      out[sex] = { items: {}, lm: c.landmarks || {}, hair: {} };
      for (const [id, it] of Object.entries(c.items)) if (meshes[id]) out[sex].items[id] = { ...it, mesh: meshes[id], lod1: meshes[id + "_lod1"] || null };
      if (c.hair) {
        const hg = await loadGLB(base + c.hair.file), hm = {};
        hg.scene.traverse((o) => {
          if (!o.isSkinnedMesh && !o.isMesh) return;
          const geo = o.geometry;
          if (geo.getAttribute("color") && !geo.getAttribute("aGar")) { geo.setAttribute("aGar", geo.getAttribute("color")); geo.deleteAttribute("color"); }
          hm[o.name] = o;
        });
        for (const st of c.hair.styles || []) if (hm[st]) out[sex].hair[st] = { mesh: hm[st], lod1: hm[st + "_lod1"] || null };
      }
    } catch (err) { console.warn("[scene] kiyim yuklanmadi:", sex, err); }
  }
  return out;
}

// Kiyim ostidagi qobiq uchburchaklari indeksdan olib tashlanadi (3 uchi ham yashirin bo'lsa) — GPU ularni umuman chizmaydi.
// Mantiq fragment shader'dagi discard bilan bir xil (qisman yashirin uchburchaklarni shader kesadi). Atributlar umumiy, faqat
// indeks yangi; jins/LOD/niqob bo'yicha keshlanadi.
const _cullCache = new Map();
function cullGeometry(geo, P) {
  const key = geo.uuid + "|" + P.key;
  if (_cullCache.has(key)) return _cullCache.get(key);
  const pos = geo.getAttribute("position"), cl = geo.getAttribute("aCloth"), idx = geo.index;
  if (!cl || !idx) return geo;
  const n = pos.count, hid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ax = Math.abs(x);
    const arm = ax > 0.2 && y > P.neckY - 0.3;
    let h = false;
    if (cl.getX(i) >= 0.5 && P.top) {
      const inSh = y > P.waistY && y < P.neckY - 0.028 * (z > 0.05 ? 1 : 0) && (!arm || ax < P.sleeveX);
      const frontV = z >= 0 && y >= P.neckY - 0.5 && ax <= 0.02 + (y - P.neckY + 0.5) * 0.22;
      const neckKeep = y >= P.neckCullY && ax <= P.neckHalfW;
      h = inSh && !(P.keepV && frontV) && !neckKeep;
    }
    if (!h && cl.getY(i) >= 0.5 && P.pants) h = true;
    if (!h && cl.getZ(i) >= 0.5 && P.shoes) h = true;
    hid[i] = h ? 1 : 0;
  }
  const src = idx.array, out = [];
  for (let f = 0; f < src.length; f += 3) if (!(hid[src[f]] && hid[src[f + 1]] && hid[src[f + 2]])) out.push(src[f], src[f + 1], src[f + 2]);
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1));
  g.boundingSphere = geo.boundingSphere; g.boundingBox = geo.boundingBox;
  _cullCache.set(key, g);
  return g;
}

// outfit → kiyim geometriyasi (bo'lsa). Qolgan turlar tana qobig'ida shader bilan.
const OUTFIT_GARMENTS = {
  tshirt: ["top_tee", "pants"], shirt: ["top_long", "collar_shirt", "pants"], sweater: ["top_long", "collar_shirt", "pants"],
  blazer: ["top_blazer", "collar_shirt", "pants"], hoodie: ["top_hoodie", "hood_hoodie", "pants"],
};
const SNEAKER = (c) => new THREE.Color(c || "#000").getHSL({}).l > 0.6;

function garmentMaterial(src, cols, look, female) {
  const m = src.clone();
  m.vertexColors = false; m.map = null; m.color.set("#ffffff"); m.roughness = 0.86; m.metalness = 0;
  m.side = THREE.DoubleSide;
  const u = {
    uMain: { value: cols.main }, uAccent: { value: cols.accent }, uDetail: { value: cols.detail },
    uBuild: { value: look.build || 0 }, uBreath: { value: 0 },
    uG: { value: new THREE.Vector4(...(female ? GEO.female : GEO.male)) },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aGar;\nvarying vec3 vGar;\nvarying vec3 vObj;\nuniform float uBuild, uBreath;\nuniform vec4 uG;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vGar = aGar; vObj = position;
        ${BODY_VS}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uMain, uAccent, uDetail;\nvarying vec3 vGar;\nvarying vec3 vObj;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        vec3 gw = vGar / max(vGar.r + vGar.g + vGar.b, 1e-3);
        float weave = 0.93 + 0.07 * fract(sin(dot(floor(vObj * 260.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        diffuseColor.rgb = (uMain * gw.r + uAccent * gw.g + uDetail * gw.b) * weave;`);
  };
  m.customProgramCacheKey = () => "office-garment-v1";
  return m;
}

// Yangi sochlar (TA-2): rang = tint × (0.62 + 0.38 × COLOR_0.g) — tola izi; COLOR_0.b > 0.5 — rezinka (to'q)
function hairMaterial(src, tint) {
  const m = src.clone();
  m.vertexColors = false; m.map = null; m.color.set("#ffffff"); m.roughness = 0.62; m.metalness = 0; m.side = THREE.DoubleSide;
  const u = { uTint: { value: new THREE.Color(tint || "#2b1d14") } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aGar;\nvarying vec3 vGar;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGar = aGar;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uTint;\nvarying vec3 vGar;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        diffuseColor.rgb = mix(uTint * (0.62 + 0.38 * vGar.g), vec3(0.06), step(0.5, vGar.b));`);
  };
  m.customProgramCacheKey = () => "office-hair-v1";
  return m;
}

// UBC sochi (Buzzed, SimpleParted, Long, Buns, soqol) bosh terisiga juda yaqin yupqa qobiq: tepada va chakkada teri undan bir
// necha mm chiqib turadi — yaqin kadrda qora sochda teri rangidagi "teshik" dog'lar. Qobiq skinning'dan keyin normal bo'ylab
// HAIR_INFLATE (m, dunyo) tashqariga suriladi (modelMatrix masshtabi hisobga olinadi; gltfpack lokal birligi metr emas).
export const HAIR_INFLATE = 0.003;   // 2 mm da dog'lar yo'qoladi (qa-v8-110 yaqin kadr), 1 mm zaxira
export function inflateHair(m, d = HAIR_INFLATE) {
  const u = { uInflate: { value: d } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uInflate;")
      .replace("#include <skinning_vertex>", "#include <skinning_vertex>\ntransformed += normalize(objectNormal) * (uInflate / length(modelMatrix[0].xyz));");
  };
  m.customProgramCacheKey = () => "office-ubc-hair-v1";
  m.userData.inflate = u.uInflate;
  return m;
}

function clothMaterial(src, look, shirt, female) {
  const m = src.clone();
  const tones = clothTones(shirt, look.skin, look.pants);
  const u = {
    uShirt: { value: tones.shirt },
    uPants: { value: tones.pants },
    uShoes: { value: new THREE.Color(look.shoes || "#1b1b20") },
    uInner: { value: new THREE.Color(look.inner || "#eef0f2") },     // kurtka/sviter ostidagi ko'ylak
    uTie: { value: new THREE.Color(look.tie || "#000000") },          // qora = galstuk yo'q
    uOutfit: { value: OUTFITS[look.outfit] ?? 0 },
    uBuild: { value: look.build || 0 },                               // to'lalik, metr (normal bo'yicha): −0.006…+0.02
    uBreath: { value: 0 },
    uG: { value: new THREE.Vector4(...(female ? GEO.female : GEO.male)) },
    uG2: { value: new THREE.Vector4(...(female ? GEO2.female : GEO2.male)) },
    uHide: { value: new THREE.Vector4(0, 0, 0, 0) },
    uNeck: { value: new THREE.Vector2(9, 0) },          // bo'yin oldidagi teri: y ≥ neckCullY va |x| ≤ neckHalfW qoladi (TA-2 landmarks)   // kiyim geometriyasi ostidagi qobiq: x ko'ylak, y shim, z tufli, w — old V saqlansin
    uSkin: { value: new THREE.Color(look.skin || "#d9a77c") },
    // teksturaning o'rtacha (chiziqli) rangi: ayollarda aniq o'lchangan — teri berilgan rangda chiqadi
    uSkinRef: { value: new THREE.Vector3(...SKIN_REF[female ? "female" : "male"]) },
    // ko'z atrofidagi teksturadagi makiyaj (ayol UBC: ko'kimtir-kulrang soya) teri tusiga — makeHuman ko'z mesh'idan to'ldiradi
    uEyeC: { value: new THREE.Vector4(0, 0, 0, 0) },        // |x| markaz, y, old chegara z, radius (0 — o'chiq)
    uEyeSkin: { value: new THREE.Vector3(...EYE_SKIN[female ? "female" : "male"]) },
    uEyeTint: { value: female ? 1 : 0 },                   // soyani teri tusiga (faqat ayol teksturasida makiyaj bor)
    uLid: { value: 0 },                                    // ko'z materiali bilan umumiy obyekt (makeHuman)
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aCloth;\nvarying vec3 vCloth;\nvarying vec3 vObj;\nuniform float uBuild, uBreath;\nuniform vec4 uG;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vCloth = aCloth;
        vObj = position;
        ${BODY_VS}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uShirt, uPants, uShoes, uSkin, uSkinRef, uInner, uTie, uEyeSkin;\nuniform float uOutfit, uEyeTint, uLid;\nuniform vec4 uG, uG2, uHide, uEyeC;\nuniform vec2 uNeck;\nvarying vec3 vCloth;\nvarying vec3 vObj;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float eyeRim = 0.0;
        if (uEyeC.w > 0.0) {   // ko'z kosasi (ayol): teksturadagi soya (ko'kimtir-kulrang, to'q) — teri tusi, to'q joylar teriga yaqinlashadi
          vec2 dq = vec2((abs(vObj.x) - uEyeC.x) / (uEyeC.w * 2.1), (vObj.y - uEyeC.y - uEyeC.w * 0.35) / (uEyeC.w * 1.6));
          float zone = (1.0 - smoothstep(0.7, 1.0, length(dq))) * step(uEyeC.z, vObj.z);
          float sl = dot(uEyeSkin, vec3(0.299, 0.587, 0.114)), l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, uEyeSkin / sl * mix(l, max(l, sl), 0.75), zone * uEyeTint);
          // yumuqda ko'z teshigi cheti (pastki qovoqning och "suv qatlami") yumuq qovoq atrofida oq halqa bo'lib qolardi —
          // teri tusi, yorqinligi teridan oshmaydi (uyg'oqda tegilmaydi)
          vec2 dr = vec2((abs(vObj.x) - uEyeC.x) / (uEyeC.w * 1.75), (vObj.y - uEyeC.y) / (uEyeC.w * 1.25));
          eyeRim = smoothstep(0.55, 0.8, uLid) * (1.0 - smoothstep(0.75, 1.0, length(dr))) * step(uEyeC.z - uEyeC.w * 2.5, vObj.z);   // kosa ichki devori chuqurroq
          l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, uEyeSkin / sl * min(l, sl * 1.1), eyeRim);
        }
        // Kiyim chegaralari ANALITIK (bind poza chiziqlari, fwidth bilan silliq): yoqa, yeng uchi, kamar, pocha.
        // Qobiqning geometrik (tishli) cheti chiziqdan tashqarida qoladi va teri/shim rangiga bo'yaladi — "yirtiq" ko'rinmaydi.
        float isT = 1.0 - step(0.5, abs(uOutfit - 1.0)), isShirt = 1.0 - step(0.5, abs(uOutfit - 2.0)), isBlazer = 1.0 - step(0.5, abs(uOutfit - 3.0));
        float isSweater = 1.0 - step(0.5, uOutfit);
        float ax = abs(vObj.x), armF = smoothstep(0.17, 0.22, ax) * step(uG.x - 0.3, vObj.y);
        float aaY = fwidth(vObj.y) * 1.2 + 1e-4, aaX = fwidth(ax) * 1.2 + 1e-4;
        float neckY = uG.x - 0.028 * smoothstep(0.02, 0.08, vObj.z) * (1.0 - smoothstep(0.03, 0.09, ax));   // old tomonda yoqa pastroq
        float sleeveX = mix(uG2.x - 0.022, uG.z, isT);                                                        // uzun yeng — bilakdan 2 sm yuqori
        float sh = smoothstep(uG.y - aaY, uG.y + aaY, vObj.y) * (1.0 - smoothstep(neckY - aaY, neckY + aaY, vObj.y));
        sh *= mix(1.0, 1.0 - smoothstep(sleeveX - aaX, sleeveX + aaX, ax), armF);
        float shoeK = 1.0 - smoothstep(uG2.y - aaY, uG2.y + aaY, vObj.y);
        float pa = (1.0 - smoothstep(uG.y - aaY, uG.y + aaY, vObj.y)) * (1.0 - shoeK);
        vec3 cw = vec3(sh, pa, shoeK);
        // ustida kiyim geometriyasi bo'lsa qobiq faqat kiyim zonasida yashiriladi (futbolkada bilak terisi qobiqda qoladi);
        // blazer: old V'da ichki ko'ylak qoladi
        {
          float frontV = step(0.0, vObj.z) * step(uG.x - 0.5, vObj.y) * step(abs(vObj.x), 0.02 + (vObj.y - uG.x + 0.5) * 0.22);
          vec3 shellOf = step(vec3(0.5), vCloth);
          float neckKeep = step(uNeck.x, vObj.y) * step(ax, uNeck.y);
          float hideK = (shellOf.x * uHide.x * step(0.5, sh) * (1.0 - uHide.w * frontV) * (1.0 - neckKeep) + shellOf.y * uHide.y + shellOf.z * uHide.z * step(0.5, shoeK + pa));
          if (hideK > 0.5) discard;
        }
        float clothAmt = clamp(sh + pa + shoeK, 0.0, 1.0);
        cw /= max(clothAmt, 1e-4);
        float band = 0.0;   // choklar: chegaradan ichkarida 6–8 mm to'qroq tasma
        band += sh * (1.0 - smoothstep(0.0, 0.008, neckY - vObj.y));
        band += sh * armF * (1.0 - smoothstep(0.0, mix(0.01, 0.018, isT), sleeveX - ax));
        band += pa * (1.0 - smoothstep(0.0, 0.014, uG.y - vObj.y)) * 1.4 * (1.0 - isSweater * 0.5);   // kamar
        band += pa * (1.0 - smoothstep(0.0, 0.01, vObj.y - uG2.y));
        // old tomondagi V: kurtka (keng, ichida ko'ylak + galstuk), sviter (tor, ko'ylak yoqasi), ko'ylak (yoqa)
        float front = smoothstep(0.0, 0.03, vObj.z) * (1.0 - armF);
        float vBot = uG.x - mix(0.07, 0.3, isBlazer);
        float vHalf = (vObj.y - vBot) * mix(0.55, 0.24, isBlazer) + 0.003;
        float inV = front * step(vBot, vObj.y) * step(vObj.y, uG.x + 0.01) * (1.0 - smoothstep(vHalf - 0.0015, vHalf + 0.0015, ax)) * (isBlazer + isSweater) * cw.x;
        float lapel = front * step(vBot, vObj.y) * step(vObj.y, uG.x) * (1.0 - smoothstep(0.004, 0.016, ax - vHalf)) * step(vHalf, ax) * isBlazer * cw.x;
        float tie = inV * isBlazer * step(0.05, dot(uTie, vec3(1.0))) * (1.0 - smoothstep(0.011, 0.015, ax + max(0.0, (vObj.y - uG.x + 0.05)) * 0.2)) * step(vObj.y, uG.x - 0.005);
        float collar = (isShirt + isSweater) * cw.x * smoothstep(uG.x - 0.045, uG.x - 0.03, vObj.y) * (1.0 - armF);
        float placket = isShirt * front * cw.x * (1.0 - smoothstep(0.003, 0.006, ax)) * step(vObj.y, uG.x - 0.03) * step(uG.y, vObj.y);
        float rib = (isSweater + isBlazer * 0.5) * cw.x * (1.0 - smoothstep(0.0, 0.035, vObj.y - uG.y - 0.01)) * step(uG.y, vObj.y);
        // mato: mayda to'qima va choklar uchun sezilar-sezilmas shovqin
        float weave = 0.93 + 0.07 * fract(sin(dot(floor(vObj * 260.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vec3 shirtCol = uShirt;
        shirtCol = mix(shirtCol, mix(uShirt, vec3(0.93), 0.65), collar * isShirt);            // ko'ylak yoqasi och
        shirtCol = mix(shirtCol, uInner, max(inV, collar * isSweater));                       // ostidagi oq ko'ylak
        // blazer geometriyasi bor: qobiqdan faqat old V ko'rinadi — u ichki ko'ylak, galstuk V tubigacha
        float garV = uHide.w * isBlazer;
        shirtCol = mix(shirtCol, uInner, garV);
        float tieG = garV * step(0.05, dot(uTie, vec3(1.0))) * step(0.0, vObj.z) * (1.0 - smoothstep(0.011, 0.015, ax + max(0.0, vObj.y - uG.x + 0.05) * 0.2)) * step(vObj.y, uG.x - 0.005) * step(uG.x - 0.45, vObj.y);
        shirtCol = mix(shirtCol, uTie, max(tie, tieG));
        shirtCol *= 1.0 - 0.35 * lapel - 0.25 * placket - 0.22 * rib;
        vec3 clothCol = (shirtCol * cw.x + uPants * cw.y + uShoes * cw.z) * weave;
        vec3 skinCol = diffuseColor.rgb * uSkin / uSkinRef;
        clothCol *= 1.0 - 0.28 * clamp(band, 0.0, 1.0);
        float clothK = smoothstep(0.42, 0.58, clothAmt);
        diffuseColor.rgb = mix(skinCol, clothCol, clothK);
        vec3 skinGlow = skinCol * 0.10 * (1.0 - clothK);   // terining yorug'lik o'tkazishi (soyada qoraymasin)`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += skinGlow;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, max(clothK, eyeRim));")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, max(clothK, eyeRim)));");
  };
  m.customProgramCacheKey = () => "office-cloth-v11";
  return m;
}

// ---------- yuz: ko'z qovog'i va qosh (morph target yo'q — shader bilan) ----------
// Ko'z: qovoq yuqoridan pastga tushadi (uLid 0 — ochiq, 1 — yumuq), qovoq = teri rangi, chetida kiprik chizig'i.
// Qosh: vertex shader'da siljish (uBrow — butun qosh yuqoriga/pastga, uBrowIn — ichki uchlari: manfiy = jiddiy/diqqat).
// Chegara qiymatlari geometriya bbox'idan (bind poza, metr) — boshqa model kelsa ham ishlaydi.
const FACE_KEY = "office-face-v2";
// Teri teksturasining o'rtacha (chiziqli) rangi: SKIN_REF — butun tana (clothMaterial: teri = tekstura × uSkin / SKIN_REF),
// EYE_SKIN — ko'z atrofi (ko'z mesh bbox'idan yuqori va pastdagi bosh cho'qqilari UV'si, 2026-12-08 o'lchangan). Qovoq rangi
// = uSkin × EYE_SKIN / SKIN_REF × LID_K — yuz bilan bir xil ton (oldin uSkin × 0.8: erkaklarda yumuq qovoq och-bej "dog'" edi).
const SKIN_REF = { male: [0.8, 0.6, 0.47], female: [0.37, 0.2, 0.1] };
const EYE_SKIN = { male: [0.285, 0.135, 0.08], female: [0.335, 0.164, 0.085] };
const LID_K = { male: 0.92, female: 1.2 };   // render bo'yicha moslangan: ayol ko'zi chuqurroq (soyada), erkakda kosa biroz soyada
function eyeMaterial(src, geo, skin, female) {
  const m = src.clone();
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const u = {
    uLid: { value: 0 },
    uEye: { value: new THREE.Vector2((bb.min.y + bb.max.y) / 2, (bb.max.y - bb.min.y) / 2) },   // markaz y, radius
    uLidCol: { value: lidColor(skin, female) },
  };
  m.userData.face = u;
  m.userData.eyeC = new THREE.Vector3(u.uEye.value.x, u.uEye.value.y, bb.max.x - u.uEye.value.y);   // kipriklar uchun: markaz y, radius, |x|
  m.userData.socket = new THREE.Vector4(bb.max.x - u.uEye.value.y, u.uEye.value.x, (bb.min.z + bb.max.z) / 2 - u.uEye.value.y, u.uEye.value.y);   // tana shaderi (uEyeC)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFace = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uLid;\nuniform vec2 uEye;\nuniform vec3 uLidCol;\nvarying vec3 vFace;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        // qovoq cheti: uLid=0 da ko'z qorachig'idan biroz yuqorida (tabiiy ochiq ko'z); pastga tushib -0.3 r da to'xtaydi —
        // yumuqda (shut) pastki qovoq ko'tarilib shu chiziqda uchrashadi: ko'z olmasi ko'rinmaydi, chokda ingichka kiprik chizig'i
        float lidY = uEye.x + uEye.y * max(mix(0.62, -1.05, uLid), -0.3);
        float lid = smoothstep(lidY - 0.0006, lidY + 0.0006, vFace.y);
        float shut = smoothstep(0.55, 0.8, uLid);
        float lower = smoothstep(uEye.x - uEye.y * 0.78, uEye.x - uEye.y * 0.92, vFace.y);   // pastki qovoq chizig'i
        float faceLid = max(max(lid, lower), shut);
        float lash = smoothstep(mix(0.0024, 0.0012, shut), 0.0, abs(vFace.y - lidY)) * (1.0 - lid * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLidCol, faceLid);
        diffuseColor.rgb *= 1.0 - 0.75 * lash;`)
      // qovoq — teri: ko'z olmasidek yaltiramaydi (aks holda yumuq ko'z oqarib "ko'r ko'z"dek ko'rinadi)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n        roughnessFactor = mix(roughnessFactor, 0.85, faceLid);")
      // ... va qorachiq normal xaritasi (halqalar) qovoq ustida ko'rinmaydi
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n        normal = normalize(mix(normal, nonPerturbedNormal, faceLid));");
  };
  m.customProgramCacheKey = () => FACE_KEY + "-eye";
  return m;
}
export function lidColor(skin, female) {
  const g = female ? "female" : "male", c = new THREE.Color(skin || "#d9a77c");
  return new THREE.Color(c.r * EYE_SKIN[g][0] / SKIN_REF[g][0], c.g * EYE_SKIN[g][1] / SKIN_REF[g][1], c.b * EYE_SKIN[g][2] / SKIN_REF[g][2]).multiplyScalar(LID_K[g]);
}
function browMaterial(m, geo) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  // mesh'da qoshdan tashqari kipriklar ham bor (alohida bo'laklar, ayollarda yuqori+pastki "bodom" qanoti bilan). Yumuqda
  // (uLid → 1) ular ochiq ko'z holatida qolib, yumuq qovoq ustida qora yoy/bo'yoqdek ko'rinardi — endi chok (cy − 0.3 r)
  // atrofiga ingichka chiziq bo'lib yig'iladi (aLash — lashAttr; uLid va uEye makeHuman'da ko'z materialidan ulanadi).
  const u = { uBrow: { value: 0 }, uBrowIn: { value: 0 }, uBrowX: { value: Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x)) },
    uLid: { value: 0 }, uEye: { value: new THREE.Vector3(0, 0, 0) } };
  m.userData.face = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aLash;\nuniform float uBrow, uBrowIn, uBrowX, uLid;\nuniform vec3 uEye;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float lashK = aLash * step(1e-5, uEye.y);
        float inner = 1.0 - smoothstep(0.15, 0.85, abs(position.x) / uBrowX);
        float bro = (uBrow + uBrowIn * inner) * (1.0 - lashK);
        transformed.y += bro;
        transformed.z += 0.25 * abs(bro);   // peshona egri — siljiganda teriga botmasin
        float shut = smoothstep(0.55, 0.8, uLid) * lashK;
        transformed.y = mix(transformed.y, uEye.x - 0.3 * uEye.y + (position.y - uEye.x) * 0.15, shut);
        transformed.x = mix(transformed.x, sign(position.x) * (uEye.z + (abs(position.x) - uEye.z) * 0.62), shut);   // qanot uchi yuzdan chiqmasin`);
  };
  m.customProgramCacheKey = () => FACE_KEY + "-brow";
  return m;
}
/**
 * UBC boshi: ko'z ostidan yonoqqa tushgan tik och chiziqlar ("ko'z yoshi" izi). Sabab — pastki qovoq chetidagi cho'qqilar
 * normali ko'z kosasi ichiga (yuqoriga) qaragan, ular esa yonoqqa uzun ingichka uchburchaklar bilan ulangan: shu normal
 * yonoq bo'ylab interpolyatsiya qilinib, qo'shni uchburchak (oddiy yonoq normali) bilan chegarada keskin chiziq beradi
 * (tekstura, normal xarita va soyada chiziq yo'q). Pastki qovoq chetidagi (ko'z markazi ostida, normali yuqoriga og'gan)
 * cho'qqilar normali ularning pastdagi (yonoq) uchburchaklari normallarining maydon og'irlikdagi o'rtachasiga almashtiriladi.
 * Kosa ichi ko'z olmasi ortida qoladi; yuzning qolgan qismi o'zgarmaydi. eyeC: (markaz y, radius, |x| markaz). Bir marta.
 * @returns almashtirilgan cho'qqilar soni
 */
export function fixLowerRimNormals(geo, eyeC) {
  if (geo.userData.rimFixed !== undefined) return geo.userData.rimFixed;
  const p = geo.attributes.position, n = geo.attributes.normal, ix = geo.index;
  if (!n || !ix || !eyeC) return (geo.userData.rimFixed = 0);
  const cy = eyeC.x, r = eyeC.y, cx = eyeC.z;
  const rim = (i) => p.getZ(i) > 0 && n.getY(i) > RIM_NY && Math.abs(Math.abs(p.getX(i)) - cx) < 1.5 * r &&
    p.getY(i) < cy - 0.2 * r && p.getY(i) > cy - 1.4 * r;
  const acc = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), f = new THREE.Vector3();
  for (let t = 0; t < ix.count; t += 3) {
    const v = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
    if (!v.some(rim)) continue;
    a.fromBufferAttribute(p, v[0]); b.fromBufferAttribute(p, v[1]); c.fromBufferAttribute(p, v[2]);
    f.subVectors(c, b).cross(a.clone().sub(b));                    // uzunligi = 2 × maydon
    if (f.y > 0) continue;                                         // kosa ichidagi (yuqoriga qaragan) yuzalar hisobga kirmaydi
    for (const i of v) if (rim(i)) (acc.get(i) || acc.set(i, new THREE.Vector3()).get(i)).add(f);
  }
  let fixed = 0;
  for (const [i, w] of acc) {
    if (w.lengthSq() < 1e-20) continue;
    w.normalize();
    n.setXYZ(i, w.x, w.y, w.z); fixed++;
  }
  if (fixed) n.needsUpdate = true;
  return (geo.userData.rimFixed = fixed);
}
const RIM_NY = 0.05;   // normal y shundan katta — kosa ichiga qaragan (yonoq normali ~0 yoki manfiy)
/** Qosh mesh'idagi kipriklarni belgilaydi (aLash = 1): bog'langan bo'lak o'rtacha y'i ko'z markazi + 0.7 r dan past bo'lsa.
 *  Bo'laklar — uchburchaklar va bir xil pozitsiyali cho'qqilar (UV choki) bo'yicha. Geometriya kit'da umumiy — bir marta. */
export function lashAttr(geo, eyeY, eyeR) {
  if (geo.attributes.aLash) return geo.attributes.aLash;
  const p = geo.attributes.position, ix = geo.index, n = p.count, par = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${p.getX(i).toFixed(5)},${p.getY(i).toFixed(5)},${p.getZ(i).toFixed(5)}`;
    if (seen.has(k)) join(i, seen.get(k)); else seen.set(k, i);
  }
  if (ix) for (let t = 0; t < ix.count; t += 3) { join(ix.getX(t), ix.getX(t + 1)); join(ix.getX(t), ix.getX(t + 2)); }
  const sum = new Map();
  for (let i = 0; i < n; i++) { const r = find(i), c = sum.get(r) || [0, 0]; c[0] += p.getY(i); c[1]++; sum.set(r, c); }
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) { const c = sum.get(find(i)); a[i] = c[0] / c[1] < eyeY + 0.7 * eyeR ? 1 : 0; }
  const attr = new THREE.BufferAttribute(a, 1);
  geo.setAttribute("aLash", attr);
  return attr;
}

// ---------- odam ----------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const FINGERS = ["index", "middle", "ring", "pinky"];

// src skinned mesh'ini (soch yoki LOD tanasi) klon skeletiga nom bo'yicha ulaydi
function bindTo(src, bones, material, parent) {
  const mapped = src.skeleton.bones.map((b) => bones[b.name] || bones[b.name.replace(/_\d+$/, "")] || bones.Head);
  const mesh = new THREE.SkinnedMesh(src.geometry, material);
  mesh.frustumCulled = false;
  mesh.bind(new THREE.Skeleton(mapped, src.skeleton.boneInverses), src.bindMatrix);
  parent.add(mesh);
  return mesh;
}

/**
 * @param kit loadHumanKit natijasi
 * @param look { style, hair, skin, pants, acc[] }
 * @param shirt ko'ylak rangi (xodimning shaxsiy rangi)
 */
export function makeHuman(kit, look, shirt, seed = 0, role = "") {
  // ow paketi: asos seed bo'yicha, kiyim ranglari rol jadvalidan (ow-roles.js, TA-2). Quruvchi kit'da keladi
  // (humans-ow.js loadOWKits → makeOW): OW kodi bu yerda statik import qilinmaydi, tijoriy build'da yo'q
  const female = look.style === "long" || look.style === "bun";
  if (kit.ow && kit.ow.length && kit.makeOW) {
    const fb = female && kit.owF && kit.owF.length;    // ayol asosi bo'lmasa — erkak asosda (rol ranglari bilan)
    return kit.makeOW(owBaseFor(fb ? kit.owF : kit.ow, seed), look, shirt, role, !!fb, seed);
  }
  const model = SkeletonUtils.clone(female ? kit.female : kit.male);
  const root = new THREE.Group();
  root.add(model);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  let body = null;
  const lod0 = [], lod1 = [], face = {};
  const hairMat = (src) => { const m = src.clone(); m.color.set(look.hair || "#2b1d14").multiplyScalar(2.1); return m; };
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;   // skinned mesh chegarasi bind pozadan olinadi — o'tirganda kesilib qolmasin
    lod0.push(o);
    const nm = o.name + " " + (o.parent ? o.parent.name : "");
    if (o.userData.body) { body = o; o.material = clothMaterial(o.material, look, shirt, female); }
    else if (/Eyes/i.test(o.material.name) || /\bEyes\b/.test(nm)) { o.material = eyeMaterial(o.material, o.geometry, look.skin, female); face.eye = o.material.userData.face; }
    else if (/Hair/.test(o.material.name)) { const bm = hairMat(o.material); bm.color.multiplyScalar(0.8); o.material = browMaterial(bm, o.geometry); face.brow = o.material.userData.face; }   // qosh sochdan biroz to'qroq   // qoshlar
  });
  const eyeM = face.eye && lod0.find((o) => o.material.userData.face === face.eye);
  const browM = face.brow && lod0.find((o) => o.material.userData.face === face.brow);
  if (eyeM && body) fixLowerRimNormals(body.geometry, eyeM.material.userData.eyeC);
  if (eyeM && browM) {                          // kipriklar qovoq bilan yumiladi
    const c = eyeM.material.userData.eyeC;
    lashAttr(browM.geometry, c.x, c.y);
    face.brow.uLid = face.eye.uLid; face.brow.uEye.value.copy(c);
  }
  if (eyeM && body) {                          // tana shaderi ko'z kosasini biladi (ayol soyasi, yumuqda ko'z teshigi cheti)
    const u = body.material.userData.u;
    u.uEyeC.value.copy(eyeM.material.userData.socket); u.uLid = face.eye.uLid;
  }
  // soch turmagi (va soqol)
  const HAIR = { parted: "Hair_SimpleParted", buzz: "Hair_Buzzed", long: "Hair_Long", bun: "Hair_Buns", bald: null };
  // yangi turmaklar (TA-2, Head'ga bog'langan): bor bo'lsa UBC sochi o'rniga
  const NEW_HAIR = { quiff: "hair_quiff", curly: "hair_curly_short", afro: "hair_afro", bob: "hair_bob", long: "hair_long", ponytail: "hair_ponytail", bunTop: "hair_bun_top" };
  let hs = look.hairStyle || (female ? (look.style === "bun" ? "bun" : "long") : (seed % 3 === 0 ? "buzz" : "parted"));
  if (!female && (look.acc || []).includes("cap") && hs !== "bald") hs = "buzz";   // kepka ostidan soch chiqmasin
  const newHair = kit.garments && kit.garments[female ? "female" : "male"] && kit.garments[female ? "female" : "male"].hair[NEW_HAIR[hs]];
  if (newHair) {
    const mat = hairMaterial(newHair.mesh.material, look.hair);
    lod0.push(bindTo(newHair.mesh, bones, mat, body.parent));
    if (newHair.lod1) lod1.push(bindTo(newHair.lod1, bones, mat, body.parent));
  }
  const extras = !newHair && HAIR[hs] ? [HAIR[hs]] : !newHair && NEW_HAIR[hs] ? [female ? "Hair_Long" : "Hair_SimpleParted"] : [];
  if ((look.acc || []).includes("beard")) extras.push("Hair_Beard");
  let hm = null;
  for (const name of extras) {
    const src = kit.hair[name];
    if (!src) continue;
    hm = hm || inflateHair(hairMat(src.material));
    lod0.push(bindTo(src, bones, hm, body.parent));
    const lsrc = kit.lod && kit.lod.hair[name];
    if (lsrc) lod1.push(bindTo(lsrc, bones, hm, body.parent));
  }
  const lsrc = kit.lod && kit.lod[female ? "female" : "male"];
  if (lsrc) lod1.unshift(bindTo(lsrc, bones, body.material, body.parent));
  // kiyim geometriyasi: LOD0 va LOD1 variantlari (LOD1 bo'lmasa LOD0 ikkalasida ko'rinadi)
  const both = [], garSet = kit.garments && kit.garments[female ? "female" : "male"], gar = garSet && garSet.items;
  if (gar) {
    const u = body.material.userData.u, sh = u.uShirt.value, inner = u.uInner.value, pants = u.uPants.value;
    const base = [...(OUTFIT_GARMENTS[look.outfit] || [])];
    if (SNEAKER(look.shoes)) base.push("shoes_sneaker");
    // katalog qoidalari: "with" — birga keladigan qismlar (pants → belt), "hideUnder" — shu ustki kiyim bo'lsa ko'rinmaydi
    const ids = [];
    for (const id of base) for (const x of [id, ...((gar[id] && gar[id].with) || [])]) if (!ids.includes(x)) ids.push(x);
    for (let i = ids.length - 1; i >= 0; i--) { const g = gar[ids[i]]; if (g && (g.hideUnder || []).some((t) => ids.includes(t))) ids.splice(i, 1); }
    if (!OUTFIT_GARMENTS[look.outfit]?.includes("collar_shirt") && ids.includes("collar_shirt")) ids.splice(ids.indexOf("collar_shirt"), 1);   // yoqa faqat outfit ro'yxatida bo'lsa
    for (const id of ids) {
      const g = gar[id];
      if (!g) continue;
      const k = (c, f) => c.clone().multiplyScalar(f);
      const cols = id === "shoes_sneaker" ? { main: new THREE.Color(look.shoes), accent: new THREE.Color("#f6f6f1"), detail: new THREE.Color("#ffffff") }
        : id === "pants" ? { main: pants, accent: k(pants, 0.8), detail: k(pants, 0.8) }
        : id === "belt" ? { main: new THREE.Color("#2a1f18"), accent: new THREE.Color("#2a1f18"), detail: new THREE.Color("#c9c9c9") }
        : id === "collar_shirt" ? (look.outfit === "shirt" ? { main: sh, accent: k(sh, 0.85), detail: sh } : { main: inner, accent: k(inner, 0.9), detail: inner })
        : { main: sh, accent: k(sh, id === "top_blazer" ? 0.72 : 0.85), detail: id === "top_blazer" ? inner : new THREE.Color("#ececec") };
      const mat = garmentMaterial(g.mesh.material, cols, look, female);
      const m0 = bindTo(g.mesh, bones, mat, body.parent);
      if (g.lod1) { lod0.push(m0); lod1.push(bindTo(g.lod1, bones, mat, body.parent)); } else both.push(m0);
      if (g.slot === "top") { u.uHide.value.x = 1; if (g.keepFrontV) u.uHide.value.w = 1; }
      if (g.slot === "bottom") u.uHide.value.y = 1;
      if (g.slot === "shoes") u.uHide.value.z = 1;
    }
    const lm = garSet.lm, H4 = u.uHide.value;
    if (lm.neckCullY) u.uNeck.value.set(lm.neckCullY, lm.neckHalfW);
    if (H4.x || H4.y || H4.z) {
      const G = female ? GEO.female : GEO.male, G2 = female ? GEO2.female : GEO2.male;
      const P = { top: !!H4.x, pants: !!H4.y, shoes: !!H4.z, keepV: !!H4.w, neckY: G[0], waistY: G[1], sleeveX: look.outfit === "tshirt" ? G[2] : G2[0] - 0.022,
        neckCullY: lm.neckCullY || 9, neckHalfW: lm.neckHalfW || 0 };
      P.key = [P.top, P.pants, P.shoes, P.keepV, P.sleeveX].join(",");
      body.geometry = cullGeometry(body.geometry, P);
      if (lod1[0] && lod1[0].material === body.material) lod1[0].geometry = cullGeometry(lod1[0].geometry, P);
    }
  }
  lod1.forEach((m) => (m.visible = false));
  model.scale.setScalar(look.height || 1);   // bo'y (0.95…1.05): o'tirgan pozada IK nishonlari o'zi moslashadi
  model.updateMatrixWorld(true);
  const H = { root, model, bones, body, female, shirt: body.material.userData.u.uShirt.value, mixer: new THREE.AnimationMixer(model), actions: {}, cur: null, lod: 0 };
  for (const [n, c] of Object.entries(kit.clips)) H.actions[n] = H.mixer.clipAction(c);
  H.mocap = !!kit.clips.Sitting_Typing;   // real mocap yozish klipi (rohr-mocap) — agents.js busy'da engashtirmaydi
  both.push(...addAccessories(H, look, body.material.userData.u.uShirt.value).meshes);
  H.rest = new Map(Object.values(bones).map((b) => [b, b.quaternion.clone()]));   // bog'lanish pozasi (barmoqlar tekis)
  H.setLod = (l) => {
    l = l && lod1.length ? 1 : 0;
    if (l === H.lod) return;
    H.lod = l;
    lod0.forEach((m) => (m.visible = !l));
    lod1.forEach((m) => (m.visible = !!l));
  };
  // yuz ifodasi (LOD0 da ko'rinadi): lid 0..1, brow/browIn metrda (±0.004 atrofida)
  H.setFace = (lid, brow = 0, browIn = 0) => {
    if (face.eye) face.eye.uLid.value = lid;
    if (face.brow) { face.brow.uBrow.value = brow; face.brow.uBrowIn.value = browIn; }
  };
  H.setShirt = (c) => { const u = body.material.userData.u, t = clothTones(c, look.skin, look.pants); u.uShirt.value.copy(t.shirt); u.uPants.value.copy(t.pants); };
  H.setBreath = (v) => { body.material.userData.u.uBreath.value = v; both.forEach((m) => { const u = m.material.userData.u; if (u && u.uBreath) u.uBreath.value = v; }); };
  H.setShadow = (on) => [...lod0, ...lod1, ...both].forEach((m) => { m.castShadow = on; m.receiveShadow = true; });
  H.materials = () => [...new Set([...lod0, ...lod1, ...both].map((m) => m.material))];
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
  if (H.kind === "ow") { if (!H.base) H.base = new Map(Object.values(H.bones).map((b) => [b, [b.quaternion.clone(), b.position.clone()]])); else H.base.forEach(([q, p], b) => { q.copy(b.quaternion); p.copy(b.position); }); return; }
  if (!H.base) H.base = new Map(Object.values(H.bones).map((b) => [b, [b.quaternion.clone(), b.position.clone()]]));
  else H.base.forEach(([q, p], b) => { q.copy(b.quaternion); p.copy(b.position); });
  // yelka torroq (superqahramon emas): qo'l bo'g'imi o'mrov suyagiga yaqinroq
  for (const s of ["l", "r"]) H.bones["upperarm_" + s].position.multiplyScalar(H.female ? 0.8 : 0.9);
  // bosh biroz kattaroq: Superhero 8 bosh → ~7.5 (oddiy odam proporsiyasi), yuz o'qilishi yaxshiroq
  H.bones.Head.scale.setScalar(HEAD_SCALE);
}
const HEAD_SCALE = 1.07;

// Barmoqlarni bog'lanish pozasiga (tekis) qaytarish — keyingi curlFingers mutlaq bukilishdan boshlanadi
export function resetFingers(H, side) {
  for (const [b, q] of H.rest) if (b.name.endsWith("_" + side) && /^(index|middle|ring|pinky|thumb)_0[123]_/.test(b.name)) b.quaternion.copy(q);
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

export function rotateWorld(bone, q) {
  bone.parent.getWorldQuaternion(_rq1);
  bone.getWorldQuaternion(_rq2);
  _rq2.premultiply(q);
  bone.quaternion.copy(_rq1.invert().multiply(_rq2));
  bone.updateMatrixWorld(true);
}
function wpos(b, out) { return b.getWorldPosition(out); }

// Ikki bo'g'inli IK (yelka → tirsak → bilak): bilak nishonga, tirsak "pole" tomonga qaraydi. w — ta'sir (0..1)
export function armIK(H, side, target, pole, w = 1) {
  limbIK(H.bones["upperarm_" + side], H.bones["lowerarm_" + side], H.bones["hand_" + side], target, pole, w);
}

// Oyoqlar polga: to'piq nishoni — joriy (klipdagi) joyi, balandligi bind pozadagi to'piq balandligi (H.ankleH, dunyo
// metrida, poldan). Klip bitta bo'y uchun yozilgan — boshqa bo'yda chanoq o'rindiqqa qo'yilganda oyoq osilib qoladi yoki
// polga kiradi. Tizza joriy tomonga (oldinga) qaraydi, panja dunyo yo'nalishi saqlanadi (taglik tekis qoladi).
export function plantFeet(H, floor = 0) {
  if (!H.ankleH) return;
  for (const sd of ["l", "r"]) {
    const hip = H.bones["thigh_" + sd], knee = H.bones["calf_" + sd], foot = H.bones["foot_" + sd];
    const A = wpos(hip, new THREE.Vector3()), K = wpos(knee, new THREE.Vector3()), F = wpos(foot, new THREE.Vector3());
    const T = F.clone().setY(floor + H.ankleH);
    if (Math.abs(T.y - F.y) < 0.002) continue;
    const pole = K.sub(_v1.copy(A).add(F).multiplyScalar(0.5)).normalize();
    const q = foot.getWorldQuaternion(new THREE.Quaternion());
    limbIK(hip, knee, foot, T, pole);
    foot.parent.getWorldQuaternion(_rq1);
    foot.quaternion.copy(_rq1.invert().multiply(q));
    foot.updateMatrixWorld(true);
  }
}

// Tizzalar ichkariga (fix-female-seat-closer): stol tortmasi xodimning chap tizzasi ustida — tizza bo'g'ini ildiz lokalida
// |x| ≤ maxX bo'lguncha son (thigh) son-bo'g'in atrofida vertikal o'q bo'yicha buriladi (boldir va panja birga). Kerak bo'lmasa
// tegmaydi. plantFeet'dan oldin chaqiriladi.
export function kneesIn(H, maxX) {
  if (!Number.isFinite(maxX)) return;
  const r = H.root;
  for (const sd of ["l", "r"]) {
    const sg = sd === "l" ? 1 : -1, hip = H.bones["thigh_" + sd], knee = H.bones["calf_" + sd];
    const A = r.worldToLocal(wpos(hip, _v1)), K = r.worldToLocal(wpos(knee, _v2));
    if (K.x * sg <= maxX) continue;
    const dx = K.x - A.x, dz = K.z - A.z, h = Math.hypot(dx, dz), tx = sg * maxX - A.x;
    if (Math.abs(tx) >= h) continue;
    const ang = Math.atan2(tx, Math.sqrt(h * h - tx * tx)) - Math.atan2(dx, dz);   // +y atrofida burish: (x, z) burchagi atan2(x, z) ga qo'shiladi
    rotateWorld(hip, _q1.setFromAxisAngle(_v3.set(0, 1, 0), ang));
  }
}

function limbIK(a, b, c, target, pole, w = 1) {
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
// Bilak buralishini taqsimlash: rig'larda (OW/Mixamo, UBC) twist suyagi yo'q — kaft bilakka nisbatan o'z o'qi atrofida
// 90°+ burilsa, LBS bilakni "konfet o'rami"dek siqadi. Buralish (bind pozaga nisbatan, lowerarm→hand o'qi atrofida) lowerarm
// va hand o'rtasida bo'linadi: lowerarm o'z o'qi atrofida φ ga, hand teskari −φ ga buriladi — kaftning dunyo holati,
// tirsak va bilak nuqtalari o'zgarmaydi. share — jami buralishning lowerarm'ga tushadigan ulushi (0.5 — teng; anatomiyada
// pronatsiya bilak suyaklarida, shuning uchun yozishda ko'proq); maxHand — kaftda qoladigan buralish chegarasi (rad). Qaytaradi: [oldingi, keyingi] kaft buralishi (rad, ishorali).
const _tq = new THREE.Quaternion(), _tq2 = new THREE.Quaternion();
export function twistAbout(q, ax) {   // q ning (birlik) ax o'qi atrofidagi twist burchagi (rad, −π..π)
  let a = 2 * Math.atan2(ax.x * q.x + ax.y * q.y + ax.z * q.z, q.w);
  if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
export function spreadTwist(H, side, share = 0.5, maxHand = Infinity) {
  const lo = H.bones["lowerarm_" + side], h = H.bones["hand_" + side];
  const rl = lo && H.rest.get(lo), rh = h && H.rest.get(h);
  if (!rl || !rh) return null;
  const ax = _v1.copy(h.position).normalize();                                                 // lowerarm lokalida bilak o'qi
  const th = twistAbout(_tq.copy(h.quaternion).multiply(_tq2.copy(rh).invert()), ax);         // ota tizimida
  const tl = twistAbout(_tq.copy(rl).invert().multiply(lo.quaternion), ax);                   // o'z (bind) tizimida
  // keyin: kaft (1 − share)·jami (lekin |…| ≤ maxHand — qolgani lowerarm'ga), lowerarm qolgani
  const hand = THREE.MathUtils.clamp((1 - share) * (th + tl), -maxHand, maxHand), phi = th - hand;
  lo.quaternion.multiply(_tq.setFromAxisAngle(ax, phi));
  h.quaternion.premultiply(_tq.setFromAxisAngle(ax, -phi));
  lo.updateMatrixWorld(true);
  return [th, th - phi];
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

// Mikro-harakatlar (K2): tananing yuqori qismi `yaw` (rad, + chapga burilish) va `roll` (rad, + chap yonga og'ish) — stulda
// siljish; `shrug` (rad) — ikkala yelka (clavicle) tepaga ko'tariladi. Qo'l IK'sidan OLDIN chaqiriladi (kaft nishonda qoladi).
export function shiftTorso(H, yaw = 0, roll = 0, shrug = 0) {
  const q = H.root.quaternion, up = _v1.set(0, 1, 0), fwd = _v2.set(0, 0, 1).applyQuaternion(q);
  for (const [name, k] of [["spine_01", 0.3], ["spine_02", 0.4], ["spine_03", 0.3]]) {
    if (yaw) rotateWorld(H.bones[name], _q1.setFromAxisAngle(up, yaw * k));
    if (roll) rotateWorld(H.bones[name], _q1.setFromAxisAngle(fwd, -roll * k));
  }
  if (shrug) for (const [sd, sg] of [["l", 1], ["r", -1]]) {
    const b = H.bones["clavicle_" + sd];
    if (b) rotateWorld(b, _q1.setFromAxisAngle(fwd, shrug * sg));   // chap yelka +x da: +z atrofida + burchak — tepaga
  }
}

// Boshni to'g'rilash: bosh bind pozadagi (tik turgan, bosh to'g'ri) yo'nalishiga nisbatan `pitch` (rad, + pastga) og'gan
// va `yaw` (rad, + chapga) burilgan bo'ladi — klip/engashish nima qilgan bo'lmasin; bo'yin 40 % + bosh 60 %. Uxlash pozasi.
// Bind'dagi bosh aylanishi (root tizimida) bir marta hisoblanadi: root → … → Head zanjiri, suyaklar uchun H.rest.
export function levelHead(H, pitch = 0, yaw = 0) {
  const head = H.bones.Head;
  if (!H.headBind) {
    const ch = [];
    for (let o = head; o && o !== H.root; o = o.parent) ch.unshift(o);
    H.headBind = ch.reduce((q, o) => q.multiply(H.rest.get(o) || o.quaternion), new THREE.Quaternion());
  }
  const rq = H.root.quaternion;
  const fwdBind = _v1.set(0, 0, 1).applyQuaternion(_q1.copy(H.headBind).invert());     // root +z bosh bind tizimida
  const cur = fwdBind.applyQuaternion(head.getWorldQuaternion(_q2)).applyQuaternion(_q1.copy(rq).invert());   // root tizimida
  const dPitch = Math.asin(Math.max(-1, Math.min(1, -cur.y))) - pitch, dYaw = Math.atan2(cur.x, cur.z) - yaw;
  const right = _v2.set(1, 0, 0).applyQuaternion(rq), up = _v3.set(0, 1, 0);
  for (const [name, k] of [["neck_01", 0.4], ["Head", 0.6]]) {
    rotateWorld(H.bones[name], _q1.setFromAxisAngle(right, -dPitch * k));
    rotateWorld(H.bones[name], _q1.setFromAxisAngle(up, -dYaw * k));
  }
}

// Cho'zilish yordami: bilak nishoni (wrist) yelkadan shunchalik uzoqki tirsak `maxElbow` dan ko'proq to'g'rilanadi
// (kalta qo'l — OW6 ayol asosi, yoki sichqoncha klaviaturadan chetda). Odam kabi: avval yelka (clavicle) nishon tomonga
// chiqadi (ko'pi bilan `maxClav` rad), yetmasa tananing yuqori qismi nishon tomonga engashadi (spine_02 + spine_03,
// ko'pi bilan `maxLean` rad — ko'p engashsa bosh klaviaturaga tushadi). Qo'llar IK'sidan OLDIN chaqiriladi.
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rc = new THREE.Vector3(), _rq = new THREE.Quaternion();
export function reachAssist(H, side, wrist, maxElbow = 1.83, maxClav = 0.3, maxLean = 0.25) {
  const B = H.bones, up = B["upperarm_" + side], lo = B["lowerarm_" + side], ha = B["hand_" + side];
  if (!up || !lo || !ha) return;
  const l1 = wpos(up, _ra).distanceTo(wpos(lo, _rb)), l2 = _rb.distanceTo(wpos(ha, _rc));
  const dMax = Math.sqrt(l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(maxElbow));
  for (const [pivot, bones, cap] of [[B["clavicle_" + side], ["clavicle_" + side], maxClav], [B.spine_02, ["spine_02", "spine_03"], maxLean]]) {
    if (!pivot) continue;
    const S = wpos(up, _ra);
    if (S.distanceTo(wrist) <= dMax) return;
    // yelkani pivot atrofida bilak nishoni tomonga α ga burganda |S'−W| = dMax bo'lsin (kosinuslar teoremasi)
    const P = wpos(pivot, _rb), v1 = S.sub(P), v2 = _rc.copy(wrist).sub(P);
    const a = v1.length(), b = v2.length(), phi = v1.angleTo(v2), c = (a * a + b * b - dMax * dMax) / (2 * a * b);
    const alpha = Math.min(cap, c >= 1 ? phi : Math.max(0, phi - Math.acos(Math.max(-1, c))));
    if (alpha < 1e-3) continue;
    const axis = v1.cross(v2).normalize();
    for (const name of bones) rotateWorld(B[name], _rq.setFromAxisAngle(axis, alpha / bones.length));
  }
}
