// Xodimlarning tashqi ko'rinishi: soch, teri, shim, aksessuar (eski office3d.js jadvali bilan bir xil — xodimlar tanish qolsin).
import { hashStr } from "../world/palette.js";

// outfit: sweater | tshirt | shirt | blazer | hoodie (humans.js OUTFITS) · hairStyle: parted | buzz | bald | long | bun
// build: to'lalik (m, −0.006…+0.02) · height: bo'y koeffitsienti · shoes: tufli/krossovka · tie: galstuk rangi
const LOOK = {
  "team-lead": { hair: "#3b2a1a", skin: "#e0b48a", pants: "#2b2f3a", style: "short", acc: ["tie"], outfit: "blazer", tie: "#24304a", hairStyle: "parted", shoes: "#2a1d16", build: 0.004, height: 1.03 },
  "system-architect": { hair: "#8d8d8d", skin: "#d39a6a", pants: "#3a3f4b", style: "short", acc: ["glasses", "beard"], outfit: "shirt", hairStyle: "buzz", shoes: "#1b1b20", build: 0.016, height: 0.99 },
  "project-manager": { hair: "#2c2440", skin: "#f8d6c0", pants: "#2f2a3a", style: "bun", acc: ["clipboard"], outfit: "blazer", hairStyle: "bunTop", shoes: "#1b1b20", build: 0, height: 0.98 },
  "business-analyst": { hair: "#6e4423", skin: "#fbe0cf", pants: "#40394a", style: "long", acc: ["glasses"], outfit: "sweater", hairStyle: "long", shoes: "#5a4032", build: 0.002, height: 0.97 },
  "backend-developer": { hair: "#1d1d1d", skin: "#c68e5f", pants: "#34465f", style: "short", acc: ["hood"], outfit: "hoodie", hairStyle: "curly", shoes: "#e6e6e2", build: 0.01, height: 1.02 },
  "frontend-developer": { hair: "#c99a3a", skin: "#e2ad7c", pants: "#9a8762", style: "short", acc: ["headphones"], outfit: "tshirt", hairStyle: "quiff", shoes: "#e6e6e2", build: -0.004, height: 1.0 },
  "qa-engineer": { hair: "#8e3b2f", skin: "#f5d0b5", pants: "#3a4a66", style: "long", acc: ["clipboard"], outfit: "tshirt", hairStyle: "long", shoes: "#e6e6e2", build: 0, height: 0.99 },
  "database-engineer": { hair: "#5a3825", skin: "#eac09b", pants: "#30343c", style: "short", acc: ["cap", "beard"], outfit: "sweater", hairStyle: "buzz", shoes: "#1b1b20", build: 0.02, height: 1.01 },
  "database-architect": { hair: "#b5b5b5", skin: "#e8c39e", pants: "#5d5a52", style: "short", acc: ["glasses"], outfit: "shirt", hairStyle: "bald", shoes: "#2a1d16", build: 0.008, height: 1.0 },
  "security-engineer": { hair: "#111111", skin: "#a8744f", pants: "#1f2228", style: "short", acc: ["headband"], outfit: "sweater", hairStyle: "afro", shoes: "#1b1b20", build: -0.005, height: 1.04 },
  "devops-engineer": { hair: "#4a3b2b", skin: "#d9a27a", pants: "#34465f", style: "short", acc: ["cap", "beard"], outfit: "tshirt", hairStyle: "buzz", shoes: "#3b3f46", build: 0.012, height: 1.0 },
  "mobile-developer": { hair: "#3a2418", skin: "#fde4d6", pants: "#2c3446", style: "bun", acc: ["glasses"], outfit: "shirt", hairStyle: "bob", shoes: "#e6e6e2", build: -0.003, height: 0.97 },
};
const HAIRS = ["#1c1714", "#3b2417", "#5a3a22", "#c9a55a", "#8a3a22", "#2b1d14", "#6e4423", "#c99a3a", "#1d1d1d", "#8e3b2f", "#5a3825", "#3b2a1a", "#9a9a9a"];
export const SKINS = ["#f1c9a5", "#e0b48a", "#c68e5f", "#a8744f", "#eac09b", "#d39a6a"];
export const FEMALE_SKINS = ["#fbe0cf", "#f8d6c0", "#f5d0b5", "#fde4d6"];   // ayol xodimlar — faqat oq tanli
const FEMALE_HAIRS = ["#3a2418", "#6b3e22", "#a0632e", "#d8b56a", "#1e1612", "#8a3b22"];   // to'q jigarrang, kashtan, karamel, sariq, qora, mis
const STYLES = ["short", "long", "bun"];
const OUTFIT_POOL = ["tshirt", "shirt", "sweater", "hoodie", "blazer", "shirt"];
const PANTS = ["#34465f", "#2b2f3a", "#9a8762", "#4a4d55", "#3a4a66", "#2a2a2e"];   // jinsi, to'q, xaki, kulrang, ko'k, qora
const SHOES = ["#1b1b20", "#e6e6e2", "#2a1d16", "#3b3f46"];
const BUILDS = [-0.005, 0, 0.004, 0.008, 0.014, 0.02];
const MALE_HAIR = ["parted", "buzz", "quiff", "curly", "afro", "bald", "parted", "quiff"];
const FEMALE_HAIR = ["long", "bob", "ponytail", "bunTop", "curly", "long"];
const ACCS = [[], ["glasses"], ["headphones"], ["cap"], ["beard"], ["glasses", "beard"]];

// "backend-developer-2" → { base: "backend-developer", n: 2 }
function splitRole(role) {
  const m = /^(.*)-(\d+)$/.exec(role);
  return m ? { base: m[1], n: Number(m[2]) } : { base: role, n: 1 };
}

export function lookFor(role) {
  const { base, n } = splitRole(role);
  const h = hashStr(role);
  const own = LOOK[base];
  if (own && n === 1) return own;
  // yangi rol yoki ikkinchi nusxa — boshqa odam bo'lib ko'rinsin
  const L = { ...(own || { pants: "#2e3440", acc: ACCS[h % ACCS.length] }) };
  L.hair = HAIRS[h % HAIRS.length];
  L.skin = SKINS[(h >>> 3) % SKINS.length];
  L.style = STYLES[(h >>> 6) % STYLES.length];
  L.outfit = OUTFIT_POOL[(h >>> 9) % OUTFIT_POOL.length];
  L.pants = PANTS[(h >>> 12) % PANTS.length];
  L.shoes = SHOES[(h >>> 15) % SHOES.length];
  L.build = BUILDS[(h >>> 18) % BUILDS.length];
  L.height = 0.96 + ((h >>> 21) % 9) * 0.01;
  L.tie = L.outfit === "blazer" && (h >>> 24) % 2 ? "#24304a" : undefined;
  if (L.style !== "short") {
    L.style = "long";
    L.hairStyle = FEMALE_HAIR[(h >>> 25) % FEMALE_HAIR.length];
    L.hair = FEMALE_HAIRS[h % FEMALE_HAIRS.length];
    L.skin = FEMALE_SKINS[(h >>> 3) % FEMALE_SKINS.length];
    L.acc = (L.acc || []).filter((a) => a !== "beard");
    L.build = Math.min(L.build, 0.006);
    L.height -= 0.03;
    L.tie = undefined;
  } else {
    L.hairStyle = MALE_HAIR[(h >>> 26) % MALE_HAIR.length];
    if (L.hairStyle === "afro" && (L.acc || []).some((a) => a === "headphones" || a === "cap")) L.hairStyle = "curly";   // aksessuar sochga kirmasin
  }
  return L;
}

// Xodim "fe'li" (seed = hashStr(role) dan, barqaror): yuzning tinch holati, yozish tezligi, engashish, sichqoncha odati,
// nigoh — har kim biroz boshqacha. Yangi geometriya/draw call yo'q, faqat parametrlar.
const bits = (seed, sh, n) => ((seed >>> sh) % n) / (n - 1);    // 0..1
export function personaOf(seed) {
  return {
    lid: (bits(seed, 0, 7) - 0.3) * 0.14,           // −0.04…+0.10 — ba'zilar ko'zini biroz qisib qaraydi
    brow: (bits(seed, 3, 5) - 0.5) * 0.0012,        // ±0.6 mm — qoshning tinch balandligi
    tempo: 0.8 + bits(seed, 6, 9) * 0.4,             // yozish tezligi ×0.8…1.2
    lean: (bits(seed, 10, 5) - 0.5) * 0.08,          // engashish ±0.04 rad
    mouse: 0.24 + bits(seed, 13, 7) * 0.16,          // sichqonchaga o'tish chastotasi
    gaze: (bits(seed, 16, 5) - 0.5) * 0.12,          // ekranga qarash nuqtasi ±6 sm
    // idle pozasi: 0 son ustida, 1 qo'llar ensada. 2 (iyak kaftda) reliz-e.2 da o'chirilgan: UBC tanasida bosh barmoq
    // tomoqqa kiradi (QA VIS-08, mesh cho'qqilari bo'yicha) — ow paketi personajlarida qayta yoqiladi.
    idle: ((seed >>> 19) % 3) % 2,
  };
}

export const isLead = (role) => splitRole(role).base === "team-lead";

// Stul o'tirgan odamga moslashadi (foydalanuvchi 05.12: ayol uchun stul juda katta). Kenney stuli (o'rindiq 46 sm, suyanchiq
// 1.19 m) erkak (1.76 m) uchun; ayol unda "cho'kib" ko'rinadi. Ayolga stul CHAIR_FEMALE × bo'y (look.height / 0.97): OW ayoli
// (1.66 m, ingichka) — 0.84 (o'rindiq ~39 sm, suyanchiq ~1.0 m, real stulning past sozlamasi); UBC ayoli erkakdan atigi ~3 %
// past — 0.9. Erkak — sukut stul (1). ow — ixtiyoriy paket rig'i (o'z o'tirish kalibrlashi bor), aks holda UBC.
const CHAIR_FEMALE = { ow: 0.84, ubc: 0.9 }, CHAIR_MIN = 0.8, CHAIR_MAX = 0.94;
export function chairScaleOf(female, height = 1, ow = true) {
  return female ? Math.max(CHAIR_MIN, Math.min(CHAIR_MAX, CHAIR_FEMALE[ow ? "ow" : "ubc"] * height / 0.97)) : 1;
}
