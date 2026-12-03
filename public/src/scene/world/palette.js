// Sahna palitrasi — design/art-direction.md §2–3. Holat ranglari UI tokenlari bilan bir xil (design/tokens.css).
// Agar sahifada --co-* tokenlar bo'lsa, holat ranglari o'sha yerdan o'qiladi (palitra bitta joyda).
export const C = {
  bg0: "#161A23", bg1: "#0B0D12", plinth: "#1C212C", plinthEdge: "#262C39",
  floorTint: "#EEDCC2", floor: "#C9A47E", wall: "#ECE7E0", wallIn: "#E2DCD3", trim: "#2A2E36",
  deskTop: "#D8B98F", graphite: "#22262E", fabric: "#2E333D", glass: "#CFE6F5", alu: "#3A3F48",
  plant: "#5F8F5E", plantDark: "#3F6B45", pot: "#C2694A", rugLead: "#B85F43", rugSage: "#4E7F78", rugLav: "#6A6290",
  accent: "#F0916B", lamp: "#FFC98A", rack: "#1E2229",
};

export const STATE = { busy: "#3FD08A", waiting: "#FFB84D", idle: "#6CB6FF", off: "#868EA1", error: "#FF6B6B", talk: "#B592FF" };

/** UI tokenlaridan holat ranglarini o'qiydi (bo'lmasa standart qiymatlar qoladi). */
export function readTokens() {
  if (typeof document === "undefined") return;
  const cs = getComputedStyle(document.documentElement);
  for (const k of Object.keys(STATE)) {
    const v = cs.getPropertyValue(`--co-${k}`).trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) STATE[k] = v;
  }
  const a = cs.getPropertyValue("--co-accent-400").trim();
  if (/^#[0-9a-f]{6}$/i.test(a)) C.accent = a;
}

// Yordamchi (subagent) turlari uchun sokin ranglar; noma'lum tur — xesh bo'yicha
const HELPER = { Explore: "#7FB4D9", coder: "#8FCB9B", tester: "#E3C26F", reviewer: "#C9A0DC", "general-purpose": "#A9B4C6", Plan: "#E39B7B" };
const HELPER_POOL = ["#7FB4D9", "#8FCB9B", "#E3C26F", "#C9A0DC", "#E39B7B", "#9FC9C1"];
export function helperColor(type) {
  if (HELPER[type]) return HELPER[type];
  let h = 0;
  for (const ch of String(type)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HELPER_POOL[h % HELPER_POOL.length];
}

export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
}
export function hashStr(t) {
  let h = 2166136261;
  for (const ch of String(t)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
