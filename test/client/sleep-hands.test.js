// Uxlash/idle qo'li (fix-sleep-hands): kaft son ustida pastga burilganda buralish bilakda to'planib "konfet o'rami" bo'lmasin —
// spreadTwist uni lowerarm va hand o'rtasida teng bo'ladi, kaftning dunyo holati va bilak nuqtasi o'zgarmaydi.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { spreadTwist, twistAbout } from "../../public/src/scene/characters/humans.js";

function arm(handTwist, armTwist = 0) {
  const up = new THREE.Bone(), lo = new THREE.Bone(), h = new THREE.Bone(), tip = new THREE.Bone();
  up.add(lo); lo.add(h); h.add(tip);
  lo.position.set(0.28, 0, 0); h.position.set(0.25, 0.01, 0); tip.position.set(0.09, 0, 0.01);
  lo.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.3);   // bind pozada ham ozgina burchak
  h.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.1);
  const H = { bones: { lowerarm_l: lo, hand_l: h }, rest: new Map([[lo, lo.quaternion.clone()], [h, h.quaternion.clone()]]) };
  const ax = h.position.clone().normalize();
  // klip/IK: tirsak bukilgan (swing) + bilak buralgan; kaft: bilakka nisbatan katta twist + ozgina egilish
  lo.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.2))
    .multiply(new THREE.Quaternion().setFromAxisAngle(ax, armTwist));
  h.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.25))
    .premultiply(new THREE.Quaternion().setFromAxisAngle(ax, handTwist));
  up.updateMatrixWorld(true);
  return { H, lo, h, tip, ax };
}
const tw = (H, lo, h, ax) => [
  twistAbout(lo.quaternion.clone().premultiply(H.rest.get(lo).clone().invert()), ax),
  twistAbout(h.quaternion.clone().multiply(H.rest.get(h).clone().invert()), ax),
];

test("buralish bilak va kaft o'rtasida teng bo'linadi, kaft dunyoda qimirlamaydi", () => {
  for (const [ht, at] of [[2.6, 0], [-2.4, 0.3], [1.6, -0.5], [0.2, 0.1]]) {
    const { H, lo, h, tip, ax } = arm(ht, at);
    const q0 = h.getWorldQuaternion(new THREE.Quaternion()), p0 = h.getWorldPosition(new THREE.Vector3()), t0 = tip.getWorldPosition(new THREE.Vector3());
    const [before] = spreadTwist(H, "l");
    const [tl, th] = tw(H, lo, h, ax);
    assert.ok(Math.abs(before) > Math.abs(ht) - 0.3, `oldin ${before.toFixed(2)}`);
    assert.ok(Math.abs(th - tl) < 0.05, `teng: bilak ${tl.toFixed(2)}, kaft ${th.toFixed(2)}`);
    assert.ok(Math.abs(th) <= Math.abs(ht + at) / 2 + 0.2, `kaft buralishi ${th.toFixed(2)} (jami ${(ht + at).toFixed(2)})`);
    assert.ok(h.getWorldQuaternion(new THREE.Quaternion()).angleTo(q0) < 1e-4, "kaft yo'nalishi o'zgarmaydi");
    assert.ok(h.getWorldPosition(new THREE.Vector3()).distanceTo(p0) < 1e-6, "bilak nuqtasi o'zgarmaydi");
    assert.ok(tip.getWorldPosition(new THREE.Vector3()).distanceTo(t0) < 1e-6, "barmoq uchi o'zgarmaydi");
  }
});

test("rest yo'q bo'lsa tegmaydi", () => {
  assert.equal(spreadTwist({ bones: {}, rest: new Map() }, "l"), null);
});

// Son yuzasi: soxta son (gorizontal quti, tepasi o'qdan 6 sm yuqorida), hammasi thigh suyagiga bog'langan
import { thighLift, liftAt, wristAt, T_GRID } from "../../public/src/scene/characters/agents.js";
test("thighLift: son yuzasi balandligi haqiqiy mesh bo'yicha (o'zgarmas 8.5 sm emas)", () => {
  for (const top of [0.05, 0.08]) {
    const root = new THREE.Group(), base = new THREE.Bone(), thigh = new THREE.Bone(), calf = new THREE.Bone();
    base.add(thigh); thigh.add(calf); thigh.position.set(0.1, 0.5, 0); calf.position.set(0, 0, 0.45);
    const g = new THREE.BoxGeometry(0.14, 2 * top, 0.45, 1, 1, 30).translate(0.1, 0.5, 0.225);
    const n = g.attributes.position.count;
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    const m = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    root.add(base, m); root.updateMatrixWorld(true);
    m.bind(new THREE.Skeleton([base, thigh, calf]));
    const H = { root, bones: { thigh_l: thigh, calf_l: calf }, model: { scale: { y: 1 } } };
    const lifts = thighLift(H, "l");
    assert.equal(lifts.length, T_GRID.length);
    for (const [i, l] of lifts.entries()) assert.ok(Math.abs(l - top) < 0.002, `top ${top}, t=${T_GRID[i]}: ${l.toFixed(3)}`);
    assert.ok(Math.abs(liftAt(lifts, 0.47) - top) < 0.002);
  }
});

test("wristAt: barmoq uchlari stol old chetidan oldinda qoladi, son bo'ylab 0.3…0.62 oralig'ida", () => {
  // son: chanoq z=0.10, tizza z=0.52; stol cheti 0.4455; kaft uzunligi 0.18
  const t = wristAt(0.1, 0.52, 0.18, 0.4455);
  const tipZ = 0.1 + t * 0.42 + 0.18;
  assert.ok(tipZ <= 0.4455 - 0.0149, `barmoq uchi z=${tipZ.toFixed(3)}`);
  assert.ok(t >= 0.3 && t < 0.62);
  assert.equal(wristAt(0.1, 0.52, 0.18, 2), 0.62, "stol uzoq — odatiy joy");
  assert.equal(wristAt(0.1, 0.52, 0.18, 0.2), 0.3, "eng kami 0.3 (chanoqqa kirib ketmaydi)");
  assert.equal(wristAt(0.1, 0.52, 0.18, undefined), 0.62, "stol ma'lumoti yo'q");
});
