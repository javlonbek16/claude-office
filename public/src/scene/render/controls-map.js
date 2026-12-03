// Sichqoncha / touchpad / sensor boshqaruvi — ESKI ofis (scene/legacy/office3d.js) xaritasi bilan aynan bir xil.
// Jadval: docs/scene-plan.md "Boshqaruv xaritasi". Sof funksiyalar — test/client/scene-controls.test.js.
//   chap sudrash — surish (pol tekisligida) · o'rta — surish · o'ng sudrash yoki Shift/Ctrl+chap — aylantirish
//   g'ildirak / chimdish (Ctrl+g'ildirak) — kursorga zoom · touchpad 2 barmoq — surish · sensor: 1 barmoq surish, 2 barmoq zoom+aylantirish
//   chap bosish (≤ 6 px siljish) — tanlash, bo'sh joy — tanlovni bekor qilish · kursor: grab, xodim/rack ustida pointer
export const MOUSE_MAP = { LEFT: "PAN", MIDDLE: "PAN", RIGHT: "ROTATE" };
export const TOUCH_MAP = { ONE: "PAN", TWO: "DOLLY_ROTATE" };
export const CLICK_SLOP = 6;          // px — bundan ko'p siljisa bu bosish emas, sudrash
export const DAMPING = 0.08;
export const PAD_STREAM_MS = 150;     // touchpad hodisalari oqimi shu vaqt ichida davom etsa — surish

/** OrbitControls'ga xaritani qo'llaydi (THREE — MOUSE/TOUCH enum'lari uchun) */
export function applyControlsMap(controls, THREE) {
  controls.mouseButtons = { LEFT: THREE.MOUSE[MOUSE_MAP.LEFT], MIDDLE: THREE.MOUSE[MOUSE_MAP.MIDDLE], RIGHT: THREE.MOUSE[MOUSE_MAP.RIGHT] };
  controls.touches = { ONE: THREE.TOUCH[TOUCH_MAP.ONE], TWO: THREE.TOUCH[TOUCH_MAP.TWO] };
  controls.enableDamping = true;
  controls.dampingFactor = DAMPING;
  controls.screenSpacePanning = false;   // surish pol tekisligida (izometrik his)
  controls.zoomToCursor = true;
}

/**
 * G'ildirak hodisasi touchpad surishimi (true) yoki zoom (false — OrbitControls'ga qoldiriladi)?
 * Touchpad kichik qadamlar oqimini (ko'pincha deltaX bilan) yuboradi, g'ildirak — katta alohida qadamlar, chimdish — Ctrl.
 */
export function isTouchpadPan(ev, now, padStreamUntil) {
  return !ev.ctrlKey && ev.deltaMode === 0 && (ev.deltaX !== 0 || Math.abs(ev.deltaY) < 50 || now < padStreamUntil);
}

/**
 * Ekrandagi (dx, dy) piksel surish → pol tekisligidagi siljish {x, z} (kontent qo'l bilan sudralgandek).
 * az — kamera azimuti, upp — piksel boshiga dunyo birligi, el — kamera balandlik burchagi.
 */
export function groundPan(dx, dy, az, upp, el) {
  const rx = Math.cos(az), rz = -Math.sin(az);           // ekran o'ngi (polda)
  const fx = -Math.sin(az), fz = -Math.cos(az);          // kamera qaragan tomon (polda)
  const k = (dy * upp) / Math.sin(el);
  return { x: rx * (-dx * upp) + fx * k, z: rz * (-dx * upp) + fz * k };
}

/** Bosish (tanlash) mi: chap tugma va siljish ≤ CLICK_SLOP */
export function isClick(down, up) {
  return !!down && down.button === 0 && Math.hypot(up.x - down.x, up.y - down.y) <= CLICK_SLOP;
}
