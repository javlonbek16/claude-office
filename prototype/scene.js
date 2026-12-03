// Claude Office — 3D sahna prototipi (Phase 0, technical-artist).
// Maqsad: "zamonaviy low-poly ofis" ko'rinishi + performance byudjetini isbotlash.
// Mebel: Kenney Furniture Pack 1.0 (CC0) → prototype/models/*.glb (metrga keltirilgan, pivot pastki markazda).
// Odamlar: mavjud public/humans.js + public/models (Quaternius, CC0).
// Palitra va holat ranglari: design/art-direction.md (ui-ux-designer).
// API system-architect kontraktiga yaqin: createScene(canvas, opts) → { setOffice, setTimeOfDay, projectToScreen, on, stats, dispose }.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { loadHumanKit, makeHuman, updateAnim, play, armIK, orientHand, curlFingers, lookAt, leanForward, SIT_BACK, SIT_LIFT } from "../public/humans.js";

// ---------------------------------------------------------------- palitra (art-direction §2, §3)
const C = {
  bg0: "#161A23", bg1: "#0B0D12", plinth: "#1C212C", plinthEdge: "#262C39",
  floor: "#C9A47E", wall: "#ECE7E0", wallIn: "#E2DCD3", trim: "#2A2E36",
  deskTop: "#D8B98F", graphite: "#22262E", fabric: "#2E333D", glass: "#CFE6F5",
  plant: "#5F8F5E", plantDark: "#3F6B45", pot: "#C2694A", rugLead: "#B85F43", rugSage: "#4E7F78", rugLav: "#6D5BA8",
  accent: "#F0916B",
};
const STATE = { busy: "#3FD08A", waiting: "#FFB84D", idle: "#6CB6FF", off: "#868EA1", error: "#FF6B6B", talk: "#B592FF" };

const ROOM = { x0: -6, x1: 5.5, z0: -4.5, z1: 3.6, h: 3, t: 0.2 };
const EL = Math.atan(1 / Math.SQRT2);            // haqiqiy izometrik balandlik 35.26°
const UP = new THREE.Vector3(0, 1, 0);

const mat = (color, roughness = 0.7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

// ---------------------------------------------------------------- yordamchi teksturalar (kod bilan, 0 bayt asset)
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296); }

// Eman parket: taxtalar ±4% farq, juda ingichka choklar (art-direction: "juda yengil taxta chiziqlari")
function floorTexture() {
  const r = rng(7);
  return canvasTex(1024, 1024, (g, w, h) => {
    const rows = 16, rh = h / rows, base = new THREE.Color(C.floor);
    for (let i = 0; i < rows; i++) {
      let x = -r() * 300;
      while (x < w) {
        const len = 260 + r() * 260, c = base.clone().offsetHSL(0, (r() - 0.5) * 0.03, (r() - 0.5) * 0.06);
        g.fillStyle = c.getStyle(); g.fillRect(x, i * rh, len, rh);
        g.fillStyle = "rgba(60,40,20,0.10)"; g.fillRect(x, i * rh, 2, rh);
        x += len;
      }
      g.fillStyle = "rgba(60,40,20,0.12)"; g.fillRect(0, i * rh, w, 1.5);
    }
  });
}
function radialBg() {
  return canvasTex(512, 512, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h / 2, w * 0.7);
    gr.addColorStop(0, C.bg0); gr.addColorStop(1, C.bg1);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}
function skyTexture(evening) {
  return canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    if (evening) { gr.addColorStop(0, "#141B33"); gr.addColorStop(0.7, "#2A3560"); gr.addColorStop(1, "#4A4470"); }
    else { gr.addColorStop(0, "#A9CBEA"); gr.addColorStop(0.65, "#D7E6F2"); gr.addColorStop(1, "#F2E2C8"); }
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = rng(3);   // uzoqdagi shahar siluetlari
    for (let x = 0; x < w; x += 10 + r() * 14) {
      const bw = 10 + r() * 16, bh = 30 + r() * 70;
      g.fillStyle = evening ? "#1A2140" : "rgba(150,170,195,0.55)";
      g.fillRect(x, h - bh, bw, bh);
      if (evening) for (let k = 0; k < 6; k++) { if (r() < 0.45) { g.fillStyle = r() < 0.7 ? "#FFD79A" : "#9FC3FF"; g.fillRect(x + 2 + r() * (bw - 4), h - bh + 4 + r() * (bh - 8), 2, 2); } }
    }
  });
}
// Poldagi holat halqasi: ingichka halqa + yumshoq ichki nur (bitta additive plane = 1 draw call)
function ringTexture() {
  return canvasTex(256, 256, (g, w) => {
    const c = w / 2;
    const glow = g.createRadialGradient(c, c, c * 0.2, c, c, c * 0.98);
    // qorong'i halo (rgb 0 — rang tinti ta'sir qilmaydi) yorug' polda kontrast beradi; ustida qalin oq halqa (tint bilan bo'yaladi)
    const halo = g.createRadialGradient(c, c, c * 0.62, c, c, c);
    halo.addColorStop(0, "rgba(0,0,0,0)"); halo.addColorStop(0.3, "rgba(0,0,0,0.22)"); halo.addColorStop(0.85, "rgba(0,0,0,0.22)"); halo.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = halo; g.fillRect(0, 0, w, w);
    glow.addColorStop(0, "rgba(255,255,255,0)"); glow.addColorStop(0.66, "rgba(255,255,255,0.10)"); glow.addColorStop(0.76, "rgba(255,255,255,0.35)");
    glow.addColorStop(0.8, "rgba(255,255,255,0.95)"); glow.addColorStop(0.89, "rgba(255,255,255,0.95)"); glow.addColorStop(0.93, "rgba(255,255,255,0.3)"); glow.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = glow; g.fillRect(0, 0, w, w);
  }, false);
}
function glyphTexture(ch, color = "#fff") {
  return canvasTex(64, 64, (g) => { g.fillStyle = color; g.font = "bold 46px ui-sans-serif, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, 32, 34); });
}

// ---------------------------------------------------------------- Kenney materiallari → loyiha palitrasi
// GLB ichidagi material nomlari (wood, metal, carpet ...) saqlangan; sahna ularni markaziy palitraga almashtiradi.
// Natija: barcha paketlar bitta rang tizimida, material soni kam (draw call/state change kam).
const LAMP_MAT = new THREE.MeshStandardMaterial({ color: "#FFF3E0", roughness: 0.6, emissive: "#FFC98A", emissiveIntensity: 0 });
function kenneyMaterials(glassMat) {
  const K = {
    wood: mat(C.deskTop, 0.55), woodDark: mat("#8A6A4F", 0.6), metal: mat("#B9BEC6", 0.35, 0.6),
    metalMedium: mat(C.graphite, 0.5, 0.2), metalDark: mat("#1A1D23", 0.45, 0.2), metalLight: mat("#E4E2DE", 0.4, 0.1),
    carpet: mat(C.fabric, 0.95), carpetWhite: mat(C.wall, 0.9), carpetDarker: mat("#3B3F48", 0.9),
    plant: mat(C.plant, 0.8), glass: glassMat, lamp: LAMP_MAT, _defaultMat: mat(C.graphite, 0.6),
  };
  const pot = mat(C.pot, 0.8), soil = mat("#3C2F26", 0.95), potWhite = mat(C.wall, 0.7), walnut = mat("#A07E5E", 0.6), sofa = mat("#56706C", 0.95);
  const O = {
    desk: { metal: K.metalMedium },
    computerScreen: { metalDark: mat(C.graphite, 0.45, 0.25), metal: mat("#0E1116", 0.2, 0.1) },
    pottedPlant: { wood: pot, woodDark: soil, plant: mat(C.plantDark, 0.8) },
    plantSmall1: { wood: potWhite }, plantSmall2: { wood: potWhite }, plantSmall3: { wood: pot },
    bookcaseOpen: { wood: walnut }, bookcaseClosedWide: { wood: walnut },
    loungeSofa: { carpet: sofa, wood: K.metalMedium }, loungeChair: { carpet: sofa, wood: K.metalMedium },
    books: { carpetDarker: mat("#4E7F78", 0.8), carpetWhite: mat(C.accent, 0.8), plant: mat("#6D5BA8", 0.8), metal: mat(C.wall, 0.8) },
    kitchenCabinet: { wood: mat(C.wall, 0.6), woodDark: K.metalMedium, metal: mat(C.deskTop, 0.5) },
    kitchenBar: { wood: mat(C.wall, 0.6), woodDark: K.metalMedium, metal: mat(C.deskTop, 0.5) },
    stoolBar: { carpet: mat(C.accent, 0.9), wood: K.metalMedium },
    cardboardBoxClosed: { wood: mat("#C8A27A", 0.9), woodDark: mat("#A8865F", 0.9) },
  };
  return (model, name) => (O[model] && O[model][name]) || K[name] || K._defaultMat;
}

// ================================================================== sahna
export async function createScene(canvas, opts = {}) {
  const quality = opts.quality || "high";             // high: AO+bloom+SMAA, 2048 soya · med: bloom+SMAA · low: post yo'q, MSAA
  const assets = opts.assetsBase || "./models/";
  const humansBase = opts.humansBase || "../public/models/";
  const listeners = {};
  const emit = (ev, data) => (listeners[ev] || []).forEach((f) => f(data));

  // ---------------------------------------------------- renderer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === "low", powerPreference: "high-performance" });
  const PR = Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : quality === "med" ? 1.5 : 1);
  renderer.setPixelRatio(PR);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.info.autoReset = false;                    // composer bir kadrda bir necha marta chizadi — o'zimiz nolga qaytaramiz

  const scene = new THREE.Scene();
  scene.background = radialBg();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;

  // ---------------------------------------------------- kamera: ortografik izometrik, faqat gorizontal aylanish
  const VIEW = 12.4;   // zoom=1 da ekran balandligiga sig'adigan dunyo birligi
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 35, 95);   // tor near/far — GTAO depth aniqligi uchun
  camera.layers.enable(1);                             // 1-qatlam: shaffof/additive narsalar (AO pass ularni ko'rmaydi)
  const target = new THREE.Vector3(-0.3, 0.6, -0.3);
  const az = Math.PI / 4;
  camera.position.set(target.x + Math.sin(az) * Math.cos(EL) * 60, target.y + Math.sin(EL) * 60, target.z + Math.cos(az) * Math.cos(EL) * 60);
  camera.lookAt(target);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.minPolarAngle = controls.maxPolarAngle = Math.PI / 2 - EL;
  controls.minZoom = 0.6; controls.maxZoom = 4;
  controls.screenSpacePanning = true;
  if (opts.view) {                                    // ?zoom=&tx=&tz= — yaqin kadr (skrinshot/debug uchun)
    const { zoom = 1, tx = target.x, tz = target.z } = opts.view, d = new THREE.Vector3(tx - target.x, 0, tz - target.z);
    camera.position.add(d); controls.target.add(d); camera.zoom = zoom; camera.updateProjectionMatrix();
  }
  let invalid = true;                                 // render-on-demand: faqat o'zgarish bo'lsa chizamiz
  controls.addEventListener("change", () => { invalid = true; emit("camera"); });

  // ---------------------------------------------------- yorug'lik (art-direction §4)
  const hemi = new THREE.HemisphereLight("#DDE8FF", "#8A6E55", 0.75);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#FFF1DC", 2.8);
  sun.position.set(-7.5, 11, -5.5);                   // chap-orqadan: derazalardan polga "light patch" tushadi
  sun.castShadow = true;
  const SM = quality === "high" ? 2048 : 1024;
  sun.shadow.mapSize.set(SM, SM);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  sun.shadow.intensity = 0.65;                        // soya hech qachon sof qora emas
  scene.add(sun, sun.target);

  // ---------------------------------------------------- materiallar
  const M = {
    floor: mat("#EEDCC2", 0.65, 0, { map: floorTexture() }),   // tint: kunduzgi pol ~#D6BC98 (designer)
    wall: mat(C.wall, 0.9), wallIn: mat(C.wallIn, 0.9), trim: mat(C.trim, 0.6, 0.1),
    plinth: mat(C.plinth, 0.85), plinthEdge: mat(C.plinthEdge, 0.7),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false, envMapIntensity: 2 }),
    rugLead: mat(C.rugLead, 1), rugSage: mat(C.rugSage, 1), rugLav: mat("#6A6290", 1),
  };
  M.floor.map.wrapS = M.floor.map.wrapT = THREE.RepeatWrapping;
  M.floor.map.repeat.set((ROOM.x1 - ROOM.x0) / 2.9, (ROOM.z1 - ROOM.z0) / 2.9);
  const skyDay = skyTexture(false), skyEve = skyTexture(true);
  M.sky = new THREE.MeshBasicMaterial({ map: skyDay });
  const kmat = kenneyMaterials(M.glass);

  // ---------------------------------------------------- statik geometriya: birlashtirib (merge) — material boshiga 1 draw call
  const buckets = new Map();                          // material → [geometry]
  const addStatic = (geo, m, x, y, z, ry = 0) => {
    geo.rotateY(ry); geo.translate(x, y, z);
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m).push(geo.index ? geo.toNonIndexed() : geo);
  };
  const box = (w, h, d, m, x, y, z, ry = 0) => addStatic(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z, ry);

  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0, H = ROOM.h, T = ROOM.t;
  // diorama asosi (plinth) + ingichka qirra
  box(W + 0.6, 0.45, D + 0.6, M.plinth, 0, -0.47, 0);
  box(W + 0.64, 0.04, D + 0.64, M.plinthEdge, 0, -0.04, 0);
  addStatic(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), M.floor, 0, 0.001, 0);

  // devor derazalar bilan: sill 0.9, tepa 2.4. Devor bo'laklari + ramka + shisha + tashqi osmon
  const SILL = 0.9, TOP = 2.4;
  function wall(axis, fixed, from, to, windows) {
    // axis "x": devor x bo'ylab (z = fixed); "z": devor z bo'ylab (x = fixed)
    const L = to - from, put = (len, h, y, c, m, depth = T) => {
      if (axis === "x") box(len, h, depth, m, c, y, fixed);
      else box(depth, h, len, m, fixed, y, c);
    };
    put(L, SILL, 0, (from + to) / 2, M.wall);
    put(L, H - TOP, TOP, (from + to) / 2, M.wall);
    let cur = from;
    for (const w of windows) {
      const a = w.c - w.w / 2, b = w.c + w.w / 2;
      if (a > cur) put(a - cur, TOP - SILL, SILL, (cur + a) / 2, M.wall);
      // ramka (grafit), o'rtada vertikal impost
      put(w.w, 0.06, SILL, w.c, M.trim, T + 0.04); put(w.w, 0.06, TOP - 0.06, w.c, M.trim, T + 0.04);
      put(0.05, TOP - SILL, SILL, a + 0.025, M.trim, T + 0.04); put(0.05, TOP - SILL, SILL, b - 0.025, M.trim, T + 0.04);
      put(0.04, TOP - SILL, SILL, w.c, M.trim, 0.06);
      put(w.w, TOP - SILL, SILL, w.c, M.glass, 0.02);
      // tashqaridagi osmon/shahar (devordan 1.2 m tashqarida)
      const out = fixed + (fixed < 0 ? -0.3 : 0.3);
      const g = new THREE.PlaneGeometry(w.w + 0.5, TOP - SILL + 0.4);
      if (axis === "x") addStatic(g, M.sky, w.c, (SILL + TOP) / 2, out);
      else addStatic(g, M.sky, out, (SILL + TOP) / 2, w.c, Math.PI / 2);
      cur = b;
    }
    if (to > cur) put(to - cur, TOP - SILL, SILL, (cur + to) / 2, M.wall);
    // devor tepasidagi to'q qirra (diorama kesimi) va plintus
    put(L + T, 0.025, H, (from + to) / 2 - (axis === "x" ? 0 : 0), M.trim, T + 0.01);
    if (axis === "x") box(L, 0.08, 0.02, M.trim, (from + to) / 2, 0, fixed + T / 2 + 0.01);
    else box(0.02, 0.08, L, M.trim, fixed + T / 2 + 0.01, 0, (from + to) / 2);
  }
  wall("x", ROOM.z0 - T / 2, ROOM.x0 - T, ROOM.x1, [{ c: -4.3, w: 1.7 }, { c: -1.2, w: 1.7 }, { c: 4.0, w: 1.7 }]);
  wall("z", ROOM.x0 - T / 2, ROOM.z0, ROOM.z1, [{ c: -1.2, w: 1.7 }, { c: 1.7, w: 1.7 }]);

  // team-lead xonasi: shisha to'siq (alyuminiy ramka), eshik oralig'i bilan
  const LX = 2.3, LZ = -1.3;
  const M_al = mat("#3A3F48", 0.4, 0.5);
  function glassRun(axis, fixed, from, to) {
    const L = to - from, c = (from + to) / 2;
    if (axis === "x") { box(L, H - 0.02, 0.02, M.glass, c, 0, fixed); box(L, 0.05, 0.05, M_al, c, 0, fixed); box(L, 0.04, 0.05, M_al, c, H - 0.04, fixed); }
    else { box(0.02, H - 0.02, L, M.glass, fixed, 0, c); box(0.05, 0.05, L, M_al, fixed, 0, c); box(0.05, 0.04, L, M_al, fixed, H - 0.04, c); }
    for (let p = from; p <= to + 1e-6; p += L / Math.max(1, Math.round(L / 1.2))) {
      if (axis === "x") box(0.035, H, 0.05, M_al, p, 0, fixed); else box(0.05, H, 0.035, M_al, fixed, 0, p);
    }
  }
  glassRun("z", LX, ROOM.z0, LZ);
  glassRun("x", LZ, LX, 3.1);
  glassRun("x", LZ, 4.1, ROOM.x1);
  // devordagi kanban doska (orqa devor) va logotip (chap devor) — mahsulot konteksti, kod bilan chizilgan
  const kanban = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = "#F7F5F1"; g.fillRect(0, 0, w, h);
    const cols = ["TODO", "DOING", "QA", "DONE"], cw = w / 4, r = rng(11), notes = ["#F0916B", "#FFD37A", "#9ED3B5", "#A9C8F0", "#D9C2F0"];
    cols.forEach((c, i) => {
      g.fillStyle = "#2A2E36"; g.font = "bold 16px sans-serif"; g.fillText(c, i * cw + 12, 24);
      if (i) { g.fillStyle = "#D9D4CC"; g.fillRect(i * cw, 8, 2, h - 16); }
      for (let k = 0; k < 2 + (r() * 3 | 0); k++) { g.fillStyle = notes[(r() * notes.length) | 0]; g.fillRect(i * cw + 12 + (k % 2) * 58, 40 + Math.floor(k / 2) * 58, 50, 46); }
    });
  });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.0), mat("#ffffff", 0.5, 0, { map: kanban }));
  board.position.set(0.15, 1.65, ROOM.z0 + 0.012); scene.add(board);
  box(2.06, 0.03, 0.05, M.trim, 0.15, 1.12, ROOM.z0 + 0.02);
  const logo = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = C.accent; g.beginPath(); g.arc(56, 64, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#2A2E36"; g.font = "bold 54px sans-serif"; g.textBaseline = "middle"; g.fillText("ISHONCH IT", 110, 66);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshStandardMaterial({ map: logo, transparent: true, roughness: 0.6 }));
  sign.position.set(ROOM.x0 + 0.012, 2.25, 0.25); sign.rotation.y = Math.PI / 2; scene.add(sign);

  // gilamlar (yumaloq qirrali yupqa plita)
  const rug = (w, d, m, x, z) => addStatic(new RoundedBoxGeometry(w, 0.012, d, 2, 0.006), m, x, 0.008, z);
  rug(2.8, 2.3, M.rugLead, 3.9, -2.95);
  rug(3.0, 2.2, M.rugSage, -4.3, -2.6);
  rug(2.4, 2.2, M.rugLav, 3.4, 2.0);

  // ---------------------------------------------------- mebel: GLB → InstancedMesh (model × material boshiga 1 draw call)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);   // gltfpack -cc (EXT_meshopt_compression + quantization)
  const MODELS = ["desk", "chairDesk", "computerScreen", "computerKeyboard", "computerMouse", "laptop", "pottedPlant", "plantSmall1", "plantSmall2", "plantSmall3",
    "bookcaseOpen", "bookcaseClosedWide", "loungeSofa", "loungeChair", "tableCoffee", "kitchenCoffeeMachine", "kitchenFridge", "lampRoundFloor", "trashcan",
    "cardboardBoxClosed", "speaker", "coatRackStanding", "books", "stoolBar", "tableRound", "kitchenCabinet", "lampRoundTable"];
  const lib = {};
  await Promise.all(MODELS.map(async (n) => {
    const g = await loader.loadAsync(`${assets}${n}.glb`);
    lib[n] = [];
    g.scene.updateMatrixWorld(true);
    // quantization dekvantlash matritsasi node transformida — instance matritsasiga ko'paytiramiz
    g.scene.traverse((o) => { if (o.isMesh) lib[n].push({ geo: o.geometry, mat: o.material.name, local: o.matrixWorld.clone() }); });
  }));
  const placements = new Map();
  const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  function place(name, x, z, ry = 0, y = 0, s = 1) {
    if (!placements.has(name)) placements.set(name, []);
    placements.get(name).push(new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, ry), _s.set(s, s, s)));
  }
  // lokal (stansiya) koordinatadan dunyoga: ry burchakka burib, (x,z) ga suramiz
  const toWorld = (x, z, ry, lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];

  // Ish joyi: xodim (0,0) da +z ga qaraydi; stol, stul, monitor, klaviatura shu lokal tizimda
  const stations = [];
  function station(x, z, ry, deco) {
    const P = (lx, lz) => toWorld(x, z, ry, lx, lz);
    place("desk", ...P(0, 0.83), ry);
    place("chairDesk", ...P(0, -0.02), ry + Math.PI);
    place("computerScreen", ...P(0, 1.0), ry, 0.75);
    place("computerKeyboard", ...P(0, 0.62), ry, 0.75);
    place("computerMouse", ...P(0.38, 0.62), ry, 0.75);
    if (deco) place(deco, ...P(-0.58, 0.95), ry + 0.4, 0.75);
    const st = { x, z, ry, screen: null };
    // monitor ekrani: canvas teksturali plane (holatga qarab kod / dialog / screensaver / o'chiq)
    const [sx, sz] = P(0, 1.0 - 0.036);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.71, 0.42), new THREE.MeshBasicMaterial({ color: "#fff" }));
    scr.position.set(sx, 0.75 + 0.335, sz);
    scr.rotation.y = ry + Math.PI;
    scene.add(scr);
    st.screen = scr;
    stations.push(st);
    return st;
  }
  // 4 kishilik "pod" (2×2, bir-biriga qaragan) + team-lead stoli
  station(-2.0, -0.9, 0, "plantSmall1");
  station(-0.56, -0.9, 0, "books");
  station(-2.0, 2.18, Math.PI, "plantSmall2");
  station(-0.56, 2.18, Math.PI, null);
  station(3.9, -3.3, 0, "lampRoundTable");
  place("laptop", ...toWorld(3.9, -3.3, 0, 0.55, 0.85), -0.5, 0.75);

  // dekor va zonalar
  place("bookcaseClosedWide", 4.45, ROOM.z0 + 0.27, 0, 0, 1);          // lead orqasida
  place("pottedPlant", 2.75, ROOM.z0 + 0.35, 0);
  place("pottedPlant", ROOM.x1 - 0.35, -0.85, 1.2);
  place("coatRackStanding", ROOM.x0 + 0.35, 0.2, 0);
  // dam olish burchagi (orqa-chap)
  place("loungeSofa", -4.3, ROOM.z0 + 0.45, Math.PI);
  place("loungeChair", ROOM.x0 + 0.5, -2.4, -Math.PI / 2);
  place("tableCoffee", -4.25, -2.45, 0);
  place("lampRoundFloor", ROOM.x0 + 0.35, ROOM.z0 + 0.35, 0);
  place("pottedPlant", -2.75, ROOM.z0 + 0.35, 2);
  place("books", -4.0, -2.45, 0.3, 0.45);
  // oshxona (chap devor, old qism)
  place("kitchenFridge", ROOM.x0 + 0.3, 3.12, -Math.PI / 2);
  place("kitchenCabinet", ROOM.x0 + 0.44, 2.25, -Math.PI / 2);
  place("kitchenCabinet", ROOM.x0 + 0.44, 1.41, -Math.PI / 2);
  place("kitchenCoffeeMachine", ROOM.x0 + 0.4, 1.45, -Math.PI / 2, 0.88);
  place("plantSmall2", ROOM.x0 + 0.4, 2.4, 0, 0.88);
  place("trashcan", ROOM.x0 + 0.35, 0.75, 0);
  // uchrashuv stoli (old-o'ng, binafsha gilam)
  place("tableRound", 3.4, 2.0, 0, 0, 0.8);
  place("stoolBar", 2.8, 2.65, 2.4, 0, 0.85); place("stoolBar", 4.1, 2.5, -2.2, 0, 0.85); place("stoolBar", 3.3, 1.15, 0.2, 0, 0.85);
  place("pottedPlant", 5.1, 3.2, 0.7);
  place("plantSmall3", 3.4, 2.0, 0.5, 0.58);
  place("bookcaseOpen", -2.75 + 0.75, ROOM.z0 + 0.26, 0);
  place("plantSmall3", -2.0, ROOM.z0 + 0.3, 0, 1.72);
  place("cardboardBoxClosed", 2.0, ROOM.z0 + 0.35, 0.3); place("cardboardBoxClosed", 1.95, ROOM.z0 + 0.4, -0.2, 0.55, 0.75);

  // ---------------------------------------------------- baked kontakt-AO (0 runtime narx): mebel izlari + devor burchaklari
  // Pol uchun bitta canvas aoMap: har placement'ning XZ izi xiralashtirilgan qora to'rtburchak, devor bo'ylab gradient.
  // Layout o'zgarganda (xodim qo'shilsa) shu canvas qayta chiziladi (~2 ms). GTAO o'rniga — artefaktsiz va arzon.
  function bakeFloorAO() {
    const PPM = 64, cw = Math.round(W * PPM), ch = Math.round(D * PPM);
    const tex = canvasTex(cw, ch, (g) => {
      g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch);
      const X = (x) => (x - ROOM.x0) * PPM, Z = (z) => (z - ROOM.z0) * PPM;
      // devor tutashgan joy (orqa va chap devor) — keng yumshoq qoraytirish
      let gr = g.createLinearGradient(0, 0, 0, 0.6 * PPM); gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, cw, 0.6 * PPM);
      gr = g.createLinearGradient(0, 0, 0.6 * PPM, 0); gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 0.6 * PPM, ch);
      const bb = new THREE.Box3(), tmp = new THREE.Box3();
      for (const [name, list] of placements) {
        bb.makeEmpty();
        for (const part of lib[name]) { part.geo.computeBoundingBox(); bb.union(tmp.copy(part.geo.boundingBox).applyMatrix4(part.local)); }
        const h = bb.max.y - bb.min.y;
        if (bb.min.y > 0.3 || h < 0.08) continue;   // stol ustidagi buyumlar va yassi gilamlar AO bermaydi
        for (const m of list) {
          const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); m.decompose(pos, q, sc);
          if (pos.y > 0.3) continue;
          const ry = new THREE.Euler().setFromQuaternion(q, "YXZ").y;
          const k = Math.min(1, h / 1.2);
          g.save();
          g.translate(X(pos.x), Z(pos.z)); g.rotate(-ry);
          g.filter = `blur(${(4 + 10 * k) | 0}px)`;
          g.fillStyle = `rgba(0,0,0,${0.35 + 0.3 * k})`;
          const w = (bb.max.x - bb.min.x) * sc.x * PPM, d = (bb.max.z - bb.min.z) * sc.z * PPM;
          g.fillRect(bb.min.x * sc.x * PPM - 3, bb.min.z * sc.z * PPM - 3, w + 6, d + 6);
          g.restore();
        }
      }
    }, false);
    return tex;
  }
  M.floor.aoMap = bakeFloorAO();
  M.floor.aoMapIntensity = 1;
  M.floor.needsUpdate = true;

  for (const [name, list] of placements) {
    for (const part of lib[name]) {
      const im = new THREE.InstancedMesh(part.geo, kmat(name, part.mat), list.length);
      im.name = `${name}:${part.mat}`;
      list.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, part.local)));
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere();
      scene.add(im);
    }
  }

  // osma lampalar (kechqurun yonadi): soyabon + sim; 3 ta point light (soyasiz — arzon)
    const lampLights = [];
  for (const [x, z, y, I, dist] of [[-1.28, 0.64, 2.3, 16, 7], [ROOM.x0 + 0.75, ROOM.z0 + 0.75, 1.5, 0.7, 4], [3.32, -2.35, 1.05, 1.6, 4]]) {   // pod, pol lampasi, lead stol lampasi
    // ko'rinadigan osma lampa izometrik kadrda xodimlarning boshini to'sadi → faqat yorug'lik "hovuzi" (manba kadrdan tashqarida)
    const pl = new THREE.PointLight("#FFC98A", 0, dist, 2);
    pl.position.set(x, y, z); pl.userData.I = I; scene.add(pl); lampLights.push(pl);
  }

  // statik bucket'larni bitta mesh'ga birlashtirish
  for (const [m, geos] of buckets) {
    const g = mergeGeometries(geos.map((x) => { x.deleteAttribute("uv1"); return x; }), false);
    const msh = new THREE.Mesh(g, m);
    const transparent = m.transparent || m === M.sky;
    msh.castShadow = !transparent && m !== M.floor;
    msh.receiveShadow = m !== M.sky;
    if (m.transparent) { msh.layers.set(1); msh.renderOrder = 2; }
    scene.add(msh);
  }

  // ---------------------------------------------------- xodimlar va holat indikatorlari
  const ringTex = ringTexture(), zTex = glyphTexture("z", "#ffffff");
  const kit = await loadHumanKit(humansBase).catch((e) => { console.warn("[proto] odam modellari yuklanmadi", e); return null; });
  const agents = new Map();                            // role → agent
  const LOOKS = [
    { style: "short", hair: "#2b1d14", skin: "#e0b48a", pants: "#2e3440" },
    { style: "long", hair: "#6b3e22", skin: "#f8d6c0", pants: "#3b3f48" },
    { style: "short", hair: "#1d1d1d", skin: "#c68e5f", pants: "#2b2f3a", acc: ["beard"] },
    { style: "long", hair: "#d8b56a", skin: "#fbe0cf", pants: "#2e3440" },
    { style: "short", hair: "#5a3825", skin: "#eac09b", pants: "#22262e" },
  ];
  const SEAT_DY = opts.seatDy ?? 0.0;                  // Kenney stul o'rindig'i balandligiga moslash

  function makeAgent(a, st, i) {
    const ag = { role: a.role, state: a.state, color: a.color || "#7aa2f7", st, phase: i * 1.7, t0: Math.random() * 10 };
    // poldagi halqa
    ag.ring = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, color: "#fff" }));
    ag.ring.position.set(st.x, 0.02, st.z); ag.ring.layers.set(1); ag.ring.renderOrder = 1;
    scene.add(ag.ring);
    // waiting: boshi ustida suzuvchi amber romb
    ag.mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshStandardMaterial({ color: STATE.waiting, emissive: STATE.waiting, emissiveIntensity: 2.6, roughness: 0.4 }));
    ag.mark.scale.set(1, 1.45, 1); ag.mark.visible = false;
    // to'q kontur (inverted hull): oq/yorug' fonda ham romb ajralib tursin
    const hull = new THREE.Mesh(ag.mark.geometry, new THREE.MeshBasicMaterial({ color: "#1b1306", side: THREE.BackSide }));
    hull.scale.setScalar(1.14); ag.mark.add(hull);
    scene.add(ag.mark);
    // off: "z z" zarrachalar
    ag.zs = [0, 1, 2].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, transparent: true, depthWrite: false, opacity: 0 })); s.scale.setScalar(0.18); s.layers.set(1); scene.add(s); return s; });
    // monitor kanvasi
    ag.scrCanvas = document.createElement("canvas"); ag.scrCanvas.width = 256; ag.scrCanvas.height = 152;
    ag.scrTex = new THREE.CanvasTexture(ag.scrCanvas); ag.scrTex.colorSpace = THREE.SRGBColorSpace;
    st.screen.material.map = ag.scrTex; st.screen.material.needsUpdate = true;
    ag.scrNext = 0;
    if (kit) {
      const H = makeHuman(kit, LOOKS[i % LOOKS.length], ag.color, i * 7 + 1);
      H.root.position.set(st.x, SEAT_DY, st.z);
      H.root.rotation.y = st.ry;
      H.model.position.z = SIT_BACK; H.model.position.y = SIT_LIFT;
      play(H, "Sitting_Idle_Loop", 0);
      scene.add(H.root);
      ag.H = H;
    }
    applyState(ag);
    return ag;
  }
  function applyState(ag) {
    const s = ag.state, c = new THREE.Color(STATE[s] || STATE.off);
    const ringI = { busy: 1.25, waiting: 1.6, idle: 1.0, off: 0, error: 1.4, talk: 1.1 }[s] ?? 1;
    ag.ring.material.opacity = Math.min(1, ({ busy: 0.75, waiting: 1, idle: 0.4, error: 0.9, talk: 0.7 }[s] ?? 0.5) + (tod === "day" ? 0.2 : 0));   // kunduz yorug' polda +0.2
    ag.ring.visible = ringI > 0;
    ag.ring.material.color.copy(c).multiplyScalar(ringI);
    ag.ringBase = ringI;
    ag.mark.visible = s === "waiting";
    ag.zs.forEach((z) => (z.visible = s === "off"));
    ag.scrNext = 0;
    invalid = true;
  }
  const CODE = ["#c678dd", "#61afef", "#98c379", "#e5c07b", "#56b6c2", "#abb2bf"];
  function drawScreen(ag, t) {
    const g = ag.scrCanvas.getContext("2d"), w = 256, h = 152, s = ag.state;
    if (s === "off") { g.fillStyle = "#07080b"; g.fillRect(0, 0, w, h); }
    else if (s === "idle") {
      const gr = g.createLinearGradient(0, 0, w, h), k = (Math.sin(t * 0.3 + ag.phase) + 1) / 2;
      gr.addColorStop(0, `hsl(${205 + k * 30},55%,42%)`); gr.addColorStop(1, `hsl(${245 + k * 20},45%,24%)`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    } else {
      g.fillStyle = "#11141b"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#1a1f2a"; g.fillRect(0, 0, w, 12);
      const r = rng(Math.floor(t * 4) + ag.phase * 100);
      for (let i = 0; i < 12; i++) {
        let x = 10 + Math.floor(r() * 3) * 10;
        for (let k = 0; k < 4; k++) { const len = 10 + r() * 40; g.fillStyle = k === 0 ? ag.color : CODE[Math.floor(r() * CODE.length)]; g.fillRect(x, 18 + i * 11, len, 5); x += len + 6; if (x > w - 20) break; }
      }
      if (s === "waiting") {
        g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, 0, w, h);
        g.fillStyle = STATE.waiting; g.fillRect(48, 40, 160, 72);
        g.fillStyle = "#1b1306"; g.font = "bold 44px sans-serif"; g.textAlign = "center"; g.fillText("?", 128, 92);
      }
    }
    ag.scrTex.needsUpdate = true;
  }

  const _v = new THREE.Vector3(), _d = new THREE.Vector3();
  function stepAgent(ag, dt, t) {
    const s = ag.state;
    // halqa: busy — sekin nafas 2.4 s, waiting — puls 1 s
    if (ag.ring.visible) {
      const k = s === "busy" ? 0.8 + 0.2 * Math.sin(t * Math.PI * 2 / 2.4 + ag.phase) : s === "waiting" ? 0.65 + 0.35 * Math.sin(t * Math.PI * 2) : 1;
      ag.ring.material.color.copy(new THREE.Color(STATE[s])).multiplyScalar(ag.ringBase * k);
      if (s === "waiting") ag.ring.scale.setScalar(1 + 0.06 * Math.sin(t * Math.PI * 2));
    }
    if (t >= ag.scrNext) { drawScreen(ag, t); ag.scrNext = t + (s === "busy" ? 0.25 : s === "waiting" ? 0.5 : s === "idle" ? 1 : 1e9); }
    const H = ag.H;
    if (!H) return;
    updateAnim(H, dt);
    H.root.updateMatrixWorld(true);
    const root = H.root;
    const L = (x, y, z) => root.localToWorld(_v.set(x, y, z)).clone();
    const dirW = (x, y, z) => _d.set(x, y, z).applyQuaternion(root.quaternion).clone();
    if (s === "busy") {
      leanForward(H, 0.18);
      for (const sd of ["l", "r"]) {
        armIK(H, sd, L(sd === "l" ? 0.13 : -0.13, 0.8, 0.55), dirW(sd === "l" ? 0.4 : -0.4, -1, 0.3));
        orientHand(H, sd, dirW(0, -0.25, 1), dirW(0, -1, 0));
        curlFingers(H, sd, (i) => 0.55 + Math.pow(Math.max(0, Math.sin(t * 11 + ag.phase * 3 + i * 2.3 + (sd === "r" ? 1.1 : 0))), 6) * 0.6, 0.4);
      }
    } else if (s === "waiting") {
      const sh = H.bones.upperarm_r.getWorldPosition(new THREE.Vector3());
      armIK(H, "r", sh.add(dirW(-0.18 + Math.sin(t * 7) * 0.12, 0.5, 0.12)), dirW(-1, -0.3, -0.3));
      orientHand(H, "r", new THREE.Vector3(0, 1, 0), dirW(0, 0, 1));
      curlFingers(H, "r", () => 0.1, 0.1);
      const head = H.bones.Head.getWorldPosition(new THREE.Vector3());
      ag.mark.position.set(head.x, head.y + 0.85 + Math.sin(t * Math.PI * 2 / 0.8) * 0.04, head.z);
      ag.mark.rotation.y = t * 1.6;
    } else if (s === "off") {
      leanForward(H, 0.55 + Math.sin(t * 1.1 + ag.phase) * 0.02);
      for (const sd of ["l", "r"]) {
        armIK(H, sd, L(sd === "l" ? 0.2 : -0.2, 0.78, 0.5), dirW(sd === "l" ? 1 : -1, -0.4, 0));
        orientHand(H, sd, dirW(sd === "l" ? -0.6 : 0.6, 0, 1), dirW(0, -1, 0));
        curlFingers(H, sd, () => 0.7, 0.3);
      }
      lookAt(H, L(0, 0.5, 0.4), 0.9);
      const head = H.bones.Head.getWorldPosition(new THREE.Vector3());
      ag.zs.forEach((z, k) => {
        const p = ((t * 0.35 + k / 3) % 1);
        z.position.set(head.x + 0.12 + p * 0.15, head.y + 0.25 + p * 0.5, head.z);
        z.material.opacity = 0.45 * Math.sin(p * Math.PI);
        z.scale.setScalar(0.1 + p * 0.12);
      });
    } else {
      // idle: sekin atrofga qaraydi
      lookAt(H, L(Math.sin(t * 0.4 + ag.phase) * 1.5, 1.1, 2), 0.5);
    }
  }

  // ---------------------------------------------------- post-processing (art-direction §5)
  let composer = null, bloom = null, ao = null, smaa = null;
  const aoCam = camera.clone();
  function buildComposer(w, h) {
    if (quality === "low") return;
    const rt = new THREE.WebGLRenderTarget(w * PR, h * PR, { type: THREE.HalfFloatType });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(PR);
    composer.addPass(new RenderPass(scene, camera));
    if (quality === "high" && opts.gtao) {   // GTAO: tajribaviy (artefakt — docs/scene-plan.md §4), standart o'chiq
      ao = new GTAOPass(scene, opts.aoMain ? camera : aoCam, w, h);
      ao.updateGtaoMaterial({ radius: +(new URLSearchParams(location.search).get("aor") || 0.45), distanceExponent: 1.5, thickness: 0.6, scale: 1.1, samples: 12 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      ao.blendIntensity = 0.85;
      if (opts.aoOut) ao.output = GTAOPass.OUTPUT[opts.aoOut];   // debug: Normal | Depth | Denoise
      composer.addPass(ao);
    }
    bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.45, 0.4, 1.1);   // HDR threshold 1.1: faqat emissive (halqa, romb, lampa) porlaydi
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    smaa = new SMAAPass(w * PR, h * PR);
    composer.addPass(smaa);
  }

  // ---------------------------------------------------- kun / kech
  let tod = "day";
  function setTimeOfDay(mode) {
    tod = mode === "evening" ? "evening" : "day";
    const eve = tod === "evening";
    renderer.toneMappingExposure = eve ? 1.0 : 0.92;   // kunduz: pol ~#D6BC98
    agents.forEach(applyState);
    sun.color.set(eve ? "#9DB2FF" : "#FFF1DC"); sun.intensity = eve ? 0.35 : 3.0;
    hemi.color.set(eve ? "#3A4766" : "#DDE8FF"); hemi.groundColor.set(eve ? "#2A2420" : "#8A6E55"); hemi.intensity = eve ? 0.45 : 0.75;
    scene.environmentIntensity = eve ? 0.22 : 0.5;
    M.sky.map = eve ? skyEve : skyDay; M.sky.needsUpdate = true;
    lampLights.forEach((l) => (l.intensity = eve ? l.userData.I : 0));
    LAMP_MAT.emissiveIntensity = eve ? 2.4 : 0;
    stations.forEach((st) => st.screen.material.color.setScalar(eve ? 1.5 : 1.05));
    if (bloom) bloom.strength = eve ? 0.65 : 0.45;
    invalid = true;
  }

  // ---------------------------------------------------- API
  function setOffice(snapshot) {
    const seen = new Set();
    snapshot.agents.forEach((a, i) => {
      seen.add(a.role);
      const ag = agents.get(a.role);
      if (!ag) { const st = stations[a.seat ?? agents.size]; if (st) agents.set(a.role, makeAgent(a, st, agents.size)); }
      else if (ag.state !== a.state) { ag.state = a.state; applyState(ag); }
    });
    for (const [role, ag] of agents) if (!seen.has(role)) { /* removeAgent: prototipda shart emas */ }
    invalid = true;
  }
  function projectToScreen(role) {
    const ag = agents.get(role); if (!ag) return null;
    const p = (ag.H ? ag.H.bones.Head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(ag.st.x, 1.3, ag.st.z)).add(new THREE.Vector3(0, ag.state === "waiting" ? 1.3 : 0.45, 0));   // waiting: yorliq rombdan (+0.85 m, balandligi ~0.32) yuqorida
    const depth = p.distanceTo(camera.position);
    p.project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: (p.x + 1) / 2 * r.width, y: (1 - p.y) / 2 * r.height, depth, visible: Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 };
  }

  // ---------------------------------------------------- o'lcham, kadr, statistika
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight, asp = w / h;
    renderer.setSize(w, h, false);
    Object.assign(camera, { left: -VIEW * asp / 2, right: VIEW * asp / 2, top: VIEW / 2, bottom: -VIEW / 2 });
    camera.updateProjectionMatrix();
    if (!composer) buildComposer(w, h); else composer.setSize(w, h);
    invalid = true;
  }
  window.addEventListener("resize", resize);
  resize();
  setTimeOfDay(opts.timeOfDay || "day");

  const stats = { fps: 0, frameMs: 0, calls: 0, tris: 0, geometries: 0, textures: 0, programs: 0, rendered: 0 };
  const clock = new THREE.Clock();
  let t = 0, raf = 0, fpsAcc = 0, fpsN = 0, fpsT = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.1);
    t += dt;
    controls.update();
    // animatsiya bor-yo'qligi: busy/waiting/off xodim har kadr qimirlaydi; hech kim bo'lmasa — kadr chizilmaydi
    const animating = [...agents.values()].some((a) => a.state !== "idle") || agents.size && [...agents.values()].some((a) => a.H);
    if (!animating && !invalid) return;
    for (const ag of agents.values()) stepAgent(ag, dt, t);
    const t0 = performance.now();
    renderer.info.reset();
    if (composer) { aoCam.copy(camera); aoCam.layers.set(0); composer.render(dt); } else renderer.render(scene, camera);
    const ri = renderer.info;
    Object.assign(stats, { calls: ri.render.calls, tris: ri.render.triangles, geometries: ri.memory.geometries, textures: ri.memory.textures, programs: ri.programs.length, frameMs: performance.now() - t0 });
    stats.rendered++;
    invalid = false;
    fpsN++; fpsT += dt;
    if (fpsT >= 0.5) { stats.fps = fpsN / fpsT; fpsN = 0; fpsT = 0; emit("stats", stats); }
  }
  frame();

  return {
    scene, camera, renderer,
    setOffice, setTimeOfDay, projectToScreen,
    getTimeOfDay: () => tod,
    on(ev, cb) { (listeners[ev] ||= []).push(cb); },
    stats: () => ({ ...stats, quality, tod, pixelRatio: PR }),
    invalidate() { invalid = true; },
    dispose() {
      cancelAnimationFrame(raf); controls.dispose(); window.removeEventListener("resize", resize);
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map && x.map.dispose(); x.dispose(); }); });
      composer && composer.dispose(); pmrem.dispose(); renderer.dispose();
    },
  };
}

// ================================================================== demo
const qs = new URLSearchParams(location.search);
const office = await createScene(document.getElementById("scene"), {
  quality: qs.get("q") || "high",
  timeOfDay: qs.get("tod") || "day",
  aoMain: qs.has("aomain"),
  gtao: qs.has("gtao"),
  aoOut: qs.get("aoout"),
  seatDy: qs.has("seatDy") ? +qs.get("seatDy") : undefined,
  view: qs.has("zoom") ? { zoom: +qs.get("zoom"), tx: +(qs.get("tx") ?? -0.3), tz: +(qs.get("tz") ?? -0.3) } : null,
});
office.setOffice({
  agents: [
    { role: "backend-developer", state: "busy", color: "#7aa2f7", seat: 0 },
    { role: "qa-engineer", state: "waiting", color: "#e0af68", seat: 1 },
    { role: "frontend-developer", state: "idle", color: "#9ece6a", seat: 2 },
    { role: "database-engineer", state: "off", color: "#bb9af7", seat: 3 },
    { role: "team-lead", state: "busy", color: "#F0916B", seat: 4 },
  ],
});
const hud = document.getElementById("hud");
if (qs.get("hud") === "0") { hud.classList.add("hide"); document.getElementById("help").style.display = "none"; }
office.on("stats", (s) => {
  hud.textContent = `fps ${s.fps.toFixed(0)}   frame ${s.frameMs.toFixed(1)} ms (CPU)\ncalls ${s.calls}   tris ${(s.tris / 1000).toFixed(0)}k\ngeo ${s.geometries}   tex ${s.textures}   prog ${s.programs}\n${office.stats().quality} · ${office.getTimeOfDay()} · pr ${office.stats().pixelRatio}`;
});
window.addEventListener("keydown", (e) => { if (e.key === "t" || e.key === "T") office.setTimeOfDay(office.getTimeOfDay() === "day" ? "evening" : "day"); });
window.__stats = () => office.stats();
window.__office = office;
console.log("[proto] ready");
