// Xodimlar: o'rin (ish joyi), odam modeli (yoki yuklanguncha placeholder), holat pozasi va indikatorlari.
// Holat → poza: busy — yozadi (IK qo'llar klaviaturada, barmoqlar), waiting — qo'l ko'taradi, idle — atrofga qaraydi,
// off — stul yonida tik turib mudraydi (ko'z yumuq, sekin chayqaladi). Indikatorlar fx/indicators.js da (instanced).
import * as THREE from "three";
import { makeHuman, play, updateAnim, armIK, orientHand, curlFingers, resetFingers, lookAt, leanForward, bowHead, reachAssist, plantFeet, SIT_BACK, SIT_LIFT } from "./humans.js";
import { lookFor, personaOf, chairScaleOf } from "./looks.js";
import { helperColor, hashStr } from "../world/palette.js";
import { diamondScale, zzzScale } from "../fx/scale.js";

const HELPER_SLOTS = [[-0.72, 0.55], [0.72, 0.55], [-0.72, 1.25], [0.72, 1.25]];   // ish joyi lokal (x, z)
const SETTLE = 0.7;                                     // holat almashgandan keyin animatsiya o'tishi (s)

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
const _p = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _d2 = new THREE.Vector3();

// Qo'lni klaviaturaga qo'yish: o'rta barmoq uchi `key` nuqtasiga (home row) tushadi, kaft markazi tugmalar tepasidan
// PALM_LIFT balandda, barmoqlar uch tugmaga tekkuncha bukiladi (qo'l havoda ham, klaviatura ichida ham emas).
// Bilak nishoni 4 iteratsiyada tuzatiladi: gorizontal — barmoq uchi xatosi, vertikal — kaft balandligi xatosi.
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
  // yozish: barmoqlar navbatma-navbat ko'tarilib tushadi (bukilish kamayadi — uch tugmadan uziladi, yana tegadi)
  resetFingers(H, sd);
  curlFingers(H, sd, (i) => c - tap(i), 0.35);
}

// placeHand'ning boshlang'ich bilak taxmini (reachAssist uchun): barmoq uchidan 15 sm orqada, kaft balandligida
function wristGuess(key, keyTop, fwd) {
  return _w.copy(fwd).setY(0).normalize().multiplyScalar(-0.15).add(key).setY(keyTop + PALM_LIFT).clone();
}

// Idle: kaftlar son ustida (tizzaga yaqin), barmoqlar bo'shashgan. Nishon son suyagi bo'ylab — bo'y/to'lalikdan qat'i nazar
// son yuzasiga tushadi (son qalinligi ~ 0.075 m + kaft).
const THIGH_TOP = 0.085;
function restOnLap(H, dirW, only) {
  for (const sd of only ? [only] : ["l", "r"]) {
    const hip = H.bones["thigh_" + sd].getWorldPosition(_p), knee = H.bones["calf_" + sd].getWorldPosition(_t);
    const along = _w.copy(knee).sub(hip);
    const target = hip.clone().addScaledVector(along, 0.62).add(_d2.set(0, THIGH_TOP * H.model.scale.y, 0));
    along.setY(0).normalize();
    armIK(H, sd, target, dirW(sd === "l" ? 1 : -1, -0.6, -0.6));
    orientHand(H, sd, along, _d2.set(0, -1, 0));
    resetFingers(H, sd);
    curlFingers(H, sd, () => 0.35, 0.2);
  }
}

// Uxlash (off): xodim o'z stuli yonida oyoqda tik turadi — ko'zlar yumuq, bosh biroz egilgan, juda sekin chayqalish va
// nafas (~0.2–0.3 Hz, boshda ~1 sm). Joy ish joyi lokal tizimida: stul (x ±0.33 m) yonida, stol old chetidan (z 0.45)
// orqada; tomoni — sukut kamera (azimut 45°) tarafi, stul uni to'smaydi; gavda tashqariga biroz burilgan.
const STAND_X = 0.7, STAND_Z = 0.02, STAND_TURN = 0.35, HOME_AZ = Math.PI / 4;
/** Tik turish joyi (ish joyi dunyo tizimida) va yo'nalishi; side +1 — xodimning chap tomoni (lokal +x). Test qilinadi. */
export function standPlacement(st) {
  const side = Math.sin(HOME_AZ - st.ry) >= 0 ? 1 : -1, c = Math.cos(st.ry), s = Math.sin(st.ry), lx = side * STAND_X;
  return { x: st.x + lx * c + STAND_Z * s, z: st.z - lx * s + STAND_Z * c, ry: st.ry + side * STAND_TURN, side, lx, lz: STAND_Z };
}
/**
 * Mudrash harakati (t — s, motion 0|1): chayqalish (rad, model to'piq atrofida), nafas b 0..1, bosh egilishi va
 * engashish (rad). Chastota 0.25 Hz × tempo (0.8…1.2) → 0.2–0.3 Hz; motion 0 — qotgan o'rta poza. Test qilinadi.
 */
export function dozeMotion(t, tempo, phase, motion) {
  const w = 2 * Math.PI * 0.25 * tempo, ph = phase * 5;
  const b = motion ? 0.5 + 0.5 * Math.sin(t * w + ph) : 0.5;
  return { swayX: 0.004 * Math.sin(t * w * 0.55 + ph + 1.3) * motion, swayZ: 0.006 * Math.sin(t * w * 0.8 + ph) * motion,
    breath: b, bow: 0.36 - 0.04 * b, lean: 0.05 - 0.025 * b };
}
function standSpot(e) {
  const H = e.H, p = standPlacement(e.st);
  H.root.position.set(p.x, 0, p.z);
  H.root.rotation.y = p.ry;
  H.model.position.set(0, 0, 0);
}
function standDoze(H, e, t, motion, dirW) {
  const m = dozeMotion(t, e.persona.tempo, e.phase, motion);
  H.model.rotation.set(m.swayX, 0, m.swayZ);   // butun gavda to'piq atrofida (taglik plantFeet bilan polda qoladi)
  leanForward(H, m.lean);                      // nafas olganda ko'krak biroz ko'tariladi, bosh ham
  bowHead(H, m.bow);
  H.setBreath(0.003 * m.breath);
  // bind poza (T/A-poza) → qo'llar yon tomonda pastga osilib turadi, kaft songa qaragan, barmoqlar bo'shashgan
  const B = H.bones;
  for (const sd of ["l", "r"]) {
    const sg = sd === "l" ? 1 : -1;
    const sh = B["upperarm_" + sd].getWorldPosition(new THREE.Vector3()), el = B["lowerarm_" + sd].getWorldPosition(_p), wr = B["hand_" + sd].getWorldPosition(_t);
    const len = sh.distanceTo(el) + el.distanceTo(wr);
    armIK(H, sd, sh.add(dirW(0.1 * sg, -0.97, 0.06).normalize().multiplyScalar(len * 0.97)), dirW(0.35 * sg, 0, -1));
    orientHand(H, sd, dirW(0.05 * sg, -1, 0.12), dirW(-sg, 0, -0.25));
    resetFingers(H, sd);
    curlFingers(H, sd, () => 0.35, 0.25);
  }
}

// Bosh shakli (Head suyagi lokal tizimida): iyak nuqtasi va bosh ellipsoidi (markaz + yarim o'qlar). Odam yaratilganda
// (skelet bind pozada, tik turadi) bir marta hisoblanadi va geometriya bo'yicha keshlanadi — keyin bosh qanday egilmasin,
// suyak bilan yuradi. Cho'qqi → Head lokal: boneInverse × bindMatrix × pos (gltfpack kvantlashida dekvantlash IBM ichida,
// shuning uchun "bind space" metr bo'lmasligi mumkin — faqat suyak lokal tizimiga ishonamiz).
// Iyak: root tizimida o'rta chiziq (|x − markaz| < 2 sm), yuz old qismi (z > markaz + 4 sm), eng pastki cho'qqi.
const HEAD_SHAPE = new WeakMap();
function headShapeAtBind(H) {
  const m = H.body;
  if (!m || !m.skeleton) return null;
  const hi = m.skeleton.bones.findIndex((b) => b.name === "Head");
  if (hi < 0) return null;
  const bone = m.skeleton.bones[hi];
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
    if (ci < 0) return null;
    sh = { chin: loc[ci], c: box.getCenter(new THREE.Vector3()), r: box.getSize(new THREE.Vector3()).multiplyScalar(0.5) };
    HEAD_SHAPE.set(m.geometry, sh);
  }
  return sh;
}
function headShapeOf(H) {
  const m = H.body, sh = m && HEAD_SHAPE.get(m.geometry);
  return sh ? { bone: m.skeleton.bones.find((b) => b.name === "Head"), ...sh } : null;
}

// Barmoqlar bosh/soch va bo'yin ichiga kirmasin: bo'g'in bosh ellipsoidi (+ soch qalinligi) yoki bo'yin kapsulasi
// (neck_01 → Head, NECK_R) ichida bo'lsa, eng chuqur kirish bo'yicha bilakni tashqariga surish vektori qaytadi.
// Soch qalinligi turmak bo'yicha (m).
const HAIR_PAD = { afro: 0.06, long: 0.03, bob: 0.03, curly: 0.025, bald: 0.006, buzz: 0.008 };
const NECK_R = 0.058, NECK_PAD = 0.018;
// Bo'g'in markazidan barmoq sirtigacha (m): o'lchov suyak nuqtasida, kesishuv esa mesh sirtida ko'rinadi
const FINGER_R = 0.009;
// Yoqa/kapyushon bo'yin atrofida qalinroq (m): blazer va ko'ylak yoqasi, xudi kapyushoni
const COLLAR_PAD = { blazer: 0.022, shirt: 0.012, hoodie: 0.025 };
const PROBE_BONES = ["thumb_01", "index_02", "index_03", "middle_02", "middle_03", "ring_02", "ring_03", "pinky_02", "pinky_03", "thumb_02", "thumb_03", "hand",
  "index_04_leaf", "middle_04_leaf", "ring_04_leaf", "pinky_04_leaf", "thumb_04_leaf"];
const _hl = new THREE.Vector3(), _hc = new THREE.Vector3(), _hp = new THREE.Vector3(), _n0 = new THREE.Vector3(), _n1 = new THREE.Vector3(), _ns = new THREE.Line3();
function headPush(H, sd, sh, pad, collar, out) {
  const s = sh.bone.getWorldScale(_hp).x;
  sh.bone.localToWorld(_hc.copy(sh.c));
  _ns.set(H.bones.neck_01.getWorldPosition(_n0), sh.bone.getWorldPosition(_n1));
  out.set(0, 0, 0);
  let worst = 0;
  for (const n of PROBE_BONES) {
    const b = H.bones[`${n}_${sd}`];
    if (!b) continue;
    const w = b.getWorldPosition(new THREE.Vector3());
    sh.bone.worldToLocal(_hl.copy(w)).sub(sh.c);
    const pr = (pad + FINGER_R) / s;
    const q = Math.hypot(_hl.x / (sh.r.x + pr), _hl.y / (sh.r.y + pr), _hl.z / (sh.r.z + pr));
    if (q < 1) {
      const depth = (1 - q) * _hl.length() * s;
      if (depth > worst) { worst = depth; out.copy(w).sub(_hc).normalize().multiplyScalar(depth); }
    }
    const c = _ns.closestPointToPoint(w, true, _hp), d = w.distanceTo(c), depth = (NECK_R + NECK_PAD + collar + FINGER_R) * s - d;
    if (depth > worst && d > 1e-5) { worst = depth; out.copy(w).sub(c).normalize().multiplyScalar(depth); }
  }
  return worst;
}

// "Iyak kaftda" (idle 2): o'ng qo'l mushti iyak OSTIDA — barmoqlarning o'rta bo'g'inlari (musht tepasi) iyakka tegib turadi,
// kaft bo'yinga qaragan, bilak pastda va bo'yindan oldinda. Bilak nishoni 3 iteratsiyada musht tepasi bo'yicha tuzatiladi.
const FIST = 3.4, CHIN_GAP = 0.016, CHIN_FWD = 0.012;
const _c = new THREE.Vector3(), _k = new THREE.Vector3();
function chinOnFist(H, dirW, sd = "r") {
  const ch = headShapeOf(H);
  if (!ch) return false;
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
  armIK(H, sd, w, pole);
  orientHand(H, sd, fingers, palm);
  resetFingers(H, sd);
  curlFingers(H, sd, () => FIST, 0.5);
  return true;
}

// O'tirish: UBC klipi chanoqni ildizdan SIT_BACK orqada, SIT_LIFT pastda qo'yadi. Boshqa rig (Office Worker) o'z
// kalibrlashini beradi (H.sit: klipdagi chanoq joyi) — chanoq o'rindiq tepasida, markazidan biroz oldinda bo'ladi.
// k — stul masshtabi (pivot — pol, o'rindiq tepasi seat.y·k): OW chanoqni o'rindiqqa qo'yadi, UBC klipi sukut stulga
// (o'rindiq 0.458) kalibrlangan — o'rindiq qancha pastlasa shuncha tushadi.
const sitBack = (H) => (H.sit ? -H.sit.pelvisZ + H.sit.fwd : SIT_BACK);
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

export function createAgents(root, fx, { onActivity, alias = {}, helperColors = {} } = {}) {
  const ents = new Map();
  let kit = null, stations = [], shadows = false, selected = null;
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
      play(H, "Sitting_Idle_Loop", 0);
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
      const seat = st.anchors && st.anchors.seat, k = chairK(e);
      const back = e.H.sit ? 0 : UBC_BACK * (seat ? seat.y : 0.458) * (1 - k);
      e.H.model.position.z = sitBack(e.H) + (seat ? seat.z * k : 0) + SEAT_FWD - back;
      e.H.model.position.y = sitLift(e.H, seat, k);
      e.H.root.position.set(st.x, 0, st.z); e.H.root.rotation.y = st.ry; e.H.root.updateMatrixWorld(true);
    }
    if (e.ph) e.ph.position.set(st.x, 0.82, st.z);
    fx.rings.set(e.role, { x: st.x, z: st.z, state: e.state, phase: e.phase });
    e.settle = SETTLE;
  }

  // kontakt soyasi: o'tirgan — stul ostida, uxlayotgan (tik turgan) — oyoqlari ostida, kichikroq
  function syncBlobs() {
    fx.blobs.set([...ents.values()].map((e) => {
      if (e.state !== "off") return { x: e.st.x, z: e.st.z, ry: e.st.ry, w: 0.8, d: 0.9 };
      const p = standPlacement(e.st);
      return { x: p.x, z: p.z, ry: p.ry, w: 0.55, d: 0.4 };
    }));
  }

  function applyState(e, prev) {
    fx.rings.set(e.role, { state: e.state });
    fx.screens.set(e.seat, e.state, e.color, e.seed);
    if (e.H) {
      // off ↔ o'tirish: joy va poza birdan almashadi (aralash kadrlarda yarim o'tirgan odam stul ichida qolardi)
      const stand = e.state === "off", was = prev === "off";
      if (stand) play(e.H, "Standing", 0, 0);
      else if (e.state === "waiting") play(e.H, "Sitting_Talking_Loop", was ? 0 : 0.35);
      else play(e.H, "Sitting_Idle_Loop", was ? 0 : 0.35);
      if (was && !stand) { e.H.model.rotation.set(0, 0, 0); place(e); }
      if (was !== stand && prev !== null) syncBlobs();
    }
    e.settle = SETTLE;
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
    /** O'rin indeksi → stul masshtabi (faqat sukutdan farqlilari; new.js mebelni shunga qarab qayta bake qiladi). */
    chairScales() {
      const out = [];
      for (const e of ents.values()) { const k = chairK(e); if (k < 1) out.push([e.seat, +k.toFixed(3)]); }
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
      for (const e of ents.values()) {
        const s = e.state;
        if (e.settle > 0) { e.settle -= dt; animating = true; }
        if (s === "busy" || s === "waiting") animating = true;
        if (e.talkTo || e.listenTo) { if (now > e.talkUntil) { e.talkTo = e.listenTo = null; emitActivity(e); } else animating = true; }
        const target = s === "waiting" ? 1.3 : 0.45;
        e.anchorOff += (target - e.anchorOff) * Math.min(1, dt * 6);
        if (Math.abs(target - e.anchorOff) > 0.01) animating = true;
        const H = e.H;
        if (H) {
          H.setLod(lod);
          // place()/setStations yoki setKit (buildBody o'tirish klipini qo'yadi) xodimni stulga qaytarsa ham — har kadr tik, stul yonida
          if (s === "off") { if (H.curName !== "Standing") play(H, "Standing", 0, 0); standSpot(e); }
          updateAnim(H, dt);
          H.root.updateMatrixWorld(true);
          plantFeet(H);          // OW: bo'y farqi — taglik polda (UBC'da ankleH yo'q, o'zgarmaydi)
          const r = H.root;
          const L = (x, y, z) => r.localToWorld(_v.set(x, y, z)).clone();
          const dirW = (x, y, z) => _d.set(x, y, z).applyQuaternion(r.quaternion).clone();
          const A = e.st.anchors || ANCHOR_STUB;
          const fc = FACE[s] || FACE.idle, P = e.persona;
          H.setFace(s === "off" ? 1 : Math.max(Math.max(0, fc[0] + P.lid), motion ? blink(t, e.phase) : 0), fc[1] + P.brow, fc[2]);
          // nafas: ko'krak qafasi (shader, normal bo'yicha) — faqat kadr baribir chizilganda (off — standDoze ichida)
          if (s !== "off") H.setBreath(motion ? 0.0025 * (0.5 + 0.5 * Math.sin(t * 2.4 * P.tempo + e.phase * 5)) : 0.0012);
          if (s === "busy") {
            // laptop (touchpad anchor'i bor): ekran past — ko'proq engashadi, bosh pastga egiladi; sichqoncha o'rniga touchpad
            const lap = !!A.touchpad, M = A.mouse || A.touchpad;
            leanForward(H, 0.28 + P.lean + (lap ? LAPTOP_LEAN : 0));
            // sichqoncha/touchpad (anchor bo'lsa): o'ng qo'l vaqti-vaqti bilan klaviaturadan unga o'tadi (silliq)
            const mw = M ? THREE.MathUtils.smoothstep(Math.sin(t * P.mouse + e.phase * 2), 0.35, 0.75) * (lap ? 0.85 : 1) : 0;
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
            reachAssist(H, "r", wristGuess(rt.key, rt.top, rt.fwd));
            for (const g of tgt) placeHand(H, g.sd, g.key, g.top, g.fwd, g.down, g.pole, g.tp);
            lookAt(H, L(A.screen.x + P.gaze, A.screen.y, A.screen.z), lap ? LAPTOP_GAZE : 0.55);
          } else if (s === "waiting") {
            const kl = L(A.kbL.x, A.kbL.y, A.kbL.z), fl = dirW(-0.18, 0.22, 1);
            reachAssist(H, "l", wristGuess(kl, A.kbL.y, fl));
            placeHand(H, "l", kl, A.kbL.y, fl, dirW(0.12, -1, 0.2), dirW(0.55, -1, -0.35), () => 0);   // chap qo'l klaviaturada kutadi
            const sh = H.bones.upperarm_r.getWorldPosition(new THREE.Vector3());
            armIK(H, "r", sh.add(dirW(-0.18 + Math.sin(t * 7) * 0.12 * motion, 0.5, 0.12)), dirW(-1, -0.3, -0.3));
            orientHand(H, "r", new THREE.Vector3(0, 1, 0), dirW(0, 0, 1));
            curlFingers(H, "r", () => 0.1, 0.1);
          } else if (s === "off") {
            standDoze(H, e, t, motion, dirW);
          } else {
            // idle pozasi (seed bo'yicha): son ustida / qo'llar ensada (orqaga suyangan) / iyak kaftda — sukut kamerada siluet farqi
            if (P.idle === 1) {
              leanForward(H, -0.16);
              const hd = H.bones.Head.getWorldPosition(new THREE.Vector3());
              const sh = headShapeOf(H), pad = HAIR_PAD[e.look.hairStyle] ?? 0.015, collar = COLLAR_PAD[e.look.outfit] || 0;
              for (const sd of ["l", "r"]) {
                const sg = sd === "l" ? 1 : -1;
                const w = hd.clone().add(dirW(0.085 * sg, 0.03, -0.1)), pole = dirW(sg, 0.9, 0.1), fwd = dirW(-sg, 0.3, 0), palm = dirW(0, 0, 1);
                for (let i = 0; ; i++) {
                  armIK(H, sd, w, pole);
                  orientHand(H, sd, fwd, palm);
                  resetFingers(H, sd); curlFingers(H, sd, () => 0.5, 0.2);
                  if (i === 4 || !sh || headPush(H, sd, sh, pad, collar, _d2) < 0.002) break;
                  w.add(_d2.multiplyScalar(1.1));
                }
              }
              lookAt(H, L(Math.sin(t * 0.3 + e.phase) * 1.2, 1.22, 2), 0.4);   // juda tepaga qarasa qorachiq qovoq ostida qoladi
            } else if (P.idle === 2) {
              leanForward(H, 0.3);
              restOnLap(H, dirW, "l");
              if (!chinOnFist(H, dirW, "r")) restOnLap(H, dirW, "r");
              lookAt(H, L(A.screen.x + Math.sin(t * 0.25 + e.phase) * 0.4, A.screen.y, A.screen.z), 0.5);
            } else {
              restOnLap(H, dirW);   // klipda qo'llar son ichiga kirib ketardi (ayollarda ayniqsa) — kaft son ustida yotadi
              lookAt(H, L(Math.sin(t * 0.4 + e.phase) * 1.5, 1.1, 2), 0.5);   // idle: sekin atrofga qaraydi
            }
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
    pickTargets() { return [...ents.values()].map((e) => (e.H && e.state === "off" ? { role: e.role, x: e.H.root.position.x, z: e.H.root.position.z } : { role: e.role, x: e.st.x, z: e.st.z })); },
    dispose() {
      for (const role of [...ents.keys()]) this.remove(role);
      placeholderGeo.dispose();
    },
  };
}
