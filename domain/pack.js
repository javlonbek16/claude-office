// Kengaytirish paketi manifesti (ADR-0029, docs/saas/packages.md §1) — sxema va validator.
// Manifestlar: public/packs/<id>/pack.json (sahna va credits oynasi runtime'da o'qiydi), ro'yxat: public/packs/index.json.
// Sof, importsiz (test/arch domain-pure). Validator kutubxonasiz (node va brauzerda ishlaydi): validatePack(obj) → xatolar massivi (bo'sh = to'g'ri).
// Ishlatadi: test/client/packs.test.js, build.sh (--commercial: license.commercial=false paketlar artefaktga kirmaydi).

export const KINDS = ["character", "props"];
export const SOURCES = ["biz", "hamjamiyat", "mijoz"];
export const LOADERS = ["ubc", "ow"];                    // personaj yuklovchisi (public/src/scene/new.js loadPeople)
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const SPDX = /^[A-Za-z0-9.+-]+$/;
const REL = /^(?!\/)(?!.*\.\.)[A-Za-z0-9_./-]+$/;      // public/ ga nisbatan yo'l, '..' va absolyut yo'l yo'q

/**
 * Majburiy: id, kind, version (semver), name {uz, en}, author, source (biz|hamjamiyat|mijoz), minPlatform (semver),
 * license {spdx, commercial: boolean, file, attribution: [{title, author, url, license, changes?}] (≥1)}, files (≥1).
 * kind=character qo'shimcha: loader (ubc|ow), base, looks (yo'l yoki "builtin:<nom>").
 * Ixtiyoriy: license.notes, signature (keyinroq), base (props uchun), devices (personaj: ish joyi qurilmalari papkasi —
 * catalog.json + computerKeyboard/Mouse.glb; sahna Kenney klaviatura/sichqonchasi o'rniga shularni yuklaydi, monitor — umumiy, fayllari files[] da).
 */
export function validatePack(p) {
  const e = [];
  const str = (v) => typeof v === "string" && v.trim().length > 0;
  if (!p || typeof p !== "object" || Array.isArray(p)) return ["manifest obyekt emas"];
  if (!str(p.id) || !ID.test(p.id)) e.push("id: kichik harf, raqam, '-' (2–41 belgi)");
  if (!KINDS.includes(p.kind)) e.push(`kind: ${KINDS.join("|")}`);
  if (!str(p.version) || !SEMVER.test(p.version)) e.push("version: semver");
  if (!p.name || !str(p.name.uz) || !str(p.name.en)) e.push("name: {uz, en}");
  if (!str(p.author)) e.push("author majburiy");
  if (!SOURCES.includes(p.source)) e.push(`source: ${SOURCES.join("|")}`);
  if (!str(p.minPlatform) || !SEMVER.test(p.minPlatform)) e.push("minPlatform: semver");
  const L = p.license;
  if (!L || typeof L !== "object") e.push("license majburiy");
  else {
    if (!str(L.spdx) || !SPDX.test(L.spdx)) e.push("license.spdx: SPDX identifikatori");
    if (typeof L.commercial !== "boolean") e.push("license.commercial: true|false");
    if (!str(L.file) || !REL.test(L.file)) e.push("license.file: litsenziya matni yo'li (public/ ga nisbatan)");
    if (!Array.isArray(L.attribution) || !L.attribution.length) e.push("license.attribution: kamida 1 yozuv (massiv)");
    else L.attribution.forEach((a, i) => {
      if (!a || !str(a.title) || !str(a.author) || typeof a.url !== "string" || !str(a.license)) e.push(`license.attribution[${i}]: title, author, url, license`);
    });
  }
  if (!Array.isArray(p.files) || !p.files.length) e.push("files: kamida 1 fayl");
  else p.files.forEach((f, i) => { if (!str(f) || !REL.test(f)) e.push(`files[${i}]: noto'g'ri yo'l`); });
  if (p.base != null && (!str(p.base) || !REL.test(p.base) || !p.base.endsWith("/"))) e.push("base: '/' bilan tugaydigan nisbiy yo'l");
  if (p.kind === "character") {
    if (!LOADERS.includes(p.loader)) e.push(`loader: ${LOADERS.join("|")}`);
    if (!str(p.base)) e.push("base majburiy (personaj)");
    if (!str(p.looks) || !(p.looks.startsWith("builtin:") || REL.test(p.looks))) e.push("looks: rol → ko'rinish xaritasi (yo'l yoki builtin:<nom>)");
    if (p.devices != null && (!str(p.devices) || !REL.test(p.devices) || !p.devices.endsWith("/"))) e.push("devices: '/' bilan tugaydigan nisbiy yo'l");
  }
  return e;
}

/** index.json: {default, active, packs[]} — default va active ro'yxatda bo'lishi shart. */
export function validateIndex(ix) {
  const e = [];
  if (!ix || !Array.isArray(ix.packs) || !ix.packs.every((id) => ID.test(id))) return ["index.packs: id massivi"];
  for (const k of ["default", "active"]) if (!ix.packs.includes(ix[k])) e.push(`index.${k}: packs ichida bo'lishi kerak`);
  return e;
}
