// claude-office legacy grafi (SA, 2026-12-03): eski 3D sahnani olib tashlashdan oldin — public/ dagi qaysi fayl
// faol kirish nuqtalaridan erishilmaydi. Faqat fs o'qiydi (server, build, tarmoq yo'q).
//   node tools/legacy-graph.cjs [--json] [--out <fayl.json>] [--root <repo>] [--three-dir <node_modules/three>]
// Kirish: build.sh tarqatadigan public/*.html, server/*.html (login, owner), server/*.js dagi "/..." havolalar (PREAUTH).
// Chetlar: <script src>, importmap, inline module, <link>/<use>/<img>, CSS url()/@import, statik import/export…from,
//   import("…") (satr literal), JS satrlaridagi asset URL'lar (.glb .json .svg …), JSON ichidagi asset URL'lar.
//   `${base}${n}.glb` kabi shablonlar BASE_HINTS orqali hal qilinadi (dalil satri manbada bo'lmasa — xato).
// Rejimlar: active — scene/legacy/ ga olib boruvchi chetlarsiz (chiqarilganlari chop etiladi); full — hammasi bilan.
// Chiqish kodi: 0 — OK; 1 — nomzodga faol kodda/serverda satr orqali havola bor (grep fallback) yoki hal bo'lmagan
//   import / eskirgan hint (natijaga ishonib bo'lmaydi).
"use strict";
const fs = require("fs"), path = require("path");

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : def; };
const ROOT = path.resolve(opt("--root", path.join(__dirname, "..")));
const PUB = path.join(ROOT, "public");
const THREE_DIR = path.resolve(opt("--three-dir", path.join(ROOT, "node_modules/three")));
process.env.OFFICE_GUEST = "";   // config.js mehmon rejimida parol talab qiladi
const T = require(path.join(ROOT, "server/config.js")).THREE_FILES || {};

const LEGACY_DIR = "public/src/scene/legacy/";
// Shablon URL'lar uchun base (manbadan o'qib aniqlangan). evidence — [fayl, satr]: satr yo'qolsa hint eskirgan.
const BASE_HINTS = {
  "public/src/scene/characters/humans.js": { base: "models/humans/", evidence: [["public/src/main.js", 'assetsBase: "models/"'], ["public/src/scene/new.js", "`${assetsBase}humans/`"]] },
  "public/src/scene/props/furniture.js": { base: "models/furniture/", evidence: [["public/src/main.js", 'assetsBase: "models/"'], ["public/src/scene/new.js", "`${assetsBase}furniture/`"]] },
  "public/src/scene/legacy/humans.js": { base: "models/", evidence: [["public/src/scene/legacy/office3d.js", 'opts.assetsBase || "models/"']] },
};
const ASSET_EXT = "glb|gltf|ktx2|png|jpe?g|webp|json|woff2?|bin|svg|css|hdr|exr";
const reAsset = new RegExp(`[\\w\${}./-]*\\.(?:${ASSET_EXT})(?=$|[#?\\s"'\`)])`, "g");
const META = /(^|\/)(LICENSE[^/]*|README[^/]*|OFL\.txt|package\.json)$|\.md$/;

const read = (f) => fs.readFileSync(f, "utf8");
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return null; } };
const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
const lineOf = (s, i) => s.slice(0, i).split("\n").length;
const sum = (a) => a.reduce((x, y) => x + (y || 0), 0);
function walk(d, acc = []) {   // symlink'lar kuzatilmaydi (node_modules)
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, acc); else if (e.isFile()) acc.push(p);
  }
  return acc;
}

// ---------- JS skaneri: izohlarsiz kod (satrlar joyida) + satr literal'lari. Regex literal — oddiy evristika ----------
function skipStr(s, i) {
  const q = s[i]; let j = i + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === "\\") j += 2;
    else if (c === q) return j + 1;
    else if (q === "`" && c === "$" && s[j + 1] === "{") j = skipExpr(s, j + 2);
    else if (q !== "`" && c === "\n") return j;
    else j++;
  }
  return s.length;
}
function skipExpr(s, j) {
  let depth = 1;
  while (j < s.length) {
    const c = s[j];
    if (c === '"' || c === "'" || c === "`") { j = skipStr(s, j); continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return j + 1;
    j++;
  }
  return j;
}
function skipRegex(s, i) {
  let j = i + 1, cls = false;
  while (j < s.length) {
    const c = s[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "\n") return j;
    if (c === "[") cls = true; else if (c === "]") cls = false;
    else if (c === "/" && !cls) { j++; while (/[a-z]/.test(s[j] || "")) j++; return j; }
    j++;
  }
  return j;
}
function scanJs(src) {
  let code = ""; const strs = [];
  for (let i = 0; i < src.length;) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { const j = src.indexOf("\n", i); const e = j < 0 ? src.length : j; code += " ".repeat(e - i); i = e; continue; }
    if (c === "/" && d === "*") { const j = src.indexOf("*/", i + 2); const e = j < 0 ? src.length : j + 2; code += src.slice(i, e).replace(/[^\n]/g, " "); i = e; continue; }
    if (c === '"' || c === "'" || c === "`") { const e = skipStr(src, i); strs.push({ text: src.slice(i + 1, e - 1), tpl: c === "`", i }); code += src.slice(i, e); i = e; continue; }
    if (c === "/") {
      let k = code.length - 1; while (k >= 0 && /\s/.test(code[k])) k--;
      const before = code.slice(Math.max(0, k - 9), k + 1);
      if (k < 0 || /[(,=:[!&|?{};+\-*%<>~^]$/.test(before) || /(?:^|[^\w$])(?:return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)$/.test(before)) {
        const e = skipRegex(src, i); code += src.slice(i, e); i = e; continue;
      }
    }
    code += c; i++;
  }
  return { code, strs };
}
const reImp = /(?:^|[^\w$.])(?:import|export)\s[^'"`;]*?from\s*(["'])([^"']+)\1|(?:^|[^\w$.])import\s*(["'])([^"']+)\3/g;
const reDyn = /(?:^|[^\w$.])import\s*\(\s*(?:(["'`])([^"'`$]+)\1\s*\)|([^)]*)\))/g;

// ---------- URL → tugun ----------
let importmap = {};   // kirish sahifalaridan (birinchisi ustun)
// URL (public ildiziga nisbatan, posix) → tugun: public fayl, three (THREE_FILES kaliti) yoki server marshruti
function urlNode(p) {
  p = p.replace(/^\.?\//, "");
  if (p === "vendor/xterm.js" || p === "vendor/xterm.css") return { id: "srv:" + p, kind: "srv" };
  if (p.startsWith("vendor/three/")) { const key = p.slice("vendor/three/".length); return { id: "three:" + key, kind: "three", key }; }
  return { id: "public/" + p, kind: "pub", file: path.join(PUB, p) };
}
function urlFrom(url, baseUrlDir) {   // baseUrlDir — public ildiziga nisbatan papka ("" yoki "src/ui3")
  url = url.split(/[?#]/)[0];
  if (!url || /^(data:|blob:|https?:|mailto:|\/\/)/i.test(url)) return null;
  const p = url.startsWith("/") ? path.posix.normalize(url.slice(1)) : path.posix.normalize(path.posix.join(baseUrlDir, url));
  return p.startsWith("..") ? null : p;
}
function resolveSpec(spec, node) {
  if (/^\.{0,2}\//.test(spec)) {
    const dir = node.kind === "three" ? path.posix.join("vendor/three", path.posix.dirname(node.key)) : path.posix.dirname(node.id.replace(/^public\//, ""));
    const p = urlFrom(spec, dir); return p ? urlNode(p) : null;
  }
  let best = null;
  for (const k of Object.keys(importmap)) if (k === spec || (k.endsWith("/") && spec.startsWith(k) && (!best || k.length > best.length))) best = k;
  if (!best) return null;
  const target = best === spec ? importmap[best] : importmap[best] + spec.slice(best.length);
  const p = urlFrom(target, ""); return p ? urlNode(p) : null;
}
const urlDirOf = (node) => (node.kind === "pub" ? path.posix.dirname(node.id.replace(/^public\//, "")).replace(/^\.$/, "") : "");

// ---------- tugun chetlari (kesh) ----------
const edgeCache = new Map();
const problems = [];   // butun ishga tushirish uchun: hal bo'lmagan import, eskirgan hint
function fileOf(node) { return node.kind === "pub" ? node.file : node.kind === "three" ? (T[node.key] ? path.join(THREE_DIR, T[node.key]) : null) : node.file || null; }
function edgesOf(node) {
  if (edgeCache.has(node.id)) return edgeCache.get(node.id);
  const out = { edges: [], issues: [], dyn: [] };
  edgeCache.set(node.id, out);
  const f = fileOf(node);
  if (node.kind === "three" && !T[node.key]) { out.issues.push(`three "${node.key}" THREE_FILES'da yo'q`); return out; }
  if (!f || !isFile(f)) { if (node.kind !== "srv") out.issues.push(`fayl yo'q: ${f ? rel(f) : node.id}`); return out; }
  const src = read(f), ext = path.extname(f);
  const push = (target, how, at, extra = {}) => { if (target) out.edges.push({ target, how, line: lineOf(src, at), ...extra }); };
  const where = (at) => `${node.id}:${lineOf(src, at)}`;
  const jsInto = (js, base, how, off = 0) => {
    const { code, strs } = scanJs(js);
    let m;
    for (reImp.lastIndex = 0; (m = reImp.exec(code));) {
      const spec = m[2] || m[4], t = resolveSpec(spec, node);
      if (!t) out.issues.push(`${where(off + m.index)}: import "${spec}" hal bo'lmadi`);
      else push(t, how, off + m.index, { spec, at: [off + m.index, off + m.index + m[0].length] });
    }
    for (reDyn.lastIndex = 0; (m = reDyn.exec(code));) {
      if (m[2]) { const t = resolveSpec(m[2], node); if (!t) out.issues.push(`${where(off + m.index)}: import("${m[2]}") hal bo'lmadi`); else push(t, "import()", off + m.index, { spec: m[2], at: [off + m.index, off + m.index + m[0].length] }); }
      else out.dyn.push(`${where(off + m.index)}: import(${m[3].trim()}) — satr literal emas`);
    }
    if (node.kind !== "pub") return;
    const names = strs.filter((s) => !s.tpl && /^[A-Za-z][\w-]*$/.test(s.text)).map((s) => s.text);
    for (const s of strs) for (const a of s.text.match(reAsset) || []) {
      if (!a.includes("${")) { const p = urlFrom(a, "");   // fetch/loader URL hujjatga (public ildizi) nisbatan
        if (p && (isFile(path.join(PUB, p)) || /\.(glb|gltf|ktx2|png|jpe?g|webp|woff2?|bin|hdr|exr)$/.test(p))) push(urlNode(p), "asset", off + s.i); continue; }
      const hint = BASE_HINTS[node.id], tail = a.slice(a.lastIndexOf("}") + 1);
      if (!hint) { out.dyn.push(`${where(off + s.i)}: shablon URL \`${a}\` — BASE_HINTS'da yo'q`); continue; }
      const stale = hint.evidence.filter(([ef, needle]) => !isFile(path.join(ROOT, ef)) || !read(path.join(ROOT, ef)).includes(needle));
      if (stale.length) { problems.push(`BASE_HINTS[${node.id}] eskirgan: ${stale.map(([ef, n]) => `${ef} da "${n}" yo'q`).join("; ")}`); continue; }
      const files = tail.startsWith(".") ? names.map((n) => hint.base + n + tail) : [hint.base + tail];
      for (const p of files) if (isFile(path.join(PUB, p))) push(urlNode(p), `asset (shablon \`${a}\`, base ${hint.base})`, off + s.i);
    }
  };
  if (ext === ".html") {
    const base = node.kind === "pub" ? urlDirOf(node) : "";   // server/*.html ildiz URL'da xizmat qiladi
    let m;
    for (const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi; (m = re.exec(src));) {
      const srcA = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(m[1]), type = (/\btype\s*=\s*["']([^"']+)["']/i.exec(m[1]) || [])[1];
      if (srcA) { const p = urlFrom(srcA[1], base); if (p) push(urlNode(p), "<script src>", m.index); }
      else if (type === "importmap") {
        const im = JSON.parse(m[2]).imports || {};
        for (const [k, v] of Object.entries(im)) if (!(k in importmap)) importmap[k] = urlFrom(v, base);
      } else if (type === "module") jsInto(m[2], base, "inline module", m.index + m[0].indexOf(">") + 1);
    }
    for (const re = /<(?:link|img|source|use|image|iframe)\b[^>]*?\s(?:href|src|xlink:href)\s*=\s*["']([^"']+)["']/gi; (m = re.exec(src));) {
      const p = urlFrom(m[1], base); if (p) push(urlNode(p), "html", m.index);
    }
  } else if (ext === ".css") {
    const css = src.replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, " "));
    let m;
    for (const re = /url\(\s*(["']?)([^"')]+)\1\s*\)|@import\s+["']([^"']+)["']/g; (m = re.exec(css));) {
      const p = urlFrom(m[2] || m[3], urlDirOf(node)); if (p) push(urlNode(p), "css", m.index);
    }
  } else if (/\.(m?js)$/.test(ext) && node.kind !== "srvjs") jsInto(src, urlDirOf(node), "import");
  else if (node.kind === "srvjs") {   // server kodi: faqat "/styles/x.css" kabi public yo'llar (require kuzatilmaydi)
    for (const s of scanJs(src).strs) if (/^\/[\w./-]+\.\w+$/.test(s.text) && isFile(path.join(PUB, s.text))) push(urlNode(s.text.slice(1)), "server satri", s.i);
  } else if (ext === ".json") {
    let j; try { j = JSON.parse(src); } catch { return out; }
    const visit = (v) => { if (typeof v === "string") { if (new RegExp(`\\.(${ASSET_EXT})$`).test(v)) { const p = urlFrom(v, urlDirOf(node)); if (p) push(urlNode(p), "json", 0); } } else if (v && typeof v === "object") Object.values(v).forEach(visit); };
    visit(j);
  }
  return out;
}

// ---------- kirish nuqtalari ----------
const buildSh = isFile(path.join(ROOT, "build.sh")) ? read(path.join(ROOT, "build.sh")) : "";
const devRemoved = [...buildSh.matchAll(/"\$out\/public\/([^"]+)"/g)].map((m) => m[1]);   // build.sh tarqatmaydi
const isDevRemoved = (p) => devRemoved.some((d) => p === d || p.startsWith(d + "/"));
const pubHtml = fs.readdirSync(PUB).filter((n) => n.endsWith(".html")).sort();
const devPages = pubHtml.filter((n) => isDevRemoved(n) || /^ui-dev/.test(n));
const entryPages = pubHtml.filter((n) => !devPages.includes(n));
const srvDir = path.join(ROOT, "server");
const srvFiles = fs.readdirSync(srvDir).filter((n) => /\.(html|js)$/.test(n)).sort();
const entries = [
  ...entryPages.map((n) => urlNode(n)),
  ...srvFiles.map((n) => ({ id: "server/" + n, kind: n.endsWith(".html") ? "srvhtml" : "srvjs", file: path.join(srvDir, n) })),
];
for (const e of entries) if (e.file && e.file.endsWith(".html")) edgesOf(e);   // importmap avval o'qilsin

function traverse(starts, legacy) {
  const seen = new Map(), excluded = [], issues = new Set(), dyn = new Set(), q = [];
  const add = (n, from, how) => { if (!seen.has(n.id)) { seen.set(n.id, { node: n, from, how }); q.push(n); } };
  for (const s of starts) add(s, null, "kirish");
  while (q.length) {
    const n = q.shift(), { edges, issues: is, dyn: dy } = edgesOf(n);
    is.forEach((x) => issues.add(x)); dy.forEach((x) => dyn.add(x));
    for (const e of edges) {
      if (!legacy && e.target.id.startsWith(LEGACY_DIR) && !n.id.startsWith(LEGACY_DIR)) {
        excluded.push({ from: n.id, line: e.line, spec: e.spec || e.target.id, target: e.target.id, at: e.at,
          why: n.id === "public/src/scene/index.js" ? "eski sahna: `?scene=legacy` va yangi sahna yuklanmasa fallback (createLegacyScene)" : "scene/legacy/ ga kutilmagan havola — tekshiring" });
        continue;
      }
      add(e.target, n.id, e.how);
    }
  }
  return { seen, excluded, issues: [...issues], dyn: [...dyn] };
}
const active = traverse(entries, false);
const full = traverse(entries, true);
const dev = traverse(devPages.map((n) => urlNode(n)), true);
for (const x of [...active.issues, ...full.issues]) if (!problems.includes(x)) problems.push(x);

const chain = (g, id) => { const r = []; for (let c = id; c; c = g.seen.get(c) && g.seen.get(c).from) { r.unshift(c.replace(/^public\//, "")); if (r.length > 12) break; } return r.join(" → "); };

// ---------- tasniflash ----------
const pubFiles = walk(PUB).map((f) => ({ abs: f, p: rel(f).slice("public/".length), id: rel(f), size: sizeOf(f) })).sort((a, b) => (a.p < b.p ? -1 : 1));
for (const f of pubFiles) {
  if (active.seen.has(f.id)) f.cls = "active";
  else if (full.seen.has(f.id)) { f.cls = "legacy"; f.why = "faqat legacy zanjirida: " + chain(full, f.id); }
  else if (isDevRemoved(f.p)) { f.cls = "dev"; f.why = "build.sh tarqatmaydi (dev harness)"; }
  else if (dev.seen.has(f.id)) { f.cls = "dev-only"; f.why = "faqat dev sahifadan: " + chain(dev, f.id); }
  else if (META.test(f.p)) f.cls = "meta";
  else { f.cls = "orphan"; f.why = "hech bir kirish nuqtasidan (to'liq grafda ham) erishilmaydi"; }
}
// Papkasidagi barcha boshqa fayllar legacy bo'lsa, LICENSE/README ham legacy bilan ketadi
for (const f of pubFiles.filter((x) => x.cls === "meta")) {
  const sib = pubFiles.filter((x) => x !== f && path.posix.dirname(x.p) === path.posix.dirname(f.p) && !META.test(x.p));
  if (sib.length && sib.every((x) => x.cls === "legacy")) { f.cls = "legacy"; f.why = `papkadagi boshqa fayllar (${sib.length} ta) faqat legacy`; }
}
const three = Object.entries(T).map(([key, v]) => {
  const id = "three:" + key, size = sizeOf(path.join(THREE_DIR, v));
  const cls = active.seen.has(id) ? "active" : full.seen.has(id) ? "legacy" : "unused";
  const cfg = read(path.join(ROOT, "server/config.js")), i = cfg.indexOf(`"${key}"`);
  return { key, file: v, size, cls, configLine: i < 0 ? null : lineOf(cfg, i), why: cls === "legacy" ? "faqat legacy zanjirida: " + chain(full, id) : cls === "unused" ? "hech bir modul import qilmaydi (to'liq grafda ham)" : undefined };
});
for (const t of three) if (t.size == null) problems.push(`three fayli o'qilmadi: ${path.join(THREE_DIR, t.file)} (--three-dir?)`);

// ---------- grep fallback: nomzod faol fayllarda yoki serverda satr sifatida uchraydimi ----------
const cands = pubFiles.filter((f) => f.cls === "legacy" || f.cls === "orphan");
const exclAt = new Map();   // fayl → chiqarilgan legacy import diapazonlari (o'zi bog'lanish emas, ma'lum chet)
for (const x of active.excluded) if (x.at) (exclAt.get(x.from) || exclAt.set(x.from, []).get(x.from)).push(x.at);
const scope = [...active.seen.values()].map((v) => v.node).filter((n) => n.file && /\.(m?js|html|css|json)$/.test(n.file) && isFile(n.file));
const flags = [], hints = [];
for (const n of scope) {
  const src = read(n.file), isJs = /\.m?js$/.test(n.file);
  const strs = isJs ? scanJs(src).strs.filter((s) => !(exclAt.get(n.id) || []).some(([a, b]) => s.i >= a && s.i < b))
    : [...src.matchAll(/(["'`])([^"'`\n]*?)\1/g)].map((m) => ({ text: m[2], i: m.index, tpl: m[1] === "`" }));
  const dir = n.kind === "pub" ? urlDirOf(n) : "";
  for (const s of strs) {
    const t = s.text.split(/[?#]/)[0];
    for (const c of cands) {
      const ext = path.posix.extname(c.p), stem = path.posix.basename(c.p, ext);
      if (!t.includes("${")) {
        if (!t.endsWith(path.posix.basename(c.p))) continue;
        const r = [urlFrom(t, dir), urlFrom(t.replace(/^\/?public\//, "/"), "")];
        if (r.includes(c.p) || t.endsWith("/" + c.p)) flags.push(`${c.p} ← ${n.id}:${lineOf(src, s.i)} "${s.text}"`);
      } else if (t.endsWith(ext) && strs.some((x) => !x.tpl && x.text === stem)) {
        hints.push(`${c.p}: "${stem}" ${n.id} da shablon \`${t}\` bilan uchraydi (base: ${(BASE_HINTS[n.id] || {}).base || "?"})`);
      }
    }
  }
  if (n.file.endsWith(".json")) for (const c of cands) {
    const stem = path.posix.basename(c.p, path.posix.extname(c.p));
    if (stem.length > 3 && new RegExp(`"${stem}"`).test(src)) hints.push(`${c.p}: "${stem}" ${n.id} ichida (metama'lumot) bor, lekin URL sifatida yuklanmaydi`);
  }
}
// Repo'dagi boshqa eslatmalar (tools/, test/, prototype/) — faqat ma'lumot, chiqish kodiga ta'sir qilmaydi
const mentions = [];
for (const d of ["tools", "test", "prototype"]) {
  if (!fs.existsSync(path.join(ROOT, d))) continue;
  for (const f of walk(path.join(ROOT, d))) {
    if (!/\.(m?js|cjs|html|sh|css)$/.test(f) || f === __filename || sizeOf(f) > 2e6) continue;
    const src = read(f);
    for (const c of cands.filter((x) => x.cls === "legacy")) {
      const b = path.posix.basename(c.p), needles = [c.p, ...(c.id.startsWith(LEGACY_DIR) ? ["legacy/" + b, "public/" + b] : [])];
      for (const nd of needles) { const i = src.indexOf(nd); if (i >= 0) { mentions.push(`${rel(f)}:${lineOf(src, i)} → ${c.p}`); break; } }
    }
  }
}
const srvLegacy = [];
for (const n of srvFiles.filter((x) => x.endsWith(".js"))) read(path.join(srvDir, n)).split("\n").forEach((l, i) => {
  if (/legacy|office3d|GTAO|SimplexNoise|PoissonDenoise|CSS2DRenderer/.test(l) && !/^\s*\/\//.test(l)) srvLegacy.push(`server/${n}:${i + 1}: ${l.trim().slice(0, 110)}`);
});

// ---------- hajmlar ----------
const by = (cls) => pubFiles.filter((f) => f.cls === cls);
const pubAll = sum(pubFiles.map((f) => f.size)), pubDist = sum(pubFiles.filter((f) => !isDevRemoved(f.p)).map((f) => f.size));
const threeAll = sum(three.map((t) => t.size)), threeDrop = sum(three.filter((t) => t.cls !== "active").map((t) => t.size));
const legacyBytes = sum(by("legacy").map((f) => f.size)), orphanBytes = sum(by("orphan").map((f) => f.size));
const sizes = {
  publicAll: pubAll, publicDist: pubDist, three: threeAll,
  before: pubDist + threeAll, legacy: legacyBytes, threeRemoved: threeDrop,
  afterLegacy: pubDist + threeAll - legacyBytes - threeDrop,
  orphan: orphanBytes, afterLegacyAndOrphans: pubDist + threeAll - legacyBytes - threeDrop - orphanBytes,
};

const report = {
  root: ROOT, threeDir: THREE_DIR,
  entries: entries.map((e) => e.id), devPages: devPages.map((n) => "public/" + n), buildShDevRemoved: devRemoved,
  importmap, excluded: active.excluded.map(({ at, ...x }) => x),
  reach: { active: active.seen.size, full: full.seen.size, dev: dev.seen.size },
  files: pubFiles.map(({ p, size, cls, why }) => ({ path: "public/" + p, size, cls, why })),
  three, sizes, flags, hints, unresolvedDynamic: [...new Set([...active.dyn, ...full.dyn])], problems, mentions, serverLegacyLines: srvLegacy,
};

if (opt("--out")) fs.writeFileSync(opt("--out"), JSON.stringify(report, null, 2) + "\n");
if (argv.includes("--json")) { console.log(JSON.stringify(report, null, 2)); process.exit(flags.length || problems.length ? 1 : 0); }

const kb = (b) => (b == null ? "?" : b >= 1e6 ? `${(b / 1e6).toFixed(2)} MB` : `${(b / 1e3).toFixed(1)} KB`);
const table = (rows) => rows.forEach((r) => console.log(`  ${String(r[0]).padEnd(52)} ${String(r[1]).padStart(10)}  ${r[2] || ""}`));
console.log(`Kirish: ${report.entries.join(", ")}`);
console.log(`Dev sahifalar (kirish emas): ${report.devPages.join(", ") || "—"}; build.sh tarqatmaydi: ${devRemoved.join(", ") || "—"}`);
console.log(`Importmap: ${JSON.stringify(importmap)}`);
console.log(`Erishiladigan tugunlar: active ${active.seen.size}, full ${full.seen.size}, dev ${dev.seen.size}`);
console.log(`\nActive rejimda chiqarilgan chetlar (${active.excluded.length}):`);
for (const x of active.excluded) console.log(`  ${x.from}:${x.line} "${x.spec}" → ${x.target} — ${x.why}`);
if (!active.excluded.length) console.log("  — (legacy chetlari topilmadi: eski sahna allaqachon olib tashlanganmi?)");
for (const [cls, title] of [["legacy", "NOMZOD — faqat legacy orqali erishiladi"], ["orphan", "NOMZOD — umuman erishilmaydi (tasdiq kerak)"], ["dev-only", "Faqat dev sahifadan (tarqatiladi, lekin faol emas — fe tasdig'i)"], ["dev", "Dev (build.sh tarqatmaydi)"], ["meta", "Meta (litsenziya/hujjat/test uchun, saqlanadi)"]]) {
  const xs = by(cls); if (!xs.length) continue;
  console.log(`\n${title}: ${xs.length} ta, ${kb(sum(xs.map((f) => f.size)))}`);
  table(xs.map((f) => [f.p, kb(f.size), cls === "legacy" || cls === "dev-only" ? f.why.replace(/^.*?: /, "") : ""]));
}
console.log(`\nActive: ${by("active").length} ta fayl, ${kb(sum(by("active").map((f) => f.size)))}`);
console.log(`\nTHREE_FILES (${three.length}): active ${three.filter((t) => t.cls === "active").length}, faqat legacy ${three.filter((t) => t.cls === "legacy").length}, ishlatilmaydi ${three.filter((t) => t.cls === "unused").length}`);
table(three.filter((t) => t.cls !== "active").map((t) => [t.key, kb(t.size), `${t.cls}, config.js:${t.configLine}`]));
console.log(`\nHajm (public tarqatiladigan + THREE_FILES): oldin ${kb(sizes.before)} → legacy'siz ${kb(sizes.afterLegacy)} (−${kb(legacyBytes + threeDrop)}); orphan ham ketsa ${kb(sizes.afterLegacyAndOrphans)}`);
console.log(`  public hammasi ${kb(pubAll)}, tarqatiladigan ${kb(pubDist)}, three ${kb(threeAll)}`);
if (srvLegacy.length) { console.log("\nServer kodidagi legacy/GTAO satrlari:"); srvLegacy.forEach((x) => console.log("  " + x)); }
if (mentions.length) { console.log("\nRepo'dagi boshqa eslatmalar (tools/test/prototype, ma'lumot):"); mentions.forEach((x) => console.log("  " + x)); }
if (hints.length) { console.log("\nEhtimoliy dinamik nomlar (ma'lumot, xato emas):"); [...new Set(hints)].forEach((x) => console.log("  " + x)); }
if (report.unresolvedDynamic.length) { console.log("\nHal bo'lmagan dinamik URL/import:"); report.unresolvedDynamic.forEach((x) => console.log("  " + x)); }
if (problems.length) { console.log("\nMUAMMO:"); problems.forEach((x) => console.log("  " + x)); }
if (flags.length) { console.log("\nXATO: nomzodga faol kodda satr orqali havola bor:"); flags.forEach((x) => console.log("  " + x)); }
console.log(flags.length || problems.length ? `\nXATO: ${flags.length} havola, ${problems.length} muammo` : "\nOK: nomzodlarga faol koddan havola yo'q");
process.exit(flags.length || problems.length ? 1 : 0);
