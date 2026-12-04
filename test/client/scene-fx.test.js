// labels-compact §6 (glyph o'lchami) va reliz-b.2 "uy" kadri (kengroq xona).
import { test } from "node:test";
import assert from "node:assert/strict";
import { glyphScale, diamondScale, zzzScale, CHIP_PX, DIAMOND_H, DIAMOND_Y, DIAMOND_K_MAX, ZZZ_H } from "../../public/src/scene/fx/scale.js";
import { fitBox, homeFrame, HOME_MIN_PPM, HOME_ZOOM_K, HOME_HUD_TOP, HOME_HUD_BOTTOM, HOME_HUD_GAP, HOME_LABEL_HALF, EL } from "../../public/src/scene/render/camera.js";
import { computeLayout, podsFor } from "../../public/src/scene/world/layout.js";

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test("romb: yaqin zoom'da ekranda chipdan (22 px) katta emas", () => {
  for (const ppm of [40, 72.6, 100, 160, 300]) {
    const px = DIAMOND_H * diamondScale(ppm) * ppm;
    assert.ok(px <= CHIP_PX + 1e-9, `ppm ${ppm}: ${px} px`);
  }
});

test("romb: uzoq kadrda kichrayib yo'qolmaydi (≥14 px, k ≤ K_MAX)", () => {
  for (const ppm of [10, 20, 25, 30]) {
    const k = diamondScale(ppm), px = DIAMOND_H * k * ppm;
    assert.ok(k <= DIAMOND_K_MAX + 1e-9);
    assert.ok(px >= 14 - 1e-9 || near(k, DIAMOND_K_MAX), `ppm ${ppm}: ${px} px`);
  }
});

test("romb tepasi waiting chip anchor'idan (bosh+1.3) past — ustma-ust tushmaydi", () => {
  const top = DIAMOND_Y + (DIAMOND_H / 2) * DIAMOND_K_MAX + 0.04;   // + tebranish
  assert.ok(top < 1.3, String(top));
});

test("z z faqat kichrayadi va ≤ 22 px", () => {
  for (const ppm of [5, 30, 72.6, 160, 300]) {
    const k = zzzScale(ppm);
    assert.ok(k <= 1);
    assert.ok(ZZZ_H * k * ppm <= CHIP_PX + 1e-9);
  }
});

test("glyphScale: ppm noto'g'ri bo'lsa 1", () => {
  assert.equal(glyphScale(0, 1), 1);
  assert.equal(glyphScale(NaN, 1), 1);
});

const W = 1557, H = 784, insets = { top: 38 };
const AZ = Math.PI / 4, PPM1 = H / 12.4;

test("uy kadri: kichik xona — butun xona (podZone e'tiborsiz)", () => {
  const room = { x0: -5, x1: 5, z0: -4, z1: 4 };
  const full = fitBox(room, AZ, W, H, insets);
  assert.ok(full.zoom * PPM1 >= HOME_MIN_PPM);
  const h = homeFrame({ room, podZone: { x0: -3, x1: 3, z0: -2, z1: 2 } }, AZ, W, H, insets, 1);
  assert.ok(near(h.zoom, full.zoom));
  assert.ok(h.target.distanceTo(full.target) < 1e-9);
});

test("uy kadri: katta xona (20 xodim, 23.9×14 m) — pod'larga yaqinlashadi, lekin HOME_MIN_PPM dan oshmaydi", () => {
  const room = { x0: -11.95, x1: 11.95, z0: -7, z1: 7 };
  const podZone = { x0: -8, x1: 8, z0: -5, z1: 4 };
  const full = fitBox(room, AZ, W, H, insets);
  assert.ok(full.zoom * PPM1 < HOME_MIN_PPM, "test sharti: butun xona mayda");
  const h = homeFrame({ room, podZone }, AZ, W, H, insets, 1);
  assert.ok(h.zoom > full.zoom);
  assert.ok(h.zoom * PPM1 <= HOME_MIN_PPM + 1e-9);
  assert.ok(near(h.fullZoom, full.zoom));
});

test("uy kadri: podZone yo'q (eski layout) — butun xona", () => {
  const room = { x0: -11.95, x1: 11.95, z0: -7, z1: 7 };
  const h = homeFrame({ room }, AZ, W, H, insets, 1);
  assert.ok(near(h.zoom, fitBox(room, AZ, W, H, insets).zoom));
});

test("uy kadri ×HOME_ZOOM_K: kichik xonada k marta yaqin, katta xonada pod'lar kadrdan chiqmaydi", () => {
  assert.ok(HOME_ZOOM_K > 1 && HOME_ZOOM_K <= 1.5);
  const small = { x0: -5, x1: 5, z0: -4, z1: 4 }, sp = { x0: -3, x1: 3, z0: -2, z1: 2 };
  const b = homeFrame({ room: small, podZone: sp }, AZ, W, H, insets, 1), h = homeFrame({ room: small, podZone: sp }, AZ, W, H, insets);
  assert.ok(near(h.zoom, Math.min(b.zoom * HOME_ZOOM_K, fitBox(sp, AZ, W, H, insets, 0.8).zoom)));
  const room = { x0: -11.95, x1: 11.95, z0: -7, z1: 7 }, podZone = { x0: -8, x1: 8, z0: -5, z1: 4 };
  const b2 = homeFrame({ room, podZone }, AZ, W, H, insets, 1), h2 = homeFrame({ room, podZone }, AZ, W, H, insets);
  assert.ok(h2.zoom >= b2.zoom && h2.zoom <= fitBox(podZone, AZ, W, H, insets, 0.8).zoom + 1e-9);
  assert.ok(near(h2.fullZoom, b2.fullZoom));
  const h3 = homeFrame({ room }, AZ, W, H, insets);
  assert.ok(near(h3.zoom, fitBox(room, AZ, W, H, insets).zoom * HOME_ZOOM_K));
});

test("uy kadri: rack yorlig'i tepadagi banner ostida qolmaydi, old qator pastki tugmalar ostida emas (QA cam13 bug)", () => {
  const az = Math.PI / 4, up = [-Math.sin(az) * Math.sin(EL), Math.cos(EL), -Math.cos(az) * Math.sin(EL)];
  for (const n of [12, 20]) for (const [w, h] of [[1280, 720], [1600, 900], [1920, 1080], [1024, 700]]) {
    const L = computeLayout(podsFor(n - 1)), f = homeFrame(L, az, w, h, {}), s = f.zoom * (h / 12.4);
    const sy = ([x, y, z]) => h / 2 - ((x - f.target.x) * up[0] + (y - f.target.y) * up[1] + (z - f.target.z) * up[2]) * s;
    const rackY = sy([L.rack.x, L.rack.h + 0.35, L.rack.z]), frontY = sy([L.podZone.x1, 0, L.podZone.z1]);
    assert.ok(rackY >= HOME_HUD_TOP - 0.5, `n${n} ${w}x${h}: rack ${rackY.toFixed(0)} px`);
    assert.ok(frontY <= h - HOME_HUD_BOTTOM + 0.5, `n${n} ${w}x${h}: old qator ${frontY.toFixed(0)} px`);
    assert.ok(f.zoom >= f.fullZoom - 1e-9);
    if (n === 12 && w >= 1280) assert.ok(f.zoom >= homeFrame(L, az, w, h, {}, 1).zoom * 1.25, `n12 ${w}x${h}: yaqinlashish saqlansin`);
  }
});

test("uy kadri: chap pod yorliqlari rail ostida/chetida emas, rack va old qator ham chegarada (QA cam13 izohi, 20 xodim)", () => {
  const az = Math.PI / 4, up = [-Math.sin(az) * Math.sin(EL), Math.cos(EL), -Math.cos(az) * Math.sin(EL)], rt = [Math.cos(az), 0, -Math.sin(az)];
  for (const n of [12, 20]) for (const [w, h] of [[1280, 720], [1600, 900], [1920, 1080], [1024, 700]]) for (const rail of [0, 72, 300]) {
    const L = computeLayout(podsFor(n - 1)), f = homeFrame(L, az, w, h, {}, HOME_ZOOM_K, { left: rail }), s = f.zoom * (h / 12.4);
    const d = (p, v) => (p[0] - f.target.x) * v[0] + (p[1] - f.target.y) * v[1] + (p[2] - f.target.z) * v[2];
    const sx = (p) => w / 2 + d(p, rt) * s, sy = (p) => h / 2 - d(p, up) * s;
    const tag = `n${n} ${w}x${h} rail ${rail}`;
    // hamma o'rin yorlig'i bilan sig'adi; sig'masa (tor ekran + ochiq rail) — butun xona zoom'ida va chap tomon ustun
    const xs = L.stations.map((st) => sx([st.x, 1.75, st.z]));
    assert.ok(Math.min(...xs) - HOME_LABEL_HALF >= rail - 0.5, `${tag}: chap o'rin ${Math.min(...xs).toFixed(0)} px`);
    if (Math.max(...xs) + HOME_LABEL_HALF > w + 0.5) assert.ok(Math.abs(f.zoom - f.fullZoom) < 1e-9 && w - rail < 800, `${tag}: o'ng o'rin ${Math.max(...xs).toFixed(0)} px`);
    assert.ok(sx([L.podZone.x0, 0, L.podZone.z1 + 0.4]) >= rail + HOME_HUD_GAP - 0.5, `${tag}: chap old burchak`);
    assert.ok(sy([L.rack.x, L.rack.h + 0.35, L.rack.z]) >= HOME_HUD_TOP - 0.5, `${tag}: rack`);
    assert.ok(sy([L.podZone.x1, 0, L.podZone.z1 + 0.4]) <= h - HOME_HUD_BOTTOM + 0.5, `${tag}: old qator`);
    assert.ok(f.zoom >= f.fullZoom - 1e-9);
  }
});

import { labelPrio, pinned } from "../../public/src/scene/render/label-prio.js";

test("yorliq ustuvorligi: waiting > tanlangan > hover > busy > talk > rack > idle > off (labels-compact §4)", () => {
  const ctx = { hover: "h", selected: "s" };
  const order = [
    labelPrio("w", { state: "waiting" }, { hover: "w", selected: "w" }),
    labelPrio("s", { state: "busy" }, ctx),
    labelPrio("h", { state: "busy" }, ctx),
    labelPrio("b", { state: "busy" }, ctx),
    labelPrio("t", { state: "idle", talkTo: "x" }, ctx),
    labelPrio("rack", undefined, ctx),
    labelPrio("i", { state: "idle" }, ctx),
    labelPrio("o", { state: "off" }, ctx),
  ];
  for (let i = 1; i < order.length; i++) assert.ok(order[i - 1] > order[i], `${i}: ${order}`);
  // tanlangan waiting xodimdan past, hover tanlangandan past
  assert.ok(labelPrio("a", { state: "waiting" }, {}) > labelPrio("b", { state: "idle" }, { selected: "b" }));
  assert.ok(labelPrio("b", { state: "idle" }, { selected: "b" }) > labelPrio("c", { state: "idle" }, { hover: "c" }));
});

test("waiting, tanlangan va hover siqilmaydi; busy siqiladi", () => {
  assert.ok(pinned(labelPrio("a", { state: "waiting" }, {})));
  assert.ok(pinned(labelPrio("a", { state: "off" }, { selected: "a" })));
  assert.ok(pinned(labelPrio("a", { state: "off" }, { hover: "a" })));
  assert.ok(!pinned(labelPrio("a", { state: "busy" }, {})));
  assert.ok(!pinned(labelPrio("rack", undefined, {})));
});
