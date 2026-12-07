// Erkin kamera (feat-free-camera): balandlik burchagi ELEV_MIN…ELEV_MAX, zoom MAX_ZOOM gacha, istalgan burchakda surish va
// kursorga zoom, keng xonada near/far kesmaydi, "uy" har doim aynan sukut kadrga qaytadi.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createCameraRig, cameraDepth, clampElevation, panUpScale, EL, ELEV_MIN, ELEV_MAX, MAX_ZOOM } from "../../public/src/scene/render/camera.js";
import { computeLayout } from "../../public/src/scene/world/layout.js";

const noop = () => {};
const el = { style: {}, clientWidth: 1280, clientHeight: 720, addEventListener: noop, removeEventListener: noop, getRootNode: () => ({ addEventListener: noop, removeEventListener: noop }), ownerDocument: { addEventListener: noop, removeEventListener: noop }, setPointerCapture: noop, releasePointerCapture: noop };
globalThis.document ??= el.ownerDocument;
const deg = (r) => (r * 180) / Math.PI;
const W = 1280, H = 720;

function mkRig(n = 4) {
  const rig = createCameraRig(el);
  rig.setSize(W, H); rig.setRoom(computeLayout(n), true);
  return rig;
}
/** Kamerani nishon atrofida (az, el) ga qo'yadi — xuddi o'ng sudrash qilgandek */
function orbitTo(rig, az, elev) {
  const t = rig.controls.target, d = rig.camera.position.distanceTo(t);
  rig.camera.position.set(t.x + Math.sin(az) * Math.cos(elev) * d, t.y + Math.sin(elev) * d, t.z + Math.cos(az) * Math.cos(elev) * d);
  rig.camera.lookAt(t);
  for (let i = 0; i < 3; i++) rig.update(1 / 60);
}
function toScreen(rig, p) {
  rig.camera.updateMatrixWorld();
  const v = p.clone().project(rig.camera);
  return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H };
}
function groundAt(rig, x, y) {
  rig.camera.updateMatrixWorld();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), rig.camera);
  return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
}

test("balandlik va zoom chegaralari: 10°…85°, maxZoom ≥ 5× eski (4)", () => {
  const rig = mkRig();
  assert.ok(Math.abs(deg(rig.controls.minPolarAngle) - 5) < 1e-6 && Math.abs(deg(rig.controls.maxPolarAngle) - 80) < 1e-6);
  assert.ok(MAX_ZOOM >= 20 && rig.controls.maxZoom === MAX_ZOOM);
  assert.ok(Math.abs(rig.elevation() - EL) < 1e-9, "sukut kadri izometrik");
  assert.equal(clampElevation(0), ELEV_MIN); assert.equal(clampElevation(Math.PI / 2), ELEV_MAX); assert.equal(clampElevation(EL), EL);
});

test("o'ng sudrash: balandlik o'zgaradi, lekin pol ostiga/tik tepaga o'tmaydi; 360° aylanadi", () => {
  const rig = mkRig();
  orbitTo(rig, 2.5, (40 * Math.PI) / 180);
  assert.ok(Math.abs(deg(rig.elevation()) - 40) < 0.01 && Math.abs(rig.azimuth() - 2.5) < 1e-6);
  orbitTo(rig, -2.8, (-5 * Math.PI) / 180);               // pol ostiga
  assert.ok(Math.abs(rig.elevation() - ELEV_MIN) < 1e-6, `pastki chegara: ${deg(rig.elevation())}`);
  orbitTo(rig, 1, (89 * Math.PI) / 180);
  assert.ok(Math.abs(rig.elevation() - ELEV_MAX) < 1e-6, `yuqori chegara: ${deg(rig.elevation())}`);
});

test("'uy' istalgan burchak/zoom'dan aynan sukut kadrga qaytadi (inersiya qoldig'i ham siljitmaydi)", () => {
  const ref = mkRig(), rig = mkRig();
  orbitTo(rig, -1.9, ELEV_MIN + 0.05);
  rig.zoomAt(8, 300, 200); for (let i = 0; i < 40; i++) rig.update(1 / 60);
  rig.controls._sphericalDelta?.set(0.05, 0.03, 0);       // sudrashdan qolgan inersiya
  rig.home(0.3); for (let i = 0; i < 40; i++) rig.update(1 / 60);
  for (let i = 0; i < 30; i++) rig.update(1 / 60);         // tween'dan keyingi kadrlar
  assert.equal(rig.tweening, false);
  assert.ok(Math.abs(rig.camera.zoom - ref.camera.zoom) < 1e-9);
  assert.ok(rig.controls.target.distanceTo(ref.controls.target) < 1e-6);
  assert.ok(rig.camera.position.distanceTo(ref.camera.position) < 1e-6, "kamera joyi (az 45°, el 35.26°) bir xil");
});

test("fokus/zoomBy/90° burish joriy balandlikni saqlaydi, restore — oldingi burchakka", () => {
  const rig = mkRig(), e = (20 * Math.PI) / 180;
  orbitTo(rig, 0.4, e);
  rig.rotate(1, 0.2); for (let i = 0; i < 20; i++) rig.update(1 / 60);
  assert.ok(Math.abs(rig.elevation() - e) < 1e-6);
  rig.focusOn(new THREE.Vector3(1, 0, 1)); for (let i = 0; i < 50; i++) rig.update(1 / 60);
  assert.ok(Math.abs(rig.elevation() - e) < 1e-6);
  orbitTo(rig, 0.4, (70 * Math.PI) / 180);
  rig.restore(); for (let i = 0; i < 50; i++) rig.update(1 / 60);
  assert.ok(Math.abs(rig.elevation() - e) < 1e-6);
});

test("surish istalgan burchakda pol tekisligida: pol nuqtasi ekranda aynan (dx, dy) px siljiydi", () => {
  for (const e of [ELEV_MIN, (20 * Math.PI) / 180, EL, ELEV_MAX]) {
    const rig = mkRig();
    orbitTo(rig, 0.7, e);
    const p = rig.controls.target.clone(), y0 = p.y; p.y = 0;
    const a = toScreen(rig, p);
    rig.pan(40, 25, 0);
    const b = toScreen(rig, p);
    assert.ok(Math.abs(rig.controls.target.y - y0) < 1e-9, "nishon pol tekisligiga parallel suriladi");
    assert.ok(Math.abs(b.x - a.x - 40) < 0.5 && Math.abs(b.y - a.y - 25) < 0.5, `el ${deg(e).toFixed(0)}°: ${(b.x - a.x).toFixed(2)}, ${(b.y - a.y).toFixed(2)}`);
  }
});

test("kursorga zoom past burchakda ham: kursor ostidagi pol nuqtasi joyida qoladi", () => {
  const rig = mkRig();
  orbitTo(rig, -0.6, (15 * Math.PI) / 180);
  const x = 820, y = 470, g = groundAt(rig, x, y), z0 = rig.camera.zoom;
  rig.zoomAt(3, x, y); for (let i = 0; i < 120; i++) rig.update(1 / 60);
  const s = toScreen(rig, g);
  assert.ok(Math.abs(rig.camera.zoom - z0 * 3) < 1e-6 && rig.wheelZooming === false);
  assert.ok(Math.abs(s.x - x) < 1 && Math.abs(s.y - y) < 1, `${s.x.toFixed(1)}, ${s.y.toFixed(1)}`);
});

test("sichqoncha surishi (OrbitControls) vertikalda balandlikka moslanadi: izometrikda eskicha", () => {
  assert.ok(Math.abs(panUpScale(EL) - 1) < 1e-12);
  assert.ok(panUpScale(ELEV_MIN) > 3 && panUpScale(ELEV_MAX) < 0.6);
  assert.equal(panUpScale(0), panUpScale(ELEV_MIN));
});

test("near/far: keng xonada (40 xodim) istalgan nishon va burchakda xonaning hech bir nuqtasi kesilmaydi; kichik xonada eskicha", () => {
  assert.deepEqual(cameraDepth(computeLayout(4).room), { dist: 60, near: 20, far: 110 });
  for (const n of [1, 4, 12, 40]) {
    const rig = mkRig(n), R = computeLayout(n).room, cam = rig.camera;
    for (const [tx, tz] of [[R.x0, R.z0], [R.x1, R.z1], [0, 0]]) for (const az of [0, 1.2, Math.PI, -2]) for (const e of [ELEV_MIN, EL, ELEV_MAX]) {
      const t = new THREE.Vector3(tx, 0, tz);
      rig.camera.position.add(t.clone().sub(rig.controls.target)); rig.controls.target.copy(t);   // nishon bilan birga (surish)
      orbitTo(rig, az, e);
      cam.updateMatrixWorld();
      const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
      for (const x of [R.x0, R.x1]) for (const z of [R.z0, R.z1]) for (const y of [-0.5, 3]) {
        const d = new THREE.Vector3(x, y, z).sub(cam.position).dot(dir);
        assert.ok(d > cam.near && d < cam.far, `n=${n} nuqta ${x},${y},${z}: chuqurlik ${d.toFixed(1)} ∉ [${cam.near}, ${cam.far}]`);
      }
    }
  }
});
