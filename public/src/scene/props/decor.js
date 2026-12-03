// Zonalarni bezash (level dressing) — sof ma'lumot (three.js'siz). layout.js xona o'lchamlarini hisoblagach chaqiradi.
// Modellar: public/models/furniture/catalog.json (Kenney CC0). Orientatsiya: model old tomoni −Z;
// ry = π → +z ga (orqa devor yonida), −π/2 → +x ga (chap devor), +π/2 → −x ga (o'ng devor).
// Narx: har yangi MODEL turi = slot soni × (asosiy + soya) draw call; nusxalar (instance) bepul. Shuning uchun
// bir xil modellar ko'p, yangi turlar kam ishlatiladi.

/** Stol ustidagi bezak (o'rin indeksi bo'yicha aylanadi). null — bo'sh stol. */
export const DESK_DECOS = ["plantSmall1", "books", "plantSmall2", null, "plantSmall3", "lampSquareTable", "books", "plantSmall1", null, "speakerSmall"];

/** @typedef {(name: string, x: number, z: number, ry?: number, y?: number, s?: number) => void} Put */

/** Chap zona o'rtasi (chuqur xonada): kitob burchagi — past javonlar logotip ostida, dam olish kreslosi, chiroq. */
export function libraryNook(put, x0, zc) {
  put("bookcaseOpenLow", x0 + 0.27, zc - 0.45, -Math.PI / 2);
  put("bookcaseOpenLow", x0 + 0.27, zc + 0.4, -Math.PI / 2);
  put("books", x0 + 0.27, zc - 0.5, -Math.PI / 2 + 0.2, 0.785);
  put("plantSmall1", x0 + 0.27, zc + 0.45, 0, 0.785);
  put("loungeChairRelax", x0 + 1.75, zc - 0.25, -Math.PI / 2 - 0.5);
  put("lampSquareFloor", x0 + 1.9, zc + 0.75, 0);
  put("pottedPlant", x0 + 2.75, zc + 0.9, 1.3);
}

/** O'ng zona o'rtasi (chuqur xonada): lead xonasi shishasiga suyangan divan (kameraga qaragan), kofe stoli, o'simlik.
 *  E va S devorlar standart kadrda yashiriladi — u yerga qo'yilgan narsaning orqasi ko'rinadi, shuning uchun devorga emas. */
export function quietCorner(put, lx0, x1, zGlass) {
  const cx = (lx0 + x1) / 2 + 0.1;
  put("loungeSofaLong", cx, zGlass + 0.85, Math.PI);
  put("tableCoffeeGlass", cx, zGlass + 2.05, 0);
  put("books", cx + 0.25, zGlass + 2.05, 0.4, 0.45);
  put("pillow", cx - 0.55, zGlass + 0.7, Math.PI + 0.25, 0.42);
  put("pottedPlant", x1 - 0.35, zGlass + 0.4, 0.9);
  put("lampRoundFloor", lx0 + 0.3, zGlass + 0.35, 0);
}

/** Pod chetlari: o'ng uchida o'simlik, chap uchida axlat qutisi (yo'lak bo'sh qoladi). */
export function podEnds(put, cx, cz, podW, p) {
  put("pottedPlant", cx + podW / 2 + 0.3, cz, 0.6 + p);
  put("trashcan", cx - podW / 2 - 0.28, cz + 0.2, 0);
}
