// claude-office bog'liqlik tekshiruvi (2026-12-03): node tools/depcheck.cjs <src-papka> (tools/deploy.sh preflight'da chaqiradi)
// build.sh paketlarni <src>/node_modules dan ko'chiradi — o'rnatilganlar package-lock.json dagidek bo'lishi shart
// (aks holda xavfsizlik yangilanishidan keyin eski node_modules, masalan eski ws, jonliga chiqib ketadi).
// 1) package-lock.json packages[""].dependencies === package.json dependencies (lock package.json bilan mos);
//    npm workspaces bo'lsa (package.json "workspaces", F-3) — ro'yxat lock'dagidek va har <ws>/package.json
//    dependencies === lock packages["<ws>"].dependencies; <ws>/node_modules (hoist qilinmagan) — xato, chunki build.sh
//    paketlarni faqat ildiz node_modules dan ko'chiradi. Workspace'siz eski lock (eski --ref) avvalgidek tekshiriladi.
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

// package.json / lock packages[""] dagi workspaces ro'yxati (massiv yoki { packages: [...] }), "./x/" -> "x"
function workspacesOf(pkg) {
  const w = pkg && pkg.workspaces, list = Array.isArray(w) ? w : (w && Array.isArray(w.packages) ? w.packages : []);
  return list.map((d) => String(d).replace(/^\.\//, "").replace(/\/+$/, ""));
}
const isGlob = (d) => /[*?[\]{}!]/.test(d);

// <src>/<ws>/package.json lar (o'qilmagani — xaritada yo'q; checkLockSync YO'Q deydi)
function readWorkspaces(src, pkg) {
  const out = {};
  for (const d of workspacesOf(pkg)) {
    if (isGlob(d)) continue;
    try { out[d] = JSON.parse(fs.readFileSync(path.join(src, d, "package.json"), "utf8")); } catch { /* YO'Q */ }
  }
  return out;
}

function diffDeps(a, b, where, probs) {
  a = a || {}; b = b || {};
  for (const n of [...new Set([...Object.keys(b), ...Object.keys(a)])].sort()) {
    if (a[n] !== b[n]) probs.push(`MOS EMAS: ${where} dependencies.${n} ${b[n] ?? "yo'q"}, package-lock.json ${a[n] ?? "yo'q"}`);
  }
}

// lock packages[""].dependencies va package.json dependencies bir xilmi; wsPkgs — readWorkspaces() natijasi
function checkLockSync(lock, pkg, wsPkgs = {}) {
  const root = lock.packages[""] || {}, probs = [];
  diffDeps(root.dependencies, pkg && pkg.dependencies, "package.json", probs);
  const ws = workspacesOf(pkg), lockWs = workspacesOf(root);
  if (ws.join("\n") !== lockWs.join("\n")) probs.push(`MOS EMAS: package.json workspaces [${ws.join(", ")}], package-lock.json [${lockWs.join(", ")}]`);
  for (const d of ws) {
    if (isGlob(d)) { probs.push(`QO'LLANMAYDI: workspaces "${d}" (glob emas, aniq papka nomi kerak)`); continue; }
    if (!wsPkgs[d]) { probs.push(`YO'Q: ${d}/package.json`); continue; }
    if (!lock.packages[d]) { probs.push(`YO'Q: package-lock.json packages["${d}"]`); continue; }
    diffDeps(lock.packages[d].dependencies, wsPkgs[d].dependencies, `${d}/package.json`, probs);
  }
  for (const [k, e] of Object.entries(lock.packages)) {
    if (!e.dev && lockWs.some((d) => k.startsWith(d + "/" + NM))) probs.push(`HOIST QILINMAGAN: ${k} (build.sh faqat ildiz node_modules dan ko'chiradi)`);
  }
  return probs;
}

// Lokal mahsulot build'iga kirmaydigan workspace'lar (build.sh ularni ko'chirmaydi): hub — SaaS hub, M-1b (pg).
// Kalit — workspace YO'LI: hub boshqa papkaga ko'chsa (masalan packages/hub, architecture §3) bu ro'yxat ham yangilanadi;
// test/deploy/depcheck.test.js repodagi @co/hub workspace yo'li shu ro'yxatda ekanini tekshiradi.
const NOT_SHIPPED = new Set(["hub"]);

// Runtime paket nomlari: lock packages[""] + har workspace (packages["<ws>"]) dependencies birlashmasi (buildcheck uchun);
// NOT_SHIPPED workspace'lar hisobga olinmaydi — ularning paketlari lokal build'da bo'lishi shart emas
function runtimeDeps(lock) {
  const root = lock.packages[""] || {}, names = new Set(Object.keys(root.dependencies || {}));
  for (const d of workspacesOf(root)) {
    if (NOT_SHIPPED.has(d)) continue;
    for (const n of Object.keys((lock.packages[d] || {}).dependencies || {})) names.add(n);
  }
  return [...names].sort();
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

module.exports = { readLock, checkLockSync, checkInstalled, workspacesOf, readWorkspaces, runtimeDeps, NOT_SHIPPED };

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
  const sync = checkLockSync(lock, pkg, readWorkspaces(src, pkg));
  const inst = checkInstalled({ lock, nmRoot: src });
  for (const p of [...sync, ...inst]) console.log(p);
  const bad = sync.length + inst.length;
  if (!bad) { console.log(`OK: node_modules package-lock.json bilan mos (${inst.checked} ta paket)`); process.exit(0); }
  console.log(`XATO: ${bad} ta muammo`);
  if (sync.length) console.log("package-lock.json ni package.json bo'yicha yangilang (npm install) va commit qiling");
  console.log(`npm ci ishga tushiring: ${src}`);
  process.exit(1);
}
