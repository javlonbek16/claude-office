// Ortografik izometrik kamera (art-direction §6): elevation 35.26°, azimuth 45°, faqat gorizontal aylanadi.
// UI panellari (insets) setViewOffset bilan hisobga olinadi: kamera nishoni bo'sh maydon markazida turadi.
// Tween'lar (focus, home, 90° burish, zoom) easeOutCubic. Nishon xona chegarasida ushlanadi.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { applyControlsMap, groundPan } from "./controls-map.js";

export const EL = Math.atan(1 / Math.SQRT2);           // haqiqiy izometrik balandlik 35.26°
const VIEW = 12.4;                                       // zoom=1 da kanvas balandligiga sig'adigan dunyo birligi
const DIST = 60;
export const PX_PER_M_REF = 900 / VIEW;                  // 72.6 px/m — "zoom 1" (prototip umumiy kadri, 900 px balandlik)
const ease = (t) => 1 - Math.pow(1 - t, 3);

export function createCameraRig(canvas) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 20, 110);
  const controls = new OrbitControls(camera, canvas);
  applyControlsMap(controls, THREE);                    // eski ofis xaritasi: chap — surish, o'ng — aylantirish
  controls.minPolarAngle = controls.maxPolarAngle = Math.PI / 2 - EL;
  controls.minZoom = 0.5; controls.maxZoom = 4;

  let W = 1, H = 1, insets = { top: 0, left: 0, right: 0, bottom: 0 };
  let bounds = { x0: -6, x1: 6, z0: -5, z1: 5 }, homeZoom = 1, homeTarget = new THREE.Vector3(0, 0.6, 0);
  let tween = null, saved = null;

  function place(target, az, zoom) {
    const r = DIST * Math.cos(EL);
    camera.position.set(target.x + Math.sin(az) * r, target.y + Math.sin(EL) * DIST, target.z + Math.cos(az) * r);
    controls.target.copy(target);
    camera.zoom = zoom;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }
  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);

  function applyFrustum() {
    const asp = W / H;
    Object.assign(camera, { left: (-VIEW * asp) / 2, right: (VIEW * asp) / 2, top: VIEW / 2, bottom: -VIEW / 2 });
    const dx = (insets.left - insets.right) / 2, dy = (insets.top - insets.bottom) / 2;
    if (dx || dy) camera.setViewOffset(W, H, -dx, -dy, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  /** Xona burchaklarini ko'rinishga proyeksiya qilib, bo'sh maydonga (~95%) sig'adigan zoom'ni topadi. */
  function fitZoom(az) {
    const fw = Math.max(80, W - insets.left - insets.right), fh = Math.max(80, H - insets.top - insets.bottom);
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const up = new THREE.Vector3(-Math.sin(az) * Math.sin(EL), Math.cos(EL), -Math.cos(az) * Math.sin(EL));
    const base = new THREE.Vector3(0, 0.6, 0);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [bounds.x0 - 0.4, bounds.x1 + 0.4]) for (const z of [bounds.z0 - 0.4, bounds.z1 + 0.4]) for (const y of [-0.5, 3]) {
      const p = new THREE.Vector3(x, y, z).sub(base);
      const px = p.dot(right), py = p.dot(up);
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    // nishon — proyeksiyaning markazi (xona kadrda simmetrik turadi, bo'sh joy isrof bo'lmaydi)
    homeTarget.copy(base).addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    const ppm = H / VIEW;                              // zoom=1 da px/m
    return Math.min((fw * 0.96) / ((x1 - x0) * ppm), (fh * 0.94) / ((y1 - y0) * ppm));
  }

  function clamp() {
    const t = controls.target;
    const cx = THREE.MathUtils.clamp(t.x, bounds.x0, bounds.x1), cz = THREE.MathUtils.clamp(t.z, bounds.z0, bounds.z1), cy = THREE.MathUtils.clamp(t.y, -1, 3);
    if (cx !== t.x || cy !== t.y || cz !== t.z) {
      const d = new THREE.Vector3(cx - t.x, cy - t.y, cz - t.z);
      t.add(d); camera.position.add(d);
    }
  }

  function startTween(to, dur = 0.6) {
    tween = { t: 0, dur, from: { target: controls.target.clone(), az: azimuth(), zoom: camera.zoom }, to };
    // eng qisqa yo'l bilan aylanish
    let d = to.az - tween.from.az;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    tween.to = { ...to, az: tween.from.az + d };
  }

  /** @returns {boolean} kamera shu kadrda qimirladimi */
  function update(dt) {
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const k = ease(tween.t), f = tween.from, to = tween.to;
      place(f.target.clone().lerp(to.target, k), THREE.MathUtils.lerp(f.az, to.az, k), THREE.MathUtils.lerp(f.zoom, to.zoom, k));
      if (tween.t >= 1) tween = null;
      return true;
    }
    const moved = controls.update(dt);
    if (moved) clamp();
    return moved;
  }

  return {
    camera, controls,
    get tweening() { return !!tween; },
    azimuth, update,
    /** px/m hozirgi kadrda (yorliq LOD va odam LOD uchun) */
    pxPerMeter: () => (H / VIEW) * camera.zoom,
    /** "uy" kadridagi px/m (joriy o'lcham va xona uchun) */
    homePxPerMeter: () => (H / VIEW) * homeZoom,
    setSize(w, h) { W = Math.max(1, w); H = Math.max(1, h); applyFrustum(); },
    /** Qisman berilishi mumkin ({left} yoki {bottom}) — berilmagan tomonlar o'zgarmaydi */
    setInsets(i) { for (const k of ["top", "left", "right", "bottom"]) if (i[k] != null) insets[k] = +i[k] || 0; applyFrustum(); },
    /** Yangi xona: chegaralar va "uy" kadri. first=true bo'lsa kamera darhol shu kadrga o'tadi. */
    setRoom(room, first) {
      bounds = { x0: room.x0, x1: room.x1, z0: room.z0, z1: room.z1 };
      homeZoom = fitZoom(Math.PI / 4);
      controls.minZoom = Math.min(0.5, homeZoom * 0.8);
      if (first) place(homeTarget, Math.PI / 4, homeZoom);
    },
    home(dur = 0.6) { homeZoom = fitZoom(Math.PI / 4); startTween({ target: homeTarget.clone(), az: Math.PI / 4, zoom: homeZoom }, dur); },
    /** Xodimga yaqinlashish: bo'sh maydonda ~4 m balandlik ko'rinadi (px/m 94…160 oralig'ida), kamera uzoqlashmaydi */
    focusOn(pos, zoom) {
      if (!saved) saved = { target: controls.target.clone(), az: azimuth(), zoom: camera.zoom };
      const fh = Math.max(80, H - insets.top - insets.bottom);
      const ppm = THREE.MathUtils.clamp(fh / 4.2, PX_PER_M_REF * 1.3, PX_PER_M_REF * 2.2);
      const z = zoom ?? THREE.MathUtils.clamp(ppm / (H / VIEW), controls.minZoom, controls.maxZoom);
      startTween({ target: pos.clone(), az: azimuth(), zoom: Math.max(z, camera.zoom) });
    },
    restore() {
      if (!saved) return;
      startTween(saved);
      saved = null;
    },
    rotate(dir, dur = 0.6) {
      const cur = tween ? tween.to.az : azimuth();
      const snapped = Math.round((cur - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4;
      startTween({ target: (tween ? tween.to.target : controls.target).clone(), az: snapped + dir * (Math.PI / 2), zoom: tween ? tween.to.zoom : camera.zoom }, dur);
    },
    zoomBy(f, dur = 0.3) {
      const z = THREE.MathUtils.clamp((tween ? tween.to.zoom : camera.zoom) * f, controls.minZoom, controls.maxZoom);
      startTween({ target: (tween ? tween.to.target : controls.target).clone(), az: tween ? tween.to.az : azimuth(), zoom: z }, dur);
    },
    /** Ekran piksellarida surish (pol tekisligida, eski ofis bilan bir xil): dx > 0 — kontent o'ngga. dur 0 — darhol */
    pan(dx, dy, dur = 0) {
      if (tween) return;                                 // eski ofisdagidek: animatsiya paytida surish e'tiborsiz
      const zoom = camera.zoom;
      const upp = (camera.right - camera.left) / zoom / Math.max(1, W);
      const d = groundPan(dx, dy, tween ? tween.to.az : azimuth(), upp, EL);
      const from = (tween ? tween.to.target : controls.target).clone();
      const to = from.clone();
      to.x = THREE.MathUtils.clamp(to.x + d.x, bounds.x0, bounds.x1); to.z = THREE.MathUtils.clamp(to.z + d.z, bounds.z0, bounds.z1);
      if (dur > 0) return startTween({ target: to, az: tween ? tween.to.az : azimuth(), zoom }, dur);
      tween = null;
      camera.position.add(to.clone().sub(controls.target));
      controls.target.copy(to);
      controls.update();
    },
    cancelTween() { tween = null; },
    dispose() { controls.dispose(); },
  };
}
