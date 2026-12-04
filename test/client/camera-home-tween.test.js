// Fokus yopilib sheet ham yopilganda sahna 0.2 s davomida kattalashadi: har resize'da uy kadri qayta hisoblanadi.
// Uyga ketayotgan tween to'xtamasligi (kamera sakramasligi), faqat nishoni yangi uy kadriga surilishi kerak (reliz-e.1 QA kuzatuvi).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCameraRig } from "../../public/src/scene/render/camera.js";
import { computeLayout } from "../../public/src/scene/world/layout.js";

const noop = () => {};
const el = { style: {}, addEventListener: noop, removeEventListener: noop, getRootNode: () => ({ addEventListener: noop, removeEventListener: noop }), ownerDocument: { addEventListener: noop, removeEventListener: noop }, setPointerCapture: noop, releasePointerCapture: noop };
globalThis.document ??= el.ownerDocument;


test("uyga tween paytida resize: kamera sakramaydi, tween oxirida yangi uy kadrida", () => {
  const rig = createCameraRig(el);
  const L = computeLayout(4);
  rig.setSize(1280, 420); rig.setRoom(L, true);
  rig.zoomBy(2.2, 0); for (let i = 0; i < 5; i++) rig.update(0.1);   // fokusdagidek yaqin kadr
  const z0 = rig.camera.zoom;
  rig.home();                                                          // fokus yopildi
  let prev = rig.camera.zoom, maxStep = 0;
  for (let f = 1; f <= 40; f++) {
    if (f <= 12) { rig.setSize(1280, 420 + f * 25); rig.setRoom(L, true); }   // sheet yopilmoqda (stage-bottom transition)
    rig.update(1 / 60);
    maxStep = Math.max(maxStep, Math.abs(rig.camera.zoom - prev)); prev = rig.camera.zoom;
    if (f === 12) assert.ok(rig.tweening, "resize'lar tugaganda tween hali davom etyapti");
  }
  assert.equal(rig.tweening, false);
  const home = createCameraRig(el); home.setSize(1280, 720); home.setRoom(L, true);
  assert.ok(Math.abs(rig.camera.zoom - home.camera.zoom) < 1e-6, "oxirida yangi o'lchamdagi uy kadri");
  assert.ok(rig.controls.target.distanceTo(home.controls.target) < 1e-6);
  assert.ok(maxStep < Math.abs(z0 - home.camera.zoom) * 0.2, `bir kadrda zoom sakrashi ${maxStep.toFixed(3)} (oraliq ${Math.abs(z0 - home.camera.zoom).toFixed(3)})`);
});

test("uyga bo'lmagan tween (zoom) paytida setRoom(first) — eskicha darhol uy kadriga", () => {
  const rig = createCameraRig(el);
  const L = computeLayout(4);
  rig.setSize(1280, 720); rig.setRoom(L, true);
  const hz = rig.camera.zoom;
  rig.zoomBy(2, 0.6); rig.update(1 / 60);
  rig.setRoom(L, true);
  assert.equal(rig.tweening, false);
  assert.ok(Math.abs(rig.camera.zoom - hz) < 1e-6);
});
