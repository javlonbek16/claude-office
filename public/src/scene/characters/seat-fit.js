// Ayol xodim stolga yaqinroq o'tiradi (fix-female-seat-closer, foydalanuvchi 07.12): avval stul joyida qolib chanoq o'rindiqning
// old chetiga surilardi (kalta qo'l kompensatsiyasi) — tana stoldan uzoq, orqa suyanchiqdan uzilgan, qo'llar oldinga uzalgan.
// Endi tana SEAT_CLOSER qadar stolga yaqinlashadi (OW) va stul ham shunga surilib, chanoq o'rindiqda erkakdagidek chuqur turadi.
// three.js'siz — sof hisob (test/client/chair-fit.test.js). Koordinatalar — ish joyi lokal tizimi (+z — monitor tomoni), metr.

/** Ayol: chanoq (va tana) stolga shuncha yaqin. UBC tanasi klipda allaqachon stol ustiga engashgan (bosh stol chetida) —
 * yaqinlashsa yelka kaftdan atigi ~11 sm orqada qoladi, tirsak orqaga-yonga chiqadi (58°, VIS-05 FLAG): UBC'da faqat stul. */
export const SEAT_CLOSER = { ow: 0.025, ubc: 0 };
/** Real mocap yozish bilan (feat-mocap-typing): tana tik, engashmaydi — yelka kaftdan uzoq, shuning uchun ayol to'liq yaqinlashadi
 * (tirsak ≥ 60°, VIS-05). agents.js H.mocap bo'lsa shu qiymat ishlatiladi. */
export const SEAT_CLOSER_MOCAP = { ow: 0.06, ubc: 0.1 };
/** Erkak sukut stulda (k = 1): chanoq stul pivotidan shuncha oldinda — rig bo'yicha (OW: PELVIS_FWD + SEAT_FWD, UBC: SEAT_FWD) */
export const SEAT_REF = { ow: 0.04, ubc: 0.1 };
/** Stulning eng old nuqtasi (o'rindiq va asos) pivotdan, k = 1 (layout.js chairOffice izohi) */
export const CHAIR_FRONT = 0.32;
/** Stul old cheti stol old chetidan kamida shuncha orqada */
export const DESK_GAP = 0.02;

/**
 * @param female ayolmi; ow — OW rig'i (aks holda UBC); k — stul masshtabi
 * @param pelvisZ hozirgi hisobdagi chanoq z; seatZ — stul pivoti z (layout seat anchor); deskFront — stol old cheti z
 * @param mocap real mocap yozish klipi bormi (H.mocap) — tana tik, SEAT_CLOSER_MOCAP
 * @returns {{pelvisZ: number, chairDz: number}} chanoqning yangi z va stulning oldinga surilishi (≥ 0)
 */
export function seatFit(female, ow, k, pelvisZ, seatZ, deskFront, mocap = false) {
  if (!female) return { pelvisZ, chairDz: 0 };
  const rig = ow ? "ow" : "ubc", z = pelvisZ + (mocap ? SEAT_CLOSER_MOCAP : SEAT_CLOSER)[rig];
  const max = Math.max(0, deskFront - DESK_GAP - seatZ - CHAIR_FRONT * k);
  const dz = Math.min(max, Math.max(0, z - seatZ - SEAT_REF[rig] * k));
  return { pelvisZ: z, chairDz: Math.floor(dz * 1000) / 1000 };
}

/** Tizza bo'g'ini |x| shundan oshmasin: tortma ichki devori (drawerX) − tizza radiusi − bo'shliq. Tortma yo'q — chegara yo'q. */
export const KNEE_R = 0.055, KNEE_GAP = 0.01;
export const kneeMaxX = (drawerX) => (drawerX == null ? Infinity : drawerX - KNEE_R - KNEE_GAP);
