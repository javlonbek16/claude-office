// Ortografik izometrik kamera (art-direction §6): uy kadri — elevation 35.26°, azimuth 45°.
// Erkin kamera (feat-free-camera): o'ng sudrash 360° aylantiradi va balandlik burchagini ELEV_MIN…ELEV_MAX oralig'ida o'zgartiradi;
// zoom MAX_ZOOM gacha (bitta xodimning yuzi/klaviaturasi ekranni to'ldiradi). "Uy" har doim izometrik kadrga qaytaradi.
// UI panellari (insets) setViewOffset bilan hisobga olinadi: kamera nishoni bo'sh maydon markazida turadi.
// Tween'lar (focus, home, 90° burish, zoom) easeOutCubic. Nishon xona chegarasida ushlanadi.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { applyControlsMap, groundPan, easeZoom } from "./controls-map.js";

export const EL = Math.atan(1 / Math.SQRT2);           // haqiqiy izometrik balandlik 35.26° (uy kadri)
export const ELEV_MIN = (10 * Math.PI) / 180;           // pastroq — pol tekisligiga yotib qoladi
export const ELEV_MAX = (85 * Math.PI) / 180;           // 90° da azimut aniqlanmay qoladi (surish/devor yashirish)
export const MAX_ZOOM = 32;                              // 8× eski: ~2300 px/m (900 px kanvas) — yuz/klaviatura ekranni to'ldiradi
const VIEW = 12.4;                                       // zoom=1 da kanvas balandligiga sig'adigan dunyo birligi
const DIST = 60;                                         // kichik xonada kamera masofasi (ortografik: kadrga ta'sir qilmaydi)
export const PX_PER_M_REF = 900 / VIEW;                  // 72.6 px/m — "zoom 1" (prototip umumiy kadri, 900 px balandlik)
const ease = (t) => 1 - Math.pow(1 - t, 3);

/** Balandlik burchagini ruxsat etilgan oraliqqa qisadi. Sof funksiya. */
export const clampElevation = (el) => Math.min(ELEV_MAX, Math.max(ELEV_MIN, el));

/**
 * Kamera masofasi va kesish tekisliklari: nishon xona ichida istalgan joyda, kamera istalgan burchakda bo'lsa ham
 * xonaning hech bir nuqtasi near/far bilan kesilmasin (keng xona — 20+ xodim — 90 m dan uzun). Sof funksiya.
 * @returns {{dist: number, near: number, far: number}}
 */
export function cameraDepth(room) {
  const diag = room ? Math.hypot(room.x1 - room.x0, room.z1 - room.z0, 6) : 0;   // nishondan xonaning eng uzoq nuqtasigacha ≤ diag
  const dist = Math.max(DIST, diag + 10);
  return { dist, near: Math.min(20, dist - diag - 5), far: Math.max(110, dist + diag + 5) };
}

/**
 * Sichqoncha/sensor surishining vertikal ko'paytuvchisi (OrbitControls _panUp): izometrik burchakda 1 (eski his saqlanadi),
 * boshqa burchakda pol shunga yarasha tezroq/sekinroq suriladi — ekranda kontent bir xil tezlikda qimirlaydi. Sof funksiya.
 */
export const panUpScale = (el) => Math.sin(EL) / Math.sin(clampElevation(el));

// "Uy" kadrida odamlar o'qiladigan bo'lsin: butun xona sig'adigan kadrda px/m shundan past bo'lsa (katta xona,
// kichik ekran), kadr pod'lar zonasiga yaqinlashadi. Xona chetlari kadrdan chiqishi mumkin — surish chegarasi xona bo'lib qoladi.
export const HOME_MIN_PPM = 44;
// Uy kadri butun xona/pod'lar kadridan shuncha yaqinroq (Reliz E, foydalanuvchi qarori: odamlar ~30 px edi — kiyim/soch o'qilsin).
// Surish va uzoqlashtirish o'zgarmaydi (minZoom butun xonaga yetadi). 1 = oldingi kadr.
export const HOME_ZOOM_K = 1.3;

/**
 * Qutini (x0..x1, z0..z1, y −0.5…3) izometrik ko'rinishda bo'sh maydonga sig'diradi. Sof funksiya.
 * @returns {{zoom: number, target: THREE.Vector3}}
 */
export function fitBox(box, az, W, H, insets = {}, pad = 0.4) {
  const fw = Math.max(80, W - (insets.left || 0) - (insets.right || 0)), fh = Math.max(80, H - (insets.top || 0) - (insets.bottom || 0));
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const up = new THREE.Vector3(-Math.sin(az) * Math.sin(EL), Math.cos(EL), -Math.cos(az) * Math.sin(EL));
  const base = new THREE.Vector3(0, 0.6, 0), p = new THREE.Vector3();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of [box.x0 - pad, box.x1 + pad]) for (const z of [box.z0 - pad, box.z1 + pad]) for (const y of [-0.5, 3]) {
    p.set(x, y, z).sub(base);
    const px = p.dot(right), py = p.dot(up);
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  // nishon — proyeksiyaning markazi (quti kadrda simmetrik turadi, bo'sh joy isrof bo'lmaydi)
  const target = base.clone().addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
  const ppm = H / VIEW;                                // zoom=1 da px/m
  return { zoom: Math.min((fw * 0.96) / ((x1 - x0) * ppm), (fh * 0.94) / ((y1 - y0) * ppm)), target };
}

/**
 * "Uy" kadri: butun xona; u juda mayda bo'lsa (px/m < HOME_MIN_PPM) — pod'lar zonasi, lekin HOME_MIN_PPM dan
 * yaqinroq emas va butun xonadan uzoqroq emas. Sof funksiya.
 * @returns {{zoom: number, target: THREE.Vector3, fullZoom: number}}
 */
export function homeFrame({ room, podZone, rack, stations }, az, W, H, insets = {}, k = HOME_ZOOM_K, overlay = {}) {
  const base = homeFrameBase({ room, podZone }, az, W, H, insets);
  if (k === 1) return base;
  // yaqinroq: k marta, lekin pod'lar zonasi kadrdan chiqmasin; nishon pod'lar markaziga shunga yarasha siljiydi
  const pods = podZone ? fitBox(podZone, az, W, H, insets, 0.8) : null;
  const zoom = pods ? Math.max(base.zoom, Math.min(base.zoom * k, pods.zoom)) : base.zoom * k;
  const t = pods && pods.zoom > base.zoom ? (zoom - base.zoom) / (pods.zoom - base.zoom) : 0;
  const f = { zoom, target: pods ? base.target.clone().lerp(pods.target, t) : base.target, fullZoom: base.fullZoom };
  return podZone ? keepInHud(f, workPoints(podZone, rack, stations), az, W, H, insets, overlay) : f;
}

// UI kanvas ustida suzadi va insets bermaydi: tepada panel + "ruxsat kutyapti" banneri (~120 px gacha), pastda
// Boshqaruv/zoom tugmalari, chapda xodimlar paneli (rail; kengligi ilovadan overlay.left bilan keladi, yig'ilsa ~70 px).
// Uy kadrida ish zonasi (pod'lar + yorliqlar) shu chiziqlar orasida tursin.
// HOME_HUD_TOP — banner pastki cheti + yorliq chipi (~30 px, langardan yuqorida chiziladi).
export const HOME_HUD_TOP = 150, HOME_HUD_BOTTOM = 40;
// Gorizontal: pod burchagi rail/ekran chetidan HOME_HUD_GAP px ichkarida; xodim langari esa yorliq chipining yarmi
// ("ruxsat kutyapti" ~112 px) + bo'shliq ichkarida — yorliq rail chetiga tegmaydi (QA cam13 izohi, 20 xodim).
export const HOME_HUD_GAP = 12, HOME_LABEL_HALF = 64;

/**
 * Uy kadrida ko'rinishi shart nuqtalar [x, y, z, gorizontal chekka px]: rack yorlig'i langari (anchorWorld: h + 0.35),
 * orqa qator boshlari (yorliq langari ~1.75 m), old qator stullari (pol, +0.4 m) va xodim o'rinlari (yorliq). Sof funksiya.
 */
export function workPoints(pz, rack, stations) {
  const pts = [];
  for (const x of [pz.x0, pz.x1]) pts.push([x, 1.75, pz.z0, HOME_HUD_GAP], [x, 0, pz.z1 + 0.4, HOME_HUD_GAP]);
  if (rack) pts.push([rack.x, rack.h + 0.35, rack.z, HOME_HUD_GAP]);
  for (const s of stations || []) pts.push([s.x, 1.75, s.z, HOME_LABEL_HALF]);   // team-lead xonasi ham
  return pts;
}

/**
 * Kadrni tuzatadi: nuqtalar ekranda tepa/pastki HUD chizig'i orasida (HOME_HUD_TOP/BOTTOM yoki overlay.top/bottom) va
 * chap/o'ng suzuvchi panellardan (overlay.left/right) nuqta chekkasicha ichkarida tursin. Sig'masa — zoom kamayadi
 * (butun xonadan uzoqlashmaydi; baribir sig'masa tepa va chap ustun). Sof funksiya.
 */
export function keepInHud(f, pts, az, W, H, insets = {}, overlay = {}) {
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const up = new THREE.Vector3(-Math.sin(az) * Math.sin(EL), Math.cos(EL), -Math.cos(az) * Math.sin(EL)), p = new THREE.Vector3();
  const R = pts.map(([x, y, z, m]) => [p.set(x, y, z).dot(right), m || 0]);
  let u0 = Infinity, u1 = -Infinity;
  for (const [x, y, z] of pts) { const u = p.set(x, y, z).dot(up); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  const it = insets.top || 0, ib = insets.bottom || 0, il = insets.left || 0, ir = insets.right || 0;
  const top = Math.max(it, overlay.top ?? HOME_HUD_TOP), bot = H - Math.max(ib, overlay.bottom ?? HOME_HUD_BOTTOM);
  const lft = Math.max(il, overlay.left || 0), rgt = W - Math.max(ir, overlay.right || 0);
  const cy = it + (H - it - ib) / 2, cx = il + (W - il - ir) / 2, ppm = H / VIEW;   // nishon ekranda (cx, cy) da (setViewOffset)
  const tu = f.target.dot(up), tr = f.target.dot(right);
  // zoom: vertikal oraliq va har juft nuqta uchun (r_j − r_i)·s ≤ (rgt − lft) − m_i − m_j
  let sMax = (u1 > u0) ? (bot - top) / (u1 - u0) : Infinity;
  for (const [ri, mi] of R) for (const [rj, mj] of R) if (rj > ri) sMax = Math.min(sMax, (rgt - lft - mi - mj) / (rj - ri));
  let zoom = f.zoom;
  if (zoom * ppm > sMax) zoom = Math.max(f.fullZoom, sMax / ppm);
  const s = zoom * ppm;
  // vertikal siljish, px (+ — kontent pastga): tepa chiziqdan chiqsa pastga, pastdan chiqsa yuqoriga (tepani buzmasdan)
  const yT = cy - (u1 - tu) * s, yB = cy - (u0 - tu) * s;
  const dy = yT < top ? top - yT : yB > bot ? Math.max(bot - yB, top - yT) : 0;
  // gorizontal: ekran x = o + r·s; o ∈ [lo, hi] bo'lsin (sig'masa chap ustun — yorliq rail ostida qolmasin)
  let lo = -Infinity, hi = Infinity;
  for (const [r, m] of R) { lo = Math.max(lo, lft + m - r * s); hi = Math.min(hi, rgt - m - r * s); }
  const o = cx - tr * s, dx = o < lo ? lo - o : o > hi ? Math.max(hi - o, lo - o) : 0;   // + — kontent o'ngga
  if (!dx && !dy && zoom === f.zoom) return f;
  return { zoom, target: f.target.clone().addScaledVector(up, dy / s).addScaledVector(right, -dx / s), fullZoom: f.fullZoom };
}

function homeFrameBase({ room, podZone }, az, W, H, insets) {
  const full = fitBox(room, az, W, H, insets);
  const ppm1 = H / VIEW;
  if (!podZone || full.zoom * ppm1 >= HOME_MIN_PPM) return { ...full, fullZoom: full.zoom };
  const pods = fitBox(podZone, az, W, H, insets, 0.8);
  const zoom = Math.max(full.zoom, Math.min(pods.zoom, HOME_MIN_PPM / ppm1));
  // nishon: zoom butun xonaga qanchalik yaqin bo'lsa, xona markaziga shuncha yaqin (silliq o'tish)
  const k = pods.zoom > full.zoom ? (zoom - full.zoom) / (pods.zoom - full.zoom) : 1;
  return { zoom, target: full.target.clone().lerp(pods.target, k), fullZoom: full.zoom };
}

export function createCameraRig(canvas) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 20, 110);
  const controls = new OrbitControls(camera, canvas);
  applyControlsMap(controls, THREE);                    // eski ofis xaritasi: chap — surish, o'ng — aylantirish
  // polar = 90° − balandlik: o'ng sudrash 360° aylantiradi va balandlikni ELEV_MIN…ELEV_MAX da o'zgartiradi
  controls.minPolarAngle = Math.PI / 2 - ELEV_MAX; controls.maxPolarAngle = Math.PI / 2 - ELEV_MIN;
  controls.minZoom = 0.5; controls.maxZoom = MAX_ZOOM;
  // OrbitControls ortografik surishi vertikalda balandlikni hisobga olmaydi: pastki burchakda pol juda sekin surilardi
  const panUp = controls._panUp;
  if (typeof panUp === "function") controls._panUp = function (d, m) { return panUp.call(this, d * panUpScale(elevation()), m); };
  let dist = DIST;

  let W = 1, H = 1, insets = { top: 0, left: 0, right: 0, bottom: 0 };
  let bounds = { x0: -6, x1: 6, z0: -5, z1: 5 }, podZone = null, rack = null, stations = null, homeZoom = 1, fullZoom = 1, homeTarget = new THREE.Vector3(0, 0.6, 0);
  let tween = null, saved = null, overlay = {};
  let wz = null;                                        // g'ildirak/chimdish zoom'i: {goal, x, y} — x,y kanvasdagi kursor (px)

  function place(target, az, zoom, el = EL) {
    const r = dist * Math.cos(el);
    camera.position.set(target.x + Math.sin(az) * r, target.y + Math.sin(el) * dist, target.z + Math.cos(az) * r);
    controls.target.copy(target);
    camera.zoom = zoom;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }
  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  /** Joriy balandlik burchagi (rad) */
  function elevation() {
    const dx = camera.position.x - controls.target.x, dy = camera.position.y - controls.target.y, dz = camera.position.z - controls.target.z;
    return Math.atan2(dy, Math.hypot(dx, dz));
  }

  function applyFrustum() {
    const asp = W / H;
    Object.assign(camera, { left: (-VIEW * asp) / 2, right: (VIEW * asp) / 2, top: VIEW / 2, bottom: -VIEW / 2 });
    const dx = (insets.left - insets.right) / 2, dy = (insets.top - insets.bottom) / 2;
    if (dx || dy) camera.setViewOffset(W, H, -dx, -dy, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  /** Xona burchaklarini ko'rinishga proyeksiya qilib, bo'sh maydonga (~95%) sig'adigan zoom'ni topadi; homeTarget'ni ham qo'yadi. */
  function fitZoom(az) {
    const h = homeFrame({ room: bounds, podZone, rack, stations }, az, W, H, insets, HOME_ZOOM_K, overlay);
    homeTarget.copy(h.target);
    fullZoom = h.fullZoom;
    return h.zoom;
  }

  function clamp() {
    const t = controls.target;
    const cx = THREE.MathUtils.clamp(t.x, bounds.x0, bounds.x1), cz = THREE.MathUtils.clamp(t.z, bounds.z0, bounds.z1), cy = THREE.MathUtils.clamp(t.y, -1, 3);
    if (cx !== t.x || cy !== t.y || cz !== t.z) {
      const d = new THREE.Vector3(cx - t.x, cy - t.y, cz - t.z);
      t.add(d); camera.position.add(d);
    }
  }

  /** OrbitControls inersiyasining qoldig'i (aylantirish/surish) — tween tugagach kamerani uy kadridan siljitmasin */
  function stopInertia() {
    controls._sphericalDelta?.set(0, 0, 0);
    controls._panOffset?.set(0, 0, 0);
  }

  function startTween(to, dur = 0.6) {
    wz = null;                                           // animatsiya g'ildirak zoom'ini bosib ketadi
    stopInertia();
    const from = { target: controls.target.clone(), az: azimuth(), zoom: camera.zoom, el: elevation() };
    tween = { t: 0, dur, from, to };
    // eng qisqa yo'l bilan aylanish; balandlik berilmasa — joriysi
    let d = to.az - from.az;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    tween.to = { ...to, az: from.az + d, el: to.el ?? from.el };
  }

  /** Ekran piksellarida pol tekisligida surish (tween tekshiruvisiz): dx > 0 — kontent o'ngga */
  function movePx(dx, dy) {
    const upp = (camera.right - camera.left) / camera.zoom / Math.max(1, W);
    const d = groundPan(dx, dy, azimuth(), upp, elevation());
    const to = controls.target.clone();
    to.x = THREE.MathUtils.clamp(to.x + d.x, bounds.x0, bounds.x1); to.z = THREE.MathUtils.clamp(to.z + d.z, bounds.z0, bounds.z1);
    camera.position.add(to.clone().sub(controls.target));
    controls.target.copy(to);
  }

  /** Silliq zoom'ning bir kadri: kursor ostidagi nuqta joyida qoladi (ortografik: kontentni d·(1 − r) px surish) */
  function stepWheelZoom(dt) {
    const z = camera.zoom, { goal, x, y } = wz, nz = easeZoom(z, goal, dt);
    if (nz === goal) wz = null;
    if (nz === z) return;
    const cx = W / 2 + (insets.left - insets.right) / 2, cy = H / 2 + (insets.top - insets.bottom) / 2;
    const k = 1 - nz / z;
    camera.zoom = nz;
    camera.updateProjectionMatrix();
    movePx((x - cx) * k, (y - cy) * k);
  }

  /** @returns {boolean} kamera shu kadrda qimirladimi */
  function update(dt) {
    const zoomed = !!wz;
    if (wz) stepWheelZoom(dt);
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const k = ease(tween.t), f = tween.from, to = tween.to;
      place(f.target.clone().lerp(to.target, k), THREE.MathUtils.lerp(f.az, to.az, k), THREE.MathUtils.lerp(f.zoom, to.zoom, k), THREE.MathUtils.lerp(f.el, to.el, k));
      if (tween.t >= 1) tween = null;
      return true;
    }
    const moved = controls.update(dt) || zoomed;
    if (moved) clamp();
    return moved;
  }

  return {
    camera, controls,
    get tweening() { return !!tween; },
    azimuth, elevation, update,
    /** px/m hozirgi kadrda (yorliq LOD va odam LOD uchun) */
    pxPerMeter: () => (H / VIEW) * camera.zoom,
    /** "uy" kadridagi px/m (joriy o'lcham va xona uchun) */
    homePxPerMeter: () => (H / VIEW) * homeZoom,
    setSize(w, h) { W = Math.max(1, w); H = Math.max(1, h); applyFrustum(); },
    /** Qisman berilishi mumkin ({left} yoki {bottom}) — berilmagan tomonlar o'zgarmaydi */
    setInsets(i) { for (const k of ["top", "left", "right", "bottom"]) if (i[k] != null) insets[k] = +i[k] || 0; applyFrustum(); },
    /**
     * Yangi xona: chegaralar va "uy" kadri. first=true bo'lsa kamera darhol shu kadrga o'tadi.
     * layout — computeLayout() natijasi ({room, podZone?}) yoki eski chaqiruvlar uchun xonaning o'zi ({x0,x1,z0,z1}).
     */
    setRoom(layout, first) {
      const room = layout.room || layout;
      bounds = { x0: room.x0, x1: room.x1, z0: room.z0, z1: room.z1 };
      podZone = layout.podZone || null;
      rack = layout.rack || null;
      stations = layout.stations || null;
      const dep = cameraDepth(bounds);
      if (dep.dist !== dist) {                           // kamerani nishondan yangi masofaga (yo'nalish o'zgarmaydi)
        const off = camera.position.clone().sub(controls.target);
        if (off.lengthSq() > 1e-9) camera.position.copy(controls.target).addScaledVector(off.normalize(), dep.dist);
        dist = dep.dist;
      }
      camera.near = dep.near; camera.far = dep.far; camera.updateProjectionMatrix();
      homeZoom = fitZoom(Math.PI / 4);
      controls.minZoom = Math.min(0.5, fullZoom * 0.8);     // butun xona har doim sig'adigan darajada uzoqlashadi
      if (!first) return;
      saved = null;
      // Uyga ketayotgan tween (fokus yopildi, sheet yopilib sahna kattalashyapti) — to'xtatilmaydi, nishoni yangi uy kadriga
      // suriladi: aks holda har resize kadri tween'ni o'ldirib kamerani uy kadriga sakratadi. Boshqa tween eski kadrni bosib ketmasin.
      if (tween && tween.home) tween.to = { target: homeTarget.clone(), az: tween.to.az, zoom: homeZoom, el: EL };
      else { tween = null; place(homeTarget, Math.PI / 4, homeZoom); }
    },
    /** Kanvas ustida suzuvchi UI (px; markazni siljitmaydi, faqat uy kadri chegarasi): {left?, right?, top?, bottom?} */
    setOverlay(o) { overlay = { ...overlay, ...o }; },
    home(dur = 0.6) { saved = null; homeZoom = fitZoom(Math.PI / 4); startTween({ target: homeTarget.clone(), az: Math.PI / 4, zoom: homeZoom, el: EL }, dur); tween.home = true; },
    /** Xodimga yaqinlashish: bo'sh maydonda ~4 m balandlik ko'rinadi (px/m 94…160 oralig'ida), kamera uzoqlashmaydi */
    focusOn(pos, zoom) {
      if (!saved) saved = { target: controls.target.clone(), az: azimuth(), zoom: camera.zoom, el: elevation() };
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
      startTween({ target: (tween ? tween.to.target : controls.target).clone(), az: snapped + dir * (Math.PI / 2), zoom: tween ? tween.to.zoom : camera.zoom, el: tween ? tween.to.el : undefined }, dur);
    },
    zoomBy(f, dur = 0.3) {
      const z = THREE.MathUtils.clamp((tween ? tween.to.zoom : camera.zoom) * f, controls.minZoom, controls.maxZoom);
      startTween({ target: (tween ? tween.to.target : controls.target).clone(), az: tween ? tween.to.az : azimuth(), zoom: z, el: tween ? tween.to.el : undefined }, dur);
    },
    /** Ekran piksellarida surish (pol tekisligida, eski ofis bilan bir xil): dx > 0 — kontent o'ngga. dur 0 — darhol */
    pan(dx, dy, dur = 0) {
      if (tween) return;                                 // eski ofisdagidek: animatsiya paytida surish e'tiborsiz
      const zoom = camera.zoom;
      const upp = (camera.right - camera.left) / zoom / Math.max(1, W);
      const d = groundPan(dx, dy, azimuth(), upp, elevation());
      const from = (tween ? tween.to.target : controls.target).clone();
      const to = from.clone();
      to.x = THREE.MathUtils.clamp(to.x + d.x, bounds.x0, bounds.x1); to.z = THREE.MathUtils.clamp(to.z + d.z, bounds.z0, bounds.z1);
      if (dur > 0) return startTween({ target: to, az: tween ? tween.to.az : azimuth(), zoom }, dur);
      tween = null;
      camera.position.add(to.clone().sub(controls.target));
      controls.target.copy(to);
      controls.update();
    },
    /**
     * G'ildirak/chimdish zoom'i kursorga: f — ko'paytuvchi (> 1 yaqinlashish), x/y — kanvasdagi kursor (px).
     * Nishon zoom'ga yig'iladi, kamera unga update()'da silliq yetadi. Animatsiya (fokus/uy) to'xtaydi — foydalanuvchi ustun.
     */
    zoomAt(f, x, y) {
      if (!(f > 0) || f === 1) return;
      tween = null;
      const base = wz ? wz.goal : camera.zoom;
      wz = { goal: THREE.MathUtils.clamp(base * f, controls.minZoom, controls.maxZoom), x, y };
      if (wz.goal === camera.zoom) wz = null;
    },
    get wheelZooming() { return !!wz; },
    cancelTween() { tween = null; wz = null; },
    dispose() { controls.dispose(); },
  };
}
