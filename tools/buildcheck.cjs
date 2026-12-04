// claude-office build tekshiruvi (SA, 2026-12-03): node tools/buildcheck.cjs <build-papka> [package-lock.json] (tools/deploy.sh build'dan keyin chaqiradi)
// 1) server/config.js THREE_FILES dagi har fayl build'da bormi
// 2) public/src/**/*.js dagi statik import'lar (nisbiy, "three", "three/addons/...") build'da hal bo'ladimi
// 3) three ichidagi o'zaro import'lar (masalan EffectComposer -> Pass) ham hal bo'ladimi
// 4) runtime paketlar (build package.json dependencies + lock'dagi ildiz va workspace'lar dependencies — F-3 dan
//    ws server/package.json da, three/@xterm public/package.json da) build'ning node_modules ida bor va versiyasi
//    package-lock.json dagidek (lock — 2-argument, standart: shu repodagi package-lock.json; tekshiruv tools/depcheck.cjs dan)
const fs = require("fs"), path = require("path");
const { readLock, checkInstalled, runtimeDeps } = require("./depcheck.cjs");
const out = path.resolve(process.argv[2] || "/tmp/co-build");
const lockFile = path.resolve(process.argv[3] || path.join(__dirname, "..", "package-lock.json"));
const cfg = require(path.join(out, "server/config.js"));
const T = cfg.THREE_FILES || {};
const threeDir = path.join(out, "node_modules/three");
let bad = 0;
const miss = (what) => { bad++; console.log("YO'Q:", what); };
for (const [k, v] of Object.entries(T)) if (!fs.existsSync(path.join(threeDir, v))) miss(`THREE_FILES ${k} -> ${v}`);
const toUrl = {}; for (const [k, v] of Object.entries(T)) toUrl[v] = k;
const reImp = /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']/g;
function specsOf(file) { const s = fs.readFileSync(file, "utf8"); const r = []; let m; reImp.lastIndex = 0; while ((m = reImp.exec(s))) r.push(m[1] || m[2]); return r; }
function walk(d, acc = []) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, acc); else if (p.endsWith(".js")) acc.push(p); } return acc; }
const seenThree = new Set();
function checkThree(key, from) {
  if (seenThree.has(key)) return; seenThree.add(key);
  const rel = T[key]; if (!rel) return miss(`${from}: three "${key}" whitelist'da yo'q`);
  const f = path.join(threeDir, rel); if (!fs.existsSync(f)) return miss(`${from}: ${rel}`);
  for (const sp of specsOf(f)) {
    if (sp === "three") continue;
    if (sp.startsWith(".")) {
      const target = path.relative(threeDir, path.resolve(path.dirname(f), sp));
      const k = toUrl[target]; if (!k) miss(`${rel} -> ${sp} (whitelist'da yo'q)`); else checkThree(k, rel);
    }
  }
}
const srcRoot = path.join(out, "public/src");
for (const f of walk(srcRoot)) {
  if (f.includes(`${path.sep}dev${path.sep}`)) continue;
  for (const sp of specsOf(f)) {
    if (sp === "three") checkThree("three.module.js", f);
    else if (sp.startsWith("three/addons/")) checkThree("addons/" + sp.slice("three/addons/".length), path.relative(out, f));
    else if (sp.startsWith(".")) { const t = path.resolve(path.dirname(f), sp); if (!fs.existsSync(t)) miss(`${path.relative(out, f)} -> ${sp}`); }
  }
}
const lock = readLock(lockFile);
const deps = [...new Set([...Object.keys(JSON.parse(fs.readFileSync(path.join(out, "package.json"), "utf8")).dependencies || {}), ...runtimeDeps(lock)])].sort();
for (const p of checkInstalled({ lock, nmRoot: out, only: deps })) { bad++; console.log(p); }
console.log(bad ? `XATO: ${bad} ta muammo` : `OK: whitelist va statik import'lar build'da hal bo'ladi, ${deps.length} ta runtime paket versiyasi lock'dagidek`);
process.exit(bad ? 1 : 0);
