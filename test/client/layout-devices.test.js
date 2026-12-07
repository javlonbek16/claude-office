// Ish joyi qurilmalari: o'lchamlar catalog.json bilan bir xil, qurilmalar bir-biriga va stolga kirib ketmaydi,
// kontakt nuqtalari (anchors) tegishli qurilma ustida. three.js'siz — layout.js sof ma'lumot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeLayout, DEVICES, DESK_H, LEAD_LAPTOP, laptopAnchors, stationAnchors, DEVICE_SETS, whiteKeyboardAt, withWhiteKeyboard } from "../../public/src/scene/world/layout.js";

const catalog = JSON.parse(readFileSync(new URL("../../public/models/furniture/catalog.json", import.meta.url), "utf8")).models;
// monitor — barcha to'plamlarda bitta (layout.js MONITOR, models/devices/)
const devCatalog = JSON.parse(readFileSync(new URL("../../public/models/devices/catalog.json", import.meta.url), "utf8")).models;
catalog.computerScreen = devCatalog.computerScreen;
catalog.laptop = devCatalog.laptop;
const EPS = 1e-3;

/** Ish joyi lokal tizimidagi AABB (hamma qurilma ish joyi bilan bir xil burilgan; stul π — simmetrik bbox). */
function box(name, y0 = 0) {
  const { size: [w, h, d], at: [x, z] } = DEVICES[name];
  return { x0: x - w / 2, x1: x + w / 2, y0, y1: y0 + h, z0: z - d / 2, z1: z + d / 2 };
}
const overlap = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
const insideXZ = (p, b) => p.x >= b.x0 - EPS && p.x <= b.x1 + EPS && p.z >= b.z0 - EPS && p.z <= b.z1 + EPS;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < EPS, `${m}: ${a} ≠ ${b}`);

test("qurilmalar o'lchami catalog.json (GLB) bilan bir xil", () => {
  for (const [n, d] of Object.entries(DEVICES)) assert.deepEqual(d.size, catalog[n].size, n);
  near(DESK_H, catalog.desk.size[1], "stol balandligi");
});

test("laptop o'lchami va displeyi devices/catalog.json bilan bir xil", () => {
  assert.deepEqual(LEAD_LAPTOP.size, catalog.laptop.size);
  const d = catalog.laptop.display, P = LEAD_LAPTOP.panel;
  assert.deepEqual([P.y, P.z, P.w, P.h, P.tilt], [d.center[1], d.center[2], d.w, d.h, d.tilt]);
  near(d.center[0], 0, "displey markazda");
});

test("qurilmalar real o'lchamda (monitor ~24–27\", klaviatura, sichqoncha)", () => {
  const [mw, mh] = DEVICES.computerScreen.size, [kw, kh, kd] = DEVICES.computerKeyboard.size, [sw, , sd] = DEVICES.computerMouse.size;
  assert.ok(mw >= 0.55 && mw <= 0.68 && mh <= 0.5, `monitor ${mw}×${mh}`);
  assert.ok(kw >= 0.38 && kw <= 0.47 && kd <= 0.16 && kh <= 0.04, `klaviatura ${kw}×${kd}×${kh}`);
  assert.ok(sw <= 0.075 && sd <= 0.13, `sichqoncha ${sw}×${sd}`);
});

test("stol ustidagi qurilmalar bir-biriga kirmaydi va stol ustida turadi", () => {
  const desk = box("desk"), on = ["computerScreen", "computerKeyboard", "computerMouse"].map((n) => [n, box(n, DESK_H)]);
  for (const [n, b] of on) {
    assert.ok(b.x0 >= desk.x0 && b.x1 <= desk.x1 && b.z0 >= desk.z0 && b.z1 <= desk.z1, `${n} stoldan chiqib turibdi`);
    near(b.y0, desk.y1, `${n} stol yuzasida emas`);
  }
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) assert.ok(!overlap(on[i][1], on[j][1]), `${on[i][0]} ↔ ${on[j][0]}`);
  assert.ok(box("chairOffice").z1 <= desk.z0, "stul stol ichiga kirib ketgan");
});

test("kontakt nuqtalari: qo'llar klaviaturada, sichqoncha o'ng tomonda, ko'z monitorga", () => {
  const a = stationAnchors(), kb = box("computerKeyboard", DESK_H), ms = box("computerMouse", DESK_H), sc = box("computerScreen", DESK_H);
  for (const k of ["kbL", "kbR"]) { assert.ok(insideXZ(a[k], kb), `${k} klaviatura ustida emas`); near(a[k].y, kb.y1, `${k} balandligi`); }
  assert.ok(a.kbL.x > a.kbR.x, "chap qo'l +x, o'ng qo'l −x tomonda bo'lishi kerak");
  assert.ok(insideXZ(a.mouse, ms), "mouse sichqoncha ustida emas"); near(a.mouse.y, ms.y1, "mouse balandligi");
  assert.ok(a.mouse.x < kb.x0, "sichqoncha klaviaturaning o'ng (−x) tomonida bo'lishi kerak");
  assert.ok(a.screen.y > sc.y0 && a.screen.y < sc.y1 && a.screen.z >= sc.z0 && a.screen.z <= sc.z1, "screen monitor qutisidan tashqarida");
  assert.ok(Math.abs(a.screen.x) <= sc.x1, "screen monitor kengligidan tashqarida");
  const dist = a.screen.z - a.seat.z;
  assert.ok(dist >= 0.6 && dist <= 1.1, `ko'z–monitor masofasi ${dist}`);
  assert.ok(sc.y1 <= 1.25, `monitor tepasi ko'zdan baland: ${sc.y1}`);   // o'tirgan odam ko'zi ~1.15–1.25 m
});

test("har ish joyi anchors oladi; st.screen dunyoda anchor bilan mos (burilgan ish joyida ham)", () => {
  for (const nPods of [1, 2, 4]) {
    const L = computeLayout(nPods);
    for (const [i, st] of L.stations.entries()) {
      if (st.lead) continue;
      assert.deepEqual(st.anchors, stationAnchors(whiteKeyboardAt(i) ? withWhiteKeyboard(DEVICE_SETS.kenney) : DEVICE_SETS.kenney));
      const a = st.anchors.screen, n = st.anchors.screenN, gap = 0.0015, lz = a.z + n.z * gap;
      near(st.screen.x, st.x + a.x * Math.cos(st.ry) + lz * Math.sin(st.ry), "screen.x");
      near(st.screen.z, st.z - a.x * Math.sin(st.ry) + lz * Math.cos(st.ry), "screen.z");
      near(st.screen.y, a.y + n.y * gap, "screen.y");
      assert.ok(st.screen.w > 0.4 && st.screen.w < DEVICES.computerScreen.size[0] && st.screen.h > 0.25, "ekran tekisligi o'lchami");
    }
    // joylashtirilgan sichqoncha xodimning o'ng tomonida (lokal −x)
    const st = L.stations[0], m = L.placements.find((p) => p[0] === "computerMouse");
    const lx = (m[1] - st.x) * Math.cos(st.ry) - (m[2] - st.z) * Math.sin(st.ry);
    assert.ok(lx < 0, `sichqoncha lokal x = ${lx}`);
  }
});

test("monitor displeyi GLB'dan (catalog display): kod ekrani displey tekisligida ≤ 2 mm, burchak ≤ 1°, displey ichida", () => {
  const d = catalog.computerScreen.display, sc = DEVICES.computerScreen, a = stationAnchors(), deg = 180 / Math.PI;
  assert.ok(d, "devices/catalog.json computerScreen.display yo'q (devices.mjs)");
  // anchor = displey markazi (GLB lokal markazi + qurilma joyi), normal = displey normali (old tomon −Z, tepa orqaga qiya)
  near(a.screen.x, sc.at[0] + d.center[0], "displey x"); near(a.screen.y, DESK_H + d.center[1], "displey y"); near(a.screen.z, sc.at[1] + d.center[2], "displey z");
  near(Math.atan2(a.screenN.y, -a.screenN.z), d.tilt, "displey qiyaligi");
  for (const nPods of [1, 2, 4]) {
    for (const st of computeLayout(nPods).stations.filter((s) => !s.lead)) {
      // fx ekran markazini ish joyi lokaliga qaytarib, displey tekisligigacha masofa va burchak
      const dx = st.screen.x - st.x, dz = st.screen.z - st.z, lx = dx * Math.cos(st.ry) - dz * Math.sin(st.ry), lz = dx * Math.sin(st.ry) + dz * Math.cos(st.ry);
      const v = [lx - a.screen.x, st.screen.y - a.screen.y, lz - a.screen.z], dist = v[0] * a.screenN.x + v[1] * a.screenN.y + v[2] * a.screenN.z;
      assert.ok(dist >= 0 && dist <= 0.002, `kod ekrani displeydan ${(dist * 1000).toFixed(1)} mm`);
      assert.ok(Math.abs(-st.screen.rx - d.tilt) * deg <= 1, `kod ekrani burchagi ${(-st.screen.rx * deg).toFixed(1)}° ≠ ${(d.tilt * deg).toFixed(1)}°`);
      assert.ok(st.screen.w <= d.w && st.screen.h <= d.h, "kod ekrani displeydan katta");
      near(st.screen.ry, st.ry + Math.PI, "kod ekrani yo'nalishi");
    }
  }
});

/** Burilgan to'rtburchak (lokal tizim, XZ) — SAT bilan ajratish masofasi (manfiy = kesishadi). */
const rect = (x, z, w, d, ry = 0) => ({ x, z, ry, hw: w / 2, hd: d / 2 });
const axesOf = (b) => [[Math.cos(b.ry), -Math.sin(b.ry)], [Math.sin(b.ry), Math.cos(b.ry)]];
function span(b, ax) {
  const [u, v] = axesOf(b), c = b.x * ax[0] + b.z * ax[1];
  const r = b.hw * Math.abs(u[0] * ax[0] + u[1] * ax[1]) + b.hd * Math.abs(v[0] * ax[0] + v[1] * ax[1]);
  return [c - r, c + r];
}
const sep = (a, b) => Math.max(...[...axesOf(a), ...axesOf(b)].map((ax) => { const [a0, a1] = span(a, ax), [b0, b1] = span(b, ax); return Math.max(b0 - a1, a0 - b1); }));
const devRect = (n) => rect(...DEVICES[n].at, DEVICES[n].size[0], DEVICES[n].size[2]);

test("team-lead laptopi to'liq stol ustida, xodim qarshisida; monitor/klaviatura/sichqoncha yo'q", () => {
  const { size: [w, , d], at: [x, z], ry } = LEAD_LAPTOP, lap = rect(x, z, w, d, ry), desk = devRect("desk");
  for (const ax of [[1, 0], [0, 1]]) {
    const [d0, d1] = span(desk, ax), [l0, l1] = span(lap, ax);
    assert.ok(l0 >= d0 && l1 <= d1, `laptop stoldan ${(Math.max(d0 - l0, l1 - d1) * 100).toFixed(1)} sm chiqqan (o'q ${ax})`);
  }
  near(ry, 0, "laptop xodimga to'g'ri qaraydi");
  assert.ok(Math.abs(x + LEAD_LAPTOP.keys.x) < 0.01, "laptop klaviaturasi o'rindiq markazi qarshisida");
  for (const nPods of [1, 2, 4]) {
    const L = computeLayout(nPods), st = L.stations.find((s) => s.lead);
    const local = (p) => [(p[1] - st.x) * Math.cos(st.ry) - (p[2] - st.z) * Math.sin(st.ry), (p[1] - st.x) * Math.sin(st.ry) + (p[2] - st.z) * Math.cos(st.ry)];
    const onDesk = L.placements.filter((p) => { const [lx, lz] = local(p); return Math.abs(lx) < 0.75 && lz > 0.4 && lz < 1.25 && p[4] === DESK_H; });
    const p = onDesk.find((q) => q[0] === "laptop"), [lx, lz] = local(p);
    near(lx, x, "laptop lokal x"); near(lz, z, "laptop lokal z"); near(p[3], st.ry + ry, "laptop burilishi"); near(p[4], DESK_H, "laptop balandligi");
    for (const n of ["computerScreen", "computerKeyboard", "keyboardWhite", "computerMouse"]) assert.ok(!onDesk.some((q) => q[0] === n), `team-lead stolida ${n} qolgan`);
  }
});

test("team-lead anchors: qo'llar laptop klaviaturasida, touchpad, ko'z laptop displeyiga; fx ekran qopqoq bilan qiya", () => {
  const a = laptopAnchors(), L = LEAD_LAPTOP, P = L.panel, top = DESK_H + L.deck;
  const keys = { x0: L.at[0] - 0.1365, x1: L.at[0] + 0.1365, z0: L.at[1] - 0.0572, z1: L.at[1] + 0.0514 };   // laptop_macbook.py tugmalar bloki
  for (const k of ["kbL", "kbR"]) { assert.ok(insideXZ(a[k], keys), `${k} laptop tugmalari ustida emas`); near(a[k].y, top, `${k} balandligi`); }
  assert.ok(a.kbL.x > a.kbR.x, "chap qo'l +x, o'ng qo'l −x");
  assert.equal(a.mouse, undefined, "laptopda sichqoncha yo'q");
  assert.ok(a.touchpad.z < a.kbL.z && Math.abs(a.touchpad.x - (a.kbL.x + a.kbR.x) / 2) < 0.01, "touchpad klaviatura oldida, markazda");
  assert.ok(a.kbL.z > a.seat.z + 0.5 && a.kbL.z < a.seat.z + 0.7, `klaviatura masofasi ${a.kbL.z - a.seat.z}`);
  near(a.screen.y, DESK_H + P.y, "screen balandligi"); assert.ok(a.screen.z > a.kbL.z, "displey klaviaturadan orqada");
  near(Math.hypot(a.screenN.x, a.screenN.y, a.screenN.z), 1, "normal birlik");
  assert.ok(a.screenN.z < -0.85 && a.screenN.y > 0.3, "displey xodimga va biroz tepaga qaraydi");
  for (const nPods of [1, 2, 4]) {
    const st = computeLayout(nPods).stations.find((s) => s.lead);
    assert.deepEqual(st.anchors, a);
    near(st.screen.rx, -P.tilt, "fx ekran qiyaligi"); near(st.screen.ry, st.ry + Math.PI, "fx ekran burilishi");
    assert.ok(st.screen.w < P.w && st.screen.h < P.h && st.screen.w > 0.25, "fx ekran laptop displeyidan oshmaydi");
    const lz = a.screen.z + a.screenN.z * 0.0015;
    near(st.screen.x, st.x + a.screen.x * Math.cos(st.ry) + lz * Math.sin(st.ry), "screen.x");
    near(st.screen.y, a.screen.y + a.screenN.y * 0.0015, "screen.y");
  }
});
