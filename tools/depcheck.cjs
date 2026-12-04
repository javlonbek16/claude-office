// claude-office bog'liqlik tekshiruvi (2026-12-03): node tools/depcheck.cjs <src-papka> (tools/deploy.sh preflight'da chaqiradi)
// build.sh paketlarni <src>/node_modules dan ko'chiradi — o'rnatilganlar package-lock.json dagidek bo'lishi shart
// (aks holda xavfsizlik yangilanishidan keyin eski node_modules, masalan eski ws, jonliga chiqib ketadi).
// 1) package-lock.json packages[""].dependencies === package.json dependencies (lock package.json bilan mos)
// 2) lock'dagi har bir runtime paket (dev/link emas, ichma-ich node_modules ham) o'rnatilgan va versiyasi lock'dagidek
// Chiqish kodi: 0 — mos, 1 — muammo bor, 2 — package-lock.json/package.json o'qilmadi.
// tools/buildcheck.cjs ham checkInstalled() ni ishlatadi (build'dagi node_modules uchun).
const fs = require("fs"), path = require("path");

const NM = "node_modules/";

// package-lock.json (lockfileVersion 2/3) — packages xaritasi bo'lmasa xato
function readLock(file) {
  const lock = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!lock || typeof lock.packages !== "object" || !lock.packages) throw new Error(`${file}: packages yo'q (lockfileVersion 2/3 kerak)`);
  return lock;
}

// lock packages[""].dependencies va package.json dependencies bir xilmi
function checkLockSync(lock, pkg) {
  const a = (lock.packages[""] || {}).dependencies || {}, b = (pkg && pkg.dependencies) || {};
  const probs = [];
  for (const n of [...new Set([...Object.keys(b), ...Object.keys(a)])].sort()) {
    if (a[n] !== b[n]) probs.push(`MOS EMAS: package.json dependencies.${n} ${b[n] ?? "yo'q"}, package-lock.json ${a[n] ?? "yo'q"}`);
  }
  return probs;
}

// nmRoot ichidagi o'rnatilgan paketlar lock bilan mosmi; only — faqat shu yuqori darajadagi nomlar (build uchun)
function checkInstalled({ lock, nmRoot, only = null }) {
  const pk = lock.packages, probs = [];
  let checked = 0;
  const keys = only ? only.map((n) => NM + n) : Object.keys(pk).filter((k) => k.startsWith(NM));
  for (const key of keys) {
    const e = pk[key];
    if (!e) { probs.push(`YO'Q: ${key} package-lock.json da`); continue; }
    if (e.dev || e.link) continue;
    checked++;
    const label = key.slice(NM.length), f = path.join(nmRoot, key, "package.json");
    if (!fs.existsSync(f)) { if (!e.optional && !e.devOptional) probs.push(`YO'Q: ${key}`); continue; }
    let v;
    try { v = JSON.parse(fs.readFileSync(f, "utf8")).version; } catch (err) { probs.push(`O'QILMADI: ${key}/package.json (${err.message})`); continue; }
    if (e.version && v !== e.version) probs.push(`MOS EMAS: ${label} o'rnatilgan ${v ?? "?"}, package-lock.json ${e.version}`);
  }
  return Object.assign(probs, { checked });
}

module.exports = { readLock, checkLockSync, checkInstalled };

if (require.main === module) {
  const src = path.resolve(process.argv[2] || ".");
  let lock, pkg;
  try {
    lock = readLock(path.join(src, "package-lock.json"));
    pkg = JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8"));
  } catch (err) {
    console.log(`XATO: o'qilmadi: ${err.message}`);
    process.exit(2);
  }
  const sync = checkLockSync(lock, pkg);
  const inst = checkInstalled({ lock, nmRoot: src });
  for (const p of [...sync, ...inst]) console.log(p);
  const bad = sync.length + inst.length;
  if (!bad) { console.log(`OK: node_modules package-lock.json bilan mos (${inst.checked} ta paket)`); process.exit(0); }
  console.log(`XATO: ${bad} ta muammo`);
  if (sync.length) console.log("package-lock.json ni package.json bo'yicha yangilang (npm install) va commit qiling");
  console.log(`npm ci ishga tushiring: ${src}`);
  process.exit(1);
}
