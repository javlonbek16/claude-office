// Office Worker (Fab) personajlari: rol → shim, galstuk, poyabzal ranglari (TA-2, neytral). Asosiy kiyim (ko'ylak/sviter)
// rangi bu yerda EMAS — UI rol rangidan (core/roles.js colorOf, yorliq chipi bilan bir xil token; foydalanuvchi qarori
// 2026-12-04 (a)), teridan uzoqlashtirish humans-ow.js shirtTone'da. Atlas'da ko'ylak (qism id 1) va shim (id 2) neytral
// kulrang — rang tint qilinadi; galstuk (id 8, faqat OW2) — tie; poyabzal teksturasi o'z rangida (shoes — kelajak uchun).
// Tekshiruv: docs/production/ow-role-palette.md.

export const OW_ROLE_LOOKS = {
  "team-lead":             { pants: "#2B2F3A", tie: "#8C2232", shoes: "#3A2418" },
  "system-architect":      { pants: "#4A4D55", tie: "#D9B44A", shoes: "#17181B" },
  "backend-developer":     { pants: "#34465F", tie: "#C9C2B0", shoes: "#17181B" },
  "frontend-developer":    { pants: "#2B2F3A", tie: "#E3C34F", shoes: "#17181B" },
  "qa-engineer":           { pants: "#2B2F3A", tie: "#E8E2D6", shoes: "#3A2418" },
  "ui-ux-designer":        { pants: "#3A3F4B", tie: "#F2D7E6", shoes: "#17181B" },
  "technical-artist":      { pants: "#3A3F4B", tie: "#F0A030", shoes: "#3A2418" },
  "project-manager":       { pants: "#2B2F3A", tie: "#2E4A7D", shoes: "#3A2418" },
  "business-analyst":      { pants: "#55585F", tie: "#2E4A7D", shoes: "#17181B" },
  "database-engineer":     { pants: "#1E1F23", tie: "#C24A3A", shoes: "#17181B" },
  "database-architect":    { pants: "#3A3F4B", tie: "#D6C9A8", shoes: "#3A2418" },
  "security-engineer":     { pants: "#6B7078", tie: "#B0303F", shoes: "#17181B" },
  "devops-engineer":       { pants: "#34465F", tie: "#2B2F3A", shoes: "#17181B" },
  "mobile-developer":      { pants: "#2B2F3A", tie: "#2E4A7D", shoes: "#17181B" },
  "game-designer":         { pants: "#23304A", tie: "#2FA58A", shoes: "#3A2418" },
  "frontend-developer-2":  { pants: "#3A3F4B", tie: "#6A4FB3", shoes: "#17181B" },
  "backend-developer-2":   { pants: "#2B2F3A", tie: "#2F6B3A", shoes: "#17181B" },
  "technical-artist-2":    { pants: "#55585F", tie: "#F0A030", shoes: "#3A2418" },
  "qa-engineer-2":         { pants: "#2B2F3A", tie: "#B0303F", shoes: "#17181B" },
  "system-architect-2":    { pants: "#3A3F4B", tie: "#1F7A7A", shoes: "#17181B" },
};

// Jadvalda yo'q rol (yangi yoki n-nusxa): asosiy rol ranglaridan xesh bo'yicha barqaror tanlov.
const FALLBACK = Object.values(OW_ROLE_LOOKS);
export function owRoleLook(role, hash = 0) {
  return OW_ROLE_LOOKS[role] || FALLBACK[(hash >>> 0) % FALLBACK.length];
}
