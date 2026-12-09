// Xodimlar: o'rin (ish joyi), odam modeli (yoki yuklanguncha placeholder), holat pozasi va indikatorlari.
// Holat → poza: busy — yozadi (IK qo'llar klaviaturada, barmoqlar), waiting — qo'l ko'taradi, idle — atrofga qaraydi,
// off — o'z stulida tik o'tirib uxlaydi (orqa to'g'ri, bosh egilmagan, ko'z yumuq, juda sekin nafas). Indikatorlar fx/indicators.js da (instanced).
import * as THREE from "three";
import { makeHuman, play, updateAnim, armIK, orientHand, spreadTwist, curlFingers, resetFingers, lookAt, leanForward, levelHead, reachAssist, rotateWorld, plantFeet, kneesIn, shiftTorso, SIT_BACK, SIT_LIFT } from "./humans.js";
import { seatFit, kneeMaxX } from "./seat-fit.js";
import { lookFor, personaOf, chairScaleOf } from "./looks.js";
import { helperColor, hashStr } from "../world/palette.js";
import { diamondScale, zzzScale } from "../fx/scale.js";

const HELPER_SLOTS = [[-0.72, 0.55], [0.72, 0.55], [-0.72, 1.25], [0.72, 1.25]];   // ish joyi lokal (x, z)
const SETTLE = 0.7;                                     // holat almashgandan keyin animatsiya o'tishi (s)

// Idle pozalari almashinuvi (K1): idle xodim pozasi vaqt o'tishi bilan almashadi — "maket" tuyg'usi yo'qolsin. Hodisaga
// asoslangan: poza 40–90 s turadi (cho'zilish — qisqa, 6–40 s), almashish IDLE_BLEND s suyak blend; faqat shu oynada kadr
// chiziladi, qolgan vaqt 0 fps — new.js nextWake() bo'yicha bitta kadr uyg'otadi. Almashishlar umumiy IDLE_SLOT s'lik
// slotlarga tekislanadi (+ ≤ IDLE_STAGGER s seed bo'yicha siljish — hamma bir vaqtda qimirlamasin): 12 xodimda ham kadr
// oynasi ≤ 1 marta / 30 s, ya'ni hamma idle'da o'rtacha ≤ 1 fps. Reduced motion — blendsiz. Jadval seed + almashish raqami
// bo'yicha deterministik (test qilinadi).
export const IDLE = { LAP: 0, NAPE: 1, CHIN: 2, STRETCH: 3, READ: 4 };
export const IDLE_BLEND = 0.7, IDLE_SLOT = 30, IDLE_STAGGER = 0.2;
// "Iyak kaftda" aylanishda yo'q: OW'da ham ko'rsatkich barmoq uchi iyakka 5–6 mm kiradi (pose-probe, 12 dan 1) — tuzatilgach yoqiladi
const CHIN_IN_CYCLE = false;
const mix32 = (x) => { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };
const frac = (seed, n, salt) => mix32((seed ^ Math.imul(n + 1, 0x9e3779b1) ^ salt) >>> 0) / 4294967296;
/**
 * n-poza qachon almashadi (s, `now` bilan bir xil soat): kamida xom turish vaqti (cho'zilish 6–10, qolganlar 40–60), keyin
 * eng yaqin umumiy slot chegarasi + seed siljishi → amalda 40–90 s (cho'zilish 6–40 s).
 */
export function idleDue(now, seed, n, pose) {
  const f = frac(seed, n, 0x51ed), hold = pose === IDLE.STRETCH ? 6 + 4 * f : 40 + 20 * f;
  return Math.ceil((now + hold) / IDLE_SLOT) * IDLE_SLOT + IDLE_STAGGER * frac(seed, 0, 0x2b9d);
}
/**
 * Keyingi idle poza (hozirgisidan farqli). chin — "iyak kaftda" ruxsatmi (faqat OW paketi (Mixamo rig): UBC'da bosh barmoq tomoqqa
 * kiradi, VIS-08). Cho'zilish kamroq (~15 %) va ketma-ket ikki marta bo'lmaydi.
 */
export function nextIdlePose(seed, n, cur, chin) {
  const opts = [[IDLE.LAP, 3], [IDLE.NAPE, 2], [IDLE.READ, 3], [IDLE.STRETCH, 1.5]];
  if (chin) opts.push([IDLE.CHIN, 2]);
  const ok = opts.filter(([p]) => p !== cur), sum = ok.reduce((s, [, w]) => s + w, 0);
  let r = frac(seed, n, 0x7a3c) * sum;
  for (const [p, w] of ok) if ((r -= w) < 0) return p;
  return ok[ok.length - 1][0];
}

// Mikro-harakatlar (K2): idle xodim poza almashmaydigan slot chegaralarida ham ba'zan qimirlaydi — stulda ozgina siljiydi
// (tana burilishi/yonga og'ishi yangi qiymatga o'tib qoladi) yoki yelkasini rostlaydi (ko'tarib tushiradi). Davomiyligi
// IDLE_BLEND, vaqti poza almashinuvi bilan bir xil slot chegarasi + o'sha seed siljishi — kadr oynasi K1 dagidan uzaymaydi
// (30 s da ≤ 1 oyna, o'rtacha ≤ 1 fps). Reduced motion — yo'q. Busy: vaqti-vaqti bilan ekrandan klaviaturaga qarab oladi
// (busy baribir 30 fps chiziladi).
export const MICRO = { NONE: 0, SHIFT: 1, SHRUG: 2 };
export const MICRO_DUR = IDLE_BLEND;
const SHIFT_YAW = 0.07, SHIFT_ROLL = 0.045, SHRUG = 0.13;
/** Keyingi mikro-harakat imkoniyati: `now` dan keyingi slot chegarasi + seed siljishi (idleDue bilan bir xil to'r). */
export function microDue(now, seed) {
  return (Math.floor((now - IDLE_STAGGER * frac(seed, 0, 0x2b9d)) / IDLE_SLOT) + 1) * IDLE_SLOT + IDLE_STAGGER * frac(seed, 0, 0x2b9d);
}
/** Slot raqami bo'yicha mikro-harakat turi (~30 % siljish, ~30 % yelka, qolgani — hech narsa) */
export function microKind(seed, slot) {
  const r = frac(seed, slot, 0x3c11);
  return r < 0.3 ? MICRO.SHIFT : r < 0.6 ? MICRO.SHRUG : MICRO.NONE;
}
/** Siljishdan keyingi tana holati: burilish ±SHIFT_YAW, yonga og'ish ±SHIFT_ROLL (rad) */
export function microShift(seed, slot) {
  return { yaw: (2 * frac(seed, slot, 0x1a7f) - 1) * SHIFT_YAW, roll: (2 * frac(seed, slot, 0x2b8e) - 1) * SHIFT_ROLL };
}
/** Yelka rostlash egri chizig'i (k 0..1 → ko'tarilish 0..1..0, uchlarida tezlik 0) */
export const shrugCurve = (k) => Math.sin(Math.PI * Math.min(1, Math.max(0, k))) ** 2;
/**
 * Busy: klaviaturaga qarash ulushi 0..1 (t — s). Har 7–12 s da (seed bo'yicha) ~1.1 s pastga qaraydi, 0.25 s o'tish.
 */
export function glanceWeight(t, seed) {
  const period = 7 + 5 * frac(seed, 0, 0x6d21), u = (t + period * frac(seed, 1, 0x6d21)) % period;
  const ss = THREE.MathUtils.smoothstep;
  return u < 1.1 ? ss(u, 0, 0.25) * (1 - ss(u, 0.85, 1.1)) : 0;
}
// Idle mikro holatini qo'llash (qo'l IK'sidan oldin): siljish (eski → yangi, smootherstep) va yelka ko'tarilishi
function microPose(H, c) {
  const k = THREE.MathUtils.smootherstep(c.mk, 0, 1), sh = c.mKind === MICRO.SHIFT && c.mk < 1;
  const yaw = sh ? THREE.MathUtils.lerp(c.shFrom.yaw, c.sh.yaw, k) : c.sh.yaw, roll = sh ? THREE.MathUtils.lerp(c.shFrom.roll, c.sh.roll, k) : c.sh.roll;
  shiftTorso(H, yaw, roll, c.mKind === MICRO.SHRUG && c.mk < 1 ? SHRUG * shrugCurve(c.mk) : 0);
}

// Suyaklar lokal holati (blend uchun): har suyak [quaternion, position]
const _qb = new THREE.Quaternion();
function snapBones(H, out) {
  let i = 0;
  for (const b of Object.values(H.bones)) { const s = (out[i++] ||= [new THREE.Quaternion(), new THREE.Vector3()]); s[0].copy(b.quaternion); s[1].copy(b.position); }
  return out;
}
function restoreBones(H, snap) {
  let i = 0;
  for (const b of Object.values(H.bones)) { const s = snap[i++]; b.quaternion.copy(s[0]); b.position.copy(s[1]); }
  H.root.updateMatrixWorld(true);
}
function blendBones(H, from, k) {   // suyak = from → hozirgi (k 0..1)
  let i = 0;
  for (const b of Object.values(H.bones)) { const s = from[i++]; b.quaternion.copy(_qb.copy(s[0]).slerp(b.quaternion, k)); b.position.lerpVectors(s[1], b.position, k); }
}

// Ish joyi kontakt nuqtalari (TA-2 kontrakti, layout.js → st.anchors): ish joyi LOKAL tizimi, metr; origin = st.x,0,st.z,
// +z — monitor tomoni, +x — xodimning CHAP tomoni. kbL/kbR — klaviatura tepasidagi kaft nuqtalari, mouse — sichqoncha
// tepasi (ixtiyoriy), screen — displey old markazi. layout anchor bermasa — hozirgi qurilmalar joyidan stub.
const ANCHOR_STUB = {
  kbL: { x: 0.1, y: 0.804, z: 0.57 }, kbR: { x: -0.1, y: 0.804, z: 0.57 },
  screen: { x: 0, y: 1.085, z: 0.964 },
};
const PALM_LIFT = 0.015;     // kaft klaviatura tepasidan shuncha yuqorida (0–1.5 sm)
// Chanoq o'rindiq markazidan shuncha oldinda (yozayotgan odam stulning old yarmida, stolga yaqin) — tirsak ~90° bo'lsin.
// Klip chanoqni ildizdan SIT_BACK orqada qo'yadi; seat anchor bo'lmasa o'rindiq markazi = ildiz.
const SEAT_FWD = 0.1;
const TIP_GAP = 0.004;       // barmoq uchi tugma ustidan (tegib turadi)
// Laptop ish joyi: qo'shimcha engashish (rad) va nigohning boshga ulushi (monitorda 0.55) — ekran past, bosh egiladi
const LAPTOP_LEAN = 0.14, LAPTOP_GAZE = 0.85;
// Real mocap bilan yozish: qo'l tabiiy cho'ziladi (tirsak 105° o'rniga 135° gacha ochiladi), keyin yelka, tana ko'pi bilan
// 0.06 rad (bukchaymasin). reachAssist(H, side, wrist, maxElbow, maxClav, maxLean)
const MOCAP_REACH = [2.35, 0.3, 0.06];
// Sichqoncha qatlami: Sitting_Mouse og'irligi w, yozish klipi 1 − w (playState busy'da ikkalasini ishga tushiradi)
function mocapMouseWeight(H, w) {
  const m = H.actions.Sitting_Mouse, k = H.actions.Sitting_Typing;
  if (!m || !k) return;
  m.setEffectiveWeight(w);
  k.setEffectiveWeight(1 - w);
}
// Klaviaturaga qaraganda nigohning boshga ulushi (bosh ko'proq egiladi)
const KB_GAZE = 0.9;
const _g = new THREE.Vector3();
const _p = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _d2 = new THREE.Vector3();

// Qo'lni klaviaturaga qo'yish: o'rta barmoq uchi `key` nuqtasiga (home row) tushadi, kaft markazi tugmalar tepasidan
// PALM_LIFT balandda, barmoqlar uch tugmaga tekkuncha bukiladi (qo'l havoda ham, klaviatura ichida ham emas).
// Bilak nishoni 4 iteratsiyada tuzatiladi: gorizontal — barmoq uchi xatosi, vertikal — kaft balandligi xatosi.
const TYPE_TWIST_SHARE = 0.6, TYPE_HAND_TWIST = 0.76;   // yozishda jami buralishning lowerarm ulushi; kaftda ≤ 0.76 rad (~44°) qoladi (OW ayol jami ~115°)
function placeHand(H, sd, key, keyTop, fwd, down, pole, tap, w = 1) {
  const hand = H.bones["hand_" + sd], knuckle = H.bones["middle_01_" + sd], tip = H.bones["middle_04_leaf_" + sd] || H.bones["middle_03_" + sd];
  _w.copy(fwd).setY(0).normalize().multiplyScalar(-0.15).add(key).setY(keyTop + PALM_LIFT);   // boshlang'ich taxmin
  let c = 0.6;
  for (let i = 0; i < 4; i++) {
    armIK(H, sd, _w, pole, w);
    orientHand(H, sd, fwd, down, w);
    resetFingers(H, sd);
    curlFingers(H, sd, () => c, 0.35);
    tip.getWorldPosition(_p);
    c = Math.min(1.5, Math.max(0.1, c + (_p.y - keyTop - TIP_GAP) / 0.05));
    _w.x += key.x - _p.x; _w.z += key.z - _p.z;
    hand.getWorldPosition(_p).add(knuckle.getWorldPosition(_t)).multiplyScalar(0.5);   // kaft markazi
    _w.y += keyTop + PALM_LIFT - _p.y;
  }
  armIK(H, sd, _w, pole, w);
  orientHand(H, sd, fwd, down, w);
  // kaft pastga (klaviaturaga) burilishi 85–106° — bilakda to'planib "konfet o'rami" bo'lardi; ko'p qismi bilak suyagiga
  spreadTwist(H, sd, TYPE_TWIST_SHARE, TYPE_HAND_TWIST);
  // yozish: barmoqlar navbatma-navbat ko'tarilib tushadi (bukilish kamayadi — uch tugmadan uziladi, yana tegadi)
  resetFingers(H, sd);
  curlFingers(H, sd, (i) => c - tap(i), 0.35);
}

// placeHand'ning boshlang'ich bilak taxmini (reachAssist uchun): barmoq uchidan 15 sm orqada, kaft balandligida
function wristGuess(key, keyTop, fwd) {
  return _w.copy(fwd).setY(0).normalize().multiplyScalar(-0.15).add(key).setY(keyTop + PALM_LIFT).clone();
}

// Idle/uxlash: kaftlar son ustida, barmoqlar bo'shashgan. Bilak nishoni — son suyagi bo'ylab, haqiqiy son (shim/tana mesh)
// yuzasidan PALM_H yuqorida; barmoqlar son yuzasi bo'ylab (tizza tomonga qiyalik bilan). Oldin son qalinligi o'zgarmas (0.085 m)
// edi — UBC erkaklarida kaft shimga botardi, UBC ayollarida barmoqlar songa kirib "erib" ketardi. Yuza bir marta (birinchi
// o'tirgan kadrda) T_GRID nuqtalarida o'lchanadi va keshlanadi. Stol ostida kaftga joy yo'q (UBC son usti ≈ stol usti) — barmoq
// uchlari stol old chetidan (anchors.knee.front) DESK_GAP oldinda qolguncha kaft son bo'ylab tanaga suriladi (QA BUG: MacBook ichidan chiqardi).
const THIGH_TOP = 0.085;     // zaxira (mesh topilmasa)
const WRIST_AT = 0.62, TIP_DT = 0.24, WRIST_MIN = 0.3;   // son uzunligi ulushi: bilak (eng ko'p / eng kam) va barmoq uchlari bilakdan keyin
const PALM_H = 0.024;        // bilak bo'g'ini son yuzasidan shuncha yuqorida (kaft qalinligi, bo'y shkalasida)
const MAX_TILT = 0.4;        // kaftning bilak tomonga eng ko'p egilishi (rad)
const DESK_GAP = 0.015;      // barmoq uchi stol old chetidan shuncha oldinda (m)
const HAND_REACH = 2.1;      // bilak → o'rta barmoq uchi ≈ bilak → o'rta bo'g'im (middle_01) × shu
const EDGE_GAP = 0.015;      // haqiqiy uch suyagi (leaf) stol old chetidan shuncha oldinda; mesh uchi leaf'dan 0.8–1.3 sm oldinda (QA: team-lead 1 sm da 3 mm kirardi)
const LAP_MIN = 0.2;         // stol juda yaqin bo'lsa bilakning son bo'ylab eng kam ulushi (pastroq — ikki kaft o'rtada to'qnashadi)
const MAX_CURL = 0.5, CURL_Z = 0.3;   // son ustidagi barmoqlar qo'shimcha bukilishi (0.35 ustiga) va uning uchni qisqartirishi (× reach)
const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];
export const T_GRID = Array.from({ length: 15 }, (_, i) => 0.2 + i * 0.05);   // 0.2 … 0.9
const THIGH_PICK = new WeakMap();   // geometry → { "thigh,calf" indekslari: cho'qqilar (shu suyaklarga og'irlik ≥ 0.4) }
const _sv = new THREE.Vector3(), _su = new THREE.Vector3(), _w2 = new THREE.Vector3();
/** Son yuzasining suyak o'qidan balandligi (m, dunyo) T_GRID ulushlarida. Test qilinadi (soxta mesh bilan). */
export function thighLift(H, sd) {
  const thigh = H.bones["thigh_" + sd], calf = H.bones["calf_" + sd];
  const hip = thigh.getWorldPosition(new THREE.Vector3()), knee = calf.getWorldPosition(new THREE.Vector3());
  const L = hip.distanceTo(knee), u = _su.copy(knee).sub(hip).normalize(), band = 0.03;
  const best = T_GRID.map(() => -Infinity);
  // LOD0 ham, LOD1 ham (ko'rinmasa ham): o'lchov qaysi LOD ko'ringanidan qat'i nazar bir xil bo'lsin (LOD1 siyrak)
  H.root.traverse((m) => {
    if (!m.isSkinnedMesh || !m.skeleton) return;
    const bis = [m.skeleton.bones.indexOf(thigh), m.skeleton.bones.indexOf(calf)];
    if (bis[0] < 0) return;
    let pick = THIGH_PICK.get(m.geometry);
    if (!pick) THIGH_PICK.set(m.geometry, (pick = {}));
    const key = bis.join(",");
    if (!pick[key]) {   // son yoki tizza (calf) suyagiga og'irligi ≥ 0.4 cho'qqilar
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, ids = [];
      for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) if (bis.includes(si.getComponent(i, k)) && sw.getComponent(i, k) >= 0.4) { ids.push(i); break; }
      pick[key] = ids;
    }
    for (const i of pick[key]) {
      m.getVertexPosition(i, _sv); m.localToWorld(_sv);
      const t = _w2.copy(_sv).sub(hip).dot(u) / L;
      const off = _sv.sub(hip).addScaledVector(u, -t * L);   // o'qqa perpendikulyar; eng balandi — son qirrasi
      T_GRID.forEach((g, j) => { if (Math.abs(t - g) * L < band && off.y > best[j]) best[j] = off.y; });
    }
  });
  // bo'sh nuqtalar — qo'shnisidan, hech narsa topilmasa — zaxira
  const fb = (THIGH_TOP - PALM_H) * H.model.scale.y, ok = best.map(Number.isFinite);
  return best.map((b, j) => {
    if (ok[j]) return b;
    let k = 1;
    while (k < T_GRID.length && !ok[j - k] && !ok[j + k]) k++;
    return ok[j - k] ? best[j - k] : ok[j + k] ? best[j + k] : fb;
  });
}
/** T_GRID bo'yicha chiziqli interpolyatsiya */
export function liftAt(lifts, t) {
  const x = THREE.MathUtils.clamp((t - T_GRID[0]) / (T_GRID[1] - T_GRID[0]), 0, T_GRID.length - 1), i = Math.min(Math.floor(x), T_GRID.length - 2);
  return THREE.MathUtils.lerp(lifts[i], lifts[i + 1], x - i);
}
/**
 * Bilak ulushi: WRIST_AT, lekin barmoq uchlari (bilakdan reach m oldinda) stol old chetidan (root lokal z = front) DESK_GAP
 * oldinda qolsin; eng kami WRIST_MIN. hipZ/kneeZ — root lokal z. Test qilinadi.
 */
export function wristAt(hipZ, kneeZ, reach, front) {
  const dz = kneeZ - hipZ;
  if (!Number.isFinite(front) || dz <= 1e-4) return WRIST_AT;
  return THREE.MathUtils.clamp((front - DESK_GAP - reach - hipZ) / dz, WRIST_MIN, WRIST_AT);
}
function thighFlat(H, sd) {
  const a = H.bones["thigh_" + sd].getWorldPosition(_p), b = H.bones["calf_" + sd].getWorldPosition(_t);
  return Math.abs(b.y - a.y) < 0.5 * a.distanceTo(b);
}
/**
 * Stol old cheti tuzatishi (fix-type-wrist): haqiqiy barmoq uchi (root lokal z) stol old chetidan EDGE_GAP dan oldinda
 * bo'lsa: avval bilak son bo'ylab tanaga (LAP_MIN gacha), yetmasa barmoqlar ko'proq bukiladi (≤ MAX_CURL qo'shimcha).
 * HAND_REACH taxmini UBC ayollarida 3–4 sm kam chiqardi (son kalta, stul stolga yaqin) — uchlar stol apron'iga kirardi.
 * Barmoqlarni o'rta chiziq tomon burish sinab ko'rildi: UBC ayollarida (sonlar yaqin) ikki qo'l barmoqlari bir-biriga kirardi.
 * excess — oshgan masofa (m), dz — son ulushi birligiga z o'zgarishi, reach — bilak → barmoq uchi (m). Test qilinadi.
 */
export function lapFix(tw, curl, excess, dz, reach) {
  let left = excess * 1.1;
  if (!(left > 0)) return { tw, curl };
  if (dz > 1e-4 && tw > LAP_MIN) {
    const nt = Math.max(LAP_MIN, tw - left / dz);
    left -= (tw - nt) * dz; tw = nt;
  }
  // bukilish: o'rta barmoq uchi taxminan reach·CURL_Z ga yaqinlashadi (bukilish birligiga)
  if (left > 1e-4 && reach > 0) curl = Math.min(MAX_CURL, curl + left / (reach * CURL_Z));
  return { tw, curl };
}
// barmoq uchlari (leaf, bo'lmasa 3-bo'g'im) ichida eng oldingisi — root lokal z
function tipFront(H, sd) {
  let z = -Infinity;
  for (const fn of FINGERS) {
    const b = H.bones[`${fn}_04_leaf_${sd}`] || H.bones[`${fn}_03_${sd}`];
    if (b) z = Math.max(z, H.root.worldToLocal(b.getWorldPosition(_sv)).z);
  }
  return z;
}
function restOnLap(H, dirW, only) {
  for (const sd of only ? [only] : ["l", "r"]) {
    // kesh faqat son deyarli gorizontal bo'lganda (o'tirgan) — o'tish blendida "yuqori" son o'qi bo'ylab bo'lib qoladi
    const LL = H.lapLift || (H.lapLift = {}), LF = H.lapFix || (H.lapFix = {}), flat = thighFlat(H, sd);
    let lifts = LL[sd];
    if (!lifts) { lifts = thighLift(H, sd); if (flat) LL[sd] = lifts; }
    const hip = H.bones["thigh_" + sd].getWorldPosition(new THREE.Vector3()), knee = H.bones["calf_" + sd].getWorldPosition(new THREE.Vector3());
    const hb = H.bones["hand_" + sd], reach = HAND_REACH * hb.getWorldPosition(_w2).distanceTo(H.bones["middle_01_" + sd].getWorldPosition(_su));
    const hz = H.root.worldToLocal(_w2.copy(hip)).z, dz = H.root.worldToLocal(_su.copy(knee)).z - hz;
    // kesh stol old cheti bo'yicha: xodim boshqa stolga/yig'ilishga o'tsa (deskFront o'zgaradi) qayta hisoblanadi
    let fix = LF[sd] && LF[sd].df === H.deskFront ? LF[sd] : { tw: wristAt(hz, hz + dz, reach, H.deskFront), curl: 0, df: H.deskFront };
    const limit = Number.isFinite(H.deskFront) ? H.deskFront - EDGE_GAP : Infinity;
    // ko'pi bilan 4 o'tish: odatda kesh bilan 1 ta (uch stoldan oldinda bo'lsa tuzatish shart emas)
    let ex = 0;
    for (let i = 0; i < 4; i++) {
      lapHand(H, sd, dirW, hip, knee, lifts, fix.tw, fix.curl);
      ex = tipFront(H, sd) - limit;
      if (!(ex > 0.002)) break;
      const n = lapFix(fix.tw, fix.curl, ex, dz, reach);
      if (n.tw === fix.tw && n.curl === fix.curl) break;   // boshqa iloj yo'q
      fix = { ...n, df: H.deskFront };
    }
    // debug (QA B4): chegaralarda ham uch stol chetidan o'tib qolsa — qancha (m); 0 — tuzatildi
    (H.lapMiss || (H.lapMiss = {}))[sd] = ex > 0.002 ? ex : 0;
    if (flat) LF[sd] = fix;
  }
}
// Bitta kaft son ustida: bilak son ulushi tw da, barmoqlar son bo'ylab, bo'shashgan (curl — qo'shimcha bukilish)
function lapHand(H, sd, dirW, hip, knee, lifts, tw, curl) {
  const hb = H.bones["hand_" + sd];
  const tt = Math.min(tw + TIP_DT, 0.95);
  const lw = liftAt(lifts, tw), lt = THREE.MathUtils.clamp(liftAt(lifts, tt), lw - 0.03, lw + 0.03);   // barmoqlar son yonidan osilmasin
  const along = _w.copy(knee).sub(hip), palm = PALM_H * H.model.scale.y;
  const target = hip.clone().addScaledVector(along, tw).add(_d2.set(0, lw + palm, 0));
  const tip = hip.clone().addScaledVector(along, tt).add(_d2.set(0, lt + palm * 0.6, 0));
  const pole = dirW(sd === "l" ? 1 : -1, -0.6, -0.6), fwd = tip.sub(target).normalize();
  armIK(H, sd, target, pole);
  // bilak orqaga juda bukilmasin (UBC'da bilak terisi buklanib "qanot" chiqaradi): kaft bilak yo'nalishiga qarab
  // ext/2 (≤ MAX_TILT) ga egiladi, bilak shunchaga ko'tariladi — bo'g'imlar (knuckle) son yuzasida qoladi
  const fa = hb.getWorldPosition(_t).sub(H.bones["lowerarm_" + sd].getWorldPosition(_su)).normalize();
  const tilt = Math.min(fwd.angleTo(fa) * 0.5, MAX_TILT);
  if (tilt > 0.02) {
    const ax = _w2.copy(fwd).cross(fa).normalize();
    fwd.applyAxisAngle(ax, tilt);
    target.y += hb.getWorldPosition(_t).distanceTo(H.bones["middle_01_" + sd].getWorldPosition(_su)) * Math.sin(tilt);
    armIK(H, sd, target, pole);
  }
  orientHand(H, sd, fwd, _d2.set(0, -1, 0));
  spreadTwist(H, sd);   // kaft pastga burilgani bilakda to'planmasin (konfet o'rami) — bilak va kaft o'rtasida bo'linadi
  resetFingers(H, sd);
  curlFingers(H, sd, () => 0.35 + curl, 0.2);
}

// Uxlash (off): xodim o'z stulida tik o'tiradi — orqasi to'g'ri (klip engashishi tekislanadi), bosh egilmagan (oldinga,
// gorizontal), ko'zlar yumuq, kaftlar son ustida. Harakat juda yengil: nafas 0.25 Hz × tempo (0.8…1.2 → 0.2–0.3 Hz) —
// ko'krak (shader) va tananing ≤ 0.006 rad oldinga-orqaga tebranishi; o'tirish klipi qotirilgan (UBC idle klipidagi
// qimirlashlar uxlayotgan odamga to'g'ri kelmaydi). Holatga kirganda klip 0-kadrda — kontakt (VIS-08) barqaror.
const SLEEP_LEAN = 0.02;     // tik o'tirish: tana vertikaldan shuncha oldinda (rad) — orqaga yiqilib ketgandek ko'rinmasin
/**
 * Mudrash harakati (t — s, motion 0|1): nafas b 0..1, tana engashishi (rad, vertikalga nisbatan) va boshning yonga juda
 * sekin burilishi (rad). motion 0 — qotgan o'rta poza. Test qilinadi.
 */
export function dozeMotion(t, tempo, phase, motion) {
  const w = 2 * Math.PI * 0.25 * tempo, ph = phase * 5;
  const b = motion ? 0.5 + 0.5 * Math.sin(t * w + ph) : 0.5;
  return { breath: b, lean: SLEEP_LEAN + 0.006 * (0.5 - b), drift: motion ? 0.006 * Math.sin(t * w * 0.45 + ph + 1.3) : 0 };
}
// Tananing hozirgi engashishi (rad, + oldinga): chanoq → bo'yin vektori root'ning sagittal tekisligida
const _q = new THREE.Quaternion();
function spineLean(H) {
  const v = H.bones.neck_01.getWorldPosition(_p).sub(H.bones.pelvis.getWorldPosition(_t)).applyQuaternion(_q.copy(H.root.quaternion).invert());
  return Math.atan2(v.z, v.y);
}
function sleepSeated(H, e, t, motion, dirW) {
  const m = dozeMotion(t, e.persona.tempo, e.phase, motion);
  for (let i = 0; i < 2; i++) leanForward(H, m.lean - spineLean(H));   // klip qanday engashgan bo'lmasin — tik
  H.setBreath(0.003 * m.breath);
  restOnLap(H, dirW);
  levelHead(H, 0, m.drift);                                              // bosh to'g'ri (egilmaydi), juda sekin og'adi
}

// Bosh shakli (Head suyagi lokal tizimida): iyak nuqtasi va bosh ellipsoidi (markaz + yarim o'qlar). Odam yaratilganda
// (skelet bind pozada, tik turadi) bir marta hisoblanadi va geometriya bo'yicha keshlanadi — keyin bosh qanday egilmasin,
// suyak bilan yuradi. Cho'qqi → Head lokal: boneInverse × bindMatrix × pos (gltfpack kvantlashida dekvantlash IBM ichida,
// shuning uchun "bind space" metr bo'lmasligi mumkin — faqat suyak lokal tizimiga ishonamiz).
// Iyak: root tizimida o'rta chiziq (|x − markaz| < 2 sm), yuz old qismi (z > markaz + 4 sm), eng pastki cho'qqi.
// Barmoqlar uchun bosh sirti alohida (headSurfAtBind): OW'da soch (dumcha, turmak) tana mesh'ida, ellipsoid uning orqa
// burchagini qamramaydi.
const HEAD_SHAPE = new WeakMap();
const SURF_VOXEL = 0.012;
function headShapeAtBind(H) {
  const m = H.body;
  if (!m || !m.skeleton) return null;
  const hi = m.skeleton.bones.findIndex((b) => b.name === "Head");
  if (hi < 0) return null;
  const bone = m.skeleton.bones[hi];
  // sirt faqat OW paketida: soch (dumcha, turmak) tana mesh'ida, ellipsoid uni qamramaydi. UBC'da soch alohida va ellipsoid + HAIR_PAD
  // yetarli (main'dagi kabi) — sirt tekshiruvi u yerda cho'zilgan qo'l IK'sini beqaror qiladi (QA BUG-K2-3)
  H.headSurf = H.kind === "ow" ? headSurfAtBind(H, bone) : null;
  // iyak pozasi uchun sirt har paketda (faqat musht pastga suriladi — ensa IK'siga ta'sir qilmaydi): UBC'da ham ko'rsatkich
  // barmoq uchi iyakka 6–8 mm kirardi (QA, cfd3ca6)
  H.chinSurf = H.headSurf || headSurfAtBind(H, bone);
  let sh = HEAD_SHAPE.get(m.geometry);
  if (!sh) {
    H.root.updateMatrixWorld(true);
    const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const toBone = new THREE.Matrix4().multiplyMatrices(m.skeleton.boneInverses[hi], m.bindMatrix);
    const toRoot = new THREE.Matrix4().copy(H.root.matrixWorld).invert().multiply(bone.matrixWorld);
    const loc = [], rl = [], box = new THREE.Box3(), c = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let bi = -1, bw = 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
      if (bi !== hi) continue;
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toBone);
      loc.push(v); box.expandByPoint(v);
      const r = v.clone().applyMatrix4(toRoot); rl.push(r); c.add(r);
    }
    if (!loc.length) return null;
    c.divideScalar(rl.length);
    let ci = -1;
    for (let i = 0; i < rl.length; i++) if (Math.abs(rl[i].x - c.x) < 0.02 && rl[i].z > c.z + 0.04 && (ci < 0 || rl[i].y < rl[ci].y)) ci = i;
    // iyak topilmasa ham (OW ayol yuzi o'rta chiziqda emas) bosh shakli qoladi — barmoqlar boshga kirmasin
    sh = { chin: ci < 0 ? null : loc[ci], c: box.getCenter(new THREE.Vector3()), r: box.getSize(new THREE.Vector3()).multiplyScalar(0.5) };
    HEAD_SHAPE.set(m.geometry, sh);
  }
  return sh;
}
// Bosh sirti: odamning barcha skinned mesh'laridagi (tana, soch, aksessuar) Head'ga bog'langan cho'qqilar, Head lokal
// tizimida, SURF_VOXEL katakda bittadan (normal bilan). Kesh — mesh geometriyalari to'plami bo'yicha (UBC'da soch alohida).
const HEAD_SURF = new Map();
function headSurfAtBind(H, bone) {
  const ms = [];
  H.root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton && o.geometry.attributes.normal && o.geometry.attributes.skinIndex) ms.push(o); });
  const key = ms.map((o) => o.geometry.uuid).join();
  let surf = HEAD_SURF.get(key);
  if (surf) return surf;
  const vox = SURF_VOXEL / bone.getWorldScale(new THREE.Vector3()).x, cells = new Map();
  for (const o of ms) {
    const hi = o.skeleton.bones.indexOf(bone);
    if (hi < 0) continue;
    const g = o.geometry, pos = g.attributes.position, nrm = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const toBone = new THREE.Matrix4().multiplyMatrices(o.skeleton.boneInverses[hi], o.bindMatrix), toBoneN = new THREE.Matrix3().getNormalMatrix(toBone);
    for (let i = 0; i < pos.count; i++) {
      let bi = -1, bw = 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
      if (bi !== hi) continue;
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toBone);
      const c = `${Math.round(v.x / vox)},${Math.round(v.y / vox)},${Math.round(v.z / vox)}`;
      if (!cells.has(c)) cells.set(c, [v, new THREE.Vector3().fromBufferAttribute(nrm, i).applyMatrix3(toBoneN).normalize()]);
    }
  }
  const P = new Float32Array(cells.size * 6);
  let j = 0;
  for (const [v, n] of cells.values()) { P.set([v.x, v.y, v.z, n.x, n.y, n.z], j); j += 6; }
  surf = surfGrid(P, SURF_NEAR / bone.getWorldScale(new THREE.Vector3()).x);
  HEAD_SURF.set(key, surf);
  return surf;
}
// Sirt cho'qqilari uchun fazoviy to'r (Head lokal, katak = SURF_NEAR): eng yaqin cho'qqi faqat SURF_NEAR radiusidagi
// kataklardan qidiriladi — har probe uchun barcha cho'qqini aylanish (QA BUG-K2-1: ensa pozasida kadr ~2.5×) o'rniga.
const GRID_B = 1024, gridKey = (x, y, z) => ((x + 512) * GRID_B + (y + 512)) * GRID_B + (z + 512);
function surfGrid(P, cell) {
  const grid = new Map(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 6) {
    const c = [0, 1, 2].map((a) => Math.floor(P[i + a] / cell));
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], c[a]); hi[a] = Math.max(hi[a], c[a]); }
    const k = gridKey(c[0], c[1], c[2]);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(i);
  }
  return { P, cell, grid, lo, hi };
}
// Eng yaqin sirt cho'qqisi (indeks P'da) r radiusida (Head lokal birlikda); yo'q bo'lsa −1. Teng masofada — kichik indeks
// (avvalgi chiziqli qidiruv bilan bir xil natija).
function nearestSurf(S, x, y, z, r) {
  const { P, cell, grid, lo, hi } = S, r2 = r * r;
  const x0 = Math.max(lo[0], Math.floor((x - r) / cell)), x1 = Math.min(hi[0], Math.floor((x + r) / cell));
  const y0 = Math.max(lo[1], Math.floor((y - r) / cell)), y1 = Math.min(hi[1], Math.floor((y + r) / cell));
  const z0 = Math.max(lo[2], Math.floor((z - r) / cell)), z1 = Math.min(hi[2], Math.floor((z + r) / cell));
  let bi = -1, bd = Infinity;
  for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) for (let iz = z0; iz <= z1; iz++) {
    const l = grid.get(gridKey(ix, iy, iz));
    if (!l) continue;
    for (const i of l) {
      const dx = x - P[i], dy = y - P[i + 1], dz = z - P[i + 2], d = dx * dx + dy * dy + dz * dz;
      if (d < bd || (d === bd && i < bi)) { bd = d; bi = i; }
    }
  }
  return bd < r2 ? bi : -1;
}
// Barmoq suyaklari lokal aylanishi (resetFingers bilan bir xil to'plam)
const FINGER_RE = /^(index|middle|ring|pinky|thumb)_0[123]_/;
function fingerSnap(H, sd) {
  const out = [];
  for (const [b] of H.rest) if (b.name.endsWith("_" + sd) && FINGER_RE.test(b.name)) out.push([b, b.quaternion.clone()]);
  return out;
}
// Silliq sirt tekisligi: x atrofidagi r radiusdagi cho'qqilar (og'irlik (1 − d/r)²) — o'rtacha nuqta p va o'rtacha normal n.
// Og'irlik chegarada nolga tushadi. Qaytadi: sirt ulushi 0..1 — og'irliklar yig'indisi kam (radius chetida 1–2 cho'qqi) yoki
// normallar bir-birini yo'qqa chiqarsa (yupqa soch tutami) silliq kamayadi; kirish chuqurligi shunga ko'paytiriladi —
// tekislik paydo bo'lganda/yo'qolganda surish sakramaydi (QA BUG-K2-3).
function surfPlane(S, x, r, p, n) {
  const { P, cell, grid, lo, hi } = S;
  const x0 = Math.max(lo[0], Math.floor((x.x - r) / cell)), x1 = Math.min(hi[0], Math.floor((x.x + r) / cell));
  const y0 = Math.max(lo[1], Math.floor((x.y - r) / cell)), y1 = Math.min(hi[1], Math.floor((x.y + r) / cell));
  const z0 = Math.max(lo[2], Math.floor((x.z - r) / cell)), z1 = Math.min(hi[2], Math.floor((x.z + r) / cell));
  let ws = 0;
  p.set(0, 0, 0); n.set(0, 0, 0);
  for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) for (let iz = z0; iz <= z1; iz++) {
    const l = grid.get(gridKey(ix, iy, iz));
    if (!l) continue;
    for (const i of l) {
      const d = Math.hypot(x.x - P[i], x.y - P[i + 1], x.z - P[i + 2]);
      if (d >= r) continue;
      const w = (1 - d / r) ** 2;
      ws += w;
      p.x += w * P[i]; p.y += w * P[i + 1]; p.z += w * P[i + 2];
      n.x += w * P[i + 3]; n.y += w * P[i + 4]; n.z += w * P[i + 5];
    }
  }
  if (ws < 1e-6) return 0;
  const nl = n.length() / ws;
  p.multiplyScalar(1 / ws); n.normalize();
  return Math.min(1, ws / SURF_W) * THREE.MathUtils.smoothstep(nl, 0.2, 0.5);
}
function headShapeOf(H) {
  const m = H.body, sh = m && HEAD_SHAPE.get(m.geometry);
  return sh ? { bone: m.skeleton.bones.find((b) => b.name === "Head"), ...sh, surf: H.headSurf } : null;
}

// Barmoqlar bosh/soch va bo'yin ichiga kirmasin: bo'g'in bosh ellipsoidi (+ soch qalinligi) yoki bo'yin kapsulasi
// (neck_01 → Head, NECK_R) ichida bo'lsa, bilakni tashqariga surish vektori qaytadi (kattaligi — eng chuqur kirish).
// Soch qalinligi turmak bo'yicha (m).
const HAIR_PAD = { afro: 0.06, long: 0.03, bob: 0.03, curly: 0.025, bald: 0.006, buzz: 0.008 };
const NECK_R = 0.058, NECK_PAD = 0.018;
// Bo'g'in markazidan barmoq sirtigacha (m): o'lchov suyak nuqtasida, kesishuv esa mesh sirtida ko'rinadi
const FINGER_R = 0.009;
// Yoqa/kapyushon bo'yin atrofida qalinroq (m): blazer va ko'ylak yoqasi, xudi kapyushoni
const COLLAR_PAD = { blazer: 0.022, shirt: 0.012, hoodie: 0.025 };
// Sirt bo'yicha: barmoq sirti cho'qqidan kamida SURF_PAD tashqarida; SURF_NEAR dan uzoq cho'qqi normali hisobga olinmaydi
const SURF_PAD = 0.004, SURF_NEAR = 0.05;
// Silliq sirt tekisligi radiusi (m): bilak probi (ARM_R + SURF_PAD) dan katta — undan uzoq nuqta kirmaydi
const SURF_R = 0.035, SURF_W = 1.5;   // SURF_W — to'liq ulush uchun og'irliklar yig'indisi (~1.5 yaqin cho'qqi)
const _sp = new THREE.Vector3(), _sn = new THREE.Vector3();
// Bilak nuqtalari (lowerarm → hand ulushi) va bilak radiusi (m)
const _hq = new THREE.Quaternion(), ARM_PROBE = [0.5, 0.75], ARM_R = 0.026;
const PROBE_BONES = ["index_01", "middle_01", "ring_01", "pinky_01", "thumb_01", "index_02", "index_03", "middle_02", "middle_03", "ring_02", "ring_03", "pinky_02", "pinky_03", "thumb_02", "thumb_03", "hand",
  "index_04_leaf", "middle_04_leaf", "ring_04_leaf", "pinky_04_leaf", "thumb_04_leaf"];
const _hm = new THREE.Matrix4(), _hv = new THREE.Vector3(), _hl = new THREE.Vector3(), _hc = new THREE.Vector3(), _hp = new THREE.Vector3(), _n0 = new THREE.Vector3(), _n1 = new THREE.Vector3(), _ns = new THREE.Line3();
function headPush(H, sd, sh, pad, collar, out) {
  const s = sh.bone.getWorldScale(_hp).x;
  sh.bone.localToWorld(_hc.copy(sh.c));
  _ns.set(H.bones.neck_01.getWorldPosition(_n0), sh.bone.getWorldPosition(_n1));
  out.set(0, 0, 0);
  let worst = 0;
  // qo'l zanjiri va kaft daraxti bir marta yangilanadi (har suyakda getWorldPosition butun zanjirni qayta hisoblardi)
  const hb = H.bones["hand_" + sd];
  hb.updateWorldMatrix(true, true);
  const la = new THREE.Vector3().setFromMatrixPosition(H.bones["lowerarm_" + sd].matrixWorld), ha = new THREE.Vector3().setFromMatrixPosition(hb.matrixWorld);
  const pts = PROBE_BONES.map((n) => H.bones[`${n}_${sd}`]).filter(Boolean).map((b) => [new THREE.Vector3().setFromMatrixPosition(b.matrixWorld), FINGER_R]);
  for (const k of ARM_PROBE) pts.push([la.clone().lerp(ha, k), ARM_R]);      // bilak (uzun soch orqada osilib turadi)
  const toHead = _hm.copy(sh.bone.matrixWorld).invert(), hq = sh.bone.getWorldQuaternion(_hq);   // matrixWorld getWorldPosition'da yangilangan
  for (const [w, R] of pts) {
    _hl.copy(w).applyMatrix4(toHead).sub(sh.c);
    const pr = (pad + R) / s;
    const q = Math.hypot(_hl.x / (sh.r.x + pr), _hl.y / (sh.r.y + pr), _hl.z / (sh.r.z + pr));
    if (q < 1) {
      const depth = (1 - q) * _hl.length() * s;
      if (depth > 0) { worst = Math.max(worst, depth); out.addScaledVector(_hv.copy(w).sub(_hc).normalize(), depth * depth); }
    }
    // sirt nuqtalari: SURF_R radiusidagi cho'qqilarning silliq (og'irlikli) tekisligi bo'yicha ishorali masofa (ellipsoiddan
    // chiqib turgan turmak/dumcha). Bitta eng yaqin cho'qqi normali sochda kadrdan kadrga sakraydi (QA BUG-K2-3).
    const conf = sh.surf ? surfPlane(sh.surf, _hl.add(sh.c), SURF_R / s, _sp, _sn) : 0;
    if (conf > 0) {
      const dist = _sn.dot(_hp.copy(_hl).sub(_sp)) * s, depth = (R + SURF_PAD - dist) * conf;
      if (depth > 0) { worst = Math.max(worst, depth); out.addScaledVector(_sn.applyQuaternion(hq).normalize(), depth * depth); }
    }
    const c = _ns.closestPointToPoint(w, true, _hp), d = w.distanceTo(c), depth = (NECK_R + NECK_PAD + collar + R) * s - d;
    if (depth > 0 && d > 1e-5) { worst = Math.max(worst, depth); out.addScaledVector(_hv.copy(w).sub(c).normalize(), depth * depth); }
  }
  // surish yo'nalishi — barcha kirgan nuqtalar yo'nalishlarining chuqurlik² og'irlikli o'rtachasi, kattaligi — eng chuqur kirish:
  // eng chuqur nuqta almashganda yo'nalish sakramaydi (QA BUG-K2-3)
  if (worst > 0) out.normalize().multiplyScalar(worst);
  return worst;
}

// "Iyak kaftda" (idle 2): o'ng qo'l mushti iyak OSTIDA — barmoqlarning o'rta bo'g'inlari (musht tepasi) iyakka tegib turadi,
// kaft bo'yinga qaragan, bilak pastda va bo'yindan oldinda. Bilak nishoni 3 iteratsiyada musht tepasi bo'yicha tuzatiladi.
const FIST = 3.4, CHIN_GAP = 0.016, CHIN_FWD = 0.012;
const _c = new THREE.Vector3(), _k = new THREE.Vector3();
function chinOnFist(H, dirW, sd = "r", collar = 0) {
  const ch = headShapeOf(H);
  if (!ch || !ch.chin) return false;
  const chin = ch.bone.localToWorld(_c.copy(ch.chin));
  const up = dirW(0, 1, 0), fwdW = dirW(0, 0, 1);
  const goal = chin.clone().addScaledVector(up, -CHIN_GAP * H.model.scale.y).addScaledVector(fwdW, CHIN_FWD);
  const sg = sd === "l" ? 1 : -1;
  const fingers = dirW(-0.25 * sg, 1, -0.15), palm = dirW(-0.35 * sg, 0, -1), pole = dirW(0.5 * sg, -1, 0.35);
  const w = goal.clone().addScaledVector(up, -0.085).addScaledVector(fwdW, -0.01);
  for (let i = 0; i < 3; i++) {
    armIK(H, sd, w, pole);
    orientHand(H, sd, fingers, palm);
    resetFingers(H, sd);
    curlFingers(H, sd, () => FIST, 0.5);
    // musht tepasi: ko'rsatkich va o'rta barmoq o'rta bo'g'inlari o'rtasi
    H.bones["index_02_" + sd].getWorldPosition(_k).add(H.bones["middle_02_" + sd].getWorldPosition(_p)).multiplyScalar(0.5);
    w.add(_d2.copy(goal).sub(_k));
  }
  const pose = () => { armIK(H, sd, w, pole); orientHand(H, sd, fingers, palm); resetFingers(H, sd); curlFingers(H, sd, () => FIST, 0.5); };
  pose();
  // OW: iyak cho'qqisi (o'rta chiziq, eng past) har boshda boshqa joyda — barmoq uchlari iyak/jag' sirtiga 7–11 mm kirardi
  // (pose-probe), UBC'da 6–8 mm. Sirt bo'yicha eng chuqur kirish shuncha musht pastga tushiriladi (≤ 4 o'tish).
  // Bo'yin: kaft bo'yinga qaragan, bukilgan barmoq uchlari bo'yin kapsulasiga kirsa musht oldinga suriladi (UBC erkak 7 mm)
  // Faqat barmoq uchlari (03 va leaf) tekshiriladi — musht tepasi (02 bo'g'inlar) iyakka tegib turishi kerak. Kirgan uch
  // sirt normali bo'ylab (lab/iyak oldidan — oldinga, ostidan — pastga), bo'yindan — gorizontal tashqariga suriladi; jami
  // surilish FIST_MOVE bilan cheklanadi (musht iyakdan uzoqlashib "havoda" qolmasin)
  const surf = ch.surf || H.chinSurf;
  let moved = 0;
  for (let i = 0; i < 5 && moved < FIST_MOVE; i++) {
    const d = surf ? fistInSurf(H, sd, ch.bone, surf, _d2) : 0, n = d >= 0.001 ? 0 : fistInNeck(H, sd, collar, _d2);
    const m = Math.min(Math.max(d, n) * 1.2 + 0.001, FIST_MOVE - moved);
    if (Math.max(d, n) < 0.001) break;
    w.addScaledVector(_d2, m); moved += m;
    pose();
  }
  thumbOffNeck(H, sd, collar);
  return true;
}
// Barmoq uchlari bo'yin kapsulasiga (NECK_R + NECK_PAD + yoqa + FINGER_R) eng chuqur kirishi, m; dir — gorizontal surish yo'nalishi
function fistInNeck(H, sd, collar, dir) {
  const neck = H.bones.neck_01, head = H.bones.Head;
  if (!neck || !head) return 0;
  H.bones["hand_" + sd].updateWorldMatrix(true, true);
  const R = (NECK_R + NECK_PAD + collar + FINGER_R) * head.getWorldScale(_hp).x;
  _ns.set(neck.getWorldPosition(_n0), head.getWorldPosition(_n1));
  let worst = 0;
  for (const n of FIST_PTS) {
    const b = H.bones[`${n}_${sd}`];
    if (!b) continue;
    _hl.setFromMatrixPosition(b.matrixWorld);
    const c = _ns.closestPointToPoint(_hl, true, _hc), depth = R - _hl.distanceTo(c);
    if (depth > worst) { worst = depth; dir.subVectors(_hl, c).setY(0).normalize(); }
  }
  return worst;
}
// Barmoq uchlari bosh sirtiga (headSurf, Head lokal) eng chuqur kirishi, m (0 — tashqarida)
const FIST_PTS = ["index", "middle", "ring", "pinky"].flatMap((f) => [`${f}_03`, `${f}_04_leaf`]), FIST_MOVE = 0.03;   // OW: ba'zi boshlarda (iyagi kichik) uch labga kirardi — 2–3 sm surish kerak
function fistInSurf(H, sd, bone, surf, dir) {
  const s = bone.getWorldScale(_hp).x, toHead = _hm.copy(bone.matrixWorld).invert(), hq = bone.getWorldQuaternion(_hq);
  H.bones["hand_" + sd].updateWorldMatrix(true, true);
  let worst = 0;
  for (const n of FIST_PTS) {
    const b = H.bones[`${n}_${sd}`];
    if (!b) continue;
    _hl.setFromMatrixPosition(b.matrixWorld).applyMatrix4(toHead);
    // ulush (conf) bilan ko'paytirilmaydi: lab/iyak burchagida normallar turlicha — ulush kichik, kirish ko'rinmay qolardi (OW)
    if (surfPlane(surf, _hl, SURF_R / s, _sp, _sn) < 0.15) continue;
    const depth = FINGER_R + SURF_PAD - _sn.dot(_hv.copy(_hl).sub(_sp)) * s;
    if (depth > worst) { worst = depth; dir.copy(_sn).applyQuaternion(hq).normalize(); }
  }
  return worst;
}
// Bosh barmoq bo'yindan tashqarida (VIS-08, UBC'da bosh barmoq mesh'i bo'yinga 8–15 mm kirardi): kaft bo'yinga qaragan, bosh
// barmoq musht oldida — uning nuqtalari bo'yin kapsulasidan (NECK_R + NECK_PAD + yoqa + THUMB_R) ichkarida bo'lsa, thumb_01
// eng chuqur nuqtani kapsuladan tashqariga chiqaradigan burchakka buriladi (3 o'tishgacha). Suyak nuqtasi o'lchanadi,
// kesishuv esa mesh sirtida — THUMB_R bosh barmoq mesh'i qalinligi (UBC ~1.4 sm).
const THUMB_R = 0.016, THUMB_PTS = [["thumb_02", "thumb_03", 0.5], ["thumb_03", null, 0], ["thumb_03", "thumb_04_leaf", 0.5], ["thumb_04_leaf", null, 0]];
const _tc = new THREE.Vector3(), _tp = new THREE.Vector3(), _ta = new THREE.Vector3(), _tb = new THREE.Vector3();
const _tl = new THREE.Line3(), _tqq = new THREE.Quaternion();
export function thumbOffNeck(H, sd, collar = 0) {
  const t1 = H.bones["thumb_01_" + sd], neck = H.bones.neck_01, head = H.bones.Head;
  if (!t1 || !neck || !head) return 0;
  const s = head.getWorldScale(_tp).x, R = (NECK_R + NECK_PAD + collar + THUMB_R) * s;
  let worst = 0;
  for (let it = 0; it < 3; it++) {
    t1.updateWorldMatrix(true, true);
    _tl.set(neck.getWorldPosition(_ta), head.getWorldPosition(_tb));
    worst = 0;
    let wp = null;
    for (const [a, b, k] of THUMB_PTS) {
      const A = H.bones[`${a}_${sd}`], B = b && H.bones[`${b}_${sd}`];
      if (!A) continue;
      const pt = A.getWorldPosition(new THREE.Vector3());
      if (B) pt.lerp(B.getWorldPosition(_tp), k);
      const d = pt.distanceTo(_tl.closestPointToPoint(pt, true, _tc)), depth = R - d;
      if (depth > worst) { worst = depth; wp = pt; }
    }
    if (worst < 0.001) break;
    // eng chuqur nuqtani kapsula o'qidan tashqariga: thumb_01 atrofida (pivot → nuqta) × (surish) o'qi bo'yicha
    const piv = t1.getWorldPosition(_ta), arm = _tb.copy(wp).sub(piv), out = _tl.closestPointToPoint(wp, true, _tc);
    const push = out.subVectors(wp, out).normalize(), ax = new THREE.Vector3().crossVectors(arm, push);
    if (ax.lengthSq() < 1e-10) break;
    const ang = Math.min(0.6, Math.atan2(worst * 1.15, arm.length()));
    rotateWorld(t1, _tqq.setFromAxisAngle(ax.normalize(), ang));
  }
  return worst;
}

/**
 * Idle pozasi (IDLE.*): son ustida / qo'llar ensada (orqaga suyangan) / iyak kaftda / cho'zilish / ekrandan o'qish (o'ng qo'l
 * sichqonchada) — sukut kamerada siluet farqi. L, dirW — ish joyi lokal → dunyo (step ichidagi yordamchilar).
 */
function idlePose(H, e, pose, t, A, L, dirW) {
  if (pose === IDLE.NAPE) {
    leanForward(H, -0.16);
    const hd = H.bones.Head.getWorldPosition(new THREE.Vector3());
    const sh = headShapeOf(H), pad = HAIR_PAD[e.look.hairStyle] ?? 0.015, collar = COLLAR_PAD[e.look.outfit] || 0;
    for (const sd of ["l", "r"]) {
      const sg = sd === "l" ? 1 : -1;
      // OW ayoli: dumcha boshning o'rta-orqasidan osilib turadi — barmoqlar bir-biriga kirishmaydi, kaftlar ensaning ikki
      // yonida (dumchadan chetda), barmoqlar tepaga-ichkariga
      const tail = H.kind === "ow" && H.female;
      const w = hd.clone().add(tail ? dirW(0.1 * sg, -0.01, -0.05) : dirW(0.085 * sg, 0.03, -0.1)), pole = dirW(sg, 0.9, 0.1);
      const fwd = tail ? dirW(-0.25 * sg, 0.45, -0.85) : dirW(-sg, 0.3, 0), palm = tail ? dirW(-sg, 0, 0.2) : dirW(0, 0, 1);
      // Har kadr noldan (natija kadr tarixiga bog'liq emas). Kesh sinab ko'rildi (QA BUG-K2-2): surilish to'planadi yoki
      // so'ndirilsa qo'l bosh modeli tekshirmagan joyga (bo'yin mesh'iga) sirpanadi — narx o'rniga headPush arzonlashtirildi.
      // barmoqlar bukilishi kaftga nisbatan o'zgarmaydi — 1-iteratsiyada hisoblanib, keyingilarida lokal holati qaytariladi
      let fing = null;
      for (let i = 0; ; i++) {
        armIK(H, sd, w, pole);
        orientHand(H, sd, fwd, palm);
        if (!fing) { resetFingers(H, sd); curlFingers(H, sd, () => 0.5, 0.2); fing = fingerSnap(H, sd); }
        else { for (const [b, q] of fing) b.quaternion.copy(q); H.bones["hand_" + sd].updateMatrixWorld(true); }
        const depth = sh ? headPush(H, sd, sh, pad, collar, _d2) : 0;
        if (i === 8 || depth < 0.002) break;
        w.add(_d2.multiplyScalar(1.1));
      }
    }
    lookAt(H, L(Math.sin(t * 0.3 + e.phase) * 1.2, 1.22, 2), 0.4);   // juda tepaga qarasa qorachiq qovoq ostida qoladi
  } else if (pose === IDLE.CHIN) {
    leanForward(H, 0.3);
    // bosh avval (qarash) — musht va bosh barmoq boshning oxirgi holatiga qo'yiladi (keyin bosh burilsa iyak mushtdan siljiydi)
    lookAt(H, L(A.screen.x + Math.sin(t * 0.25 + e.phase) * 0.4, A.screen.y, A.screen.z), 0.5);
    restOnLap(H, dirW, "l");
    if (!chinOnFist(H, dirW, "r", COLLAR_PAD[e.look.outfit] || 0)) restOnLap(H, dirW, "r");
  } else if (pose === IDLE.STRETCH) {
    // cho'zilish: orqaga egilib, qo'llar bosh tepasida (bilaklar bosh tepasidan biroz yuqorida, kaftlar tepaga), tirsaklar yonga
    leanForward(H, -0.22);
    const hd = H.bones.Head.getWorldPosition(new THREE.Vector3()), k = H.model.scale.y;
    for (const sd of ["l", "r"]) {
      const sg = sd === "l" ? 1 : -1;
      armIK(H, sd, hd.clone().add(dirW(0.075 * sg, 0.3 * k, -0.04)), dirW(sg, 0.1, -0.35));
      orientHand(H, sd, dirW(-sg, 0.35, 0), dirW(0, 1, 0));
      resetFingers(H, sd); curlFingers(H, sd, () => 0.3, 0.1);
    }
    lookAt(H, L(0, 1.55, 2), 0.35);
  } else if (pose === IDLE.READ) {
    // ekrandan o'qish: biroz engashgan, o'ng qo'l sichqonchada (scroll), chap qo'l son ustida, nigoh ekran bo'ylab sekin
    leanForward(H, 0.14);
    restOnLap(H, dirW, "l");
    const lap = !!A.touchpad, M = A.mouse || A.touchpad;
    if (M) {
      const key = L(M.x, M.y, M.z + (lap ? 0 : 0.035)), top = M.y - (lap ? 0 : 0.004), fwd = dirW(0.18, 0.22, 1);
      reachAssist(H, "r", wristGuess(key, top, fwd));
      placeHand(H, "r", key, top, fwd, dirW(-0.12, -1, 0.2), dirW(-0.55, -1, -0.35), () => 0);
    } else restOnLap(H, dirW, "r");
    lookAt(H, L(A.screen.x + Math.sin(t * 0.2 + e.phase) * 0.15, A.screen.y + 0.03, A.screen.z), lap ? LAPTOP_GAZE : 0.55);
  } else {
    restOnLap(H, dirW);   // klipda qo'llar son ichiga kirib ketardi (ayollarda ayniqsa) — kaft son ustida yotadi
    lookAt(H, L(Math.sin(t * 0.4 + e.phase) * 1.5, 1.1, 2), 0.5);   // idle: sekin atrofga qaraydi
  }
}

// O'tirish: UBC klipi chanoqni ildizdan SIT_BACK orqada, SIT_LIFT pastda qo'yadi. Boshqa rig (OW paketi) o'z
// kalibrlashini beradi (H.sit: klipdagi chanoq joyi) — chanoq o'rindiq tepasida, markazidan biroz oldinda bo'ladi.
// k — stul masshtabi (pivot — pol, o'rindiq tepasi seat.y·k): OW chanoqni o'rindiqqa qo'yadi, UBC klipi sukut stulga
// (o'rindiq 0.458) kalibrlangan — o'rindiq qancha pastlasa shuncha tushadi.
const sitBack = (H) => (H.sit ? -H.sit.pelvisZ + H.sit.fwd : SIT_BACK);
// Stol ostidagi tizza bo'shlig'i — layout anchor bermasa (eski layout) sukut stol qiymatlari
const KNEE_STUB = { front: 0.4455, drawerX: 0.177, drawerY: 0.479 };
const sitLift = (H, seat, k = 1) => {
  const y = seat ? seat.y : 0.458;
  return H.sit ? y * k + H.sit.above - H.sit.pelvisY : SIT_LIFT - y * (1 - k);
};

// Stul o'tirgan odamga moslashadi (looks.js chairScaleOf). UBC klipi chanoqni o'rindiqqa nisbatan qotirgan: o'rindiq pastlasa
// yelka klaviaturaga yaqinlashib tirsak bukiladi (VIS-05 60–120°) — odam o'rindiqda shuncha orqaroq o'tiradi (UBC_BACK × pasayish).
const UBC_BACK = 1.2;
const chairK = (e) => (e.H ? chairScaleOf(e.H.female, e.look.height, !!e.H.sit) : 1);   // placeholder — sukut stul

// Yuz ifodasi: holat → qovoq/qosh; ko'z qisish faqat sahna baribir chizilayotganda (idle 0 fps qoidasi saqlanadi)
const FACE = { busy: [0.22, -0.0006, -0.0022], waiting: [0.0, 0.0028, 0.0012], idle: [0.12, 0, 0], off: [1, 0, 0] };
function blink(t, phase) {
  const period = 3.2 + (phase % 2.6);                  // 3.2–5.8 s, har xodimda boshqa
  const k = ((t + phase * 1.7) % period) / 0.16;        // 0.16 s yumilib-ochiladi
  return k < 1 ? Math.sin(k * Math.PI) : 0;
}

// Skelet har SkinnedMesh uchun suyak DataTexture'ini yaratadi — xodim o'chirilganda bo'shatilmasa GPU'da to'planadi
function disposeHuman(H) {
  H.root.removeFromParent();
  H.mixer.stopAllAction();
  H.mixer.uncacheRoot(H.model);
  const sk = new Set();
  H.root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) sk.add(o.skeleton); });
  sk.forEach((s) => s.dispose());
  H.materials().forEach((m) => { if (!m.userData.shared) m.dispose(); });   // aksessuar materiallari umumiy (kesh)
}

// Holat → o'tirish klipi; uxlash (off) — idle klipi 0-kadrda qotgan. busy + real mocap (H.mocap): yozish klipi, ustida
// sichqoncha klipi qatlam sifatida (og'irligi har kadr busy'da — o'ng qo'l sichqonchaga o'tish ulushi), boshqa holatda so'nadi.
function playState(H, state, fade) {
  const mouse = H.mocap && H.actions.Sitting_Mouse;
  if (mouse) {
    if (state === "busy") mouse.stopFading().reset().setEffectiveWeight(0).play();
    else if (mouse.isRunning()) mouse.fadeOut(fade);
  }
  if (state === "busy" && H.mocap) play(H, "Sitting_Typing", fade);
  else if (state === "waiting") play(H, "Sitting_Talking_Loop", fade);
  else if (state === "off") { play(H, "Sitting_Idle_Loop", fade, 0); H.cur.time = 0; }
  else play(H, "Sitting_Idle_Loop", fade);
}

export function createAgents(root, fx, { onActivity, alias = {}, helperColors = {} } = {}) {
  const ents = new Map();
  let kit = null, stations = [], shadows = false, selected = null, motionOn = 1;
  const placeholderGeo = new THREE.CapsuleGeometry(0.2, 0.55, 3, 10);
  const _v = new THREE.Vector3(), _d = new THREE.Vector3();

  function worldOf(st, lx, ly, lz) {
    const c = Math.cos(st.ry), s = Math.sin(st.ry);
    return new THREE.Vector3(st.x + lx * c + lz * s, ly, st.z - lx * s + lz * c);
  }

  function buildBody(e) {
    if (e.H) { disposeHuman(e.H); e.H = null; }
    if (e.ph) { e.ph.removeFromParent(); e.ph.material.dispose(); e.ph = null; }
    if (kit) {
      const H = makeHuman(kit, e.look, e.color, e.seed, alias[e.role] || e.role);
      headShapeAtBind(H);                         // bind pozada (tik) — idle pozalar uchun iyak/bosh shakli
      H.model.position.z = sitBack(H); H.model.position.y = sitLift(H, null);
      H.setShadow(shadows);
      playState(H, e.state, 0);
      H.root.userData.role = e.role;
      e.H = H;
      root.add(H.root);
    } else {
      e.ph = new THREE.Mesh(placeholderGeo, new THREE.MeshStandardMaterial({ color: e.color, roughness: 0.8 }));
      e.ph.position.y = 0.82;
      root.add(e.ph);
    }
    place(e);
  }

  function place(e) {
    const st = e.st;
    if (e.H) {
      const A = st.anchors || {}, seat = A.seat, k = chairK(e), sz = seat ? seat.z : 0;
      const back = e.H.sit ? 0 : UBC_BACK * (seat ? seat.y : 0.458) * (1 - k);
      // chanoq z (ish joyi lokal); ayol — stolga yaqinroq, stul ham shuncha oldinga (seat-fit.js; new.js chairScales orqali suradi)
      const ow = !!e.H.sit, fit = seatFit(e.H.female, ow, k, (ow ? e.H.sit.fwd : 0) + sz * k + SEAT_FWD - back, sz, (A.knee || KNEE_STUB).front, !!e.H.mocap);
      e.chairDz = fit.chairDz;
      e.H.model.position.z = fit.pelvisZ + (ow ? -e.H.sit.pelvisZ : SIT_BACK);   // = sitBack + … (chanoq klipda ildizdan shuncha orqada)
      e.H.model.position.y = sitLift(e.H, seat, k);
      e.H.root.position.set(st.x, 0, st.z); e.H.root.rotation.y = st.ry; e.H.root.updateMatrixWorld(true);
    }
    if (e.ph) e.ph.position.set(st.x, 0.82, st.z);
    fx.rings.set(e.role, { x: st.x, z: st.z, state: e.state, phase: e.phase });
    e.settle = SETTLE;
  }

  function syncBlobs() { fx.blobs.set([...ents.values()].map((e) => ({ x: e.st.x, z: e.st.z, ry: e.st.ry, w: 0.8, d: 0.9 }))); }

  function applyState(e, prev) {
    fx.rings.set(e.role, { state: e.state });
    fx.screens.set(e.seat, e.state, e.color, e.seed);
    if (e.H) {
      playState(e.H, e.state, 0.35);
    }
    e.settle = SETTLE;
    // idle'ga kirdi: joriy poza yana bir muddat turadi (holat almashinuvi klip fade bilan — poza blend kerak emas)
    if (e.state === "idle" && prev !== "idle") {
      const now = performance.now() / 1000;
      Object.assign(e.idle, { k: 1, mk: 1, mKind: MICRO.NONE, sh: { yaw: 0, roll: 0 }, next: idleDue(now, e.seed, e.idle.n, e.idle.pose), mNext: microDue(now, e.seed) });
    }
    if (prev !== e.state) emitActivity(e);
  }

  function emitActivity(e) {
    if (!onActivity) return;
    const a = { role: e.role, doing: null, game: null, talkTo: e.talkTo || null, listenTo: e.listenTo || null, walking: false };
    const key = JSON.stringify(a);
    if (key !== e.lastActivity) { e.lastActivity = key; onActivity(a); }
  }

  const headOf = (e, out = new THREE.Vector3()) => (e.H ? e.H.bones.Head.getWorldPosition(out) : out.set(e.st.x, 1.25, e.st.z));

  return {
    ents,
    get kit() { return kit; },
    /** Odam modellari tayyor: placeholder'lar odamga almashadi. Yangi obyektlar ro'yxatini qaytaradi (compileAsync uchun). */
    /**
     * Odam modellari tayyor: placeholder'lar bo'laklab odamga almashadi (har task'da `per` ta — long task bo'lmasin).
     * yieldFn — keyingi task'gacha kutish (kadr chizilishi uchun).
     */
    async setKit(k, { per = 2, yieldFn = null } = {}) {
      kit = k;
      let n = 0;
      for (const e of [...ents.values()]) {
        if (!ents.has(e.role) || e.H) continue;
        buildBody(e);
        if (yieldFn && ++n % per === 0) await yieldFn();
      }
    },
    /** Shader'larni oldindan kompilyatsiya qilish uchun bitta vaqtinchalik odam (LOD0 va LOD1 ko'rinadigan holda) */
    warmup(k) {
      const H = makeHuman(k, lookFor("team-lead"), "#888888", 3);
      H.setShadow(shadows);
      H.root.traverse((o) => { if (o.isMesh) o.visible = true; });
      return { object: H.root, dispose: () => disposeHuman(H) };
    },
    /** O'rin indeksi → [o'rin, stul masshtabi, oldinga surilish (m, ish joyi +z)] — faqat sukutdan farqlilari; new.js mebelni
     * shunga qarab qayta bake qiladi. */
    chairScales() {
      const out = [];
      for (const e of ents.values()) { const k = chairK(e), dz = e.chairDz || 0; if (k < 1 || dz > 0) out.push([e.seat, +k.toFixed(3), dz]); }
      return out.sort((a, b) => a[0] - b[0]);
    },
    setShadows(on) { shadows = on; for (const e of ents.values()) if (e.H) e.H.setShadow(on); },
    setStations(list) {
      stations = list;
      for (const e of ents.values()) { e.st = stations[e.seat]; place(e); fx.screens.set(e.seat, e.state, e.color, e.seed); }
      syncBlobs();
    },
    /** @returns {boolean} yangi xodim qo'shildimi */
    upsert(a, seat, all, repo) {
      let e = ents.get(a.role), added = false;
      const color = a.color || "#7aa2f7";
      if (!e) {
        e = { role: a.role, seat, st: stations[seat], state: a.state, color, look: lookFor(alias[a.role] || a.role), seed: hashStr(a.role), persona: personaOf(hashStr(a.role)), phase: (hashStr(a.role) % 1000) / 160,
          helpers: [], lastMsg: "", anchorOff: a.state === "waiting" ? 1.3 : 0.45, talkUntil: 0 };
        e.idle = { pose: e.persona.idle, from: e.persona.idle, k: 1, n: 0, next: Infinity,   // idle poza almashinuvi (K1)
          mNext: Infinity, mKind: MICRO.NONE, mk: 1, sh: { yaw: 0, roll: 0 }, shFrom: { yaw: 0, roll: 0 } };   // mikro-harakat (K2)
        ents.set(a.role, e);
        buildBody(e);
        applyState(e, null);
        syncBlobs();
        added = true;
      } else {
        if (e.color !== color) { e.color = color; if (e.H) e.H.setShirt(color); if (e.ph) e.ph.material.color.set(color); fx.screens.set(e.seat, e.state, color, e.seed); }
        if (e.state !== a.state) { const prev = e.state; e.state = a.state; applyState(e, prev); }
      }
      // yordamchilar (subagentlar): 4 tagacha dron stol atrofida
      const want = (a.helpers || []).slice(0, 4);
      if (want.map((h) => h.type).join() !== e.helpers.map((h) => h.type).join()) {
        e.helpers = want.map((h, i) => (e.helpers[i] && e.helpers[i].type === h.type ? e.helpers[i] : { type: h.type, color: helperColors[h.type] || helperColor(h.type), born: -1, phase: i * 1.9 + e.phase }));
        e.settle = Math.max(e.settle, 0.5);
      }
      // SendMessage → hamkasbga konvert uchadi
      const m = /^SendMessage\s+(\S+)/.exec(a.what || "");
      if (a.state === "busy" && m && m[0] !== e.lastMsg) {
        e.lastMsg = m[0];
        const name = m[1].replace(/…$/, "");
        const target = all.find((x) => x.role !== a.role && (x.role === name || (repo && name.length > repo.length + 1 && `${repo}-${x.role}`.startsWith(name))));
        const te = target && ents.get(target.role);
        if (te) {
          fx.envelopes.send(headOf(e).add(_v.set(0, 0.5, 0)), headOf(te).add(_v.set(0, 0.5, 0)), e.color);
          e.talkTo = te.role; te.listenTo = e.role; e.talkUntil = te.talkUntil = performance.now() / 1000 + 3;
          emitActivity(e); emitActivity(te);
        }
      } else if (!m) e.lastMsg = "";
      return added;
    },
    remove(role) {
      const e = ents.get(role);
      if (!e) return;
      if (e.H) disposeHuman(e.H);
      if (e.ph) { e.ph.removeFromParent(); e.ph.material.dispose(); }
      fx.rings.remove(role);
      fx.screens.set(e.seat, "off", "#000", 0);
      ents.delete(role);
      syncBlobs();
    },
    head: headOf,
    /** Keyingi idle poza almashinuvi vaqti (performance.now()/1000 s) yoki Infinity — 0 fps'da new.js shu paytga bitta kadr uyg'otadi */
    nextWake() {
      let at = Infinity;
      for (const e of ents.values()) if (e.state === "idle" && e.H) at = Math.min(at, e.idle.next, motionOn ? e.idle.mNext : Infinity);
      return at;
    },
    /** Yorliq anchor'i: bosh + offset (waiting'da romb ustida) yoki stol */
    anchor(role, kind = "head", offsetY = 0, out = new THREE.Vector3()) {
      const e = ents.get(role);
      if (!e) return null;
      if (kind === "desk") return worldOf(e.st, 0, 0.95 + offsetY, 0.83);
      return headOf(e, out).add(_v.set(0, e.anchorOff + offsetY, 0));
    },
    deskPos: (role) => { const e = ents.get(role); return e ? worldOf(e.st, 0, 0.9, 0.35) : null; },
    /** Tanlangan xodim: unda "z z" chiqmaydi (labels-compact §6) */
    setSelected(role) { selected = role || null; },
    setHover(role) { for (const e of ents.values()) fx.rings.set(e.role, { hover: e.role === role }); },

    /**
     * Har chizilgan kadrda. @returns {boolean} keyingi kadr ham kerakmi (ambient)
     */
    step(dt, t, camera, lod, motion, ppm = 100) {
      // glyph'lar ekranda 14…22 px (labels-compact §6): yaqin zoom'da DOM chipdan kattalashmaydi
      const dScale = diamondScale(ppm), zScale = zzzScale(ppm);
      let animating = false;
      const diamonds = [], zzz = [], helpers = [];
      const now = performance.now() / 1000;
      motionOn = motion;
      for (const e of ents.values()) {
        const s = e.state;
        if (e.settle > 0) { e.settle -= dt; animating = true; }
        if (s === "busy" || s === "waiting") animating = true;
        if (e.talkTo || e.listenTo) { if (now > e.talkUntil) { e.talkTo = e.listenTo = null; emitActivity(e); } else animating = true; }
        const target = s === "waiting" ? 1.3 : 0.45;
        e.anchorOff += (target - e.anchorOff) * Math.min(1, dt * 6);
        if (Math.abs(target - e.anchorOff) > 0.01) animating = true;
        const H = e.H;
        if (s === "idle" && H) {
          const c = e.idle;
          if (now >= c.next) {   // poza almashadi; reduced motion — blendsiz (shu kadrning o'zi chiziladi)
            c.from = c.pose; c.pose = nextIdlePose(e.seed, c.n, c.pose, CHIN_IN_CYCLE && !!H.sit); c.n++;
            c.k = motion ? 0 : 1; c.next = idleDue(now, e.seed, c.n, c.pose);
          }
          if (c.k < 1) { c.k = Math.min(1, c.k + dt / IDLE_BLEND); animating = true; }
          if (now >= c.mNext) {   // mikro-harakat: shu slotda poza almashmayotgan bo'lsa (blend yo'q) va harakat yoqilgan bo'lsa
            const slot = Math.round((c.mNext - IDLE_STAGGER * frac(e.seed, 0, 0x2b9d)) / IDLE_SLOT);
            c.mNext = microDue(now, e.seed);
            const kind = motion && c.k >= 1 ? microKind(e.seed, slot) : MICRO.NONE;
            if (kind !== MICRO.NONE) {
              c.mKind = kind; c.mk = 0;
              if (kind === MICRO.SHIFT) { c.shFrom = c.sh; c.sh = microShift(e.seed, slot); }
            }
          }
          if (c.mk < 1) { c.mk = motion ? Math.min(1, c.mk + dt / MICRO_DUR) : 1; animating = true; }
        }
        if (H) {
          H.setLod(lod);
          updateAnim(H, dt);
          H.root.updateMatrixWorld(true);
          if (H.female) kneesIn(H, kneeMaxX(((e.st.anchors && e.st.anchors.knee) || KNEE_STUB).drawerX));   // tizza tortmaga kirmasin
          plantFeet(H);          // OW: bo'y farqi — taglik polda (UBC'da ankleH yo'q, o'zgarmaydi)
          const r = H.root;
          const L = (x, y, z) => r.localToWorld(_v.set(x, y, z)).clone();
          const dirW = (x, y, z) => _d.set(x, y, z).applyQuaternion(r.quaternion).clone();
          const A = e.st.anchors || ANCHOR_STUB;
          H.deskFront = (A.knee || KNEE_STUB).front;   // restOnLap: barmoq uchlari stol ostiga kirmasin
          const fc = FACE[s] || FACE.idle, P = e.persona;
          H.setFace(s === "off" ? 1 : Math.max(Math.max(0, fc[0] + P.lid), motion ? blink(t, e.phase) : 0), fc[1] + P.brow, fc[2]);
          // nafas: ko'krak qafasi (shader, normal bo'yicha) — faqat kadr baribir chizilganda (off — sleepSeated ichida)
          if (s !== "off") H.setBreath(motion ? 0.0025 * (0.5 + 0.5 * Math.sin(t * 2.4 * P.tempo + e.phase * 5)) : 0.0012);
          if (s === "busy") {
            // laptop (touchpad anchor'i bor): ekran past — ko'proq engashadi, bosh pastga egiladi; sichqoncha o'rniga touchpad
            const lap = !!A.touchpad, M = A.mouse || A.touchpad;
            // real mocap: tana tik (klipdagi odam kabi), faqat shaxsiy ±0.04 rad; noutbukda ham engashmaydi — bosh pastga qaraydi.
            // mocap'siz (paket yo'q) — eski usul: idle klip ustidan engashish
            if (!H.mocap) leanForward(H, 0.28 + P.lean + (lap ? LAPTOP_LEAN : 0));
            else if (P.lean) leanForward(H, P.lean);
            // sichqoncha/touchpad (anchor bo'lsa): o'ng qo'l vaqti-vaqti bilan klaviaturadan unga o'tadi (silliq)
            const mw = M ? THREE.MathUtils.smoothstep(Math.sin(t * P.mouse + e.phase * 2), 0.35, 0.75) * (lap ? 0.85 : 1) : 0;
            if (H.mocap) mocapMouseWeight(H, M ? mw : 0);
            const tgt = ["l", "r"].map((sd) => {
              const k = sd === "l" ? A.kbL : A.kbR, sg = sd === "l" ? 1 : -1;
              const tap = (i) => Math.pow(Math.max(0, Math.sin(t * 11 * P.tempo * motion + e.phase * 3 + i * 2.3 + (sd === "r" ? 1.1 : 0))), 6) * 0.35;
              let key = L(k.x, k.y, k.z), top = k.y, tp = tap;   // o'rta barmoq uchi nishoni
              if (sd === "r" && mw > 0) {
                // barmoq uchlari sichqoncha tugmalarida (old qismi), kaft uning orqa tepasida
                const m = L(M.x, M.y, M.z + (lap ? 0 : 0.035));   // touchpad: barmoq uchi pad markazida
                key = key.lerp(m, mw); top = THREE.MathUtils.lerp(k.y, M.y - (lap ? 0 : 0.004), mw); tp = (i) => tap(i) * (1 - mw);
              }
              return { sd, key, top, tp, fwd: dirW(-0.18 * sg, 0.22, 1), down: dirW(0.12 * sg, -1, 0.2), pole: dirW(0.55 * sg, -1, -0.35) };
            });
            // kalta qo'l / chetdagi sichqoncha: tirsak to'g'rilanib ketmasin — avval yelka, yetmasa tana nishon tomonga engashadi
            const rt = tgt[1];
            if (H.mocap) reachAssist(H, "r", wristGuess(rt.key, rt.top, rt.fwd), ...MOCAP_REACH);
            else reachAssist(H, "r", wristGuess(rt.key, rt.top, rt.fwd));
            for (const g of tgt) placeHand(H, g.sd, g.key, g.top, g.fwd, g.down, g.pole, g.tp);
            // vaqti-vaqti bilan klaviaturaga qarab oladi (sichqonchada emas paytda); reduced motion — yo'q
            const gw = motion ? glanceWeight(t, e.seed) * (1 - mw) : 0;
            const kb = _g.set((A.kbL.x + A.kbR.x) / 2, A.kbL.y, (A.kbL.z + A.kbR.z) / 2);
            lookAt(H, L(THREE.MathUtils.lerp(A.screen.x + P.gaze, kb.x, gw), THREE.MathUtils.lerp(A.screen.y, kb.y, gw), THREE.MathUtils.lerp(A.screen.z, kb.z, gw)),
              THREE.MathUtils.lerp(lap ? LAPTOP_GAZE : 0.55, KB_GAZE, gw));
          } else if (s === "waiting") {
            const kl = L(A.kbL.x, A.kbL.y, A.kbL.z), fl = dirW(-0.18, 0.22, 1);
            reachAssist(H, "l", wristGuess(kl, A.kbL.y, fl));
            placeHand(H, "l", kl, A.kbL.y, fl, dirW(0.12, -1, 0.2), dirW(0.55, -1, -0.35), () => 0);   // chap qo'l klaviaturada kutadi
            const sh = H.bones.upperarm_r.getWorldPosition(new THREE.Vector3());
            armIK(H, "r", sh.add(dirW(-0.18 + Math.sin(t * 7) * 0.12 * motion, 0.5, 0.12)), dirW(-1, -0.3, -0.3));
            orientHand(H, "r", new THREE.Vector3(0, 1, 0), dirW(0, 0, 1));
            curlFingers(H, "r", () => 0.1, 0.1);
          } else if (s === "off") {
            sleepSeated(H, e, t, motion, dirW);
          } else {
            const c = e.idle;
            microPose(H, c);
            if (c.k < 1) {   // poza almashinuvi: eski poza → yangi poza, suyaklar bo'yicha blend (ikkalasi ham IK bilan hisoblanadi)
              const base = snapBones(H, e.snapBase ||= []);
              idlePose(H, e, c.from, t, A, L, dirW);
              const from = snapBones(H, e.snapFrom ||= []);
              restoreBones(H, base);
              idlePose(H, e, c.pose, t, A, L, dirW);
              blendBones(H, from, THREE.MathUtils.smootherstep(c.k, 0, 1));
            } else idlePose(H, e, c.pose, t, A, L, dirW);
          }
          H.root.updateMatrixWorld(true);
        }
        const head = headOf(e, new THREE.Vector3());
        if (s === "waiting") diamonds.push({ x: head.x, y: head.y, z: head.z, phase: e.phase, scale: dScale });
        if (s === "off" && motion && e.role !== selected) zzz.push({ x: head.x, y: head.y, z: head.z, phase: e.phase % 1, scale: zScale });
        e.helpers.forEach((h, i) => {
          if (h.born < 0) h.born = t;
          if (t - h.born < 0.5) animating = true;
          const p = worldOf(e.st, HELPER_SLOTS[i][0], 1.45, HELPER_SLOTS[i][1]);
          helpers.push({ x: p.x, y: p.y, z: p.z, ry: e.st.ry + (HELPER_SLOTS[i][0] < 0 ? 0.6 : -0.6), color: h.color, born: h.born, phase: h.phase });
        });
      }
      fx.diamonds.update(diamonds, t, motion);
      fx.zzz.update(zzz, t, camera);
      fx.helpers.update(helpers, t, motion);
      if (helpers.length && motion) animating = animating || [...ents.values()].some((e) => e.state === "busy" && e.helpers.length);
      return animating;
    },
    /** Kadrdagi barcha odam obyektlari (raycast proksisi uchun pozitsiyalar) */
    pickTargets() { return [...ents.values()].map((e) => ({ role: e.role, x: e.st.x, z: e.st.z })); },
    dispose() {
      for (const role of [...ents.keys()]) this.remove(role);
      placeholderGeo.dispose();
    },
  };
}
