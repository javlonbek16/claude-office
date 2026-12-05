// claude-office deploy --ref tekshiruvi (F-3, 2026-12-05): node tools/lockcheck.cjs <teg-package-lock.json> <src-papka>
// tools/deploy.sh export_ref chaqiradi: eksportga <src>/node_modules symlink qilinadi, shuning uchun teg lock'idagi runtime
// paketlar (node_modules/<nom>, ichma-ich ham) aynan shu versiyada o'rnatilgan bo'lishi shart. package.json/lock bayt-ma-bayt
// solishtirilmaydi: workspace'li yangi $SRC eski (workspace'siz) teglarni ham chiqara olsin, agar versiyalar bir xil bo'lsa.
// E'tiborsiz: workspace papka yozuvlari ("", "server", "public", ...), "link": true (node_modules/@co/*), o'rnatilganlardagi
// node_modules/@co/* symlinklari (workspace link'lari) — agar manba ildizi ichiga yechilsa; boshqa har qanday symlink, ildizdan
// tashqariga (yoki yechilmaydigan) @co/* — XATO (SYMLINK). dev yozuvlar versiyasi tekshirilmaydi; optional yo'q bo'lsa — mayli.
// ORTIQCHA (G.2, 2026-12-05): teg lock'ida yo'q o'rnatilgan paket faqat <src>/package-lock.json (joriy main lock'i) da
// aynan shu versiyada bo'lsa e'tiborsiz (ESLATMA) — masalan, tegdan keyin qo'shilgan hub workspace'ining pg paketlari.
// build.sh jonliga faqat ws/xterm/three ni ko'chiradi, shuning uchun bunday paketlar jonliga tushmaydi. src lock'i
// o'qilmasa yoki paket unda yo'q / boshqa versiyada bo'lsa — avvalgidek XATO (fail-closed: lock'dan tashqari kod kirmasin).
// Chiqish kodi: 0 — mos, 1 — farq bor (MOS EMAS / YO'Q / ORTIQCHA), 2 — lock o'qilmadi.
const fs = require("fs"), path = require("path");
const { readLock } = require("./depcheck.cjs");

const NM = "node_modules/";

const WS_LINK = NM + "@co/";

// <root>/node_modules ni aylanadi: keys — o'rnatilgan paketlar ("node_modules/a", "node_modules/@s/b", "node_modules/a/node_modules/c"),
// links — node_modules/@co/* dan boshqa symlinklar (lock'dan tashqari kod kirib qolmasin), wsOut — manba ildizidan tashqariga
// yechiladigan @co/* link'lari ({ key, target }). Nuqtali nomlar (.bin, .package-lock.json) o'tkaziladi
function scanInstalled(root) {
  const keys = [], links = [], wsOut = [];
  const base = wsRoot(root);
  const walk = (dir, prefix) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name), key = prefix + e.name;
      if (e.isSymbolicLink()) {
        if (!key.startsWith(WS_LINK) || key.slice(WS_LINK.length).includes("/")) { links.push(key); continue; }
        let target;
        try { target = fs.realpathSync(p); } catch { target = null; }
        if (!target || !base || !isInside(target, base)) wsOut.push({ key, target: target || `${fs.readlinkSync(p)} (yechilmadi)`, base });
        continue;
      }
      if (!e.isDirectory()) continue;
      if (e.name.startsWith("@")) { walk(p, key + "/"); continue; }
      keys.push(key);
      walk(path.join(p, "node_modules"), key + "/" + NM);
    }
  };
  walk(path.join(root, "node_modules"), NM);
  return { keys: keys.sort(), links: links.sort(), wsOut: wsOut.sort((a, b) => (a.key < b.key ? -1 : 1)) };
}

// @co/* link'lari yechiladigan ildiz: <root>/node_modules ning haqiqiy joyi turgan papka (npm link'lari ../../<ws> — shunga
// nisbiy). node_modules oddiy papka bo'lsa — realpath(<root>); symlink bo'lsa (deploy test fixture'i) — u ko'rsatgan repo
// Qattiq: haqiqiy joy nomi "node_modules" bo'lishi va ota papka fayl tizimi ildizi bo'lmasligi shart (node_modules -> /usr kabi
// symlink tekshiruvni o'chirib qo'ymasin); aks holda null — barcha @co link'lari SYMLINK xatosi
function wsRoot(root) {
  let nm;
  try { nm = fs.realpathSync(path.join(root, "node_modules")); } catch { return null; }
  const base = path.dirname(nm);
  if (path.basename(nm) !== "node_modules" || base === path.parse(base).root) return null;
  return base;
}
// target base ichidami (base ning o'zi yoki base + path.sep bilan boshlanadi — "/a/b" "/a/bc" ni o'z ichiga olmaydi)
const isInside = (target, base) => target === base || target.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
const installedKeys = (root) => scanInstalled(root).keys;

// teg lock'i ↔ <nmRoot>/node_modules; massiv (muammolar) + checked (tekshirilgan paketlar soni) + notes (ESLATMA:
// srcLock'da shu versiyada bo'lgan ORTIQCHA paketlar). srcLock — ixtiyoriy (null — har ORTIQCHA xato)
function checkTagLock(lock, nmRoot, srcLock = null) {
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
    if (!e.version) { probs.push(`MOS EMAS: ${label} teg lock'ida versiya yo'q, o'rnatilgan ${v ?? "?"}`); continue; }
    if (v !== e.version) probs.push(`MOS EMAS: ${label} teg ${e.version}, o'rnatilgan ${v ?? "?"}`);
  }
  const { keys, links, wsOut } = scanInstalled(nmRoot);
  for (const key of links) probs.push(`SYMLINK: ${key.slice(NM.length)} — faqat node_modules/@co/* workspace link'lariga ruxsat`);
  for (const { key, target, base } of wsOut) probs.push(`SYMLINK: ${key.slice(NM.length)} → ${target} — ${base ?? nmRoot} tashqarisida`);
  const notes = [], srcPkgs = (srcLock && srcLock.packages) || {};
  for (const key of keys) {
    if (known.has(key)) continue;
    const label = key.slice(NM.length), se = srcPkgs[key];
    let v = null;
    try { v = JSON.parse(fs.readFileSync(path.join(nmRoot, key, "package.json"), "utf8")).version; } catch { /* v = null */ }
    if (se && !se.link && se.version && v === se.version) notes.push(`ESLATMA: ${label} ${v} — teg ishlatmaydi (joriy lock'da bor)`);
    else probs.push(`ORTIQCHA: ${label} o'rnatilgan, teg lock'ida yo'q`);
  }
  return Object.assign(probs, { checked, notes });
}

module.exports = { checkTagLock, installedKeys, scanInstalled };

if (require.main === module) {
  const [lockFile, src, srcLockFile] = [process.argv[2], path.resolve(process.argv[3] || "."), process.argv[4]];
  let lock;
  try { lock = readLock(path.resolve(lockFile || "package-lock.json")); } catch (err) {
    console.log(`XATO: o'qilmadi: ${err.message}`);
    process.exit(2);
  }
  // 3-argument — joriy (src) lock; berilmasa ORTIQCHA har doim xato. O'qilmasa — ogohlantirish, ORTIQCHA xato bo'lib qoladi
  let srcLock = null;
  if (srcLockFile) {
    try { srcLock = readLock(path.resolve(srcLockFile)); } catch (err) { console.log(`OGOH: joriy lock o'qilmadi (${err.message}) — ORTIQCHA xato`); }
  }
  const probs = checkTagLock(lock, src, srcLock);
  for (const p of probs) console.log(p);
  if (probs.notes.length) console.log(`ESLATMA: ${probs.notes.length} ta ortiqcha paket joriy lock'da bor, teg ishlatmaydi (jonliga ko'chirilmaydi): ${probs.notes.map((n) => n.split(" ")[1]).join(", ")}`);
  if (!probs.length) { console.log(`OK: teg lock'idagi ${probs.checked} ta runtime paket ${src}/node_modules dagidek`); process.exit(0); }
  console.log(`XATO: ${probs.length} ta farq`);
  process.exit(1);
}
