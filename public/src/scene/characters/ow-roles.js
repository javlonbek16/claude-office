// Office Worker (Fab) personajlari: rol → kiyim ranglari (TA-2). Ko'ylak tusi rolni ajratadi: 15 asosiy rol orasida
// CIELAB ΔE ≥ 21, teri tuslaridan (looks.js SKINS + OW_SKIN) ΔE ≥ 23, ko'ylak↔shim ΔE ≥ 21. "-2" nusxalar — o'sha oila,
// boshqa yorqinlik. Atlas'da ko'ylak (qism id 1) va shim (id 2) neytral kulrang — rang shu jadvaldan tint qilinadi;
// galstuk (id 8, faqat OW2) — tie; poyabzal teksturasi o'z rangida (shoes — kelajakdagi tint uchun).
// Tekshiruv skripti: docs/production/ow-role-palette.md.

export const OW_ROLE_LOOKS = {
  "team-lead":             { shirt: "#2E4A7D", pants: "#2B2F3A", tie: "#8C2232", shoes: "#3A2418" },
  "system-architect":      { shirt: "#1F7A7A", pants: "#4A4D55", tie: "#D9B44A", shoes: "#17181B" },
  "backend-developer":     { shirt: "#2F6B3A", pants: "#34465F", tie: "#C9C2B0", shoes: "#17181B" },
  "frontend-developer":    { shirt: "#6A4FB3", pants: "#2B2F3A", tie: "#E3C34F", shoes: "#17181B" },
  "qa-engineer":           { shirt: "#B0303F", pants: "#2B2F3A", tie: "#E8E2D6", shoes: "#3A2418" },
  "ui-ux-designer":        { shirt: "#B83A8A", pants: "#3A3F4B", tie: "#F2D7E6", shoes: "#17181B" },
  "technical-artist":      { shirt: "#2A8FB8", pants: "#3A3F4B", tie: "#F0A030", shoes: "#3A2418" },
  "project-manager":       { shirt: "#B5A222", pants: "#2B2F3A", tie: "#2E4A7D", shoes: "#3A2418" },
  "business-analyst":      { shirt: "#8CBBE8", pants: "#55585F", tie: "#2E4A7D", shoes: "#17181B" },
  "database-engineer":     { shirt: "#5B6470", pants: "#1E1F23", tie: "#C24A3A", shoes: "#17181B" },
  "database-architect":    { shirt: "#6B2F5B", pants: "#3A3F4B", tie: "#D6C9A8", shoes: "#3A2418" },
  "security-engineer":     { shirt: "#1E2127", pants: "#6B7078", tie: "#B0303F", shoes: "#17181B" },
  "devops-engineer":       { shirt: "#7BA83A", pants: "#34465F", tie: "#2B2F3A", shoes: "#17181B" },
  "mobile-developer":      { shirt: "#E4572E", pants: "#2B2F3A", tie: "#2E4A7D", shoes: "#17181B" },
  "game-designer":         { shirt: "#E0E3E8", pants: "#23304A", tie: "#2FA58A", shoes: "#3A2418" },
  "frontend-developer-2":  { shirt: "#A08BE0", pants: "#3A3F4B", tie: "#6A4FB3", shoes: "#17181B" },
  "backend-developer-2":   { shirt: "#7FB08A", pants: "#2B2F3A", tie: "#2F6B3A", shoes: "#17181B" },
  "technical-artist-2":    { shirt: "#1A5F7E", pants: "#55585F", tie: "#F0A030", shoes: "#3A2418" },
  "qa-engineer-2":         { shirt: "#E07A8C", pants: "#2B2F3A", tie: "#B0303F", shoes: "#17181B" },
  "system-architect-2":    { shirt: "#7CC4C0", pants: "#3A3F4B", tie: "#1F7A7A", shoes: "#17181B" },
};

// Jadvalda yo'q rol (yangi yoki n-nusxa): asosiy rol ranglaridan xesh bo'yicha barqaror tanlov.
const FALLBACK = Object.values(OW_ROLE_LOOKS);
export function owRoleLook(role, hash = 0) {
  return OW_ROLE_LOOKS[role] || FALLBACK[(hash >>> 0) % FALLBACK.length];
}
