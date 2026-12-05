// Devordagi brend belgisi (white-label, ADR-0024/R5): public/config/brand.json → tekshirilgan sozlama. DOM'siz, sof (test qilinadi).
// Sukut — bo'sh: belgi ko'rinmaydi (tijoriy/SaaS build'da kompaniya nomi yo'q). Shaxsiy jonli: CO_BRAND_NAME="…" ./build.sh.
//   { "name": "Acme Labs", "accent": "#F0916B", "logo": "config/logo.png" }
// name — ≤ 32 belgi (Unicode kod nuqtasi); accent — #rgb/#rrggbb (belgi doirasi rangi, bo'sh — palitra accent); logo — public/ ga nisbatan PNG/JPEG/WebP
// (≤ LOGO_MAX_BYTES, ≤ LOGO_MAX_PX); rasm bo'lsa doira o'rniga chiziladi, nom bo'lmasa butun belgini egallaydi.

export const NAME_MAX = 32;
export const LOGO_MAX_BYTES = 256 * 1024;
export const LOGO_MAX_PX = 2048;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const REL = /^(?!\/)(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|jpe?g|webp)$/i;   // nisbiy, '..'siz, tashqi URL emas

/** Xom JSON → { name, accent, logo, warnings[] }. Noto'g'ri maydon tashlanadi (ogohlantirish bilan), xato otilmaydi. */
export function normalizeBrand(raw) {
  const out = { name: "", accent: "", logo: "", warnings: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    if (raw != null) out.warnings.push("brand.json obyekt emas");
    return out;
  }
  if (raw.name != null) {
    const n = typeof raw.name === "string" ? raw.name.replace(/\s+/g, " ").trim() : "";
    const cps = Array.from(n);   // kod nuqtalari: emoji/astral belgi surrogat juftga bo'linmaydi (tools/build-values.sh cp_len bilan bir xil ta'rif)
    if (typeof raw.name !== "string") out.warnings.push("name matn emas");
    else if (cps.length > NAME_MAX) { out.name = cps.slice(0, NAME_MAX).join("").trim(); out.warnings.push(`name ${NAME_MAX} belgidan uzun — qisqartirildi`); }
    else out.name = n;
  }
  if (raw.accent) {
    if (typeof raw.accent === "string" && HEX.test(raw.accent.trim())) out.accent = raw.accent.trim();
    else out.warnings.push("accent #rgb yoki #rrggbb emas — palitra rangi");
  }
  if (raw.logo) {
    if (typeof raw.logo === "string" && REL.test(raw.logo.trim())) out.logo = raw.logo.trim();
    else out.warnings.push("logo: public/ ga nisbatan .png/.jpg/.webp yo'l bo'lishi kerak — e'tiborsiz");
  }
  return out;
}

/** Belgi ko'rinadimi (nom yoki logo bor). */
export const brandVisible = (b) => !!(b && (b.name || b.logo));

/** Yuklangan rasm blob'ini tekshirish: { ok, reason }. */
export function checkLogoBlob(size, type) {
  if (!LOGO_TYPES.includes(type)) return { ok: false, reason: `logo turi ${type || "noma'lum"} (PNG/JPEG/WebP kerak)` };
  if (!(size > 0) || size > LOGO_MAX_BYTES) return { ok: false, reason: `logo hajmi ${size} bayt (≤ ${LOGO_MAX_BYTES})` };
  return { ok: true, reason: "" };
}
