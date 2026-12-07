// Ofis joylashuvi — sof ma'lumot (three.js'siz). Xodimlar soniga qarab xona o'sadi:
//   pod'lar avval chuqurlikka (z) qo'shiladi — 2 pod 1×2, xona deyarli kvadrat (izometrik kadrga mos);
//   chap zona — dam olish (orqa) va oshxona (old), markaz — 6 kishilik pod'lar (3×2, bir-biriga qaragan),
//   o'ng zona — team-lead shisha xonasi (orqa) va uchrashuv stoli (old). Server rack orqa devorda.
// Koordinatalar: metr, y — tepaga. Kamera standart holatda +x +z tomondan qaraydi (orqa devor z0, chap devor x0).
// Ish joyi lokal tizimi: xodim (0,0) da +z ga qaraydi; stol +0.83, monitor +1.0 (Kenney old tomoni −Z).
//   +x — xodimning CHAP tomoni (o'ng qo'l −x da), y — poldan.

export const POD_SEATS = 6;
// Bo'sh joy (reliz-b.2, "xodimlar juda zich"): stol 1.44 m, stul ~0.66×0.62 m, suyanchig'i xodimdan ~0.33 m orqada.
//   SEAT_DX 2.1 → pod ichida qo'shni stollar orasi 0.66 m (≥0.6);
//   AISLE_X 1.8 → pod'lar orasida stol uchlaridan stol uchigacha 1.8 + 2·0.33 = 2.46 m (≥1.6, o'rtada o'simlik);
//   AISLE_Z 2.0 → pod qatorlari orasida stul suyanchiqlari orasi 2.0 + 1.1 − 0.66 = 2.44 m (≥2.2);
//   GAP 1.3 → yon zonalar bilan stol uchi orasida ~1.6 m; BACK/FRONT 1.8 → orqa devor (rack) va old devor bilan yo'lak.
const SEAT_DX = 2.1, SEAT_DZ = 1.54;               // pod ichida: o'rinlar qadami, xodimdan pod markazigacha
const POD_W = SEAT_DX * 3, POD_D = 2 * SEAT_DZ + 1.1;
const AISLE_X = 1.8, AISLE_Z = 2.0;
const LEFT_W = 3.2, RIGHT_W = 3.7, GAP = 1.3, BACK = 1.8, FRONT = 1.8;
export const ROOM_H = 3, WALL_T = 0.2, SILL = 0.9, WIN_TOP = 2.4;

// Ish joyi qurilmalari. size = catalog.json (test tenglikni tekshiradi; GLB pivot — pastki markaz),
// at = model markazining ish joyidagi lokal [x, z].
// MONITOR — barcha build va paketlarda bitta: Dell P2314H 23" (dub12, CC BY 4.0, o'zgartirilgan, logotipsiz —
//   public/models/devices/, paket desk-devices). panel — devices/catalog.json computerScreen.display (devices.mjs GLB'ning
//   "screen" yuzasidan hisoblaydi; test tenglikni tekshiradi): markaz balandligi y va z (model lokal, old tomon −Z), eni,
//   qiya balandligi, qiyaligi (tepa orqaga, rad).
// Klaviatura/sichqoncha to'plami personaj paketiga bog'liq (DEVICE_SETS):
//   kenney — sukut, Kenney Furniture Pack (CC0, tijoriy build uchun toza): klaviatura 44×14 sm, sichqoncha 7×11 sm;
//   fab — OW paketi (pack.json "devices", public/models/ow/devices/catalog.json "set"): paket mesh'idan ajratilgan (notijoriy, pack.json "license"):
//         klaviatura 46×16 sm, sichqoncha 7×9 sm.
export const MONITOR = Object.freeze({
  computerScreen: { size: [0.554, 0.438, 0.175], at: [0, 1.0] },
  panel: { y: 0.2695, z: -0.064, w: 0.5226, h: 0.3058, tilt: 0.0873 },
});
export const DEVICE_SETS = Object.freeze({
  kenney: {
    ...MONITOR,
    computerKeyboard: { size: [0.442, 0.032, 0.139], at: [0, 0.6] },
    computerMouse:    { size: [0.066, 0.031, 0.113], at: [-0.3, 0.6] },   // o'ng qo'l tomoni
  },
  fab: {
    ...MONITOR,
    computerKeyboard: { size: [0.459, 0.013, 0.157], at: [0, 0.6] },
    computerMouse:    { size: [0.071, 0.025, 0.093], at: [-0.29, 0.6] },
  },
});
// Oq klaviatura — ish joylarining yarmida (whiteKeyboardAt: ish joyi indeksi juft), qolganida to'plam klaviaturasi; barcha
// build'larda (Scarecrow_original, CC BY 4.0, o'zgartirilgan — public/models/devices/, paket desk-devices). model — GLB nomi.
export const KEYBOARD_WHITE = Object.freeze({ size: [0.4, 0.028, 0.124], at: [0, 0.6], model: "keyboardWhite" });
export const whiteKeyboardAt = (i) => i % 2 === 0;
const WHITE = new WeakMap();
/** To'plamning oq klaviaturali varianti (keshlanadi — ANCHORS kaliti). */
export function withWhiteKeyboard(set) {
  if (!WHITE.has(set)) WHITE.set(set, Object.freeze({ ...set, computerKeyboard: KEYBOARD_WHITE }));
  return WHITE.get(set);
}
export const DEVICE_MODELS = ["computerScreen", "computerKeyboard", "computerMouse"];
// Personaj paketidan keladigan qurilmalar (monitor — MONITOR, hamma uchun umumiy)
export const PACK_DEVICE_MODELS = ["computerKeyboard", "computerMouse"];
// Sukut to'plam (kenney) bilan to'liq ish joyi — eski import'lar va testlar uchun
export const DEVICES = {
  desk:             { size: [1.44, 0.753, 0.769], at: [0, 0.83] },
  // stul (barcha xodimlar, team-lead ham): o'zimiz yasagan ofis stuli (CC0, tools/assets/blender/office_chair.py). Pivot va
  // o'rindiq tepasi (SEAT_TOP) avvalgi Kenney chairDesk bilan bir xil — o'tirish kalibrlashi o'zgarmaydi. Pivot bbox markazida
  // emas (suyanchiq orqaga chiqadi): old cheti (stol tomoni) pivotdan 0.32 m.
  chairOffice:      { size: [0.621, 1.218, 0.699], at: [0, -0.02] },
  computerScreen:   DEVICE_SETS.kenney.computerScreen,
  computerKeyboard: DEVICE_SETS.kenney.computerKeyboard,
  computerMouse:    DEVICE_SETS.kenney.computerMouse,
};
export const DESK_H = DEVICES.desk.size[1];
// Stol ostidagi tizza bo'shlig'i (ish joyi lokalida, desk.glb geometriyasidan o'lchangan): front — stol old cheti z, tortma
// xodimning chap tomonida (+x) osilgan: ichki devori x = drawerX, pastki yuzasi y = drawerY, old yuzasi (tutqich bilan) z ≈ 0.446.
export const DESK_KNEE = Object.freeze({ front: DEVICES.desk.at[1] - DEVICES.desk.size[2] / 2, drawerX: 0.177, drawerY: 0.479 });
// Team-lead ish joyi: monitor/klaviatura/sichqoncha o'rniga noutbuk — MacBook Pro 16" (jackbaeten, CC BY 4.0, o'zgartirilgan,
// logotipsiz; public/models/devices/laptop.glb, barcha build'larda). Xodim qarshisida, klaviaturasi o'rindiq o'qida; old cheti
// stol chetidan ~1.5 sm ichkarida. Noutbuk old tomoni (klaviatura) −Z, qopqoq +Z.
// Ichki nuqtalar noutbuk lokal tizimida (tools/assets/blender/laptop_macbook.py o'lchovlari, metr):
//   deck — tugmalar tepasi, keys — home row (ASDF qatori) markazi, pad — touchpad markazi,
//   panel — devices/catalog.json laptop.display (displey markazi y, z, eni, qiya balandligi, qiyalik — vertikaldan orqaga, rad;
//   test tenglikni tekshiradi).
export const LEAD_LAPTOP = {
  size: [0.356, 0.239, 0.338], at: [0, 0.63], ry: 0,
  deck: 0.0125, keys: { x: 0, z: -0.0125 }, pad: { x: 0, z: -0.1135 },
  panel: { y: 0.1291, z: 0.1184, w: 0.3447, h: 0.2231, tilt: 0.3487 },
};
// SEAT_TOP — o'rindiq yostig'i tepasi. SCREEN_GAP — fx kod ekrani displeydan shuncha oldinda (normal bo'ylab, QA VIS-08: ≤ 2 mm).
const SEAT_TOP = 0.458, SCREEN_GAP = 0.0015;

/**
 * Kontakt nuqtalari (ish joyi lokal tizimida, metr): kbL/kbR — klaviatura tepa yuzasidagi kaft nuqtalari,
 * mouse — sichqoncha tepasi markazi, screen — displey old markazi, seat — o'rindiq tepasi markazi, knee — stol ostidagi
 * tizza bo'shlig'i (DESK_KNEE).
 * IK: H.root (st.x, 0, st.z, ry = st.ry) → H.root.localToWorld(a).
 */
export function stationAnchors(set = DEVICE_SETS.kenney) {
  const D = DEVICES, kb = set.computerKeyboard, ms = set.computerMouse, sc = set.computerScreen, P = set.panel;
  const kbTop = DESK_H + kb.size[1];
  return {
    kbL: { x: kb.at[0] + 0.09, y: kbTop, z: kb.at[1] },
    kbR: { x: kb.at[0] - 0.09, y: kbTop, z: kb.at[1] },
    mouse: { x: ms.at[0], y: DESK_H + ms.size[1], z: ms.at[1] },
    screen: { x: sc.at[0], y: DESK_H + P.y, z: sc.at[1] + P.z },
    screenN: { x: 0, y: Math.sin(P.tilt), z: -Math.cos(P.tilt) },
    seat: { x: D.chairOffice.at[0], y: SEAT_TOP, z: D.chairOffice.at[1] },
    knee: DESK_KNEE,
  };
}
const ANCHORS = new Map(Object.values(DEVICE_SETS).flatMap((set) => [set, withWhiteKeyboard(set)]).map((set) => [set, Object.freeze(stationAnchors(set))]));
const anchorsOf = (set) => { if (!ANCHORS.has(set)) ANCHORS.set(set, Object.freeze(stationAnchors(set))); return ANCHORS.get(set); };

/**
 * Team-lead ish joyi (laptop) kontakt nuqtalari — stationAnchors() bilan bir xil kontrakt. kbL/kbR — laptop klaviaturasi
 * home row'i, touchpad — touchpad markazi (sichqoncha yo'q: `mouse` berilmaydi), screen — laptop displeyi old markazi,
 * screenN — displey normali (xodim tomonga va biroz tepaga; qopqoq qiya).
 */
export function laptopAnchors() {
  const L = LEAD_LAPTOP, P = L.panel, top = DESK_H + L.deck, kz = L.at[1] + L.keys.z, kx = L.at[0] + L.keys.x;
  return {
    kbL: { x: kx + 0.09, y: top, z: kz },
    kbR: { x: kx - 0.09, y: top, z: kz },
    touchpad: { x: L.at[0] + L.pad.x, y: top, z: L.at[1] + L.pad.z },
    screen: { x: L.at[0], y: DESK_H + P.y, z: L.at[1] + P.z },
    screenN: { x: 0, y: Math.sin(P.tilt), z: -Math.cos(P.tilt) },
    seat: { x: DEVICES.chairOffice.at[0], y: SEAT_TOP, z: DEVICES.chairOffice.at[1] },
    knee: DESK_KNEE,
  };
}
const LEAD_ANCHORS = Object.freeze(laptopAnchors());

import { DESK_DECOS as DECOS, libraryNook, gameCorner, meetingTable, podEnds, wallSconces } from "../props/decor.js";

/** Pod'lar soni → ustun/qator. 1 → 1×1, 2 → 1×2, 3–4 → 2×2, 5–6 → 3×2 … (o'rin tartibi: pod 0, 1, … qatorma-qator) */
export function podGrid(nPods) {
  const cols = Math.ceil(nPods / 2);
  return { cols, rows: Math.ceil(nPods / cols) };
}

/** Necha o'rin kerak bo'lsa shunga yetadigan pod soni (kamida 1). */
export function podsFor(seats) { return Math.max(1, Math.ceil(seats / POD_SEATS)); }

/**
 * @param {number} nPods
 * @param {object} [devices] ish joyi qurilmalari to'plami (DEVICE_SETS.*; sukut kenney)
 * @returns {Layout} xona, ish joylari (o'rin indeksi → pozitsiya), mebel, gilam, deraza, shisha, yorug'lik.
 */
export function computeLayout(nPods, devices = DEVICE_SETS.kenney) {
  const { cols, rows } = podGrid(nPods);
  const cw = cols * POD_W + (cols - 1) * AISLE_X, cd = rows * POD_D + (rows - 1) * AISLE_Z;
  const W = LEFT_W + GAP + cw + GAP + RIGHT_W, D = Math.max(8.1, BACK + cd + FRONT);
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
  const room = { x0, x1, z0, z1, h: ROOM_H, t: WALL_T, W, D };
  const px0 = x0 + LEFT_W + GAP;                     // pod'lar zonasi chap cheti
  const pz0 = z0 + BACK + (D - BACK - FRONT - cd) / 2;
  const P = [];                                      // [model, x, z, ry, y, scale]
  const put = (name, x, z, ry = 0, y = 0, s = 1) => P.push([name, x, z, ry, y, s]) - 1;   // → placements indeksi
  const toWorld = (x, z, ry, lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];

  // ---- ish joylari
  const stations = [];
  function station(x, z, ry, deco, lead = false) {
    const L = (lx, lz) => toWorld(x, z, ry, lx, lz);
    const D = DEVICES;
    put("desk", ...L(...D.desk.at), ry);
    const chair = put("chairOffice", ...L(...D.chairOffice.at), ry + Math.PI);   // indeks: stul o'tirgan odam bo'yiga moslashadi (new.js)
    const S = whiteKeyboardAt(stations.length) ? withWhiteKeyboard(devices) : devices;   // shu ish joyi qurilmalari
    if (lead) put("laptop", ...L(...LEAD_LAPTOP.at), ry + LEAD_LAPTOP.ry, DESK_H);
    else for (const n of DEVICE_MODELS) put(S[n].model ?? n, ...L(...S[n].at), ry, DESK_H);
    if (deco) put(deco, ...L(-0.58, 0.95), ry + 0.4, DESK_H);
    // fx kod ekrani displey tekisligida, undan SCREEN_GAP oldinda (normal bo'ylab), displey qiyaligi bilan (rx).
    const A = lead ? LEAD_ANCHORS : anchorsOf(S), P = lead ? LEAD_LAPTOP.panel : S.panel, a = A.screen, n = A.screenN;
    const [sx, sz] = L(a.x + n.x * SCREEN_GAP, a.z + n.z * SCREEN_GAP);
    const screen = { x: sx, y: a.y + n.y * SCREEN_GAP, z: sz, ry: ry + Math.PI, rx: -P.tilt, w: P.w * 0.96, h: P.h * 0.93 };
    const st = { x, z, ry, lead, anchors: A, screen, chair };
    stations.push(st);
    return st;
  }
  const podCenters = [];
  for (let p = 0; p < nPods; p++) {
    const c = p % cols, r = Math.floor(p / cols);
    const cx = px0 + POD_W / 2 + c * (POD_W + AISLE_X), cz = pz0 + POD_D / 2 + r * (POD_D + AISLE_Z);
    podCenters.push([cx, cz]);
    // avval kameraga qaragan qator (A), keyin qarama-qarshi (B)
    for (let k = 0; k < 3; k++) station(cx + (k - 1) * SEAT_DX, cz - SEAT_DZ, 0, DECOS[(p * 6 + k) % DECOS.length]);
    for (let k = 0; k < 3; k++) station(cx + (k - 1) * SEAT_DX, cz + SEAT_DZ, Math.PI, DECOS[(p * 6 + k + 3) % DECOS.length]);
    if (c < cols - 1) put("pottedPlant", cx + POD_W / 2 + AISLE_X / 2, cz, p);   // pod'lar orasida o'simlik
    if (c === cols - 1) podEnds(put, cx, cz, POD_W, p);                             // o'ng chekka pod: o'simlik + axlat qutisi
  }

  // ---- o'ng zona: team-lead shisha xonasi
  const lx0 = x1 - RIGHT_W, lz1 = z0 + 3.3;
  // stul shkaf (bookcaseClosedWide, x1−1.53..x1) bilan x bo'yicha ustma-ust tushmasin — kamera kadrida "yopishgan" ko'rinmaydi;
  // z bo'yicha suyanchiq–shkaf ~41 sm
  const lead = station(x1 - RIGHT_W / 2, z0 + 1.25, 0, "lampRoundTable", true);
  put("bookcaseClosedWide", x1 - 0.75, z0 + 0.27, 0);
  put("pottedPlant", lx0 + 0.45, z0 + 0.38, 0);
  const glass = [
    { axis: "z", fixed: lx0, from: z0, to: lz1 - 1.05 },          // eshik — burchakda
    { axis: "x", fixed: lz1, from: lx0, to: x1 },
  ];
  // uchrashuv zonasi (old-o'ng). Chuqur xonada (2+ qator pod) o'rtada o'yin burchagi, yig'ilish stoli undan keyin.
  const deep = D >= 11;
  const mx = x1 - RIGHT_W / 2, mz = deep ? (lz1 + 3.0 + z1) / 2 + 0.2 : z1 - 2.0;
  let meetRug;
  if (deep) meetRug = meetingTable(put, mx, mz);
  else {
    put("tableRound", mx, mz, 0, 0, 0.8);
    put("stoolBar", mx - 0.6, mz + 0.65, 2.4, 0, 0.85); put("stoolBar", mx + 0.7, mz + 0.5, -2.2, 0, 0.85); put("stoolBar", mx - 0.1, mz - 0.85, 0.2, 0, 0.85);
    put("plantSmall3", mx, mz, 0.5, 0.58);
    meetRug = { w: 2.4, d: 2.2, mat: "rugLav", x: mx, z: mz };
  }
  put("pottedPlant", x1 - 0.4, z1 - 0.4, 0.7);
  put("pottedPlant", x1 - 0.35, lz1 + 0.55, 1.2);

  // ---- chap zona: dam olish (orqa) va oshxona (old)
  put("loungeSofa", x0 + 1.75, z0 + 0.45, Math.PI);
  put("loungeChair", x0 + 0.5, z0 + 2.05, -Math.PI / 2);
  put("tableCoffee", x0 + 1.8, z0 + 2.0, 0);
  put("books", x0 + 2.05, z0 + 2.0, 0.3, 0.45);
  put("lampRoundFloor", x0 + 0.35, z0 + 0.35, 0);
  put("pottedPlant", x0 + 3.2, z0 + 0.35, 2);
  put("kitchenFridge", x0 + 0.3, z1 - 0.5, -Math.PI / 2);
  put("kitchenCabinet", x0 + 0.44, z1 - 1.35, -Math.PI / 2);
  put("kitchenCabinet", x0 + 0.44, z1 - 2.19, -Math.PI / 2);
  put("kitchenCoffeeMachine", x0 + 0.4, z1 - 2.15, -Math.PI / 2, 0.88);
  put("plantSmall2", x0 + 0.4, z1 - 1.2, 0, 0.88);
  put("trashcan", x0 + 0.35, z1 - 2.85, 0);
  put("coatRackStanding", x0 + 0.35, z1 - 3.6, 0);
  if (D > 9.5) {                                     // chuqur xonada oshxona oldida bar stoli
    put("kitchenBar", x0 + 2.1, z1 - 1.8, Math.PI / 2);
    put("stoolBar", x0 + 2.75, z1 - 2.25, -Math.PI / 2, 0, 0.85); put("stoolBar", x0 + 2.75, z1 - 1.35, -Math.PI / 2, 0, 0.85);
  }

  // ---- chuqur xona (2+ qator pod): chap va o'ng zonalarning o'rtasi bo'sh qolmasin
  let gameRug = null;
  if (deep) {
    libraryNook(put, x0, (z0 + 3.3 + z1 - 3.6) / 2);
    gameRug = gameCorner(put, lx0, x1, lz1);
  }

  // ---- orqa devor (pod'lar zonasi): chapda rack (lead shishasidan uzoqda), o'rtada kanban, o'ngda javon
  const rack = { x: px0 + 0.45, z: z0 + 0.5, ry: 0, w: 0.62, d: 0.8, h: 1.9 };
  const kx = px0 + Math.max(2.2, cw / 2 + 0.2);
  const bx = Math.min(lx0 - 0.9, kx + 1.6);
  put("bookcaseOpen", bx, z0 + 0.26, 0);
  put("plantSmall3", bx, z0 + 0.3, 0, 1.72);
  put("cardboardBoxClosed", rack.x + 0.6, z0 + 0.35, 0.3); put("cardboardBoxClosed", rack.x + 0.62, z0 + 0.4, -0.2, 0.55, 0.75);

  const rugs = [
    { w: 2.8, d: 2.3, mat: "rugLead", x: x1 - RIGHT_W / 2, z: z0 + 1.6 },
    { w: 3.0, d: 2.3, mat: "rugSage", x: x0 + 1.75, z: z0 + 1.75 },
    meetRug,
    ...(gameRug ? [gameRug] : []),
  ];

  // ---- derazalar: devor bo'ylab teng qadam, to'siqlar (kanban, javon, logotip, muzlatgich) bilan kesishganlari tashlanadi
  function windows(from, to, blocked) {
    const L = to - from, n = Math.max(1, Math.round(L / 3.2)), out = [];
    for (let i = 0; i < n; i++) {
      const c = from + (i + 0.5) * (L / n), a = c - 0.85, b = c + 0.85;
      if (a < from + 0.4 || b > to - 0.4) continue;
      if (blocked.some(([u, v]) => a < v && b > u)) continue;
      out.push({ c, w: 1.7 });
    }
    return out;
  }
  const kanban = { x: kx, y: 1.65, z: z0, w: 2.0, h: 1.0 };
  const logoZ = (z0 + z1) / 2 + 0.2;
  const win = {
    N: windows(x0 - WALL_T, x1, [[kx - 1.1, kx + 1.1], [bx - 0.5, bx + 0.5], [rack.x - 0.45, rack.x + 0.9], [x1 - 1.6, x1]]),
    W: windows(z0, z1, [[logoZ - 0.9, logoZ + 0.9], [z1 - 0.9, z1]]),   // kitob burchagi logotip ostida
    S: windows(x0 - WALL_T, x1 + WALL_T, []),
    E: windows(z0, z1, []),
  };

  // ---- devor chiroqlari (N va W devorlar; kanban, javon, rack, logotip va lead xonasi bilan to'qnashmaydi)
  wallSconces(put, room, win.N, win.W,
    [[kx - 1.1, kx + 1.1], [bx - 0.5, bx + 0.5], [rack.x - 0.45, rack.x + 0.9], [lx0 - 0.2, x1]],
    [[logoZ - 0.9, logoZ + 0.9], [z1 - 3.8, z1]]);

  // ---- kechki chiroqlar (soyasiz PointLight; 4 tadan oshmaydi)
  const lamps = [[x0 + 0.75, 1.5, z0 + 0.75, 0.7, 4], [lead.x - 0.55, 1.05, lead.z + 0.95, 1.6, 4]];
  const pc = rows < 2 ? [[px0 + cw / 2, pz0 + cd / 2]] : [[px0 + cw / 2, pz0 + POD_D / 2], [px0 + cw / 2, pz0 + cd - POD_D / 2]];
  for (const [x, z] of pc) lamps.push([x, 2.3, z, 16 * Math.min(1.6, cw / POD_W) ** 0.5, 7 + cw / 3]);

  return {
    nPods, room, stations, lead, placements: P, rugs, glass, windows: win, kanban,
    podZone: { x0: px0, x1: px0 + cw, z0: pz0, z1: pz0 + cd },     // pod'lar (ish stollari) bbox — kamera "uy" kadri uchun
    logo: { x: x0, y: 2.25, z: logoZ }, rack, lamps,
    center: { x: 0, z: 0 }, seatsPerPod: POD_SEATS,
  };
}

/**
 * @typedef {ReturnType<typeof computeLayout>} Layout
 */
