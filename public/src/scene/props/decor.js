// Zonalarni bezash (level dressing) — sof ma'lumot (three.js'siz). layout.js xona o'lchamlarini hisoblagach chaqiradi.
// Modellar: public/models/furniture/catalog.json (Kenney CC0). Orientatsiya: model old tomoni −Z;
// ry = π → +z ga (orqa devor yonida), −π/2 → +x ga (chap devor), +π/2 → −x ga (o'ng devor).
// Narx: har yangi MODEL turi = slot soni × (asosiy + soya) draw call; nusxalar (instance) bepul. Shuning uchun
// bir xil modellar ko'p, yangi turlar kam ishlatiladi.

/** Stol ustidagi bezak (o'rin indeksi bo'yicha aylanadi). null — bo'sh stol. */
// lampSquareTable yo'q: abajuri butunlay "lamp" slotida — kechqurun stolda oq blok bo'lib kuyadi
export const DESK_DECOS = ["plantSmall1", "books", "plantSmall2", null, "plantSmall3", "books", "speakerSmall", "plantSmall1", null, "books"];

/** @typedef {(name: string, x: number, z: number, ry?: number, y?: number, s?: number) => void} Put */

/** Chap zona o'rtasi (chuqur xonada): kitob burchagi — past javonlar logotip ostida, dam olish kreslosi, chiroq. */
export function libraryNook(put, x0, zc) {
  put("bookcaseOpenLow", x0 + 0.27, zc - 0.45, -Math.PI / 2);
  put("bookcaseOpenLow", x0 + 0.27, zc + 0.4, -Math.PI / 2);
  put("books", x0 + 0.27, zc - 0.5, -Math.PI / 2 + 0.2, 0.785);
  put("plantSmall1", x0 + 0.27, zc + 0.45, 0, 0.785);
  put("loungeChairRelax", x0 + 1.75, zc - 0.25, -Math.PI / 2 - 0.5);
  put("lampRoundFloor", x0 + 1.95, zc + 0.75, 0);   // lampSquareFloor kechqurun 1.7 m oq ustun bo'lib kuyadi
  put("pottedPlant", x0 + 2.75, zc + 0.9, 1.3);
}

/** O'ng zona o'rtasi (chuqur xonada): o'yin/dam olish burchagi. TV tumba ustida lead shishasiga suyangan, ekrani
 *  kameraga (+z) qaraydi; divan TV'ga qaragan (orqasi kameraga — "o'yin o'ynayotgan" kompozitsiya), puf, gilam.
 *  E va S devorlar standart kadrda yashiriladi — u yerga qo'yilgan narsaning orqasi ko'rinadi, shuning uchun devorga emas.
 *  @returns {{x:number,z:number,w:number,d:number,mat:string}} gilam (layout.rugs ga qo'shiladi) */
export function gameCorner(put, lx0, x1, zGlass) {
  const cx = (lx0 + x1) / 2 + 0.1;
  put("cabinetTelevision", cx, zGlass + 0.3, Math.PI);
  put("televisionModern", cx, zGlass + 0.3, Math.PI, 0.608);
  put("speakerSmall", cx - 1.05, zGlass + 0.25, Math.PI);
  put("speakerSmall", cx + 1.05, zGlass + 0.25, Math.PI);
  put("loungeSofa", cx, zGlass + 2.35, 0);
  put("pillow", cx - 0.5, zGlass + 2.45, 0.2, 0.42);
  put("loungeSofaOttoman", cx + 1.25, zGlass + 1.55, 0.3);
  put("pottedPlant", x1 - 0.35, zGlass + 0.35, 0.9);
  put("lampRoundFloor", lx0 + 0.35, zGlass + 0.4, 0);
  return { w: 2.9, d: 2.4, mat: "rugSage", x: cx, z: zGlass + 1.4 };
}

/** Yig'ilish stoli: uzun stol (z bo'ylab), ikki tomonida 2 tadan stul, uchida o'simlik. */
export function meetingTable(put, cx, cz) {
  put("table", cx, cz, Math.PI / 2);
  for (const dz of [-0.4, 0.4]) {
    put("chairCushion", cx - 0.72, cz + dz, -Math.PI / 2);
    put("chairCushion", cx + 0.72, cz + dz, Math.PI / 2);
  }
  put("laptop", cx - 0.15, cz - 0.35, Math.PI / 2 - 0.3, 0.64);
  put("plantSmall2", cx + 0.1, cz + 0.45, 0, 0.64);
  return { w: 2.6, d: 2.4, mat: "rugLav", x: cx, z: cz };
}

/** Pod chetlari: o'ng uchida o'simlik, chap uchida axlat qutisi (yo'lak bo'sh qoladi). */
export function podEnds(put, cx, cz, podW, p) {
  put("pottedPlant", cx + podW / 2 + 0.3, cz, 0.6 + p);
  put("trashcan", cx - podW / 2 - 0.28, cz + 0.2, 0);
}

/**
 * Devor chiroqlari (sconce) — osma lampa o'rniga: boshlarni to'smaydi, kechqurun "lamp" sloti bilan porlaydi
 * (furniture.js "wallSconce" — kod geometriyasi, lamp + graphite slotlariga merge, qo'shimcha draw call yo'q).
 * Faqat kameraga ko'rinadigan N (orqa) va W (chap) devorlarga, derazalar va to'siqlar orasidagi bo'sh joylarga.
 * @param {Array<[number, number]>} blockedN  N devor bo'ylab band x oraliqlari; blockedW — W devor bo'ylab z oraliqlari
 */
export function wallSconces(put, room, winN, winW, blockedN, blockedW) {
  const Y = 1.95, free = (v, wins, blocked) => !wins.some((w) => Math.abs(v - w.c) < w.w / 2 + 0.25) && !blocked.some(([a, b]) => v > a - 0.2 && v < b + 0.2);
  const along = (from, to, wins, blocked) => {
    const out = [];
    for (const w of wins) for (const v of [w.c - w.w / 2 - 0.45, w.c + w.w / 2 + 0.45]) if (v > from + 0.6 && v < to - 0.6 && free(v, wins, blocked) && !out.some((o) => Math.abs(o - v) < 1.2)) out.push(v);
    return out;
  };
  for (const x of along(room.x0, room.x1, winN, blockedN)) put("wallSconce", x, room.z0 + 0.06, Math.PI, Y);
  for (const z of along(room.z0, room.z1, winW, blockedW)) put("wallSconce", room.x0 + 0.06, z, -Math.PI / 2, Y);
}
