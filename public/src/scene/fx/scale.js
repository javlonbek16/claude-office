// Sahna glyph'larining ekrandagi o'lchami (labels-compact §6). Sof funksiyalar — three'siz, test qilinadi.
// Glyph dunyoda o'z o'lchamida turadi, lekin ekranda [min, max] px oralig'idan chiqmaydi:
// yaqin zoom'da DOM chipdan (22px) kattalashmaydi, umumiy kadrda ko'rinmay qolmaydi.

export const CHIP_PX = 22;                 // DOM chip balandligi — glyph'lar shundan oshmaydi
export const DIAMOND_H = 0.64;             // waiting rombi balandligi (m) k=1 da: 0.22·2·1.45
export const DIAMOND_Y = 0.85;             // romb markazi boshdan yuqorida (m)
export const DIAMOND_K_MAX = 1.1;          // romb tepasi ≤ bosh+1.2 — waiting chip anchor'i (bosh+1.3) bilan ustma-ust tushmaydi
export const ZZZ_H = 0.26;                 // eng katta "z" balandligi (m) k=1 da

/**
 * Glyph masshtabi: ekrandagi balandlik px = clamp(h·ppm, minPx, maxPx), keyin kMax bilan cheklanadi.
 * @param {number} ppm  joriy kadrda px/m
 * @param {number} h    glyph balandligi k=1 da (m)
 */
export function glyphScale(ppm, h, minPx = 14, maxPx = CHIP_PX, kMax = Infinity) {
  if (!(ppm > 0)) return 1;
  const natural = h * ppm;
  const px = Math.min(maxPx, Math.max(minPx, natural));
  return Math.min(kMax, px / natural);
}

export const diamondScale = (ppm) => glyphScale(ppm, DIAMOND_H, 14, CHIP_PX, DIAMOND_K_MAX);
export const zzzScale = (ppm) => glyphScale(ppm, ZZZ_H, 0, CHIP_PX, 1);   // faqat kichrayadi
