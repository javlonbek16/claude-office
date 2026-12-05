// Yangi sahna boshqaruvi eski ofis (scene/legacy/office3d.js) xaritasi bilan bir xil bo'lishi kerak (reliz-b.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { MOUSE_MAP, TOUCH_MAP, CLICK_SLOP, DAMPING, WHEEL_STEP, applyControlsMap, isTouchpadPan, groundPan, isClick, wheelZoomFactor, easeZoom } from "../../public/src/scene/render/controls-map.js";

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

test("zoom ko'paytuvchisi: chimdish silliq va 1:1, g'ildirak pog'onasi — to'liq qadam", () => {
  const ev = (o) => ({ ctrlKey: false, deltaMode: 0, deltaX: 0, deltaY: 0, ...o });
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  // chimdish (Ctrl, kichik delta): ochish — yaqinlashish, yopish — uzoqlashish; qarama-qarshi qadamlar bir-birini yo'qotadi
  const pin = wheelZoomFactor(ev({ ctrlKey: true, deltaY: -2 })), pout = wheelZoomFactor(ev({ ctrlKey: true, deltaY: 2 }));
  assert.ok(pin > 1 && pin < 1.03 && pout < 1, `${pin} ${pout}`);
  assert.ok(near(pin * pout, 1));
  // 100 ta mayda chimdish qadami (jami −100) = e^1 marta — hodisalar bo'linishiga bog'liq emas
  let acc = 1; for (let i = 0; i < 100; i++) acc *= wheelZoomFactor(ev({ ctrlKey: true, deltaY: -1 }));
  assert.ok(Math.abs(acc - Math.E) < 1e-9);
  // g'ildirak: Linux (53), Windows/macOS (100, 120) va Firefox qatorlari (3) — har biri kamida bitta qadam
  for (const d of [53, 100, 120]) assert.ok(near(wheelZoomFactor(ev({ deltaY: -d })), WHEEL_STEP ** Math.max(1, d / 100)), `${d}`);
  assert.ok(near(wheelZoomFactor(ev({ deltaY: 3, deltaMode: 1 })), WHEEL_STEP ** -1));
  assert.ok(WHEEL_STEP >= 1.12, "pog'ona sezilarli bo'lsin (OrbitControls'da ~5% edi)");
  // nol va haddan katta deltalar
  assert.equal(wheelZoomFactor(ev({ deltaY: 0 })), 1);
  assert.equal(wheelZoomFactor(ev({ ctrlKey: true, deltaY: -1000 })), 2);
  assert.equal(wheelZoomFactor(ev({ deltaY: 5000 })), WHEEL_STEP ** -4);
});

test("silliq zoom: nishonga eksponensial yetadi, kadr tezligiga bog'liq emas, oshib ketmaydi", () => {
  let z = 1; const goal = 2;
  const first = easeZoom(z, goal, 1 / 60);
  assert.ok(first > 1 && first < 1.3, `${first}`);                    // birdan sakramaydi
  for (let i = 0; i < 30; i++) z = easeZoom(z, goal, 1 / 60);          // 0.5 s
  assert.equal(z, goal);                                               // yetib keladi va to'xtaydi
  // 60 fps da 6 kadr ≈ 30 fps da 3 kadr
  let a = 1, b = 1;
  for (let i = 0; i < 6; i++) a = easeZoom(a, 3, 1 / 60);
  for (let i = 0; i < 3; i++) b = easeZoom(b, 3, 1 / 30);
  assert.ok(Math.abs(a - b) < 1e-9);
  assert.ok(easeZoom(2, 0.5, 1 / 60) < 2 && easeZoom(2, 0.5, 1 / 60) > 0.5);
  assert.equal(easeZoom(1.5, 1.5, 0.016), 1.5);
});
