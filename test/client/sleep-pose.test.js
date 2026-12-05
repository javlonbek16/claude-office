// Uxlash (off) pozasi: xodim stul yonida tik turadi (stul/stol bilan kesishmaydi, sukut kamera tomonida), mudrash
// harakati sekin va kichik (0.2–0.3 Hz, ≤ 0.01 rad), reduced motion'da qotgan; tik poza klipi bind pozani qaytaradi.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { standPlacement, dozeMotion } from "../../public/src/scene/characters/agents.js";
import { bindPoseClip } from "../../public/src/scene/characters/humans-ow.js";
import { updateAnim } from "../../public/src/scene/characters/humans.js";
import { DEVICES } from "../../public/src/scene/world/layout.js";

// dunyo → ish joyi lokal (agents.js worldOf teskarisi)
const toLocal = (st, x, z) => { const dx = x - st.x, dz = z - st.z, c = Math.cos(st.ry), s = Math.sin(st.ry); return { lx: dx * c - dz * s, lz: dx * s + dz * c }; };
const BODY_R = 0.26;   // yelka yarim kengligi + qo'l (m), burilish bilan

test("tik turish joyi: stul va stol bilan kesishmaydi, sukut kamera (az 45°) tomonida", () => {
  const chairHalf = DEVICES.chairDesk.size[0] / 2, deskFront = DEVICES.desk.at[1] - DEVICES.desk.size[2] / 2;
  for (const ry of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
    const st = { x: 3, z: -2, ry }, p = standPlacement(st), l = toLocal(st, p.x, p.z);
    assert.ok(Math.abs(l.lx - p.lx) < 1e-9 && Math.abs(l.lz - p.lz) < 1e-9, "lokal joy mos");
    assert.ok(Math.abs(l.lx) - BODY_R > chairHalf, `ry=${ry}: stuldan ${(Math.abs(l.lx) - BODY_R - chairHalf).toFixed(2)} m`);
    assert.ok(l.lz + 0.2 < deskFront, `ry=${ry}: oyoq uchi stol old chetidan orqada`);
    // tomoni: lokal +x·side dunyoda kamera tomoniga (sin45, cos45) qaraydi (yoki perpendikulyar)
    const wx = Math.cos(ry) * p.side, wz = -Math.sin(ry) * p.side;
    assert.ok(wx * Math.SQRT1_2 + wz * Math.SQRT1_2 >= -1e-9, `ry=${ry}: kamera tomonida`);
  }
});

test("mudrash: 0.2–0.3 Hz, chayqalish ≤ 0.01 rad, keskin sakrash yo'q; motion 0 — qotgan", () => {
  for (const tempo of [0.8, 1, 1.2]) {
    let prev = dozeMotion(0, tempo, 1.3, 1), maxStep = 0, maxSway = 0, crossings = 0;
    const dt = 1 / 60;
    for (let t = dt; t <= 20; t += dt) {
      const m = dozeMotion(t, tempo, 1.3, 1);
      maxSway = Math.max(maxSway, Math.abs(m.swayX), Math.abs(m.swayZ));
      maxStep = Math.max(maxStep, Math.abs(m.swayZ - prev.swayZ), Math.abs(m.bow - prev.bow));
      if ((m.breath - 0.5) * (prev.breath - 0.5) < 0) crossings++;
      prev = m;
    }
    const hz = crossings / 2 / 20;
    assert.ok(hz >= 0.18 && hz <= 0.32, `tempo ${tempo}: nafas ${hz.toFixed(2)} Hz`);
    assert.ok(maxSway <= 0.01, `chayqalish ${maxSway}`);
    assert.ok(maxStep < 0.001, `kadrlar orasida ${maxStep} rad (titrash yo'q)`);
  }
  const a = dozeMotion(1, 1, 0.5, 0), b = dozeMotion(7.3, 1, 0.5, 0);
  assert.deepEqual(a, b, "reduced motion: vaqtga bog'liq emas");
  assert.ok(a.swayX === 0 && a.swayZ === 0);
});

test("bindPoseClip: suyaklarni bind pozaga qaytaradi (IK tuzatishlari yig'ilmaydi), sahna bo'yicha keshlanadi", () => {
  const scene = new THREE.Group(), hip = new THREE.Bone(), arm = new THREE.Bone();
  hip.name = "pelvis"; arm.name = "upperarm_l";
  hip.position.set(0, 1, 0); arm.position.set(0.2, 0.4, 0); arm.quaternion.setFromEuler(new THREE.Euler(0, 0, 1.2));
  scene.add(hip); hip.add(arm);
  const clip = bindPoseClip(scene);
  assert.equal(bindPoseClip(scene), clip, "kesh");
  const clone = scene.clone(true), cArm = clone.getObjectByName("upperarm_l"), cHip = clone.getObjectByName("pelvis");
  // mixer o'zgarmagan qiymatni qayta yozmaydi — updateAnim har kadr boshida klip pozasini tiklaydi (agents.js step kabi)
  const H = { kind: "ow", mixer: new THREE.AnimationMixer(clone), bones: { pelvis: cHip, upperarm_l: cArm } };
  H.mixer.clipAction(clip).play();
  for (let i = 0; i < 4; i++) {
    updateAnim(H, 1 / 30);
    assert.ok(cArm.quaternion.angleTo(arm.quaternion) < 1e-6, `kadr ${i}: qo'l bind pozada`);
    assert.ok(cHip.position.distanceTo(hip.position) < 1e-6, `kadr ${i}: chanoq bind joyida`);
    cArm.quaternion.setFromEuler(new THREE.Euler(0.5 * i, 0.3, -0.4)); cHip.position.y = 0.4;   // shu kadrning IK'si
  }
});
