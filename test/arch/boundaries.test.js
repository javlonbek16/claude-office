"use strict";
// Chegara testi (R0, docs/architecture-review.md §7.2, §7.4 1-band): server `require` grafi va klient `import` grafi
// bo'yicha bog'liqlik qoidalari. domain/ — R1 urug'i; catalog/, runtime/ hali yo'q — qoidalar ular paydo bo'lishi bilan ishlay boshlaydi
// (sintetik graf testlari pastda). Hozirgi buzilishlar EXCEPTIONS ro'yxatida.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { builtinModules } = require("module");

const REPO = path.resolve(__dirname, "../..");
const CODE_RE = /\.(c|m)?js$/;
const BUILTINS = new Set(builtinModules);
const SKIP_DIRS = new Set(["node_modules", "vendor", ".git"]);

// Ruxsat etilgan istisnolar: "<qoida> <fayl> -> <bog'liqlik>". Ro'yxat FAQAT QISQARADI: yangi buzilish qo'shilmaydi.
// Buzilish tuzatilsa yozuv o'chiriladi — eskirgan (endi yo'q) yozuv ham testni yiqitadi.
const EXCEPTIONS = [
];

// --- graf ------------------------------------------------------------------------------------------------------

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (CODE_RE.test(e.name)) out.push(p);
  }
  return out;
}

// Izoh satrlari (// , /* , * bilan boshlanadigan) tashlanadi. To'liq tokenizatsiya yo'q: izoh ichidagi "world/*" kabi
// matn blok izoh deb adashtirilmasin — qirra yo'qolishidan ko'ra ortiqcha (ko'rinadigan) qirra yaxshi.
function stripComments(src) {
  return src.split("\n").filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join("\n");
}

// require("x"), import ... from "x", import "x", export ... from "x", import("x") — faqat satr literal
function specifiers(src) {
  const s = stripComments(src);
  const out = [];
  const res = [
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /^\s*(?:import|export)\s+[^;"'`]*?\bfrom\s*["']([^"']+)["']/gm,
    /^\s*import\s*["']([^"']+)["']/gm,
  ];
  for (const re of res) for (const m of s.matchAll(re)) out.push(m[1]);
  return out;
}

// Bog'liqlik: { kind: "file", to: <repo-nisbiy yo'l> } | { kind: "builtin" | "package", to: <nom> }
function resolveSpec(fromAbs, spec) {
  if (spec.startsWith("node:") || BUILTINS.has(spec)) return { kind: "builtin", to: spec };
  if (spec.startsWith(".") || spec.startsWith("/")) {
    const base = spec.startsWith("/") ? path.join(REPO, "public", spec) : path.resolve(path.dirname(fromAbs), spec);
    const cand = [base, `${base}.js`, `${base}.mjs`, `${base}.cjs`, path.join(base, "index.js")];
    const hit = cand.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) || base;
    return { kind: "file", to: path.relative(REPO, hit) };
  }
  return { kind: "package", to: spec };
}

function buildGraph() {
  const files = [
    path.join(REPO, "server.js"),
    ...["server", "public/src", "domain", "catalog", "runtime"].flatMap((d) => walk(path.join(REPO, d))),
  ].filter((f) => fs.existsSync(f));
  const edges = [];
  for (const f of files) {
    for (const spec of specifiers(fs.readFileSync(f, "utf8"))) edges.push({ from: path.relative(REPO, f), ...resolveSpec(f, spec) });
  }
  return { files: files.map((f) => path.relative(REPO, f)), edges };
}

// --- qoidalar (§7.2) ---------------------------------------------------------------------------------------------

const under = (p, dir) => p === dir || p.startsWith(`${dir}/`);
const isServer = (p) => p === "server.js" || under(p, "server");
const isWeb = (p) => under(p, "public");
const isDomain = (p) => under(p, "domain");
// runtime ildizlari: runtime/ (maqsadli) va server/runtime/ (R2). Ildizdagi fayllar — port, ichki papkalar — adapterlar.
const RUNTIME_ROOTS = ["runtime", "server/runtime"];
const runtimeRoot = (p) => RUNTIME_ROOTS.find((r) => under(p, r)) || null;
const adapterOf = (p) => {
  const r = runtimeRoot(p);
  if (!r) return null;
  const rest = p.slice(r.length + 1).split("/");
  return rest.length > 1 ? `${r}/${rest[0]}` : null;
};
// web (hozir public/src): core = core + net; ui = ui + ui3; scene — alohida modul, tashqaridan faqat scene/index.js (kontrakt)
const WEB = "public/src";
const webPart = (p) => {
  if (!under(p, WEB)) return null;
  const top = p.slice(WEB.length + 1).split("/")[0];
  return { core: "core", net: "core", ui: "ui", ui3: "ui", scene: "scene" }[top] || top;
};
const SCENE_CONTRACT = `${WEB}/scene/index.js`;
// Muayyan runtime adapterini tanlashi mumkin bo'lgan yagona yig'ish nuqtasi
const COMPOSITION_ROOTS = new Set(["server/index.js"]);

const RULES = [
  ["server-web", "server ↛ public/src: server va web faqat protokol orqali",
    (e) => isServer(e.from) && e.kind === "file" && isWeb(e.to)],
  ["web-server", "public/src ↛ server: web server kodiga emas, faqat protokolga bog'liq",
    (e) => isWeb(e.from) && e.kind === "file" && (isServer(e.to) || runtimeRoot(e.to) !== null)],
  ["web-core", "web/core (core, net) ↛ ui, scene, main.js",
    (e) => webPart(e.from) === "core" && e.kind === "file" && under(e.to, WEB) && webPart(e.to) !== "core"],
  ["web-scene", "web/scene → faqat scene ichi, kontrakt va three.js (store/ws/ui yo'q)",
    (e) => webPart(e.from) === "scene" && e.kind === "file" && under(e.to, WEB) && webPart(e.to) !== "scene"],
  ["web-scene-internal", "web/scene ichki modullari tashqaridan import qilinmaydi (faqat scene/index.js)",
    (e) => webPart(e.from) !== "scene" && e.kind === "file" && webPart(e.to) === "scene" && e.to !== SCENE_CONTRACT],
  ["domain-pure", "domain hech narsani import qilmaydi (Node built-in va paket ham yo'q), faqat domain ichida",
    (e) => isDomain(e.from) && !(e.kind === "file" && isDomain(e.to))],
  ["catalog-data", "catalog — faqat ma'lumot (kod fayli bo'lmaydi)",
    (e) => under(e.from, "catalog")],
  ["runtime-domain", "runtime/* → faqat domain (+ o'z runtime ildizi, built-in, paket)",
    (e) => runtimeRoot(e.from) !== null && e.kind === "file" && !isDomain(e.to) && runtimeRoot(e.to) !== runtimeRoot(e.from)],
  ["runtime-adapter", "muayyan runtime adapterini faqat server/index.js tanlaydi",
    (e) => e.kind === "file" && adapterOf(e.to) !== null && adapterOf(e.to) !== adapterOf(e.from) && !COMPOSITION_ROOTS.has(e.from)],
  // F-3: npm workspaces (@co/server, @co/public, @co/domain, ...) — build.sh node_modules/@co symlinklarini ko'chirmaydi,
  // deploy --ref eksportida esa ular $SRC ishchi daraxtiga olib boradi. Paket chegaralari hozircha papka yo'li bilan
  // (server-web, web-server, domain-pure), build moslanmaguncha @co/* nomi bilan import yo'q (server ↛ @co/public ham)
  ["workspace-pkg", "@co/* workspace paketlari nomi bilan import qilinmaydi (build.sh ularni ko'chirmaydi)",
    (e) => e.kind === "package" && (e.to === "@co" || e.to.startsWith("@co/"))],
];

function violations(graph) {
  const out = [];
  // catalog: importsiz kod fayli ham buzilish
  for (const f of graph.files) if (under(f, "catalog")) out.push(`catalog-data ${f} -> (kod fayli)`);
  for (const e of graph.edges) {
    for (const [id, , bad] of RULES) if (id !== "catalog-data" && bad(e)) out.push(`${id} ${e.from} -> ${e.to}`);
  }
  return [...new Set(out)].sort();
}

// --- testlar -----------------------------------------------------------------------------------------------------

const graph = buildGraph();

test("graf: server require va klient import grafi o'qiladi (bo'sh emas, ma'lum qirralar bor)", () => {
  const has = (from, to) => graph.edges.some((e) => e.from === from && e.to === to);
  assert.ok(graph.files.filter(isServer).length > 10, "server fayllari topildi");
  assert.ok(graph.files.filter(isWeb).length > 10, "public/src fayllari topildi");
  assert.ok(graph.files.includes("domain/task.js"), "domain fayllari grafda (domain-pure qoidasi ishlaydi)");
  assert.ok(has("server.js", "server/index.js"), "server.js -> server/index.js");
  assert.ok(has("server/index.js", "server/config.js"), "server/index.js -> server/config.js");
  assert.ok(has("server/config.js", "path"), "built-in: server/config.js -> path");
  assert.ok(graph.edges.some((e) => e.from.startsWith("public/src/") && e.kind === "package" && e.to === "three"), "web -> three");
  assert.ok(graph.edges.some((e) => e.from === "public/src/main.js" && e.to.startsWith("public/src/core/")), "main.js -> core/*");
  // izohda "world/*" bor fayl: qirralar yo'qolmasin
  assert.ok(has("public/src/scene/new.js", "public/src/scene/render/pipeline.js"), "scene/new.js -> render/pipeline.js");
  const missing = graph.edges.filter((e) => e.kind === "file" && !fs.existsSync(path.join(REPO, e.to)));
  assert.deepStrictEqual(missing, [], "barcha nisbiy bog'liqliklar faylga yechildi");
});

test("§7.2 bog'liqlik qoidalari: yangi buzilish yo'q (istisnolar ro'yxatidan tashqari)", () => {
  const found = violations(graph);
  const fresh = found.filter((v) => !EXCEPTIONS.includes(v));
  const help = RULES.map(([id, text]) => `  ${id}: ${text}`).join("\n");
  assert.deepStrictEqual(fresh, [], `yangi chegara buzilishi:\n${fresh.join("\n")}\nqoidalar:\n${help}`);
});

test("istisnolar ro'yxati faqat qisqaradi: eskirgan yozuv yo'q", () => {
  const found = new Set(violations(graph));
  const stale = EXCEPTIONS.filter((v) => !found.has(v));
  assert.deepStrictEqual(stale, [], "bu buzilishlar endi yo'q — EXCEPTIONS'dan o'chiring");
});

test("R2b: server/runtime/tmux-cpanel adapteri grafda, uni faqat server/index.js tanlaydi, adapter server/* ga bog'liq emas", () => {
  const ADAPTER = "server/runtime/tmux-cpanel";
  assert.ok(graph.files.includes(`${ADAPTER}/index.js`), "adapter fayllari grafda (runtime-adapter qoidasi ishlaydi)");
  assert.ok(graph.files.includes("server/runtime/port.js"), "port grafda");
  const into = graph.edges.filter((e) => e.kind === "file" && under(e.to, ADAPTER) && !under(e.from, ADAPTER)).map((e) => e.from);
  assert.deepStrictEqual([...new Set(into)], ["server/index.js"], "adapterni faqat yig'ish nuqtasi require qiladi");
  const out = graph.edges.filter((e) => under(e.from, ADAPTER) && e.kind === "file" && !under(e.to, ADAPTER)).map((e) => e.to);
  assert.deepStrictEqual([...new Set(out)], ["server/runtime/port.js"], "adapter tashqarisidan faqat port");
  assert.deepStrictEqual(EXCEPTIONS.filter((v) => v.includes(ADAPTER)), [], "adapter uchun istisno yo'q");
});

test("qoidalar sintetik grafda: domain, catalog, runtime porti va adapteri, web qismlari", () => {
  const f = (from, to) => ({ from, ...(to.includes("/") || to.endsWith(".js") ? { kind: "file", to } : BUILTINS.has(to) ? { kind: "builtin", to } : { kind: "package", to }) });
  const g = {
    files: ["catalog/roles.js"],
    edges: [
      f("domain/office-name.js", "domain/util.js"), // ok
      f("domain/office-name.js", "path"), // built-in — yo'q
      f("domain/office-name.js", "server/config.js"),
      f("runtime/tmux-cpanel/exec.js", "domain/office-name.js"), // ok
      f("runtime/tmux-cpanel/exec.js", "child_process"), // ok
      f("runtime/tmux-cpanel/exec.js", "runtime/port.js"), // ok: o'z ildizi
      f("server/runtime/tmux-cpanel/exec.js", "server/log.js"),
      f("server/index.js", "server/runtime/tmux-cpanel/index.js"), // ok: yig'ish nuqtasi
      f("server/ws.js", "server/runtime/port.js"), // ok: port
      f("server/ws.js", "server/runtime/tmux-cpanel/index.js"),
      f("server/actions.js", "runtime/tmux-cpanel/exec.js"),
      f("public/src/core/store.js", "domain/office-name.js"), // ok
      f("public/src/core/store.js", "runtime/port.js"),
      f("server/ws.js", "public/src/core/store.js"),
      f("public/src/net/ws.js", "server/ws-validate.js"),
      f("public/src/main.js", "public/src/scene/index.js"), // ok: kontrakt
      f("public/src/ui3/roster.js", "public/src/core/store.js"), // ok
      f("public/src/ui3/roster.js", "public/src/scene/world/layout.js"),
      f("public/src/core/store.js", "public/src/ui3/util.js"),
      f("public/src/scene/new.js", "public/src/core/store.js"),
      { from: "server/ws.js", kind: "package", to: "@co/public" },
      { from: "domain/task.js", kind: "package", to: "@co/server/config.js" },
      { from: "public/src/core/store.js", kind: "package", to: "@co/domain" },
      { from: "server/ws.js", kind: "package", to: "@coffee/x" }, // ok: boshqa scope
    ],
  };
  assert.deepStrictEqual(violations(g), [
    "catalog-data catalog/roles.js -> (kod fayli)",
    "domain-pure domain/office-name.js -> path",
    "domain-pure domain/office-name.js -> server/config.js",
    "domain-pure domain/task.js -> @co/server/config.js",
    "runtime-adapter server/actions.js -> runtime/tmux-cpanel/exec.js",
    "runtime-adapter server/ws.js -> server/runtime/tmux-cpanel/index.js",
    "runtime-domain server/runtime/tmux-cpanel/exec.js -> server/log.js",
    "server-web server/ws.js -> public/src/core/store.js",
    "web-core public/src/core/store.js -> public/src/ui3/util.js",
    "web-scene public/src/scene/new.js -> public/src/core/store.js",
    "web-scene-internal public/src/ui3/roster.js -> public/src/scene/world/layout.js",
    "web-server public/src/core/store.js -> runtime/port.js",
    "web-server public/src/net/ws.js -> server/ws-validate.js",
    "workspace-pkg domain/task.js -> @co/server/config.js",
    "workspace-pkg public/src/core/store.js -> @co/domain",
    "workspace-pkg server/ws.js -> @co/public",
  ]);
});
