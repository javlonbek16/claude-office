// Xodimlarning tashqi ko'rinishi: soch, teri, shim, aksessuar (eski office3d.js jadvali bilan bir xil — xodimlar tanish qolsin).
import { hashStr } from "../world/palette.js";

const LOOK = {
  "team-lead": { hair: "#3b2a1a", skin: "#e0b48a", pants: "#2b2f3a", style: "short", acc: ["tie"] },
  "system-architect": { hair: "#8d8d8d", skin: "#d39a6a", pants: "#3a3f4b", style: "short", acc: ["glasses", "beard"] },
  "project-manager": { hair: "#2c2440", skin: "#f8d6c0", pants: "#2f2a3a", style: "long", acc: ["clipboard"] },
  "business-analyst": { hair: "#6e4423", skin: "#fbe0cf", pants: "#40394a", style: "long", acc: ["glasses"] },
  "backend-developer": { hair: "#1d1d1d", skin: "#c68e5f", pants: "#22252d", style: "short", acc: ["hood"] },
  "frontend-developer": { hair: "#c99a3a", skin: "#e2ad7c", pants: "#2e3b52", style: "short", acc: ["headphones"] },
  "qa-engineer": { hair: "#8e3b2f", skin: "#f5d0b5", pants: "#2d2a33", style: "long", acc: ["clipboard"] },
  "database-engineer": { hair: "#5a3825", skin: "#eac09b", pants: "#30343c", style: "short", acc: ["cap"] },
  "database-architect": { hair: "#b5b5b5", skin: "#e8c39e", pants: "#383c46", style: "short", acc: ["glasses"] },
  "security-engineer": { hair: "#111111", skin: "#a8744f", pants: "#1f2228", style: "short", acc: ["headband"] },
  "devops-engineer": { hair: "#4a3b2b", skin: "#d9a27a", pants: "#2a2d34", style: "short", acc: ["cap", "beard"] },
  "mobile-developer": { hair: "#3a2418", skin: "#fde4d6", pants: "#2c3446", style: "long", acc: ["glasses"] },
};
const HAIRS = ["#2b1d14", "#6e4423", "#c99a3a", "#1d1d1d", "#8e3b2f", "#5a3825", "#3b2a1a", "#9a9a9a"];
const SKINS = ["#f1c9a5", "#e0b48a", "#c68e5f", "#a8744f", "#eac09b", "#d39a6a"];
const FEMALE_SKINS = ["#fbe0cf", "#f8d6c0", "#f5d0b5", "#fde4d6"];   // ayol xodimlar — faqat oq tanli
const FEMALE_HAIRS = ["#3a2418", "#6b3e22", "#a0632e", "#d8b56a", "#1e1612", "#8a3b22"];   // to'q jigarrang, kashtan, karamel, sariq, qora, mis
const STYLES = ["short", "long", "bun"];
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
  if (L.style !== "short") {
    L.style = "long";
    L.hair = FEMALE_HAIRS[h % FEMALE_HAIRS.length];
    L.skin = FEMALE_SKINS[(h >>> 3) % FEMALE_SKINS.length];
    L.acc = (L.acc || []).filter((a) => a !== "beard");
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
  };
}

export const isLead = (role) => splitRole(role).base === "team-lead";
