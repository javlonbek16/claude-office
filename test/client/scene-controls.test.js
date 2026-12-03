// Yangi sahna boshqaruvi eski ofis (scene/legacy/office3d.js) xaritasi bilan bir xil bo'lishi kerak (reliz-b.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { MOUSE_MAP, TOUCH_MAP, CLICK_SLOP, DAMPING, applyControlsMap, isTouchpadPan, groundPan, isClick } from "../../public/src/scene/render/controls-map.js";

const legacy = readFileSync(new URL("../../public/src/scene/legacy/office3d.js", import.meta.url), "utf8");

test("sichqoncha tugmalari legacy bilan bir xil: chap/o'rta — surish, o'ng — aylantirish", () => {
  assert.match(legacy, /mouseButtons = \{ LEFT: THREE\.MOUSE\.PAN, MIDDLE: THREE\.MOUSE\.PAN, RIGHT: THREE\.MOUSE\.ROTATE \}/);
  assert.deepEqual(MOUSE_MAP, { LEFT: "PAN", MIDDLE: "PAN", RIGHT: "ROTATE" });
});

test("sensor: 1 barmoq — surish, 2 barmoq — zoom+aylantirish (legacy bilan bir xil)", () => {
  assert.match(legacy, /touches = \{ ONE: THREE\.TOUCH\.PAN, TWO: THREE\.TOUCH\.DOLLY_ROTATE \}/);
  assert.deepEqual(TOUCH_MAP, { ONE: "PAN", TWO: "DOLLY_ROTATE" });
});

test("applyControlsMap OrbitControls maydonlarini legacy qiymatlariga qo'yadi", () => {
  const c = {};
  applyControlsMap(c, THREE);
  assert.deepEqual(c.mouseButtons, { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE });
  assert.deepEqual(c.touches, { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE });
  assert.equal(c.screenSpacePanning, false);
  assert.equal(c.zoomToCursor, true);
  assert.equal(c.enableDamping, true);
  assert.equal(c.dampingFactor, DAMPING);
  assert.match(legacy, new RegExp(`dampingFactor = ${DAMPING}`));
});

test("bosish chegarasi 6 px va faqat chap tugma", () => {
  assert.equal(CLICK_SLOP, 6);
  assert.match(legacy, /moved > 6 \|\| ev\.button !== 0/);
  assert.equal(isClick({ x: 0, y: 0, button: 0 }, { x: 4, y: 4 }), true);    // 5.7 px
  assert.equal(isClick({ x: 0, y: 0, button: 0 }, { x: 5, y: 5 }), false);   // 7.1 px — sudrash
  assert.equal(isClick({ x: 0, y: 0, button: 2 }, { x: 0, y: 0 }), false);   // o'ng tugma — tanlamaydi
  assert.equal(isClick(null, { x: 0, y: 0 }), false);
});

test("g'ildirak: touchpad oqimi — surish, katta qadam va Ctrl (chimdish) — zoom", () => {
  const ev = (o) => ({ ctrlKey: false, deltaMode: 0, deltaX: 0, deltaY: 0, ...o });
  assert.equal(isTouchpadPan(ev({ deltaX: 3 }), 0, 0), true);
  assert.equal(isTouchpadPan(ev({ deltaY: 12 }), 0, 0), true);
  assert.equal(isTouchpadPan(ev({ deltaY: 100 }), 0, 0), false);          // sichqoncha g'ildiragi
  assert.equal(isTouchpadPan(ev({ deltaY: 100 }), 10, 100), true);        // oqim davom etyapti
  assert.equal(isTouchpadPan(ev({ deltaY: 5, ctrlKey: true }), 0, 0), false);   // chimdish
  assert.equal(isTouchpadPan(ev({ deltaY: 3, deltaMode: 1 }), 0, 0), false);    // qatorli rejim (g'ildirak)
});

test("surish pol tekisligida va kontent qo'l bilan siljiydi (legacy panPixels formulasi)", () => {
  const EL = Math.atan(1 / Math.SQRT2), az = Math.PI / 4, upp = 0.02;
  // legacy: right=(1,0,0)·q tekislangan, f = kamera yo'nalishi tekislangan; move = r·(−dx·upp) + f·(dy·upp/sin EL)
  const r = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), f = new THREE.Vector3(-Math.sin(az), 0, -Math.cos(az));
  for (const [dx, dy] of [[60, 0], [0, 60], [-30, 45]]) {
    const want = r.clone().multiplyScalar(-dx * upp).addScaledVector(f, (dy * upp) / Math.sin(EL));
    const got = groundPan(dx, dy, az, upp, EL);
    assert.ok(Math.abs(got.x - want.x) < 1e-9 && Math.abs(got.z - want.z) < 1e-9, `${dx},${dy}`);
  }
  // dx > 0 (strelka chapga → kontent o'ngga) — nishon ekranda chapga, ya'ni −right tomonga siljiydi
  const g = groundPan(60, 0, az, upp, EL);
  assert.ok(g.x * r.x + g.z * r.z < 0);
});
