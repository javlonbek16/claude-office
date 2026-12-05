// Sichqoncha / touchpad / sensor boshqaruvi — ESKI ofis (scene/legacy/office3d.js) xaritasi bilan aynan bir xil.
// Jadval: docs/scene-plan.md "Boshqaruv xaritasi". Sof funksiyalar — test/client/scene-controls.test.js.
//   chap sudrash — surish (pol tekisligida) · o'rta — surish · o'ng sudrash yoki Shift/Ctrl+chap — aylantirish
//   g'ildirak / chimdish (Ctrl+g'ildirak, Safari gesture) — kursorga silliq zoom (wheelZoomFactor + easeZoom) · touchpad 2 barmoq — surish · sensor: 1 barmoq surish, 2 barmoq zoom+aylantirish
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

// G'ildirak/chimdish zoom'i (OrbitControls'niki o'rniga, fix-trackpad-zoom): bir pog'ona ~5% va sakrab edi.
export const WHEEL_STEP = 1.18;       // sichqoncha g'ildiragining bir pog'onasi (≈100 px) — ×1.18
export const PINCH_K = 0.01;          // chimdish (Ctrl+g'ildirak): masshtab = e^(−deltaY/100) — barmoqlar bilan 1:1
export const ZOOM_RATE = 16;          // 1/s — joriy zoom nishonga eksponensial yaqinlashadi (~0.15 s da 90%)
const LINE_PX = 33, PAGE_PX = 300;    // deltaMode 1 (qator, Firefox) / 2 (sahifa) → px

/**
 * G'ildirak hodisasi → zoom ko'paytuvchisi (> 1 — yaqinlashish). Chimdish silliq va proporsional,
 * g'ildirak pog'onasi kamida bitta to'liq qadam (Linux'da pog'ona 53 px, Windows/macOS'da 100–120 px).
 */
export function wheelZoomFactor(ev) {
  const d = ev.deltaY * (ev.deltaMode === 1 ? LINE_PX : ev.deltaMode === 2 ? PAGE_PX : 1);
  if (!d) return 1;
  const f = ev.ctrlKey ? Math.exp(-d * PINCH_K) : Math.pow(WHEEL_STEP, -Math.sign(d) * Math.min(4, Math.max(1, Math.abs(d) / 100)));
  return Math.min(2, Math.max(0.5, f));
}

/** Silliq zoom qadami: z joriy, goal nishon, dt soniya → yangi zoom (log fazoda, kadr tezligiga bog'liq emas) */
export function easeZoom(z, goal, dt) {
  const k = 1 - Math.exp(-ZOOM_RATE * Math.max(0, dt));
  const next = z * Math.pow(goal / z, k);
  return Math.abs(Math.log(goal / next)) < 1e-3 ? goal : next;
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
