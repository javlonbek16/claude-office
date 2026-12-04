// claude-office deploy --ref tekshiruvi (F-3, 2026-12-05): node tools/lockcheck.cjs <teg-package-lock.json> <src-papka>
// tools/deploy.sh export_ref chaqiradi: eksportga <src>/node_modules symlink qilinadi, shuning uchun teg lock'idagi runtime
// paketlar (node_modules/<nom>, ichma-ich ham) aynan shu versiyada o'rnatilgan bo'lishi shart. package.json/lock bayt-ma-bayt
// solishtirilmaydi: workspace'li yangi $SRC eski (workspace'siz) teglarni ham chiqara olsin, agar versiyalar bir xil bo'lsa.
// E'tiborsiz: workspace papka yozuvlari ("", "server", "public", ...), "link": true (node_modules/@co/*), o'rnatilganlardagi
// symlinklar (workspace link'lari). dev yozuvlar versiyasi tekshirilmaydi; optional yo'q bo'lsa — mayli.
// Chiqish kodi: 0 — mos, 1 — farq bor (MOS EMAS / YO'Q / ORTIQCHA), 2 — lock o'qilmadi.
const fs = require("fs"), path = require("path");
const { readLock } = require("./depcheck.cjs");

const NM = "node_modules/";

// <root>/node_modules dagi o'rnatilgan paketlar kalitlari ("node_modules/a", "node_modules/@s/b", "node_modules/a/node_modules/c");
// symlinklar (workspace link'lari) va nuqtali nomlar (.bin, .package-lock.json) o'tkazib yuboriladi
function installedKeys(root) {
  const out = [];
  const walk = (dir, prefix) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith(".") || e.isSymbolicLink() || !e.isDirectory()) continue;
      const p = path.join(dir, e.name), key = prefix + e.name;
      if (e.name.startsWith("@")) { walk(p, key + "/"); continue; }
      out.push(key);
      walk(path.join(p, "node_modules"), key + "/" + NM);
    }
  };
  walk(path.join(root, "node_modules"), NM);
  return out.sort();
}

// teg lock'i ↔ <nmRoot>/node_modules; massiv (muammolar) + checked (tekshirilgan paketlar soni)
function checkTagLock(lock, nmRoot) {
  const probs = [], known = new Set();
  let checked = 0;
  for (const [key, e] of Object.entries(lock.packages)) {
    if (!key.startsWith(NM) || e.link) continue;
    known.add(key);
    if (e.dev) continue;
    const label = key.slice(NM.length);
    let v;
    try { v = JSON.parse(fs.readFileSync(path.join(nmRoot, key, "package.json"), "utf8")).version; } catch (err) {
      if (err.code !== "ENOENT") { probs.push(`O'QILMADI: ${key}/package.json (${err.message})`); continue; }
      if (!e.optional && !e.devOptional) probs.push(`YO'Q: ${label} teg ${e.version ?? "?"}, o'rnatilmagan`);
      continue;
    }
    checked++;
    if (e.version && v !== e.version) probs.push(`MOS EMAS: ${label} teg ${e.version}, o'rnatilgan ${v ?? "?"}`);
  }
  for (const key of installedKeys(nmRoot)) if (!known.has(key)) probs.push(`ORTIQCHA: ${key.slice(NM.length)} o'rnatilgan, teg lock'ida yo'q`);
  return Object.assign(probs, { checked });
}

module.exports = { checkTagLock, installedKeys };

if (require.main === module) {
  const [lockFile, src] = [process.argv[2], path.resolve(process.argv[3] || ".")];
  let lock;
  try { lock = readLock(path.resolve(lockFile || "package-lock.json")); } catch (err) {
    console.log(`XATO: o'qilmadi: ${err.message}`);
    process.exit(2);
  }
  const probs = checkTagLock(lock, src);
  for (const p of probs) console.log(p);
  if (!probs.length) { console.log(`OK: teg lock'idagi ${probs.checked} ta runtime paket ${src}/node_modules dagidek`); process.exit(0); }
  console.log(`XATO: ${probs.length} ta farq`);
  process.exit(1);
}
