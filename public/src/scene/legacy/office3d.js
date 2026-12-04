// Claude Office — izometrik 3D ofis (three.js), eski sahna. scene/legacy/adapter.js uni createScene kontraktiga o'raydi.
// Sahna DOM'ga faqat o'z canvas'i va UI bergan yorliq qatlami (labelLayer) orqali tegadi; window/WS/store'ni bilmaydi.
// Hodisalar opts.emit orqali chiqadi: select, hover, view, activity, ready, error.
// Mebel kodda yasalgan, odamlar models/*.glb dan (internetsiz ishlaydi).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { loadHumanKit, makeHuman, updateAnim, play as playClip, armIK as humanArmIK, orientHand, curlFingers, lookAt as humanLook, leanForward, SIT_BACK, SIT_LIFT, WALK_SPEED, walkSway as humanWalkSway } from "./humans.js";

// Rollar jadvali (core/roles.js dan createOffice3D opts.roles orqali beriladi)
let ROLES = { SHORT: {}, ALIAS: {}, HELPER_COLORS: {} };

export function webglOk() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

// ---------- o'lchamlar va joylashuv ----------

const ROOM = { x0: -14, x1: 22, z0: -9, z1: 13.5 };   // x 14..22 — o'yinxona (shisha devor bilan ajratilgan)
const XC = (ROOM.x0 + ROOM.x1) / 2, ZC = (ROOM.z0 + ROOM.z1) / 2;  // xona markazi
const GAME_X = 14;                                     // ofis va o'yinxona orasidagi shisha devor (x)
const DOOR = { z0: 3.8, z1: 5.4 };                     // o'yinxona eshigi (B yo'lagi ro'parasida)
const WALL_H = 4, WALL_T = 0.25, WIN_W = 2.4, SILL = 1.05, WIN_TOP = 3.15;
const VIEW_H = 26;                         // zoom=1 da ekran balandligiga sig'adigan dunyo birligi
const ISO_EL = Math.atan(1 / Math.SQRT2);  // haqiqiy izometrik burchak (35.26°)
const CAM_DIST = 60;
const SIT_Y = 0.62, STAND_Y = 0.99, CHAIR_DZ = 0.9;
const CORR = { A: -1.5, B: 4.6, C: 9.6 };  // stol qatorlari orasidagi yo'laklar (z)
const ROW_CORR = { TL: "A", A: "A", B: "B", C: "C", D: "C" };
const CONNECT_X = [-7.6, 12.9];            // yo'laklarni bog'lovchi o'tishlar (x)

// Har bir xodimning stoli (x, z — stol markazi; stul stoldan +z tomonda, xodim -z ga qarab o'tiradi)
const SEATS = {
  "team-lead": { x: -10.8, z: -6.2, row: "TL", boss: true },
  "system-architect": { x: -4.5, z: -4.6, row: "A" },
  "project-manager": { x: -0.5, z: -4.6, row: "A" },
  "business-analyst": { x: 3.5, z: -4.6, row: "A" },
  "security-engineer": { x: 7.5, z: -4.6, row: "A" },
  "backend-developer": { x: -5.5, z: 2.0, row: "B" },
  "frontend-developer": { x: -1.5, z: 2.0, row: "B" },
  "qa-engineer": { x: 2.5, z: 2.0, row: "B" },
  "database-engineer": { x: 6.5, z: 2.0, row: "B" },
  "database-architect": { x: 10.5, z: 2.0, row: "B" },
};

// Yollangan xodimlar uchun qo'shimcha stollar (cpanel-hire): C va D qatorlari va A qatorining oxiri
const EXTRA_SEATS = [
  { x: -5.5, z: 7.6, row: "C" }, { x: -1.5, z: 7.6, row: "C" }, { x: 2.5, z: 7.6, row: "C" }, { x: 6.5, z: 7.6, row: "C" }, { x: 10.5, z: 7.6, row: "C" },
  { x: 11.5, z: -4.6, row: "A" },
  { x: -5.5, z: 11.0, row: "D" }, { x: -1.5, z: 11.0, row: "D" }, { x: 2.5, z: 11.0, row: "D" }, { x: 6.5, z: 11.0, row: "D" }, { x: 10.5, z: 11.0, row: "D" },
];
const PONG = { x: 18, z: 1.0, len: 3.6, wid: 2.0, top: 0.78 };   // o'yinxonadagi ping-pong stoli
const TV = { x: 18, z: ROOM.z0 + 0.2, w: 3.4, h: 1.9, y: 2.1 };   // konsol televizori (orqa devorda)
const ALL_SEATS = { ...SEATS };
EXTRA_SEATS.forEach((s, i) => { ALL_SEATS[`extra-${i}`] = s; });

// Dam olish joylari: oshxona va divan. face — qaragan tomon (rotation.y), corr/via — qaysi yo'lakdan kiriladi
const SPOTS = [
  { x: -12.6, z: 5.3, face: -Math.PI / 2, kind: "stand", corr: "B", via: -9.0, pre: [] },
  { x: -12.5, z: 6.5, face: Math.atan2(-1, -0.6), kind: "stand", corr: "B", via: -9.0, pre: [] },
  { x: -10.0, z: 5.9, face: Math.atan2(-0.8, 0.7), kind: "stand", corr: "B", via: -9.0, pre: [] },
  { x: -11.7, z: 12.85, face: Math.PI, kind: "sofa", corr: "C", via: -9.0, pre: [[-9.2, 12.3]] },
  { x: -10.3, z: 12.85, face: Math.PI, kind: "sofa", corr: "C", via: -9.0, pre: [[-9.2, 12.3]] },
  { x: PONG.x - PONG.len / 2 - 0.6, z: PONG.z, face: Math.PI / 2, kind: "pong", side: 0, corr: "B", via: PONG.x - PONG.len / 2 - 0.6, pre: [] },
  { x: PONG.x + PONG.len / 2 + 0.6, z: PONG.z, face: -Math.PI / 2, kind: "pong", side: 1, corr: "B", via: PONG.x + PONG.len / 2 + 0.6, pre: [] },
  { x: 17.3, z: -5.95, face: Math.PI, kind: "console", corr: "B", via: 15.0, pre: [[15.0, -4.6]] },
  { x: 18.7, z: -5.95, face: Math.PI, kind: "console", corr: "B", via: 15.0, pre: [[15.0, -4.6]] },
];
const PONG_SPOTS = SPOTS.filter((sp) => sp.kind === "pong");

// Tashqi ko'rinish: soch, teri, shim, aksessuar
const LOOK = {
  "team-lead": { hair: "#3b2a1a", skin: "#e0b48a", pants: "#2b2f3a", style: "short", acc: ["tie"] },
  "system-architect": { hair: "#8d8d8d", skin: "#d39a6a", pants: "#3a3f4b", style: "short", acc: ["glasses", "beard"] },
  "project-manager": { hair: "#2c2440", skin: "#f8d6c0", pants: "#2f2a3a", style: "long", acc: ["clipboard"] },
  "business-analyst": { hair: "#6e4423", skin: "#fbe0cf", pants: "#40394a", style: "long", acc: ["glasses"] },
  "backend-developer": { hair: "#1d1d1d", skin: "#c68e5f", pants: "#22252d", style: "short", acc: ["hood"] },
  "frontend-developer": { hair: "#c99a3a", skin: "#e2ad7c", pants: "#2e3b52", style: "short", acc: ["headphones"] },
  "qa-engineer": { hair: "#8e3b2f", skin: "#f5d0b5", pants: "#2d2a33", style: "long", acc: ["clipboard"] },
  "database-engineer": { hair: "#5a3825", skin: "#eac09b", pants: "#30343c", style: "short", acc: ["cap"] },
  "database-architect": { hair: "#b5b5b5", skin: "#e8c39e", pants: "#383c46", style: "short", acc: ["glasses"] },
  "security-engineer": { hair: "#111111", skin: "#a8744f", pants: "#1f2228", style: "short", acc: ["headband"] },
  "devops-engineer": { hair: "#4a3b2b", skin: "#d9a27a", pants: "#2a2d34", style: "short", acc: ["cap", "beard"] },
  "mobile-developer": { hair: "#3a2418", skin: "#fde4d6", pants: "#2c3446", style: "long", acc: ["glasses"] },
};
const HAIRS = ["#2b1d14", "#6e4423", "#c99a3a", "#1d1d1d", "#8e3b2f", "#5a3825", "#3b2a1a", "#9a9a9a"];
const SKINS = ["#f1c9a5", "#e0b48a", "#c68e5f", "#a8744f", "#eac09b", "#d39a6a"];
const FEMALE_SKINS = ["#fbe0cf", "#f8d6c0", "#f5d0b5", "#fde4d6"];   // ayol xodimlar — faqat oq tanli
const FEMALE_HAIRS = ["#3a2418", "#6b3e22", "#a0632e", "#d8b56a", "#1e1612", "#8a3b22"];   // to'q jigarrang, kashtan, karamel, sariq, qora, mis
const STYLES = ["short", "long", "bun"];
const ACCS = [[], ["glasses"], ["headphones"], ["cap"], ["beard"], ["glasses", "beard"]];
function hashStr(t) { let h = 2166136261; for (const ch of t) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
// "backend-developer-2" → { base: "backend-developer", n: 2 }
function splitRole(role) {
  const m = /^(.*)-(\d+)$/.exec(role);
  return m ? { base: m[1], n: Number(m[2]) } : { base: role, n: 1 };
}
function lookFor(role, alias) {
  const { base, n } = splitRole(alias[role] || role);
  const h = hashStr(role);
  const own = LOOK[alias[base] || base];
  if (own && n === 1) return own;
  // yangi rol yoki ikkinchi nusxa — boshqa odam bo'lib ko'rinsin (soch, teri, soch turmagi boshqacha)
  const L = { ...(own || { pants: "#2e3440", acc: ACCS[h % ACCS.length] }) };
  L.hair = HAIRS[h % HAIRS.length];
  L.skin = SKINS[(h >>> 3) % SKINS.length];
  L.style = STYLES[(h >>> 6) % STYLES.length];
  if (L.style !== "short") {   // ayollar: uzun soch, oq tan
    L.style = "long";
    L.hair = FEMALE_HAIRS[h % FEMALE_HAIRS.length];
    L.skin = FEMALE_SKINS[(h >>> 3) % FEMALE_SKINS.length];
    L.acc = (L.acc || []).filter((a) => a !== "beard");
  }
  return L;
}

// ---------- kichik yordamchilar ----------

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const now = () => performance.now() / 1000;

function std(color, rough = 0.75, metal = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
}
function mesh(geo, material, parent, x = 0, y = 0, z = 0, cast = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
// Kontakt soyasi: buyum ostidagi yumshoq qorong'ilik (polga "o'rnashgan" ko'rinish uchun, deyarli bepul)
let blobTex = null;
function contactShadow(parent, w, d, opacity, x = 0, z = 0) {
  if (!blobTex) {
    blobTex = canvasTexture(128, 128, (g, cw, ch) => {
      const gr = g.createRadialGradient(cw / 2, ch / 2, 0, cw / 2, ch / 2, cw / 2);
      gr.addColorStop(0, "rgba(0,0,0,1)");
      gr.addColorStop(0.45, "rgba(0,0,0,0.55)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.clearRect(0, 0, cw, ch);
      g.fillStyle = gr;
      g.fillRect(0, 0, cw, ch);
    });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: blobTex, color: 0x000000, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.006, z);
  m.renderOrder = 1;
  if (parent) parent.add(m);
  return m;
}
function joint(parent, x = 0, y = 0, z = 0) {
  const j = new THREE.Group();
  j.position.set(x, y, z);
  parent.add(j);
  return j;
}
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const RB = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
const CY = (rt, rb, h, s = 20) => new THREE.CylinderGeometry(rt, rb, h, s);
const SP = (r, ws = 20, hs = 14) => new THREE.SphereGeometry(r, ws, hs);
const CAP = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 12);

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.redraw = (...args) => { draw(g, w, h, ...args); tex.needsUpdate = true; };
  tex.redraw();
  return tex;
}

// ---------- teksturalar (kodda chiziladi) ----------

function drawWood(g, w, h) {
  const r = rng(7);
  const rows = 8, ph = h / rows;
  for (let row = 0; row < rows; row++) {
    let x = -r() * 300;
    while (x < w) {
      const len = 240 + r() * 280;
      g.fillStyle = `hsl(${28 + r() * 4}, ${30 + r() * 6}%, ${42 + r() * 6}%)`;
      g.fillRect(x, row * ph, len, ph);
      g.strokeStyle = "rgba(60,35,15,0.10)";
      g.lineWidth = 1;
      for (let k = 0; k < 7; k++) {
        const yy = row * ph + r() * ph;
        g.beginPath();
        g.moveTo(x, yy);
        g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 8, x + len * 0.6, yy + (r() - 0.5) * 8, x + len, yy);
        g.stroke();
      }
      g.fillStyle = "rgba(20,12,6,0.32)";
      g.fillRect(x, row * ph, 2, ph);
      x += len;
    }
    g.fillStyle = "rgba(20,12,6,0.3)";
    g.fillRect(0, row * ph, w, 2);
  }
}

function drawPlaster(g, w, h, base) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const r = rng(3);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.025)" : "rgba(255,255,255,0.05)";
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}

function drawRug(g, w, h, c1, c2) {
  g.fillStyle = c1;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = c2;
  g.lineWidth = 10;
  g.strokeRect(18, 18, w - 36, h - 36);
  g.lineWidth = 3;
  g.strokeRect(40, 40, w - 80, h - 80);
  const r = rng(11);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.04})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}

// Derazadan ko'rinadigan shahar (kunduzi/kechasi)
function drawSkyline(g, w, h, night) {
  const r = rng(42);
  const sky = g.createLinearGradient(0, 0, 0, h);
  if (night) { sky.addColorStop(0, "#070b1c"); sky.addColorStop(1, "#24315a"); }
  else { sky.addColorStop(0, "#5aa7e6"); sky.addColorStop(1, "#d8eefc"); }
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  if (night) {
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,230,${0.3 + r() * 0.6})`; g.fillRect(r() * w, r() * h * 0.5, 2, 2); }
    g.fillStyle = "#f4f1d0"; g.beginPath(); g.arc(w * 0.72, h * 0.18, 26, 0, Math.PI * 2); g.fill();
  } else {
    for (let i = 0; i < 14; i++) {
      g.fillStyle = "rgba(255,255,255,0.75)";
      const cx = r() * w, cy = 20 + r() * h * 0.3;
      for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(cx + k * 22, cy + (k % 2) * 6, 34, 14, 0, 0, Math.PI * 2); g.fill(); }
    }
  }
  for (const [layer, base, shade] of [[0, h * 0.45, night ? "#141a2e" : "#8fa6bd"], [1, h * 0.6, night ? "#0d1120" : "#6d8299"]]) {
    let x = 0;
    while (x < w) {
      const bw = 40 + r() * 90, bh = (layer ? 0.25 : 0.35) * h + r() * h * 0.35;
      const top = h - bh + (layer ? 30 : 0);
      g.fillStyle = shade;
      g.fillRect(x, top, bw, h - top);
      for (let wy = top + 10; wy < h - 6; wy += 14) {
        for (let wx = x + 6; wx < x + bw - 8; wx += 12) {
          if (night) g.fillStyle = r() < 0.32 ? `rgba(255,${200 + r() * 40},120,${0.6 + r() * 0.4})` : "rgba(30,40,70,0.6)";
          else g.fillStyle = r() < 0.5 ? "rgba(200,225,245,0.55)" : "rgba(90,110,135,0.5)";
          g.fillRect(wx, wy, 6, 8);
        }
      }
      x += bw + 4 + r() * 10;
    }
    void base;
  }
}

// Kod yozilayotgan monitor ekrani
const CODE_COLORS = ["#c678dd", "#61afef", "#98c379", "#e5c07b", "#56b6c2", "#abb2bf", "#e06c75", "#d19a66"];
function codeLines(seed) {
  const r = rng(seed);
  return Array.from({ length: 48 }, () => {
    const indent = Math.floor(r() * 4) * 12;
    const segs = Array.from({ length: 1 + Math.floor(r() * 4) }, () => [14 + r() * 50, CODE_COLORS[Math.floor(r() * CODE_COLORS.length)]]);
    return { indent, segs, blank: r() < 0.12 };
  });
}
// Bo'sh xodim laptopda o'ynaydi: CS:GO uslubidagi otishma, poyga, shaxmat, Snake, Breakout
const GAMES = ["csgo", "football", "racing", "chess", "snake", "breakout"];
const GAME_TITLES = { csgo: "CS:GO", football: "⚽ FUTBOL", racing: "🏎 RACING", chess: "♞ CHESS", snake: "🐍 SNAKE", breakout: "🧱 BREAKOUT" };

// Futbol (FIFA uslubida): maydon, ikki jamoa, to'p, hisob, gol
function drawFootball(g, w, h, t) {
  const top = 14, ph = h - top;
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#2f8f3a" : "#35a042"; g.fillRect((i * w) / 8, top, w / 8 + 1, ph); }
  g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 1.5;
  g.strokeRect(4, top + 3, w - 8, ph - 6);
  g.beginPath(); g.moveTo(w / 2, top + 3); g.lineTo(w / 2, h - 3); g.stroke();
  g.beginPath(); g.arc(w / 2, top + ph / 2, ph * 0.16, 0, Math.PI * 2); g.stroke();
  for (const gx of [4, w - 4]) {
    const dir = gx < w / 2 ? 1 : -1;
    g.strokeRect(Math.min(gx, gx + dir * w * 0.12), top + ph * 0.25, w * 0.12, ph * 0.5);
    g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(gx - (dir > 0 ? 3 : 0), top + ph * 0.4, 3, ph * 0.2);
  }
  // to'p: maydon bo'ylab harakat; har ~14 soniyada gol
  const cyc = t % 14, attackRight = Math.floor(t / 14) % 2 === 0;
  let bx = w / 2 + Math.sin(t * 0.9) * w * 0.3, by = top + ph / 2 + Math.sin(t * 1.7) * ph * 0.3;
  const goal = cyc > 11.5;
  if (cyc > 10) {
    const k = Math.min(1, (cyc - 10) / 1.5);
    const gx = attackRight ? w - 6 : 6;
    bx = bx + (gx - bx) * k; by = by + (top + ph / 2 - by) * k;
  }
  const team = (col, side) => {
    for (let i = 0; i < 6; i++) {
      const base = side * (0.15 + (i % 3) * 0.13);
      const px = w / 2 + base * w + Math.sin(t * 1.3 + i * 1.7) * w * 0.05 + (bx - w / 2) * 0.35;
      const py = top + ph * (0.18 + (i % 4) * 0.21) + Math.cos(t * 1.1 + i) * ph * 0.05 + (by - top - ph / 2) * 0.25;
      g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(px, py + 4, 4, 2, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(px, py, 3.6, 0, Math.PI * 2); g.fill();
    }
  };
  team("#e06c75", -1);
  team("#61afef", 1);
  g.fillStyle = "#ffffff"; g.beginPath(); g.arc(bx, by, 2.6, 0, Math.PI * 2); g.fill();
  const done = Math.floor(t / 14);
  const sA = Math.floor((done + 1) / 2) % 10, sB = Math.floor(done / 2) % 10;
  g.fillStyle = "rgba(10,12,20,0.85)"; g.fillRect(0, 0, w, top);
  g.font = "bold 10px sans-serif"; g.textAlign = "center"; g.fillStyle = "#fff";
  g.fillText(`QIZIL ${sA} : ${sB} KO'K`, w / 2, 10);
  g.textAlign = "right"; g.fillText(`${String(Math.floor(t / 4) % 90).padStart(2, "0")}'`, w - 4, 10);
  if (goal) {
    g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, top + ph * 0.38, w, ph * 0.24);
    g.fillStyle = "#ffd36b"; g.font = `bold ${Math.round(ph * 0.18)}px sans-serif`; g.textAlign = "center";
    g.fillText("GOOOL!", w / 2, top + ph * 0.56);
  }
}

function drawCsgo(g, w, h, t) {
  // koridor (perspektiva), dushmanlar, qurol, nishon, HUD
  const hy = h * 0.48, sway = Math.sin(t * 0.8) * 18;
  g.fillStyle = "#c9b48a"; g.fillRect(0, 0, w, hy);                   // osmon/devor
  g.fillStyle = "#8a7451"; g.fillRect(0, hy, w, h - hy);               // pol
  const vx = w / 2 + sway;
  g.fillStyle = "#a88f62";
  g.beginPath(); g.moveTo(0, 0); g.lineTo(vx - 40, hy - 30); g.lineTo(vx - 40, hy + 20); g.lineTo(0, h); g.fill();
  g.fillStyle = "#9b8358";
  g.beginPath(); g.moveTo(w, 0); g.lineTo(vx + 40, hy - 30); g.lineTo(vx + 40, hy + 20); g.lineTo(w, h); g.fill();
  g.fillStyle = "#6e5a3a"; g.fillRect(vx - 40, hy - 30, 80, 50);       // uzoqdagi eshik
  g.fillStyle = "#3b2f1e"; g.fillRect(vx - 14, hy - 22, 28, 42);
  for (let i = 0; i < 3; i++) {                                         // dushmanlar
    const ex = vx - 60 + ((t * 22 + i * 47) % 120), ey = hy - 4 + i * 6, sc = 0.7 + i * 0.25;
    if ((Math.floor(t * 1.3) + i) % 3 === 0) continue;
    g.fillStyle = "#2d3a2a"; g.fillRect(ex - 4 * sc, ey - 12 * sc, 8 * sc, 16 * sc);
    g.fillStyle = "#d8b48a"; g.fillRect(ex - 3 * sc, ey - 18 * sc, 6 * sc, 6 * sc);
  }
  g.fillStyle = "#22252b";                                              // qurol
  g.beginPath(); g.moveTo(w * 0.62, h); g.lineTo(w * 0.7, h * 0.7); g.lineTo(w * 0.86, h * 0.66); g.lineTo(w * 0.94, h); g.fill();
  g.fillStyle = "#3a3e46"; g.fillRect(w * 0.69, h * 0.66, w * 0.16, 7);
  if (Math.floor(t * 6) % 7 === 0) {                                    // o'q uzilishi
    g.fillStyle = "#ffd36b"; g.beginPath(); g.arc(w * 0.7, h * 0.66, 9, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "#5cff7a"; g.lineWidth = 2;                           // nishon
  g.beginPath(); g.moveTo(w / 2 - 9, h / 2); g.lineTo(w / 2 - 3, h / 2); g.moveTo(w / 2 + 3, h / 2); g.lineTo(w / 2 + 9, h / 2);
  g.moveTo(w / 2, h / 2 - 9); g.lineTo(w / 2, h / 2 - 3); g.moveTo(w / 2, h / 2 + 3); g.lineTo(w / 2, h / 2 + 9); g.stroke();
  g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, h - 16, w, 16);       // HUD
  g.fillStyle = "#e8e8e8"; g.font = "bold 11px sans-serif"; g.textAlign = "left";
  g.fillText(`✚ ${100 - (Math.floor(t * 3) % 60)}`, 6, h - 4);
  g.textAlign = "right"; g.fillText(`${30 - (Math.floor(t * 4) % 30)} / 90`, w - 6, h - 4);
  g.textAlign = "center"; g.fillText(`CT ${Math.floor(t / 9) % 16} : ${Math.floor(t / 13) % 16} T`, w / 2, 12);
}

function drawRacing(g, w, h, t) {
  const hy = h * 0.42;
  const sky = g.createLinearGradient(0, 0, 0, hy); sky.addColorStop(0, "#3a7bd5"); sky.addColorStop(1, "#9fd0ff");
  g.fillStyle = sky; g.fillRect(0, 0, w, hy);
  g.fillStyle = "#3f8f4a"; g.fillRect(0, hy, w, h - hy);
  const curve = Math.sin(t * 0.5) * 40;
  g.fillStyle = "#444a52";
  g.beginPath(); g.moveTo(w / 2 + curve - 6, hy); g.lineTo(w / 2 + curve + 6, hy); g.lineTo(w * 0.95, h); g.lineTo(w * 0.05, h); g.fill();
  for (let i = 0; i < 8; i++) {                                          // yo'l chiziqlari
    const k = ((i / 8 + t * 0.9) % 1), y = hy + (h - hy) * k * k, x = w / 2 + curve * (1 - k * k);
    g.fillStyle = "#f2f2f2"; g.fillRect(x - 1 - k * 3, y, 2 + k * 6, 2 + k * 8);
  }
  g.fillStyle = "#e06c75"; g.fillRect(w / 2 - 22, h - 34, 44, 20);       // mashina
  g.fillStyle = "#1d1f24"; g.fillRect(w / 2 - 24, h - 18, 10, 8); g.fillRect(w / 2 + 14, h - 18, 10, 8);
  g.fillStyle = "#9fd0ff"; g.fillRect(w / 2 - 14, h - 32, 28, 7);
  g.fillStyle = "#fff"; g.font = "bold 11px sans-serif"; g.textAlign = "left";
  g.fillText(`${120 + Math.floor(Math.sin(t) * 40 + 40)} km/h`, 6, 14);
  g.textAlign = "right"; g.fillText(`LAP ${1 + (Math.floor(t / 20) % 3)}/3`, w - 6, 14);
}

function drawChess(g, w, h, t) {
  g.fillStyle = "#2b2118"; g.fillRect(0, 0, w, h);
  const sz = Math.floor((h - 8) / 8), ox = (w - sz * 8) / 2, oy = 4;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    g.fillStyle = (r + c) % 2 ? "#b58863" : "#f0d9b5";
    g.fillRect(ox + c * sz, oy + r * sz, sz, sz);
  }
  const pieces = "♜♞♝♛♚♝♞♜", r = rng(Math.floor(t / 3) + 5);
  g.font = `${sz - 2}px serif`; g.textAlign = "center"; g.textBaseline = "middle";
  for (let c = 0; c < 8; c++) {
    g.fillStyle = "#1a1a1a"; g.fillText(pieces[c], ox + c * sz + sz / 2, oy + sz / 2 + 1);
    if (r() < 0.8) g.fillText("♟", ox + c * sz + sz / 2, oy + (r() < 0.7 ? 1 : 2) * sz + sz / 2 + 1);
    g.fillStyle = "#fafafa"; g.strokeStyle = "#333";
    g.fillText(pieces[c], ox + c * sz + sz / 2, oy + 7 * sz + sz / 2 + 1);
    if (r() < 0.8) g.fillText("♙", ox + c * sz + sz / 2, oy + (r() < 0.7 ? 6 : 5) * sz + sz / 2 + 1);
  }
  g.textBaseline = "alphabetic";
  g.fillStyle = "#e5c07b"; g.font = "bold 10px sans-serif"; g.textAlign = "left";
  g.fillText(`⏱ ${4 - (Math.floor(t / 60) % 4)}:${String(59 - (Math.floor(t) % 60)).padStart(2, "0")}`, 4, h - 6);
}

function drawGame(g, w, h, t, game) {
  if (game === "csgo") return drawCsgo(g, w, h, t);
  if (game === "football") return drawFootball(g, w, h, t);
  if (game === "racing") return drawRacing(g, w, h, t);
  if (game === "chess") return drawChess(g, w, h, t);
  g.fillStyle = "#0b0e1a";
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#e5c07b";
  g.font = "bold 11px sans-serif";
  g.textAlign = "left";
  g.fillText(GAME_TITLES[game] || game, 6, 12);
  g.textAlign = "right";
  g.fillText(`${Math.floor(t * 7) % 990}`, w - 6, 12);
  if (game === "snake") {
    const cols = 24, rows = 12, cw = w / cols, ch = (h - 18) / rows;
    const per = 2 * (cols - 3) + 2 * (rows - 3);
    const cell = (k) => {
      k = ((k % per) + per) % per;
      if (k < cols - 3) return [1 + k, 1];
      k -= cols - 3;
      if (k < rows - 3) return [cols - 2, 1 + k];
      k -= rows - 3;
      if (k < cols - 3) return [cols - 2 - k, rows - 2];
      k -= cols - 3;
      return [1, rows - 2 - k];
    };
    const head = Math.floor(t * 9);
    for (let i = 0; i < 9; i++) {
      const [cx, cy] = cell(head - i);
      g.fillStyle = i === 0 ? "#b8ff5a" : "#5ccf3a";
      g.fillRect(cx * cw + 1, 18 + cy * ch + 1, cw - 2, ch - 2);
    }
    const [ax, ay] = cell(head + 14);
    g.fillStyle = Math.floor(t * 4) % 2 ? "#ff5f5f" : "#ff9a9a";
    g.fillRect(ax * cw + 2, 18 + ay * ch + 2, cw - 4, ch - 4);
  } else {
    const bc = ["#e06c75", "#e5c07b", "#98c379", "#61afef"];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 10; c++) {
        if ((r * 7 + c * 3 + Math.floor(t / 4)) % 5 === 0) continue;
        g.fillStyle = bc[r];
        g.fillRect(6 + c * ((w - 12) / 10), 20 + r * 9, (w - 12) / 10 - 2, 7);
      }
    }
    const tri = (x) => 1 - Math.abs(((x % 2) + 2) % 2 - 1);
    const bx = 8 + tri(t * 0.9) * (w - 16), by = 60 + tri(t * 1.3) * (h - 78);
    g.fillStyle = "#ffffff";
    g.beginPath(); g.arc(bx, by, 3, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#56b6c2";
    g.fillRect(Math.min(w - 44, Math.max(4, bx - 20)), h - 9, 40, 5);
  }
}

function drawScreen(g, w, h, st, t, lines, accent, game) {
  if (st === "game") return drawGame(g, w, h, t, game);
  g.fillStyle = st === "off" ? "#050608" : "#1e2029";
  g.fillRect(0, 0, w, h);
  if (st === "off") return;
  g.fillStyle = "#15171e";
  g.fillRect(0, 0, w, 16);
  for (const [i, c] of ["#e06c75", "#e5c07b", "#98c379"].entries()) { g.fillStyle = c; g.beginPath(); g.arc(9 + i * 10, 8, 3, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = accent;
  g.fillRect(44, 4, 46, 9);
  const lh = 11, vis = Math.floor((h - 22) / lh);
  const scroll = st === "busy" ? Math.floor(t * 2.2) : 7;
  g.globalAlpha = st === "busy" ? 1 : 0.55;
  for (let i = 0; i < vis; i++) {
    const ln = lines[(scroll + i) % lines.length];
    const y = 22 + i * lh;
    g.fillStyle = "#4b5263";
    g.fillRect(4, y + 3, 10, 4);
    if (ln.blank) continue;
    let x = 22 + ln.indent;
    const typed = st === "busy" && i === vis - 1 ? (t * 3) % 1 : 1;
    for (const [len, col] of ln.segs) {
      const l = len * typed;
      g.fillStyle = col;
      g.fillRect(x, y + 2, l, 5);
      x += len + 6;
    }
    if (st === "busy" && i === vis - 1 && Math.floor(t * 3) % 2) { g.fillStyle = "#fff"; g.fillRect(x, y, 2, 9); }
  }
  g.globalAlpha = 1;
  if (st === "waiting" && Math.floor(t * 2) % 2 === 0) {
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#f2c94c";
    g.fillRect(w * 0.15, h * 0.32, w * 0.7, h * 0.36);
    g.fillStyle = "#111";
    g.font = "bold 18px sans-serif";
    g.textAlign = "center";
    g.fillText("⚠ Ruxsat?", w / 2, h * 0.56);
  } else if (st === "idle") {
    g.fillStyle = "rgba(152,195,121,0.9)";
    g.font = "bold 14px sans-serif";
    g.textAlign = "right";
    g.fillText("✓ tayyor", w - 8, h - 8);
  }
}

function shortOf(role) {
  const { base, n } = splitRole(role);
  const s = ROLES.SHORT[base] || base.split("-")[0].slice(0, 8);
  return n > 1 ? `${s}-${n}` : s;
}

// ---------- asosiy obyekt ----------

const QUALITY = {
  low: { pixelRatio: 1, shadowMap: 1024, shadowType: THREE.PCFShadowMap },
  med: { pixelRatio: 1.5, shadowMap: 2048, shadowType: THREE.PCFSoftShadowMap },
  high: { pixelRatio: 2, shadowMap: 2048, shadowType: THREE.PCFSoftShadowMap },
};

/**
 * @param {HTMLElement} container — sahna canvas'i shu yerga qo'shiladi
 * @param {{labelLayer?:HTMLElement, quality?:'low'|'med'|'high', assetsBase?:string, roles?:object, emit?:(name:string, payload:any)=>void}} opts
 */
export function createOffice3D(container, opts = {}) {
  const emit = opts.emit || (() => {});
  const labelLayer = opts.labelLayer || null;
  ROLES = { ...ROLES, ...(opts.roles || {}) };
  const wrap = container;
  // holat (funksiyalar konstruktor davomida chaqirilishi mumkin — shuning uchun boshida e'lon qilinadi)
  let timeOfDay = "auto", selectedRole = null, highlightRole = null;
  let rafId = 0, lastFrame = 0, mode = "idle", interactiveUntil = 0, settleUntil = 0, animating = false, disposed = false;
  let frameMs = 0, lastCalls = 0, lastTris = 0;
  const frameTimes = [];
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.info.autoReset = false;   // kadr statistikasi (stats()) — kadr boshida qo'lda tozalanadi
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.id = "scene3d";
  wrap.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer(labelLayer ? { element: labelLayer } : {});
  if (!labelLayer) {
    labelRenderer.domElement.className = "labels3d";
    wrap.appendChild(labelRenderer.domElement);
  }

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  // --- kamera: ortografik, izometrik burchak; sichqoncha bilan aylantirish, g'ildirak bilan zoom ---
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minPolarAngle = controls.maxPolarAngle = Math.PI / 2 - ISO_EL;
  controls.minZoom = 0.6;
  controls.maxZoom = 4;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false;
  // Noutbuk uchun: chap tugma (touchpad'da bosib sudrash) — surish; o'ng tugma yoki Shift+chap — aylantirish
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.target.set(XC, 0.8, ZC);
  camera.zoom = 0.82;
  camera.updateProjectionMatrix();
  setAzimuth(Math.PI / 4);

  function setAzimuth(az) {
    const off = new THREE.Vector3(Math.sin(az) * Math.cos(ISO_EL), Math.sin(ISO_EL), Math.cos(az) * Math.cos(ISO_EL)).multiplyScalar(CAM_DIST);
    camera.position.copy(controls.target).add(off);
    camera.lookAt(controls.target);
  }
  function azimuth() {
    const off = camera.position.clone().sub(controls.target);
    return Math.atan2(off.x, off.z);
  }

  // --- yorug'lik ---
  const hemi = new THREE.HemisphereLight("#eaf2ff", "#6b5440", 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff1d6", 3);
  sun.position.set(-13, 34, -9);   // baland quyosh: soyalar qisqa va aniq
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 100 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.intensity = 0.72;    // soya to'q qora emas — xonada yorug'lik qaytadi
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight("#cfdcff", 0.45);
  fill.position.set(10, 18, 22);
  scene.add(fill);
  const lamps = [[-9, -5.5], [-2, -3], [6, -3], [-3, 3.5], [6, 3.5], [-11, 6.5], [-11, 11.5], [0, 9.5], [8, 9.5], [18, -5], [18, 2], [18, 9]].map(([x, z]) => {
    const l = new THREE.PointLight("#ffd9a0", 0, 14, 1.6);
    l.position.set(x, 3.6, z);
    scene.add(l);
    return l;
  });

  // --- materiallar va teksturalar ---
  const floorTex = canvasTexture(1024, 1024, drawWood, [9, 5.6]);
  const wallTex = canvasTexture(512, 512, (g, w, h) => drawPlaster(g, w, h, "#ece7de"), [6, 1]);
  const M = {
    floor: std("#ffffff", 0.5, 0, { map: floorTex }),
    wall: std("#ffffff", 0.92, 0, { map: wallTex }),
    accentWall: std("#3d4f6b", 0.9),
    trim: std("#2b2f38", 0.6),
    base: std("#5a4a3c", 0.7),
    frame: std("#e9edf1", 0.4, 0.3),
    alu: std("#aab2bc", 0.35, 0.8),
    glass: new THREE.MeshStandardMaterial({ color: "#bfe3ff", transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false }),
    oak: std("#c79a6a", 0.55),
    walnut: std("#6b4329", 0.5),
    metal: std("#3a3e46", 0.45, 0.7),
    black: std("#16181d", 0.45, 0.2),
    white: std("#f2f2f0", 0.5),
    chair: std("#262a33", 0.8),
    fabric: std("#3f6f73", 0.95),
    pot: std("#b5653d", 0.85),
    leaf: std("#3f8f4a", 0.75),
    leaf2: std("#5aa95f", 0.75),
    stone: std("#3b3f46", 0.35, 0.1),
    steel: std("#c9ced4", 0.3, 0.85),
    paper: std("#fbfbf6", 0.9),
  };

  // --- pol va asos ---
  const roomW = ROOM.x1 - ROOM.x0, roomD = ROOM.z1 - ROOM.z0;
  mesh(B(roomW + 1.2, 0.6, roomD + 1.2), std("#20232c", 0.9), scene, XC, -0.3, ZC, false);
  const floor = mesh(new THREE.PlaneGeometry(roomW, roomD), M.floor, scene, XC, 0.001, ZC, false);
  floor.rotation.x = -Math.PI / 2;

  // --- devorlar (kamera tomondagilari pasaytiriladi — "cutaway") ---
  const night0 = dayFactor() < 0.4;
  const skyTex = canvasTexture(2048, 512, (g, w, h, n) => drawSkyline(g, w, h, n ?? night0));
  let skyNight = night0;
  const walls = [];
  function buildWall({ length, pos, rotY, normal, windows }) {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.y = rotY;
    scene.add(g);
    const full = new THREE.Group(), low = new THREE.Group();
    g.add(full, low);
    const half = length / 2;
    mesh(B(length, SILL, WALL_T), M.wall, full, 0, SILL / 2, 0);
    mesh(B(length, WALL_H - WIN_TOP, WALL_T), M.wall, full, 0, WIN_TOP + (WALL_H - WIN_TOP) / 2, 0);
    let x = -half;
    for (const [a, b] of [...windows.map((c) => [c - WIN_W / 2, c + WIN_W / 2]).sort((p, q) => p[0] - q[0]), [half, half]]) {
      if (a - x > 0.01) mesh(B(a - x, WIN_TOP - SILL, WALL_T), M.wall, full, (x + a) / 2, (SILL + WIN_TOP) / 2, 0);
      x = b;
    }
    const wh = WIN_TOP - SILL;
    windows.forEach((c, i) => {
      for (const [w, h, px, py] of [[WIN_W + 0.1, 0.08, c, SILL], [WIN_W + 0.1, 0.08, c, WIN_TOP], [0.08, wh, c - WIN_W / 2, SILL + wh / 2], [0.08, wh, c + WIN_W / 2, SILL + wh / 2], [0.05, wh, c, SILL + wh / 2], [WIN_W, 0.05, c, SILL + wh * 0.62]]) {
        mesh(B(w, h, WALL_T + 0.04), M.frame, full, px, py, 0);
      }
      mesh(B(WIN_W + 0.3, 0.06, WALL_T + 0.3), M.white, full, c, SILL - 0.02, 0.12);
      const glass = mesh(new THREE.PlaneGeometry(WIN_W, wh), M.glass, full, c, SILL + wh / 2, 0, false);
      glass.receiveShadow = false;
      const vt = skyTex.clone();
      vt.offset.x = ((c * 0.137 + i * 0.29 + normal.x * 0.31 + normal.z * 0.17) % 1 + 1) % 1;
      vt.repeat.x = 0.16;
      vt.wrapS = THREE.RepeatWrapping;
      const view = mesh(new THREE.PlaneGeometry(WIN_W, wh), new THREE.MeshBasicMaterial({ map: vt }), full, c, SILL + wh / 2, -WALL_T / 2 + 0.01, false);
      view.receiveShadow = false;
      skyViews.push(vt);
    });
    mesh(B(length, 0.14, 0.04), M.base, full, 0, 0.07, WALL_T / 2 + 0.02);
    mesh(B(length, 0.06, WALL_T + 0.02), M.trim, full, 0, WALL_H + 0.03, 0);
    mesh(B(length, 0.45, WALL_T), M.wall, low, 0, 0.225, 0);
    mesh(B(length, 0.05, WALL_T + 0.02), M.trim, low, 0, 0.475, 0);
    low.visible = false;
    walls.push({ group: g, full, low, normal });
    return g;
  }
  const skyViews = [];
  buildWall({ length: roomW + WALL_T * 2, pos: new THREE.Vector3(XC, 0, ROOM.z0), rotY: 0, normal: new THREE.Vector3(0, 0, -1), windows: [-11, -5, 9, 15.2, 20.8].map((x) => x - XC) });
  // yon devorlar markazi ZC da: chap devorda lokal x = -(z - ZC), o'ng devorda lokal x = z - ZC, old devorda lokal x = -x
  buildWall({ length: roomD + WALL_T * 2, pos: new THREE.Vector3(ROOM.x0, 0, ZC), rotY: Math.PI / 2, normal: new THREE.Vector3(-1, 0, 0), windows: [-5.5, 0.8, 6.2, 11.6].map((z) => -(z - ZC)) });
  buildWall({ length: roomW + WALL_T * 2, pos: new THREE.Vector3(XC, 0, ROOM.z1), rotY: Math.PI, normal: new THREE.Vector3(0, 0, 1), windows: [-10, -3, 4, 10, 18].map((x) => -(x - XC)) });
  buildWall({ length: roomD + WALL_T * 2, pos: new THREE.Vector3(ROOM.x1, 0, ZC), rotY: -Math.PI / 2, normal: new THREE.Vector3(1, 0, 0), windows: [-2.5, 2.5, 7.5, 11.5].map((z) => z - ZC) });
  const camDirH = new THREE.Vector3();
  function updateWalls() {
    camDirH.copy(camera.position).sub(controls.target).setY(0).normalize();
    for (const w of walls) {
      const cut = w.normal.dot(camDirH) > 0.2;
      w.full.visible = !cut;
      w.low.visible = cut;
    }
  }

  // --- devordagi buyumlar: yozuv, kanban, soat ---
  const signTex = canvasTexture(1024, 192, (g, w, h, repo = "") => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#1b2333"); grad.addColorStop(1, "#263452");
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = "#e5c07b"; g.fillRect(0, h - 10, w, 10);
    g.font = "bold 78px sans-serif"; g.textBaseline = "middle"; g.fillStyle = "#ffffff";
    g.fillText("ISHONCH IT", 36, h / 2 - 4);
    g.font = "500 46px ui-monospace, monospace"; g.fillStyle = "#9fb3d1";
    g.fillText(repo ? `· ${repo}` : "", 520, h / 2);
  });
  const sign = mesh(new THREE.PlaneGeometry(4.4, 0.82), std("#ffffff", 0.5, 0, { map: signTex, emissive: "#ffffff", emissiveMap: signTex, emissiveIntensity: 0.35 }), scene, -1.4, 3.2, ROOM.z0 + WALL_T / 2 + 0.02, false);
  void sign;

  const KAN_COL = { waiting: ["KUTYAPTI", "#f2c94c"], busy: ["ISHLAYAPTI", "#8fd694"], idle: ["TAYYOR", "#cfd6e4"] };
  const kanbanTex = canvasTexture(768, 384, (g, w, h, agents = []) => {
    g.fillStyle = "#f7f5ef"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#9a958a"; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    const cols = ["waiting", "busy", "idle"];
    cols.forEach((k, ci) => {
      const x0 = 14 + ci * ((w - 28) / 3), cw = (w - 28) / 3;
      if (ci) { g.fillStyle = "#d4cfc2"; g.fillRect(x0 - 2, 14, 3, h - 28); }
      g.fillStyle = "#3b3f4a"; g.font = "bold 26px sans-serif"; g.textAlign = "center";
      g.fillText(KAN_COL[k][0], x0 + cw / 2, 46);
      const list = agents.filter((a) => (a.state === "off" ? "idle" : a.state) === k);
      list.slice(0, 8).forEach((a, i) => {
        const nx = x0 + 12 + (i % 2) * (cw / 2 - 4), ny = 66 + Math.floor(i / 2) * 76;
        g.save(); g.translate(nx + 50, ny + 30); g.rotate(((i * 37) % 9 - 4) * 0.012);
        g.fillStyle = "rgba(0,0,0,0.15)"; g.fillRect(-48, -26, 104, 64);
        g.fillStyle = KAN_COL[k][1]; g.fillRect(-52, -30, 104, 64);
        g.fillStyle = "#2a2a2a"; g.font = "bold 19px sans-serif"; g.textAlign = "center";
        g.fillText(shortOf(a.role), 0, 6);
        g.restore();
      });
    });
  });
  const kanban = new THREE.Group();
  kanban.position.set(3.4, 2.35, ROOM.z0 + WALL_T / 2 + 0.03);
  scene.add(kanban);
  mesh(B(3.5, 1.8, 0.05), M.alu, kanban, 0, 0, 0);
  mesh(new THREE.PlaneGeometry(3.36, 1.66), std("#ffffff", 0.8, 0, { map: kanbanTex }), kanban, 0, 0, 0.03, false);
  mesh(B(3.4, 0.05, 0.12), M.alu, kanban, 0, -0.93, 0.06);
  let kanbanKey = "";

  const clockTex = canvasTexture(256, 256, (g, w, h) => {
    const d = new Date();
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#fafaf7"; g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2); g.fill();
    g.lineWidth = 10; g.strokeStyle = "#2b2f38"; g.stroke();
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; g.fillStyle = "#2b2f38"; g.fillRect(128 + Math.sin(a) * 96 - 4, 128 - Math.cos(a) * 96 - 4, 8, 8); }
    const hand = (len, a, wdt, col) => { g.strokeStyle = col; g.lineWidth = wdt; g.lineCap = "round"; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.sin(a) * len, 128 - Math.cos(a) * len); g.stroke(); };
    hand(58, ((d.getHours() % 12) + d.getMinutes() / 60) * (Math.PI / 6), 9, "#1d1f24");
    hand(86, (d.getMinutes() + d.getSeconds() / 60) * (Math.PI / 30), 6, "#1d1f24");
    hand(92, d.getSeconds() * (Math.PI / 30), 2, "#e06c75");
  });
  const clock = mesh(new THREE.CircleGeometry(0.42, 40), std("#ffffff", 0.6, 0, { map: clockTex, transparent: true }), scene, 6.3, 3.25, ROOM.z0 + WALL_T / 2 + 0.02, false);
  void clock;

  // --- mebel ---
  let coffeeLed = null, lampShade = null;
  function plant(x, z, s = 1) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(s);
    scene.add(g);
    mesh(CY(0.24, 0.18, 0.42), M.pot, g, 0, 0.21, 0);
    mesh(CY(0.22, 0.22, 0.03), std("#3a2a1e", 1), g, 0, 0.41, 0);
    const r = rng(Math.round(x * 13 + z * 7));
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2, rad = 0.05 + r() * 0.22, hgt = 0.6 + r() * 0.75;
      const leaf = mesh(SP(0.16 + r() * 0.08, 10, 8), r() < 0.5 ? M.leaf : M.leaf2, g, Math.cos(a) * rad, hgt, Math.sin(a) * rad);
      leaf.scale.set(1, 0.55, 1.6);
      leaf.rotation.set(r() - 0.5, a, r() - 0.5);
    }
    return g;
  }

  function rug(x, z, w, d, c1, c2) {
    const tex = canvasTexture(512, Math.round(512 * d / w), (g, cw, ch) => drawRug(g, cw, ch, c1, c2));
    const m = mesh(new THREE.PlaneGeometry(w, d), std("#ffffff", 1, 0, { map: tex }), scene, x, 0.012, z, false);
    m.rotation.x = -Math.PI / 2;
  }

  // Team-lead kabineti: shisha devor, gilam, kitob javoni
  rug(-10.8, -5.6, 4.6, 3.2, "#6d3540", "#c9a66b");
  function glassWall(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(z1 - z0, x1 - x0);
    const g = new THREE.Group();
    g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    g.rotation.y = -ang;
    scene.add(g);
    const glass = mesh(B(len, 2.5, 0.04), M.glass, g, 0, 1.3, 0, false);
    glass.receiveShadow = false;
    glass.renderOrder = 2;
    mesh(B(len, 0.06, 0.08), M.alu, g, 0, 2.58, 0);
    mesh(B(len, 0.08, 0.08), M.alu, g, 0, 0.04, 0);
    const posts = Math.max(1, Math.round(len / 1.8));
    for (let i = 0; i <= posts; i++) mesh(B(0.06, 2.6, 0.08), M.alu, g, -len / 2 + (len * i) / posts, 1.3, 0);
    mesh(B(len, 0.25, 0.045), std("#ffffff", 0.9, 0, { transparent: true, opacity: 0.35 }), g, 0, 1.35, 0, false);
  }
  glassWall(-7.5, ROOM.z0, -7.5, -2);
  glassWall(ROOM.x0, -2, -9.8, -2);
  glassWall(-8.4, -2, -7.5, -2);
  {
    const shelf = new THREE.Group();
    shelf.position.set(-8.9, 0, ROOM.z0 + 0.38);
    scene.add(shelf);
    mesh(B(1.3, 2.1, 0.42), M.walnut, shelf, 0, 1.05, 0);
    const r = rng(5);
    for (let s = 0; s < 4; s++) {
      const y = 0.25 + s * 0.48;
      mesh(B(1.2, 0.03, 0.38), M.oak, shelf, 0, y, 0.03);
      let x = -0.55;
      while (x < 0.5) {
        const bw = 0.05 + r() * 0.07, bh = 0.26 + r() * 0.14;
        mesh(B(bw, bh, 0.28), std(`hsl(${Math.floor(r() * 360)}, 45%, ${35 + r() * 25}%)`, 0.8), shelf, x + bw / 2, y + 0.015 + bh / 2, 0.05);
        x += bw + 0.01;
      }
    }
  }

  // Oshxona: peshtaxta, kofe mashinasi, muzlatgich, kuler, stol
  {
    mesh(B(0.7, 0.88, 3.6), M.white, scene, -13.45, 0.44, 6.1);
    mesh(B(0.76, 0.05, 3.66), M.stone, scene, -13.45, 0.905, 6.1);
    const cm = new THREE.Group();
    cm.position.set(-13.55, 0.93, 5.3);
    scene.add(cm);
    mesh(RB(0.38, 0.48, 0.36, 0.04), M.black, cm, 0, 0.24, 0);
    mesh(B(0.2, 0.05, 0.12), M.steel, cm, 0.1, 0.12, 0);
    coffeeLed = mesh(SP(0.025, 8, 6), new THREE.MeshStandardMaterial({ color: "#3cff6a", emissive: "#3cff6a", emissiveIntensity: 2 }), cm, 0.19, 0.38, 0.1, false);
    for (let i = 0; i < 3; i++) mesh(CY(0.045, 0.04, 0.1, 12), M.white, scene, -13.5, 0.98, 6.0 + i * 0.16);
    mesh(RB(0.8, 1.95, 0.78, 0.05), M.steel, scene, -13.45, 0.975, 8.45);
    mesh(B(0.03, 0.6, 0.04), M.metal, scene, -13.03, 1.3, 8.15);
    mesh(CY(0.17, 0.17, 0.9), M.white, scene, -13.4, 0.45, 3.7);
    mesh(CY(0.15, 0.15, 0.42), std("#7ec8f0", 0.1, 0, { transparent: true, opacity: 0.55 }), scene, -13.4, 1.12, 3.7);
    mesh(CY(0.5, 0.5, 0.04, 32), M.oak, scene, -10.8, 0.74, 6.6);
    mesh(CY(0.05, 0.05, 0.72), M.metal, scene, -10.8, 0.36, 6.6);
    mesh(CY(0.3, 0.3, 0.03, 24), M.metal, scene, -10.8, 0.015, 6.6);
    for (const [sx, sz] of [[-10.2, 7.2], [-11.4, 7.3]]) {
      mesh(CY(0.2, 0.2, 0.05, 20), M.fabric, scene, sx, 0.62, sz);
      mesh(CY(0.03, 0.03, 0.6), M.metal, scene, sx, 0.3, sz);
      mesh(CY(0.18, 0.18, 0.02, 16), M.metal, scene, sx, 0.01, sz);
    }
  }

  // Dam olish burchagi (old-chap): divan, jurnal stoli, torsher
  rug(-11.0, 12.1, 4.4, 2.6, "#2f3f55", "#8fa6bd");
  {
    const sofa = new THREE.Group();
    sofa.position.set(-11.0, 0, 13.0);
    scene.add(sofa);
    mesh(RB(3.0, 0.42, 0.9, 0.08), M.fabric, sofa, 0, 0.27, 0);
    mesh(RB(3.0, 0.62, 0.24, 0.08), M.fabric, sofa, 0, 0.7, 0.36);
    for (const ax of [-1.45, 1.45]) mesh(RB(0.24, 0.58, 0.9, 0.08), M.fabric, sofa, ax, 0.42, 0);
    for (const cx of [-0.7, 0.7]) mesh(RB(1.36, 0.14, 0.72, 0.06), std("#4d8589", 0.95), sofa, cx, 0.53, -0.05);
    mesh(RB(1.3, 0.06, 0.6, 0.02), M.walnut, scene, -11.0, 0.42, 11.7);
    for (const [lx, lz] of [[-0.58, -0.25], [0.58, -0.25], [-0.58, 0.25], [0.58, 0.25]]) mesh(CY(0.025, 0.025, 0.4, 8), M.metal, scene, -11.0 + lx, 0.2, 11.7 + lz);
    mesh(CY(0.025, 0.025, 1.7, 8), M.metal, scene, -13.4, 0.85, 13.0);
    lampShade = mesh(new THREE.CylinderGeometry(0.17, 0.26, 0.32, 20, 1, true), std("#f3e6c8", 0.8, 0, { emissive: "#ffcf7a", emissiveIntensity: 0, side: THREE.DoubleSide }), scene, -13.4, 1.75, 13.0);
    mesh(CY(0.2, 0.2, 0.03, 16), M.metal, scene, -13.4, 0.015, 13.0);
  }

  // --- O'yinxona: shisha devor (eshik B yo'lagi ro'parasida), TV + konsol divani, arkada, puflar ---
  glassWall(GAME_X, ROOM.z0, GAME_X, DOOR.z0);
  glassWall(GAME_X, DOOR.z1, GAME_X, ROOM.z1);
  mesh(B(0.1, 0.3, DOOR.z1 - DOOR.z0 + 0.1), M.alu, scene, GAME_X, 2.6, (DOOR.z0 + DOOR.z1) / 2);
  const gameSignTex = canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = "#1b1f2e"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#c678dd"; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#ffffff"; g.font = "bold 62px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("🎮 O'YINXONA", w / 2, h / 2 + 3);
  });
  const gameSign = mesh(new THREE.PlaneGeometry(1.9, 0.48), std("#ffffff", 0.5, 0, { map: gameSignTex, emissive: "#ffffff", emissiveMap: gameSignTex, emissiveIntensity: 0.6, side: THREE.DoubleSide }), scene, GAME_X, 3.05, (DOOR.z0 + DOOR.z1) / 2, false);
  gameSign.rotation.y = Math.PI / 2;
  rug(18, -6.4, 5.2, 3.6, "#3b2f55", "#c678dd");
  rug(18, 10.2, 5.6, 4.0, "#2f4f4f", "#8fbcbc");
  // televizor (konsol o'yini ko'rsatiladi)
  const tvPlay = { game: "football", on: false };   // televizorda — futbol
  const tvTex = canvasTexture(512, 288, (g, w, h, t = 0) => {
    if (!tvPlay.on) { g.fillStyle = "#07080c"; g.fillRect(0, 0, w, h); g.fillStyle = "#2a2f3a"; g.font = "bold 28px sans-serif"; g.textAlign = "center"; g.fillText("🎮 PRESS START", w / 2, h / 2); return; }
    drawGame(g, w, h, t, tvPlay.game);
  });
  mesh(RB(TV.w + 0.12, TV.h + 0.12, 0.08, 0.02), M.black, scene, TV.x, TV.y, TV.z);
  mesh(new THREE.PlaneGeometry(TV.w, TV.h), new THREE.MeshStandardMaterial({ color: "#ffffff", map: tvTex, emissive: "#ffffff", emissiveMap: tvTex, emissiveIntensity: 0.9, roughness: 0.3 }), scene, TV.x, TV.y, TV.z + 0.045, false);
  mesh(RB(2.6, 0.45, 0.45, 0.04), M.walnut, scene, TV.x, 0.23, TV.z + 0.3);
  mesh(RB(0.36, 0.08, 0.26, 0.02), M.white, scene, TV.x + 0.6, 0.5, TV.z + 0.3);
  {
    const sofa = new THREE.Group();
    sofa.position.set(18, 0, -5.8);
    scene.add(sofa);
    const fab = std("#5b4b8a", 0.95);
    mesh(RB(3.0, 0.42, 0.9, 0.08), fab, sofa, 0, 0.27, 0);
    mesh(RB(3.0, 0.62, 0.24, 0.08), fab, sofa, 0, 0.7, 0.36);
    for (const ax of [-1.45, 1.45]) mesh(RB(0.24, 0.58, 0.9, 0.08), fab, sofa, ax, 0.42, 0);
    for (const cx of [-0.7, 0.7]) mesh(RB(1.36, 0.14, 0.72, 0.06), std("#6f5fa0", 0.95), sofa, cx, 0.53, -0.05);
  }
  // arkada avtomati (doim "attract" rejimida)
  const arcadeTex = canvasTexture(128, 160, (g, w, h, t = 0) => drawGame(g, w, h, t, "breakout"));
  {
    const ar = new THREE.Group();
    ar.position.set(21.3, 0, -3.0);
    ar.rotation.y = -Math.PI / 2;
    scene.add(ar);
    mesh(RB(0.9, 1.9, 0.8, 0.03), std("#1e2a5a", 0.6), ar, 0, 0.95, 0);
    mesh(B(0.8, 0.12, 0.4), std("#e06c75", 0.6), ar, 0, 0.95, 0.4);
    const scr = mesh(new THREE.PlaneGeometry(0.62, 0.62), new THREE.MeshStandardMaterial({ color: "#fff", map: arcadeTex, emissive: "#fff", emissiveMap: arcadeTex, emissiveIntensity: 1 }), ar, 0, 1.45, 0.41, false);
    scr.rotation.x = -0.15;
    mesh(B(0.84, 0.2, 0.06), new THREE.MeshStandardMaterial({ color: "#c678dd", emissive: "#c678dd", emissiveIntensity: 1.2 }), ar, 0, 1.86, 0.37, false);
  }
  // puflar (bean bag)
  [[16.6, 10.6, "#e5c07b"], [18.2, 11.4, "#61afef"], [19.6, 10.2, "#e06c75"]].forEach(([bx, bz, c]) => {
    const bag = mesh(SP(0.55, 18, 12), std(c, 0.95), scene, bx, 0.3, bz);
    bag.scale.set(1, 0.55, 1);
  });

  // Ping-pong zonasi: stol, to'r, to'p (bo'sh xodimlar juft bo'lib o'ynaydi)
  rug(PONG.x, PONG.z, PONG.len + 2.6, PONG.wid + 1.2, "#3c4a3a", "#9fb38f");
  {
    const g = new THREE.Group();
    g.position.set(PONG.x, 0, PONG.z);
    scene.add(g);
    const lineM = std("#f4f4f4", 0.6);
    mesh(B(PONG.len, 0.05, PONG.wid), std("#1d5b86", 0.45), g, 0, PONG.top, 0);
    mesh(B(PONG.len, 0.052, 0.03), lineM, g, 0, PONG.top + 0.001, 0, false);
    for (const [w, d, x, z] of [[PONG.len, 0.04, 0, PONG.wid / 2 - 0.02], [PONG.len, 0.04, 0, -PONG.wid / 2 + 0.02], [0.04, PONG.wid, PONG.len / 2 - 0.02, 0], [0.04, PONG.wid, -PONG.len / 2 + 0.02, 0]]) {
      mesh(B(w, 0.052, d), lineM, g, x, PONG.top + 0.001, z, false);
    }
    mesh(B(0.02, 0.16, PONG.wid + 0.2), std("#e8e8e8", 0.9, 0, { transparent: true, opacity: 0.8 }), g, 0, PONG.top + 0.1, 0, false);
    for (const nz of [-PONG.wid / 2 - 0.1, PONG.wid / 2 + 0.1]) mesh(CY(0.02, 0.02, 0.2, 8), M.metal, g, 0, PONG.top + 0.08, nz);
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) mesh(B(0.06, PONG.top, 0.06), M.metal, g, lx * (PONG.len / 2 - 0.3), PONG.top / 2, lz * (PONG.wid / 2 - 0.2));
  }
  const pongBall = mesh(SP(0.06, 12, 10), std("#ffffff", 0.3, 0, { emissive: "#ffffff", emissiveIntensity: 0.3 }), scene, PONG.x, 1, PONG.z);
  pongBall.visible = false;
  let pongT = 0, pongSeg = -1;
  const pongFrom = new THREE.Vector3(), _pongB = new THREE.Vector3();

  [[-13.4, -8.4], [-7.95, -8.45], [1.5, -8.5], [13.4, -2.6], [-8.3, 13.1], [13.4, 13.0], [13.4, 6.6], [21.4, -8.4], [21.4, 13.0], [14.6, 13.0], [14.6, -8.4], [21.4, 4.4], [-13.3, 1.6], [-13.4, 9.7]].forEach(([x, z], i) => plant(x, z, 0.9 + (i % 3) * 0.12));

  // --- server shkaflari (runner servislari) ---
  const rackGroup = new THREE.Group();
  scene.add(rackGroup);
  const rackLeds = [];
  for (const [ci, rz] of [[0, -7.95], [1, -6.85]].map(([i, z]) => [i, z])) {
    const cab = new THREE.Group();
    cab.position.set(13.3, 0, rz);
    rackGroup.add(cab);
    const body = mesh(RB(1.0, 2.2, 0.95, 0.03), M.black, cab, 0, 1.1, 0);
    body.userData.rack = true;
    for (let u = 0; u < 8; u++) {
      const y = 0.32 + u * 0.23;
      mesh(B(0.04, 0.18, 0.8), std("#2a2e37", 0.5, 0.4), cab, -0.5, y, 0).userData.rack = true;
      const ledStatus = mesh(B(0.03, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: "#222", emissive: "#000", emissiveIntensity: 2 }), cab, -0.53, y + 0.03, 0.28, false);
      const ledAct = mesh(B(0.03, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: "#222", emissive: "#000", emissiveIntensity: 2 }), cab, -0.53, y + 0.03, 0.2, false);
      for (let k = 0; k < 4; k++) mesh(B(0.02, 0.1, 0.06), M.metal, cab, -0.53, y, -0.25 + k * 0.08, false);
      rackLeds[ci * 8 + u] = { ledStatus, ledAct, phase: Math.random() * 6 };
    }
  }
  const RACK_LABEL_POS = new THREE.Vector3(13.3, 2.55, -7.4);
  let services = [];

  // --- stollar ---
  const desks = new Map();
  for (const [key, seat] of Object.entries(ALL_SEATS)) desks.set(key, makeDesk(key, seat));

  function makeDesk(key, seat) {
    const g = new THREE.Group();
    g.position.set(seat.x, 0, seat.z);
    scene.add(g);
    const w = seat.boss ? 2.8 : 2.4, d = seat.boss ? 1.25 : 1.1;
    const parts = [];
    contactShadow(g, w + 0.6, d + 0.6, 0.32);
    parts.push(mesh(RB(w, 0.06, d, 0.02), seat.boss ? M.walnut : M.oak, g, 0, 0.75, 0));
    for (const sx of [-1, 1]) parts.push(mesh(B(0.05, 0.72, d - 0.12), M.metal, g, sx * (w / 2 - 0.12), 0.36, 0));
    parts.push(mesh(B(w - 0.3, 0.32, 0.03), seat.boss ? M.walnut : M.metal, g, 0, 0.52, -d / 2 + 0.1));
    // monitor (ekrani xodimga qaragan — kamera ham yelka ortidan ko'radi)
    const lines = codeLines(Math.round(seat.x * 31 + seat.z * 17 + 99));
    const play = { game: "csgo" };   // hozir qaysi o'yin o'ynalyapti (har safar tasodifiy tanlanadi)
    const screenTex = canvasTexture(256, 150, (gg, cw, ch, st = "off", t = 0, accent = "#61afef") => drawScreen(gg, cw, ch, st, t, lines, accent, play.game));
    const screenMat = new THREE.MeshStandardMaterial({ color: "#ffffff", map: screenTex, emissive: "#ffffff", emissiveMap: screenTex, emissiveIntensity: 0, roughness: 0.25 });
    const monitors = seat.boss ? [[-0.55, 0.25], [0.55, -0.25]] : [[0, 0]];
    for (const [mx, rot] of monitors) {
      const mon = new THREE.Group();
      mon.position.set(mx, 0.78, -0.28);
      mon.rotation.y = rot;
      g.add(mon);
      parts.push(mesh(RB(0.34, 0.02, 0.22, 0.01), M.black, mon, 0, 0.01, 0));
      parts.push(mesh(CY(0.025, 0.03, 0.34, 10), M.black, mon, 0, 0.18, -0.04));
      parts.push(mesh(RB(1.02, 0.62, 0.05, 0.015), M.black, mon, 0, 0.44, -0.02));
      const scr = mesh(new THREE.PlaneGeometry(0.96, 0.56), screenMat, mon, 0, 0.44, 0.006, false);
      parts.push(scr);
    }
    parts.push(mesh(RB(0.5, 0.025, 0.16, 0.01), M.black, g, 0, 0.79, 0.14));
    parts.push(mesh(RB(0.07, 0.025, 0.11, 0.012), M.black, g, 0.4, 0.79, 0.16));
    const papers = mesh(B(0.3, 0.01, 0.4), M.paper, g, w / 2 - 0.35, 0.785, 0.02);
    papers.rotation.y = 0.2;
    parts.push(papers);
    // stul
    const chair = new THREE.Group();
    chair.position.set(0, 0, CHAIR_DZ);
    g.add(chair);
    contactShadow(chair, 0.95, 0.95, 0.3);
    for (let i = 0; i < 5; i++) {
      const leg = mesh(B(0.05, 0.04, 0.32), M.metal, chair, 0, 0.06, 0);
      leg.rotation.y = (i / 5) * Math.PI * 2;
      leg.translateZ(0.16);
      parts.push(leg);
    }
    parts.push(mesh(CY(0.03, 0.03, 0.36, 10), M.metal, chair, 0, 0.26, 0));
    parts.push(mesh(RB(0.56, 0.09, 0.52, 0.04), seat.boss ? std("#3b2a22", 0.6) : M.chair, chair, 0, 0.47, 0));
    parts.push(mesh(RB(0.52, seat.boss ? 0.8 : 0.62, 0.07, 0.03), seat.boss ? std("#3b2a22", 0.6) : M.chair, chair, 0, seat.boss ? 0.97 : 0.88, 0.27));
    for (const ax of [-0.29, 0.29]) parts.push(mesh(B(0.05, 0.04, 0.32), M.metal, chair, ax, 0.66, 0.02));
    // tanlash halqasi (hover / ochiq / kutyapti)
    const ring = mesh(new THREE.RingGeometry(1.15, 1.32, 56), new THREE.MeshBasicMaterial({ color: "#e5c07b", transparent: true, opacity: 0, depthWrite: false }), g, 0, 0.02, 0.45, false);
    ring.rotation.x = -Math.PI / 2;
    ring.receiveShadow = false;
    return { key, seat, g, parts, screenTex, screenMat, ring, play, occupant: null, screenState: "off", accent: "#61afef" };
  }

  // --- xodimlar ---
  function makePerson(look, shirtColor) {
    const skinM = std(look.skin, 0.6), shirtM = std(shirtColor, 0.85), pantsM = std(look.pants, 0.9), hairM = std(look.hair, 0.95), shoeM = std("#1d1d22", 0.6);
    const root = new THREE.Group();
    const P = { root, shirtM };
    for (const [side, sx] of [["L", -0.12], ["R", 0.12]]) {
      const hip = joint(root, sx, 0, 0);
      mesh(CAP(0.1, 0.3), pantsM, hip, 0, -0.24, 0);
      const knee = joint(hip, 0, -0.47, 0);
      mesh(CAP(0.088, 0.28), pantsM, knee, 0, -0.22, 0);
      mesh(RB(0.17, 0.09, 0.3, 0.035), shoeM, knee, 0, -0.47, 0.06);
      P["hip" + side] = hip;
      P["knee" + side] = knee;
    }
    mesh(RB(0.5, 0.22, 0.3, 0.09), pantsM, root, 0, 0, 0);
    const spine = joint(root, 0, 0.04, 0);
    P.spine = spine;
    mesh(CAP(0.24, 0.32), shirtM, spine, 0, 0.36, 0).scale.set(1.08, 1, 0.72);
    for (const [side, sx] of [["L", -0.33], ["R", 0.33]]) {
      const sh = joint(spine, sx, 0.6, 0);
      mesh(CAP(0.08, 0.22), shirtM, sh, 0, -0.17, 0);
      const el = joint(sh, 0, -0.36, 0);
      mesh(CAP(0.068, 0.2), shirtM, el, 0, -0.14, 0);
      const hand = joint(el, 0, -0.32, 0);
      // kaft (ichi -z tomonda), 4 barmoq va bosh barmoq — har biri bukiladigan bo'g'in
      mesh(SP(0.045, 10, 8), skinM, hand, 0, 0, 0, false);
      mesh(RB(0.105, 0.1, 0.045, 0.02), skinM, hand, 0, -0.055, 0, false);
      const fingers = [];
      for (let i = 0; i < 4; i++) {
        const f = joint(hand, (i - 1.5) * 0.026, -0.1, 0);
        mesh(CAP(0.0125, 0.05 - Math.abs(i - 1.5) * 0.008), skinM, f, 0, -0.035, 0, false);
        fingers.push(f);
      }
      const thumb = joint(hand, sx < 0 ? 0.055 : -0.055, -0.045, -0.012);
      thumb.rotation.z = sx < 0 ? 0.7 : -0.7;
      mesh(CAP(0.014, 0.04), skinM, thumb, 0, -0.03, 0, false);
      P["fingers" + side] = fingers;
      P["thumb" + side] = thumb;
      P["sh" + side] = sh;
      P["el" + side] = el;
      P["hand" + side] = hand;
    }
    const neck = joint(spine, 0, 0.7, 0);
    P.neck = neck;
    mesh(CY(0.08, 0.09, 0.16, 12), skinM, neck, 0, 0.05, 0);
    const head = joint(neck, 0, 0.28, 0);
    P.head = head;
    mesh(SP(0.22, 24, 18), skinM, head, 0, 0, 0).scale.set(1, 1.08, 1);
    for (const ex of [-0.08, 0.08]) mesh(SP(0.026, 8, 6), std("#1a1a1a", 0.3), head, ex, 0.03, 0.2, false);
    for (const ex of [-0.215, 0.215]) mesh(SP(0.05, 8, 6), skinM, head, ex, 0, 0, false);
    mesh(SP(0.03, 8, 6), skinM, head, 0, -0.02, 0.22, false);
    const cap = mesh(new THREE.SphereGeometry(0.235, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, head, 0, 0.02, -0.01);
    cap.rotation.x = -0.35;
    if (look.style === "long") mesh(RB(0.44, 0.5, 0.14, 0.06), hairM, head, 0, -0.2, -0.13);
    if (look.style === "bun") mesh(SP(0.1, 12, 10), hairM, head, 0, 0.18, -0.2);
    const acc = look.acc || [];
    if (acc.includes("tie")) mesh(B(0.07, 0.3, 0.02), std("#a33a3a", 0.6), spine, 0, 0.42, 0.18);
    if (acc.includes("beard")) mesh(RB(0.3, 0.14, 0.12, 0.05), hairM, head, 0, -0.13, 0.15);
    if (acc.includes("glasses")) {
      const gm = std("#1b1b1b", 0.3, 0.5);
      for (const gx of [-0.08, 0.08]) mesh(new THREE.TorusGeometry(0.055, 0.012, 8, 18), gm, head, gx, 0.03, 0.215, false);
      mesh(B(0.05, 0.012, 0.012), gm, head, 0, 0.035, 0.22, false);
    }
    if (acc.includes("headphones")) {
      const hm = std("#2a2a30", 0.4, 0.3);
      mesh(new THREE.TorusGeometry(0.245, 0.025, 8, 24, Math.PI), hm, head, 0, 0.02, 0);
      for (const hx of [-0.235, 0.235]) mesh(CY(0.075, 0.075, 0.07, 16), hm, head, hx, 0, 0).rotation.z = Math.PI / 2;
    }
    if (acc.includes("cap")) {
      const cm = std("#d06a2c", 0.8);
      mesh(CY(0.235, 0.24, 0.14, 24), cm, head, 0, 0.13, 0);
      mesh(B(0.3, 0.025, 0.2), cm, head, 0, 0.07, 0.22);
    }
    if (acc.includes("headband")) mesh(new THREE.TorusGeometry(0.226, 0.028, 8, 28), std("#d33a3a", 0.7), head, 0, 0.07, 0).rotation.x = Math.PI / 2;
    if (acc.includes("hood")) mesh(SP(0.27, 20, 14), std(new THREE.Color(shirtColor).multiplyScalar(0.7), 0.9), head, 0, -0.04, -0.09).scale.set(1, 1, 0.85);
    if (acc.includes("clipboard")) {
      P.clipboard = new THREE.Group();
      P.handL.add(P.clipboard);
      mesh(B(0.2, 0.02, 0.28), std("#8a5a2b", 0.7), P.clipboard, 0.02, -0.05, 0.1);
      mesh(B(0.17, 0.022, 0.22), M.paper, P.clipboard, 0.02, -0.04, 0.11, false);
    }
    P.paddle = new THREE.Group();
    P.paddle.position.set(0, -0.06, -0.035);
    P.handR.add(P.paddle);
    mesh(CY(0.025, 0.025, 0.14, 8), std("#8a5a2b", 0.7), P.paddle, 0, -0.06, 0.02);
    const blade = mesh(CY(0.13, 0.13, 0.025, 20), std("#c62828", 0.6), P.paddle, 0, -0.2, 0.04);
    P.blade = blade;
    blade.rotation.x = Math.PI / 2;
    P.paddle.visible = false;
    P.pad = mesh(RB(0.22, 0.05, 0.12, 0.02), std("#22252b", 0.5), P.handR, -0.1, -0.03, 0.06);
    P.pad.visible = false;
    P.mug = new THREE.Group();
    P.mug.position.set(0, -0.06, -0.03);
    P.handR.add(P.mug);
    // qo'l dastasidan ushlaydi; har kadrda tik holatga keltiriladi (stepEntity)
    mesh(CY(0.06, 0.055, 0.13, 14), M.white, P.mug, 0, 0, 0.085);
    mesh(new THREE.TorusGeometry(0.035, 0.01, 6, 12), M.white, P.mug, 0, 0, 0.02, false).rotation.y = Math.PI / 2;
    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return P;
  }

  // Yordamchi (subagent) — kichik robot, stol yonida suzib turadi
  function makeRobot(color) {
    const g = new THREE.Group();
    const inner = joint(g);
    const body = std("#e9edf2", 0.35, 0.3);
    const glow = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 });
    mesh(CAP(0.14, 0.16), body, inner, 0, 0.42, 0);
    mesh(SP(0.15, 16, 12), body, inner, 0, 0.72, 0);
    mesh(RB(0.22, 0.07, 0.08, 0.02), glow, inner, 0, 0.73, 0.11, false);
    mesh(CY(0.012, 0.012, 0.14, 6), body, inner, 0, 0.92, 0);
    mesh(SP(0.035, 8, 6), glow, inner, 0, 1.0, 0, false);
    mesh(new THREE.TorusGeometry(0.15, 0.02, 8, 20), glow, inner, 0, 0.42, 0, false).rotation.x = Math.PI / 2;
    const shadow = mesh(new THREE.CircleGeometry(0.22, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }), g, 0, 0.015, 0, false);
    shadow.rotation.x = -Math.PI / 2;
    shadow.receiveShadow = false;
    return { g, inner };
  }

  function labelEl(cls, text) {
    const e = document.createElement("div");
    e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const ents = new Map();      // rol -> xodim obyekti
  const pickables = [];
  let curSess = null;
  let office = null;
  const envelopes = [];

  // Asosiy rollar o'z stolida; ikkinchi nusxa asl xodimga eng yaqin bo'sh stolda; yangi rollar — C/D qatorlarda.
  // Eski ro'yxatdagi noma'lum rollar (coder, tester...) avval asosiy stollarni egallaydi.
  function assignSeats(agents) {
    const map = {}, taken = new Set();
    for (const a of agents) {
      const k = ROLES.ALIAS[a.role] || a.role;
      if (SEATS[k] && !taken.has(k)) { map[a.role] = k; taken.add(k); }
    }
    const freeKeys = (keys) => keys.filter((k) => !taken.has(k));
    const extras = Object.keys(ALL_SEATS).filter((k) => k.startsWith("extra-"));
    // ikkinchi nusxalar birinchi navbatda (asl xodimga yaqin joy ularga), keyin yangi rollar
    const order = [...agents].sort((p, q) => (splitRole(q.role).n > 1) - (splitRole(p.role).n > 1));
    for (const a of order) {
      if (map[a.role]) continue;
      const { base, n } = splitRole(ROLES.ALIAS[a.role] || a.role);
      const near = n > 1 ? SEATS[base] : null;
      const pool = near ? freeKeys(extras).concat(freeKeys(Object.keys(SEATS))) : freeKeys(Object.keys(SEATS)).concat(freeKeys(extras));
      if (near) pool.sort((p, q) => Math.hypot(ALL_SEATS[p].x - near.x, ALL_SEATS[p].z - near.z) - Math.hypot(ALL_SEATS[q].x - near.x, ALL_SEATS[q].z - near.z));
      if (!pool.length) continue;
      map[a.role] = pool[0];
      taken.add(pool[0]);
    }
    return map;
  }

  // rang UI'dan tayyor hex ko'rinishida keladi (core/roles.js colorOf)
  function colorOf(a) {
    return a.color || "#8899aa";
  }

  // Haqiqiy odam (humans.js) — eski geometrik odam bilan bir xil interfeys (root, shirtM, paddle, mug, ...)
  let kit = null;
  function makeHumanPerson(look, shirt, role) {
    const H = makeHuman(kit, look, shirt, hashStr(role));
    const P = H;
    P.shirtM = { color: H.shirt };
    P.handR = H.bones.hand_r;
    P.handL = H.bones.hand_l;
    // qo'ldagi buyumlar (T-pozada kaft markaziga biriktiriladi)
    P.mug = new THREE.Group();
    mesh(CY(0.042, 0.038, 0.1, 14), M.white, P.mug, 0, 0, 0.05);
    mesh(new THREE.TorusGeometry(0.025, 0.008, 6, 12), M.white, P.mug, 0, 0, 0.004, false).rotation.y = Math.PI / 2;
    H.attach("hand_r", P.mug, -0.79, 1.40, -0.02);
    P.paddle = new THREE.Group();
    mesh(CY(0.016, 0.016, 0.11, 8), std("#8a5a2b", 0.7), P.paddle, 0, -0.03, 0);
    P.blade = mesh(CY(0.085, 0.085, 0.018, 20), std("#c62828", 0.6), P.paddle, 0, -0.15, 0);
    P.blade.rotation.x = Math.PI / 2;
    H.attach("hand_r", P.paddle, -0.78, 1.43, -0.05);
    P.paddle.rotateZ(-Math.PI / 2);
    P.pad = mesh(RB(0.16, 0.035, 0.09, 0.015), std("#22252b", 0.5), null);
    H.attach("hand_r", P.pad, -0.79, 1.40, -0.04);
    if ((look.acc || []).includes("clipboard")) {
      P.clipboard = new THREE.Group();
      mesh(B(0.2, 0.012, 0.28), std("#8a5a2b", 0.7), P.clipboard, 0, 0, 0);
      mesh(B(0.17, 0.014, 0.22), M.paper, P.clipboard, 0, 0.002, 0.01, false);
      H.attach("hand_l", P.clipboard, 0.8, 1.40, -0.02);
    }
    for (const o of [P.mug, P.paddle, P.pad]) o.visible = false;
    // aksessuarlar boshga/ko'krakka
    const acc = look.acc || [];
    if (acc.includes("glasses")) {
      const g = new THREE.Group(), gm = std("#1b1b1b", 0.3, 0.5);
      for (const gx of [-0.033, 0.033]) mesh(new THREE.TorusGeometry(0.024, 0.0045, 8, 18), gm, g, gx, 0, 0, false);
      mesh(B(0.02, 0.005, 0.005), gm, g, 0, 0.002, 0, false);
      H.attach("Head", g, 0, 1.676, 0.098);
    }
    if (acc.includes("headphones")) {
      const g = new THREE.Group(), hm = std("#2a2a30", 0.4, 0.3);
      mesh(new THREE.TorusGeometry(0.102, 0.012, 8, 24, Math.PI), hm, g, 0, 0, 0);
      for (const hx of [-0.1, 0.1]) mesh(CY(0.036, 0.036, 0.03, 16), hm, g, hx, 0, 0).rotation.z = Math.PI / 2;
      H.attach("Head", g, 0, 1.665, -0.005);
    }
    if (acc.includes("tie")) H.attach("spine_03", mesh(B(0.055, 0.3, 0.01), std("#a33a3a", 0.6), null), 0, 1.24, 0.128);
    if (acc.includes("headband")) { const r = mesh(new THREE.TorusGeometry(0.098, 0.012, 8, 28), std("#d33a3a", 0.7), null); r.rotation.x = Math.PI / 2; H.attach("Head", r, 0, 1.72, -0.005); }
    if (acc.includes("cap")) {
      const g = new THREE.Group(), cm = std("#d06a2c", 0.8);
      mesh(new THREE.SphereGeometry(0.106, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), cm, g, 0, 0, 0);
      mesh(B(0.17, 0.012, 0.1), cm, g, 0, 0.005, 0.12);
      H.attach("Head", g, 0, 1.72, -0.01);
    }
    // bosish uchun ko'rinmas "qobiq" (skinned mesh'ni har hover'da raycast qilish qimmat)
    const proxy = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.2, 4, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    proxy.position.y = 0.9;
    proxy.userData.pickProxy = true;
    H.root.add(proxy);
    return P;
  }

  function createEntity(a, deskKey) {
    const desk = desks.get(deskKey);
    const look = lookFor(a.role, ROLES.ALIAS);
    const color = colorOf(a);
    const person = kit ? makeHumanPerson(look, color, a.role) : makePerson(look, color);
    scene.add(person.root);
    const e = {
      role: a.role, desk, person, color, mode: "seat", state: a.state, helpers: [], phase: Math.random() * 10,
      nextBreak: now() + 30 + Math.random() * 90, trip: null, path: null, pathI: 0, spot: null, dwellUntil: 0, lastMsg: "",
      seatPos: new THREE.Vector3(desk.seat.x, person.human ? 0 : SIT_Y, desk.seat.z + CHAIR_DZ),
    };
    person.root.position.copy(e.seatPos);
    person.root.rotation.y = Math.PI;
    e.blob = contactShadow(scene, 0.9, 0.9, 0.3, e.seatPos.x, e.seatPos.z);
    e.labelY = 1.5;   // yorliq (UI bergan el) shu balandlikda; odam o'tirgan/turganiga qarab stepHuman o'zgartiradi
    const pick = (o) => { if (o.isMesh && (!person.human || o.userData.pickProxy)) { o.userData.role = a.role; pickables.push(o); } };
    person.root.traverse(pick);
    desk.parts.forEach(pick);
    desk.occupant = e;
    ents.set(a.role, e);
    placeLabel(a.role);   // ents'ga qo'shilgandan keyin (aks holda yorliq topilmaydi)
    return e;
  }

  function removeEntity(e) {
    const lab = labels.get(e.role);
    if (lab && lab.obj.parent === e.person.root) e.person.root.remove(lab.obj);
    if (lab) lab.obj.visible = false;
    const drop = new Set();
    e.person.root.traverse((o) => drop.add(o));
    e.desk.parts.forEach((o) => drop.add(o));
    for (let i = pickables.length - 1; i >= 0; i--) if (drop.has(pickables[i])) pickables.splice(i, 1);
    e.person.root.removeFromParent();
    if (e.blob) e.blob.removeFromParent();
    e.person.root.traverse((o) => o.dispatchEvent({ type: "removed" }));
    for (const h of e.helpers) h.g.removeFromParent(), h.label.removeFromParent();
    if (e.spot) e.spot.taken = null;
    e.desk.occupant = null;
    setScreen(e.desk, "off");
    ents.delete(e.role);
  }

  function openRole(role) {
    emit("select", { kind: "agent", role });
  }

  // --- yorliqlar: DOM elementni UI yaratadi, sahna faqat joylashtiradi (attachLabel/detachLabel) ---
  const labels = new Map();   // key (role | 'rack') -> { el, obj, anchor, offsetY }
  function placeLabel(key) {
    const lab = labels.get(key);
    if (!lab) return;
    if (key === "rack") {
      lab.obj.position.copy(RACK_LABEL_POS);
      if (lab.offsetY) lab.obj.position.y += lab.offsetY;
      if (lab.obj.parent !== scene) scene.add(lab.obj);
      lab.obj.visible = true;
      return;
    }
    const e = ents.get(key);
    if (!e) { lab.obj.removeFromParent(); lab.obj.visible = false; return; }
    lab.obj.position.set(0, (e.labelY || 1.5) + (lab.offsetY || 0), 0);
    if (lab.obj.parent !== e.person.root) e.person.root.add(lab.obj);
    lab.obj.visible = true;
  }
  function attachLabel(key, el, { anchor = "head", offsetY = 0 } = {}) {
    detachLabel(key);
    const obj = new CSS2DObject(el);
    labels.set(key, { el, obj, anchor, offsetY });
    placeLabel(key);
    invalidate();
  }
  function detachLabel(key) {
    const lab = labels.get(key);
    if (!lab) return;
    labels.delete(key);
    lab.obj.removeFromParent();
    lab.el.remove();
    invalidate();
  }

  // --- yurish: stol → yo'lak → oshxona/divan va qaytish ---
  function exitPoints(seat) {
    const chairZ = seat.z + CHAIR_DZ;
    if (seat.row === "TL") return [[-9.1, chairZ], [-9.1, CORR.A]];
    const sx = seat.x + (seat.x > 10 ? -2 : 2);
    return [[sx, chairZ], [sx, CORR[ROW_CORR[seat.row]]]];
  }
  function corridorPath(c1, x1, c2, x2) {
    if (c1 === c2) return [[x2, CORR[c2]]];
    const cx = CONNECT_X.reduce((best, x) => (Math.abs(x - x1) + Math.abs(x - x2) < Math.abs(best - x1) + Math.abs(best - x2) ? x : best));
    return [[cx, CORR[c1]], [cx, CORR[c2]], [x2, CORR[c2]]];
  }
  function goBreak(e) {
    const free = SPOTS.filter((s) => !s.taken);
    if (!free.length) return;
    // ping-pong stolida sherik kutib turgan bo'lsa — ko'pincha unga qo'shiladi
    const partnerWaiting = PONG_SPOTS.some((sp) => sp.taken) && free.find((sp) => sp.kind === "pong");
    const spot = partnerWaiting && Math.random() < 0.85 ? partnerWaiting : free[Math.floor(Math.random() * free.length)];
    spot.taken = e;
    const seat = e.desk.seat;
    const ex = exitPoints(seat);
    const row = ROW_CORR[seat.row];
    const pts = [[e.seatPos.x, e.seatPos.z], ...ex, ...corridorPath(row, ex[ex.length - 1][0], spot.corr, spot.via), ...spot.pre, [spot.x, spot.z]];
    e.trip = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
    e.path = e.trip.slice(1);
    e.pathI = 0;
    e.spot = spot;
    e.mode = "walk";
    e.walkTo = "spot";
    e.dwellUntil = now() + (spot.kind === "pong" ? 40 + Math.random() * 30 : 20 + Math.random() * 25);
  }
  // Hamkasbga xabar (vazifa, hisobot) — yuboruvchi uning stoli yoniga borib gaplashadi, keyin joyiga qaytadi
  function goVisit(e, te) {
    const others = [...ents.values()].filter((x) => x !== e && x.spot && x.spot.kind === "talk" && x.spot.target === te).length;
    let spot;
    if (te.mode === "spot" && te.spot && te.spot.kind !== "talk") {
      // tanaffusda (oshxona, divan, o'yinxona) — o'sha yerga, uning yoniga boradi
      const ts = te.spot, ax = te.person.root.position.x, az = te.person.root.position.z;
      const ox = ts.via - ax, oz = CORR[ts.corr] - az, ol = Math.hypot(ox, oz) || 1;
      const sx = ax + (ox / ol) * 0.95 + others * 0.6, sz = az + (oz / ol) * 0.95;
      spot = { kind: "talk", target: te, ax, az, x: sx, z: sz, corr: ts.corr, via: ts.via, pre: ts.pre, face: Math.atan2(ax - sx, az - sz) };
    } else {
      const seat = te.desk.seat;
      const gap = exitPoints(seat);                 // [stol yonidagi o'tish, yo'lak]
      const gx = gap[0][0], sgn = Math.sign(gx - seat.x) || 1;
      const chairZ = seat.z + CHAIR_DZ;
      const sx = seat.x + sgn * 1.2, sz = chairZ + 0.55 + others * 0.75;
      spot = {
        kind: "talk", target: te, ax: te.seatPos.x, az: te.seatPos.z, x: sx, z: sz, corr: ROW_CORR[seat.row], via: gx, pre: [[gx, chairZ]],
        face: Math.atan2(seat.x - sx, chairZ - sz),
      };
    }
    const ex = exitPoints(e.desk.seat);
    const pts = [[e.seatPos.x, e.seatPos.z], ...ex, ...corridorPath(ROW_CORR[e.desk.seat.row], ex[ex.length - 1][0], spot.corr, spot.via), ...spot.pre, [spot.x, spot.z]];
    e.gaming = false;
    e.trip = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
    e.path = e.trip.slice(1);
    e.pathI = 0;
    e.spot = spot;
    e.mode = "walk";
    e.walkTo = "spot";
    e.dwellUntil = Infinity;                      // yetib borgach hisoblanadi
    te.nextBreak = Math.max(te.nextBreak, now() + 40); // kelayotganda u tanaffusga ketib qolmasin
  }
  // Yonida turib gaplashayotgan hamkasb (suhbatdosh haqiqatan o'sha joyda bo'lsagina)
  function visitorOf(e) {
    for (const x of ents.values()) {
      if (x.mode === "spot" && x.spot && x.spot.kind === "talk" && x.spot.target === e && talkPartnerHere(x)) return x;
    }
    return null;
  }
  // Kimdir u bilan gaplashgani kelayotgan yoki gaplashayotgan bo'lsa — joyidan ketmaydi
  function incomingVisitor(e) {
    for (const x of ents.values()) if (x !== e && x.spot && x.spot.kind === "talk" && x.spot.target === e) return x;
    return null;
  }
  function talkPartnerHere(v) {
    const p = v.spot.target.person.root.position;
    return Math.hypot(p.x - v.spot.ax, p.z - v.spot.az) < 1.6;
  }

  function goSeat(e) {
    if (e.mode === "seat" || (e.mode === "walk" && e.walkTo === "seat")) return;
    let back;
    if (e.mode === "spot") back = e.trip.slice(0, -1).reverse();
    else back = e.trip.slice(0, e.pathI + 1).reverse();
    e.path = back;
    e.pathI = 0;
    e.mode = "walk";
    e.walkTo = "seat";
    if (e.spot) {
      if (e.spot.kind === "pong") {
        // sherigi yolg'iz qolsa, u ham tez orada qaytadi
        const other = PONG_SPOTS.find((sp) => sp !== e.spot && sp.taken);
        if (other) other.taken.dwellUntil = Math.min(other.taken.dwellUntil, now() + 6);
      }
      e.spot.taken = null;
      e.spot = null;
    }
  }

  function syncHelpers(e, list) {
    const want = (list || []).slice(0, 4);
    while (e.helpers.length > want.length) {
      const h = e.helpers.pop();
      h.g.removeFromParent();
      h.label.removeFromParent();
      h.label.dispatchEvent({ type: "removed" });
    }
    want.forEach((hp, i) => {
      let h = e.helpers[i];
      if (h && h.type !== hp.type) {
        h.g.removeFromParent();
        h.label.removeFromParent();
        h.label.dispatchEvent({ type: "removed" });
        h = null;
      }
      if (!h) {
        const color = ROLES.HELPER_COLORS[hp.type] || "#aab3c4";
        const r = makeRobot(color);
        const [lx, lz] = [[-1.5, 0.75], [1.5, 0.75], [-1.5, -0.15], [1.5, -0.15]][i];
        r.g.position.set(e.desk.seat.x + lx, 0, e.desk.seat.z + lz);
        r.g.rotation.y = lx < 0 ? Math.PI / 2 : -Math.PI / 2;
        r.g.scale.setScalar(0.01);
        scene.add(r.g);
        const el = labelEl("l3-chip", hp.type);
        el.style.borderColor = color;
        const lab = new CSS2DObject(el);
        lab.position.set(0, 1.2, 0);
        r.g.add(lab);
        h = { type: hp.type, g: r.g, inner: r.inner, label: lab, born: now(), phase: Math.random() * 6 };
        e.helpers[i] = h;
      }
      h.desc = hp.desc;
    });
  }

  function setScreen(desk, st) {
    if (desk.screenState === st) return;
    desk.screenState = st;
    desk.screenMat.emissiveIntensity = st === "off" ? 0 : 0.95;
    desk.screenTex.redraw(st, now(), desk.accent);
  }

  function sendEnvelope(from, to, color) {
    const g = new THREE.Group();
    mesh(RB(0.36, 0.03, 0.24, 0.01), M.paper, g, 0, 0, 0);
    mesh(B(0.37, 0.034, 0.05), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 }), g, 0, 0, 0, false);
    const a = from.person.root.position.clone().setY(2.0), b = to.person.root.position.clone().setY(2.0);
    g.position.copy(a);
    scene.add(g);
    envelopes.push({ g, a, b, t: 0, dur: 1.2 + a.distanceTo(b) * 0.06 });
  }

  // --- holat yangilanishi (adapter setOffice orqali, faqat snapshot o'zgarganda) ---
  let lastRepo = null;
  function update(o) {
    if (o === office) return;
    office = o;
    wake(1500);   // holat o'zgardi: pozalar silliq o'tishi uchun bir oz kadr
    const sess = o ? o.sess : null;
    if (sess !== curSess) {
      for (const e of [...ents.values()]) removeEntity(e);
      curSess = sess;
    }
    const agents = o ? o.agents : [];
    const seats = assignSeats(agents);
    const seen = new Set();
    agents.forEach((a, i) => {
      const key = seats[a.role];
      if (!key) return;
      seen.add(a.role);
      let e = ents.get(a.role);
      if (e && e.desk.key !== key) { removeEntity(e); e = null; }
      if (!e) e = createEntity(a, key);
      updateEntity(e, a, i, agents);
    });
    for (const e of [...ents.values()]) if (!seen.has(e.role)) removeEntity(e);
    for (const d of desks.values()) if (!d.occupant) setScreen(d, "off");

    const repo = o ? o.repo : "";
    if (repo !== lastRepo) { lastRepo = repo; signTex.redraw(repo); }
    const kk = agents.map((a) => `${a.role}:${a.state}`).join(",");
    if (kk !== kanbanKey) { kanbanKey = kk; kanbanTex.redraw(agents); }
    services = o ? o.services : [];
    for (const e of ents.values()) emitActivity(e);
  }

  // Yorliqdagi faoliyat matni uchun (UI chizadi): faqat o'zgarganda chiqadi
  function emitActivity(e) {
    const spot = e.spot;
    const doing = e.gaming ? "game" : spot && spot.kind === "pong" ? "pong" : spot && spot.kind === "console" ? "console" : null;
    const title = doing === "game" ? GAME_TITLES[e.desk.play.game] || "o'yin" : doing === "console" ? GAME_TITLES[tvPlay.game] || "" : null;
    const game = title == null ? null : title.replace(/^\S+ /, "");
    const talkTo = spot && spot.kind === "talk" ? spot.target.role : null;
    const v = visitorOf(e);
    const act = { role: e.role, doing, game, talkTo, listenTo: v ? v.role : null, walking: e.mode === "walk" };
    const key = `${doing}|${game}|${act.talkTo}|${act.listenTo}|${act.walking}`;
    if (key === e.actKey) return;
    e.actKey = key;
    emit("activity", act);
  }

  function updateEntity(e, a, i, agents) {
    const prev = e.state;
    e.agent = a;
    e.state = a.state;
    const color = colorOf(a);
    if (color !== e.color) { e.color = color; e.person.shirtM.color.set(color); }
    e.desk.accent = color;
    setScreen(e.desk, a.state === "idle" && e.gaming ? "game" : a.state);
    if (prev !== a.state) {
      if (a.state !== "idle") goSeat(e);
      else if (prev === "busy") { e.nextBreak = 0; }
    }
    syncHelpers(e, a.helpers);
    // Hamkasbga xabar yuborilsa — uning yoniga borib gaplashadi (iloji bo'lmasa konvert uchadi)
    const m = /^SendMessage\s+(\S+)/.exec(a.what || "");
    if (a.state === "busy" && m && m[0] !== e.lastMsg) {
      e.lastMsg = m[0];
      const name = m[1].replace(/…$/, "");
      const target = agents.find((x) => x.role !== a.role && `${office.repo}-${x.role}`.startsWith(name) && name.length > office.repo.length + 1);
      const te = target && ents.get(target.role);
      if (te) {
        if (te.spot && te.spot.kind === "talk" && te.spot.target === e) {
          te.dwellUntil = Math.max(te.dwellUntil, now() + 5); // yonida turgan hamkasbga shu yerning o'zida javob beradi
        } else if (e.mode === "seat" && (te.mode === "seat" || (te.mode === "spot" && te.spot && te.spot.kind !== "talk")) && !(e.spot && e.spot.kind === "talk")) {
          goVisit(e, te);
        } else if (!(e.spot && e.spot.kind === "talk" && e.spot.target === te)) {
          sendEnvelope(e, te, color);              // biri joyida bo'lmasa — konvert uchadi
        }
      }
    } else if (!m) e.lastMsg = "";
  }

  // --- animatsiya ---
  function sip(t, ph) {
    const k = ((t + ph) % 7) / 7;
    return k < 0.22 ? Math.sin((k / 0.22) * Math.PI) : 0;
  }
  function targetPose(e, t) {
    const p = { hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, spine: 0, neck: 0, neckY: 0, shL: 0, shR: 0, shLz: 0.1, shRz: -0.1, elL: 0, elR: 0 };
    const sofa = e.mode === "spot" && e.spot && (e.spot.kind === "sofa" || e.spot.kind === "console");
    if (e.mode === "seat" || sofa) { p.hipL = p.hipR = -1.5; p.kneeL = p.kneeR = 1.45; }
    if (e.mode === "walk") {
      const s = Math.sin(t * 9 + e.phase);
      p.hipL = s * 0.55; p.hipR = -s * 0.55;
      p.kneeL = Math.max(0, -s) * 0.9; p.kneeR = Math.max(0, s) * 0.9;
      p.shL = -s * 0.45; p.shR = s * 0.45; p.elL = p.elR = -0.35;
    } else if (e.mode === "seat") {
      if (e.visitor) {
        // yonidagi hamkasbga o'girilib tinglaydi, ba'zan bosh irg'aydi
        p.spine = 0.05; p.neck = Math.max(0, Math.sin(t * 2.2 + e.phase)) * 0.18 - 0.05;
        p.neckY = e.visitorSide * 0.45;
        p.shL = p.shR = -0.45; p.elL = p.elR = -1.1;
      } else if (e.state === "busy") {
        p.spine = 0.16; p.shL = p.shR = -0.85;
        p.elL = -0.8 + Math.sin(t * 16 + e.phase) * 0.12;
        p.elR = -0.8 + Math.sin(t * 16 + e.phase + 1.7) * 0.12;
        p.neckY = Math.sin(t * 0.7 + e.phase) * 0.08;
      } else if (e.state === "waiting") {
        p.shL = -0.85; p.elL = -0.8;
        p.shR = -3.0; p.shRz = -0.62 + Math.sin(t * 7) * 0.28; p.elR = -0.15;
        p.neck = -0.15;
      } else if (e.state === "off") {
        // uxlayapti: boshi stol ustida bukilgan qo'llarida, sekin nafas
        const br = Math.sin(t * 1.1 + e.phase) * 0.025;
        p.spine = 0.62 + br; p.neck = 0.4; p.neckY = 0.3;
        p.shL = p.shR = -0.95; p.shLz = 0.45; p.shRz = -0.45; p.elL = p.elR = -1.35;
      } else if (e.gaming) {
        p.spine = 0.12; p.neck = 0.05;
        p.shL = p.shR = -0.9;
        p.elL = -0.8 + Math.sin(t * 9 + e.phase) * 0.09;
        p.elR = -0.8 + Math.sin(t * 11 + e.phase + 1) * 0.09;
        p.neckY = Math.sin(t * 2.3) * 0.06;
      } else {
        const s = sip(t, e.phase);
        p.spine = 0.2; p.neckY = Math.sin(t * 0.35 + e.phase) * 0.5; p.neck = -s * 0.3;
        p.shR = -0.5 - s * 0.45; p.elR = -1.8 - s * 0.35;
        p.shL = -0.35; p.elL = -0.5;
      }
    } else if (e.spot && e.spot.kind === "console") {
      // divanda pult bilan o'ynaydi
      p.spine = -0.12; p.neck = 0.1;
      p.shL = p.shR = -0.85; p.shLz = 0.25; p.shRz = -0.25;
      p.elL = -1.15 + Math.sin(t * 13 + e.phase) * 0.05; p.elR = -1.15 + Math.sin(t * 15 + e.phase) * 0.05;
    } else if (e.spot && e.spot.kind === "talk") {
      // gapiryapti: qo'llari bilan tushuntiradi
      p.spine = 0.06; p.neck = 0.08 + Math.sin(t * 3.1 + e.phase) * 0.05;
      p.neckY = Math.sin(t * 0.9 + e.phase) * 0.15;
      p.shR = -0.75 + Math.sin(t * 4.2 + e.phase) * 0.3; p.shRz = -0.25; p.elR = -1.0 + Math.sin(t * 5.3) * 0.25;
      p.shL = -0.45 + Math.sin(t * 3.4 + e.phase + 2) * 0.2; p.shLz = 0.2; p.elL = -0.9;
      p.hipR = 0.08;
    } else if (e.spot && e.spot.kind === "pong") {
      // to'p o'z tomoniga kelganda raketka bilan uradi
      const swing = pongActive() ? Math.max(0, Math.cos((pongPhase() - e.spot.side) * Math.PI)) : 0;
      p.spine = -0.1; p.hipL = -0.2; p.kneeL = 0.3; p.hipR = 0.1;
      p.shR = -0.7 - swing * 0.7; p.shRz = -0.5 + swing * 0.4; p.elR = -0.9 + swing * 0.5;
      p.shL = -0.4; p.elL = -0.9;
    } else {
      const s = sip(t, e.phase);
      p.shR = -0.5 - s * 0.45; p.elR = -1.8 - s * 0.35; p.neck = -s * 0.3;
      p.neckY = Math.sin(t * 0.5 + e.phase) * 0.4;
      if (sofa) p.spine = 0.25;
      if (e.person.clipboard) { p.shL = -0.6; p.elL = -1.0; }
    }
    // nafas: ko'krak va yelkalar sezilar-sezilmas ko'tarilib tushadi
    if (e.mode !== "walk" && e.state !== "off") {
      const br = Math.sin(t * 1.7 + e.phase);
      p.spine += br * 0.018;
      p.shLz += br * 0.012;
      p.shRz -= br * 0.012;
    }
    return p;
  }
  // Ikki bo'g'inli IK: yelka (X keyin Z) va tirsak burchagini hisoblab, bilakni nishonga qo'yadi
  const _ikT = new THREE.Vector3(), _ikD = new THREE.Vector3();
  const L1 = 0.36, L2 = 0.32;
  function armIK(P, side, targetWorld, k) {
    const sh = P["sh" + side], el = P["el" + side];
    _ikD.copy(targetWorld);
    P.spine.worldToLocal(_ikD).sub(sh.position);
    const r = Math.min(L1 + L2 - 0.005, Math.max(0.12, _ikD.length()));
    const beta = Math.PI - Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - r * r) / (2 * L1 * L2))));
    const delta = Math.atan2(L2 * Math.sin(beta), L1 + L2 * Math.cos(beta));
    _ikD.normalize();
    const gamma = Math.asin(Math.max(-1, Math.min(1, _ikD.x / Math.max(1e-3, Math.cos(delta)))));
    const A = Math.cos(delta) * Math.cos(gamma), Bv = Math.sin(delta);
    const theta = Math.atan2(_ikD.z, _ikD.y) - Math.atan2(Bv, -A);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    sh.rotation.x += wrap(theta - sh.rotation.x) * k;
    sh.rotation.z += (gamma - sh.rotation.z) * k;
    el.rotation.x += (-beta - el.rotation.x) * k;
  }
  const _qHand = new THREE.Quaternion(), _qRoot = new THREE.Quaternion(), _qTilt = new THREE.Quaternion(), _axX = new THREE.Vector3(1, 0, 0);
  const lerpAng = (a, b, k) => a + (((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;

  // Haqiqiy odam: holatga mos animatsiya + ustidan IK (klaviatura, krujka, qo'l ko'tarish, pult, raketka)
  const _hv = new THREE.Vector3(), _hp = new THREE.Vector3(), _hf = new THREE.Vector3(), _hd = new THREE.Vector3();
  function stepHuman(e, dt, t) {
    const H = e.person, root = H.root, spot = e.mode === "spot" ? e.spot : null;
    if (e.lastMode === "seat" && e.mode === "walk") e.holdUntil = now() + 0.95;   // avval o'rnidan turadi
    e.lastMode = e.mode;
    const sitting = e.mode === "seat" || (spot && (spot.kind === "sofa" || spot.kind === "console"));
    let clip;
    if (e.mode === "walk") clip = now() < (e.holdUntil || 0) ? "Sitting_Exit" : "Walk_Loop";   // "formal" yurishda qo'llar qotib qoladi
    else if (sitting) clip = now() < (e.sitUntil || 0) ? "Sitting_Enter" : "Sitting_Idle_Loop";
    else if (spot && spot.kind === "talk") clip = "Idle_Talking_Loop";
    else clip = "Idle_Loop";
    playClip(H, clip, clip === "Sitting_Exit" || clip === "Sitting_Enter" ? 0.2 : 0.35);
    updateAnim(H, dt);
    // o'tirganda chanoq stul markaziga: model oldinga SIT_BACK, yuqoriga SIT_LIFT
    const seatedPose = sitting || clip === "Sitting_Exit";
    const kk = Math.min(1, dt * 4);
    H.model.position.z += ((seatedPose ? SIT_BACK : 0) - H.model.position.z) * kk;
    H.model.position.y += ((seatedPose ? (e.mode === "seat" ? SIT_LIFT : SIT_LIFT - 0.06) : 0) - H.model.position.y) * kk;
    root.updateMatrixWorld(true);
    if (clip === "Walk_Loop") {
      const fl = root.worldToLocal(H.bones.foot_l.getWorldPosition(_hv)).z, fr = root.worldToLocal(H.bones.foot_r.getWorldPosition(_hv)).z;
      humanWalkSway(H, THREE.MathUtils.clamp((fl - fr) / 0.45, -1, 1));
    }
    const ly = seatedPose ? 1.6 : 2.05;
    if (ly !== e.labelY) {
      e.labelY = ly;
      const lab = labels.get(e.role);
      if (lab && lab.obj.parent === root) lab.obj.position.y = ly + (lab.offsetY || 0);
    }
    const L = (x, y, z) => root.localToWorld(_hv.set(x, y, z)).clone();
    const dirW = (x, y, z) => _hd.set(x, y, z).applyQuaternion(root.quaternion).clone();
    const headPos = () => H.bones.Head.getWorldPosition(_hp).clone();
    const busyClip = clip === "Sitting_Enter" || clip === "Sitting_Exit";
    if (e.mode === "seat" && !busyClip) {
      const sx = e.desk.seat.x, sz = e.desk.seat.z;
      const typing = !e.visitor && (e.state === "busy" || (e.state === "idle" && e.gaming));
      if (e.visitor) {
        humanLook(H, e.visitor.person.bones ? e.visitor.person.bones.Head.getWorldPosition(new THREE.Vector3()) : e.visitor.person.root.position.clone().setY(1.6), 0.8);
      } else if (typing) {
        leanForward(H, 0.18);
        for (const s of ["l", "r"]) {
          humanArmIK(H, s, new THREE.Vector3(sx + (s === "l" ? -0.13 : 0.13), 0.84, sz + 0.31), dirW(s === "l" ? 0.4 : -0.4, -1, 0.3));
          orientHand(H, s, new THREE.Vector3(0, -0.25, -1), new THREE.Vector3(0, -1, 0));
          curlFingers(H, s, (i) => 0.55 + Math.pow(Math.max(0, Math.sin(t * (e.gaming ? 17 : 11) + e.phase * 3 + i * 2.3 + (s === "r" ? 1.1 : 0))), 6) * 0.6, 0.4);
        }
      } else if (e.state === "waiting") {
        // qo'l ko'tarib, silkitadi — "menga qarang"
        const sh = H.bones.upperarm_r.getWorldPosition(new THREE.Vector3());
        humanArmIK(H, "r", sh.add(dirW(-0.18 + Math.sin(t * 7) * 0.12, 0.5, 0.12)), dirW(-1, -0.3, -0.3));
        orientHand(H, "r", new THREE.Vector3(0, 1, 0), dirW(0, 0, 1));
        curlFingers(H, "r", () => 0.1, 0.1);
      } else if (e.state === "off") {
        // mudrab o'tiribdi: stolga engashgan, qo'llar stolda, bosh pastda
        leanForward(H, 0.55 + Math.sin(t * 1.1 + e.phase) * 0.02);
        for (const s of ["l", "r"]) {
          humanArmIK(H, s, new THREE.Vector3(sx + (s === "l" ? -0.2 : 0.2), 0.81, sz + 0.42), dirW(s === "l" ? 1 : -1, -0.4, 0));
          orientHand(H, s, new THREE.Vector3(s === "l" ? 0.6 : -0.6, 0, -1), new THREE.Vector3(0, -1, 0));
          curlFingers(H, s, () => 0.7, 0.3);
        }
        humanLook(H, new THREE.Vector3(sx, 0.5, sz + 0.35), 0.9);
      } else if (e.state === "idle") {
        // krujka: ba'zan og'ziga olib ho'playdi, qolgan payt stolda ushlab turadi
        const s = sip(t, e.phase);
        const rest = new THREE.Vector3(sx + 0.3, 0.86, sz + 0.42), mouth = headPos().add(dirW(0, -0.08, 0.13));
        humanArmIK(H, "r", rest.lerp(mouth, s), dirW(-1, -0.6, -0.2));
        orientHand(H, "r", dirW(0.6, 0.15, 1), dirW(1, 0, 0), 0.8);
        curlFingers(H, "r", () => 1.25, 0.8);
        humanArmIK(H, "l", new THREE.Vector3(sx - 0.28, 0.8, sz + 0.45), dirW(1, -0.5, 0), 0.8);
      }
    } else if (spot && spot.kind === "talk") {
      const T = spot.target.person;
      humanLook(H, T.bones ? T.bones.Head.getWorldPosition(new THREE.Vector3()) : T.root.position.clone().setY(1.5), 0.8);
    } else if (spot && spot.kind === "console" && !busyClip) {
      for (const s of ["l", "r"]) {
        humanArmIK(H, s, L(s === "l" ? 0.07 : -0.07, 0.86, 0.42), dirW(s === "l" ? 1 : -1, -0.6, -0.2));
        orientHand(H, s, dirW(s === "l" ? -0.5 : 0.5, 0.1, 1), dirW(0, 1, 0), 0.8);
        curlFingers(H, s, (i) => 1.1, 0.5 + Math.max(0, Math.sin(t * 9 + (s === "r" ? 1 : 0))) * 0.4);
      }
    } else if (spot && spot.kind === "pong") {
      // raketka: to'p o'z tomoniga kelganda siltaydi
      const swing = pongActive() ? Math.max(0, Math.cos((pongPhase() - spot.side) * Math.PI)) : 0;
      humanArmIK(H, "r", L(-0.32 + swing * 0.12, 1.0 + swing * 0.12, 0.42 + swing * 0.18), dirW(-1, -0.8, -0.4));
      orientHand(H, "r", dirW(0.2, 0.9, 0.4), dirW(0, 0, 1), 0.7);
      curlFingers(H, "r", () => 1.3, 0.9);
    } else if (spot && spot.kind === "stand") {
      const v = visitorOf(e);
      if (v) humanLook(H, v.person.bones ? v.person.bones.Head.getWorldPosition(new THREE.Vector3()) : v.person.root.position.clone().setY(1.6), 0.8);
      const s = sip(t, e.phase);
      const chest = L(-0.16, 1.12, 0.3), mouth = headPos().add(dirW(0, -0.08, 0.13));
      humanArmIK(H, "r", chest.lerp(mouth, s), dirW(-1, -0.7, -0.2));
      orientHand(H, "r", dirW(0.6, 0.2, 1), dirW(1, 0, 0), 0.8);
      curlFingers(H, "r", () => 1.25, 0.8);
    }
    if (H.clipboard && !sitting && e.mode !== "walk") {
      humanArmIK(H, "l", L(0.14, 1.12, 0.3), dirW(1, -0.7, -0.2));
      orientHand(H, "l", dirW(-0.3, 0.1, 1), dirW(0, 1, 0), 0.7);
    }
  }

  function stepEntity(e, dt, t) {
    const P = e.person, root = P.root;
    const k = Math.min(1, dt * 9);
    // tanaffus: bo'sh xodim vaqti-vaqti bilan oshxonaga yoki divanga boradi
    // laptopda o'yin: bo'sh xodim vaqti-vaqti bilan stolida o'ynaydi
    if (e.gaming && (e.state !== "idle" || e.mode !== "seat" || now() > e.gameUntil)) {
      e.gaming = false;
      e.nextGame = now() + 40 + Math.random() * 80;
      if (e.state === "idle") setScreen(e.desk, "idle");
    } else if (!e.gaming && e.mode === "seat" && e.state === "idle" && now() > (e.nextGame || 0) && !incomingVisitor(e)) {
      e.nextGame = now() + 30 + Math.random() * 60;
      if (Math.random() < 0.5) {
        e.gaming = true;
        e.gameUntil = now() + 20 + Math.random() * 25;
        e.desk.play.game = GAMES[Math.floor(Math.random() * GAMES.length)];
        setScreen(e.desk, "game");
      }
    }
    if (e.mode === "seat" && e.state === "idle" && !e.gaming && now() > e.nextBreak && !incomingVisitor(e)) {
      e.nextBreak = now() + 70 + Math.random() * 120;
      if (Math.random() < 0.7) goBreak(e);
    }
    if (e.mode === "spot" && now() > e.dwellUntil && !incomingVisitor(e)) goSeat(e);
    // suhbatdosh joyidan ketib qolgan bo'lsa — yolg'iz "gaplashib" turmaydi, qaytadi
    if (e.mode === "spot" && e.spot && e.spot.kind === "talk" && !talkPartnerHere(e)) goSeat(e);
    let targetY = SIT_Y, faceTo = null;
    e.visitor = null;
    if (e.mode === "walk") {
      const tgt = e.path[e.pathI];
      const pos = root.position;
      const dx = tgt.x - pos.x, dz = tgt.z - pos.z, dist = Math.hypot(dx, dz);
      if (P.human && now() < (e.holdUntil || 0)) { faceTo = null; }   // stuldan turib olguncha kutadi
      const step = (P.human ? (now() < (e.holdUntil || 0) ? 0 : WALK_SPEED) : 2.4) * dt;
      if (dist <= step) {
        pos.x = tgt.x; pos.z = tgt.z;
        e.pathI++;
        if (e.pathI >= e.path.length) {
          if (e.walkTo === "spot") {
            e.mode = "spot";
            if (e.spot.kind === "talk") e.dwellUntil = now() + 7 + Math.random() * 4;
          }
          else { e.mode = "seat"; e.trip = null; pos.copy(e.seatPos); e.sitUntil = now() + 1.2; }
        }
      } else {
        pos.x += (dx / dist) * step;
        pos.z += (dz / dist) * step;
        faceTo = Math.atan2(dx, dz);
      }
      targetY = STAND_Y + Math.abs(Math.sin(t * 9 + e.phase)) * 0.03;
    }
    if (e.mode === "seat") {
      const v = visitorOf(e);
      e.visitor = v;
      e.visitorSide = v ? Math.sign(v.person.root.position.x - root.position.x) || 1 : 0;
      if (v && e.gaming) e.gameUntil = 0;       // hamkasb kelsa o'yinni to'xtatadi
      faceTo = Math.PI - e.visitorSide * 0.95;   // stulda hamkasb tomonga buriladi
      targetY = SIT_Y;
    } else if (e.mode === "spot") {
      faceTo = e.spot.face;
      targetY = e.spot.kind === "sofa" || e.spot.kind === "console" ? SIT_Y : STAND_Y;
      const v = e.spot.kind === "stand" ? visitorOf(e) : null;   // oshxonada kelgan hamkasbga o'giriladi
      if (v) faceTo = Math.atan2(v.person.root.position.x - root.position.x, v.person.root.position.z - root.position.z);
    }
    if (faceTo != null) root.rotation.y = lerpAng(root.rotation.y, faceTo, Math.min(1, dt * 8));
    if (P.human) targetY = 0;
    root.position.y += (targetY - root.position.y) * Math.min(1, dt * 8);
    if (e.blob) {
      e.blob.position.set(root.position.x, 0.007, root.position.z);
      e.blob.material.opacity = e.mode === "seat" ? 0.12 : 0.32;   // stulda — stul soyasi bor
    }
    if (P.human) {
      stepHuman(e, dt, t);
    } else {
    const p = targetPose(e, t);
    P.hipL.rotation.x += (p.hipL - P.hipL.rotation.x) * k;
    P.hipR.rotation.x += (p.hipR - P.hipR.rotation.x) * k;
    P.kneeL.rotation.x += (p.kneeL - P.kneeL.rotation.x) * k;
    P.kneeR.rotation.x += (p.kneeR - P.kneeR.rotation.x) * k;
    P.spine.rotation.x += (p.spine - P.spine.rotation.x) * k;
    P.neck.rotation.x += (p.neck - P.neck.rotation.x) * k;
    P.neck.rotation.y += (p.neckY - P.neck.rotation.y) * k;
    P.shL.rotation.x += (p.shL - P.shL.rotation.x) * k;
    P.shR.rotation.x += (p.shR - P.shR.rotation.x) * k;
    P.shL.rotation.z += (p.shLz - P.shL.rotation.z) * k;
    P.shR.rotation.z += (p.shRz - P.shR.rotation.z) * k;
    P.elL.rotation.x += (p.elL - P.elL.rotation.x) * k;
    P.elR.rotation.x += (p.elR - P.elR.rotation.x) * k;
    // Klaviaturada: qo'llar IK bilan aynan klaviatura ustiga, barmoqlar tugmalarni navbat bilan bosadi
    const typing = e.mode === "seat" && !e.visitor && (e.state === "busy" || (e.state === "idle" && e.gaming));
    if (typing) {
      root.updateMatrixWorld(true);
      const sx = e.desk.seat.x, sz = e.desk.seat.z;
      armIK(P, "L", _ikT.set(sx + 0.13, 0.86, sz + 0.36), k);
      armIK(P, "R", _ikT.set(sx - 0.13, 0.86, sz + 0.36), k);
    }
    const pong = e.mode === "spot" && e.spot && e.spot.kind === "pong";
    const grip = pong || (e.mode === "spot" && e.spot && e.spot.kind === "console");
    for (const side of ["L", "R"]) {
      const holds = side === "R" ? grip || (e.state === "idle" && e.mode !== "walk" && !e.gaming) : grip && e.spot.kind === "console";
      P["fingers" + side].forEach((f, i) => {
        let c = 0.35;
        if (typing) c = 0.5 + Math.pow(Math.max(0, Math.sin(t * (e.gaming ? 17 : 11) + e.phase * 3 + i * 2.3 + (side === "R" ? 1.1 : 0))), 6) * 0.55;
        else if (holds) c = 1.35;
        f.rotation.x += (c - f.rotation.x) * Math.min(1, dt * 18);
      });
      const th = P["thumb" + side];
      th.rotation.x += ((holds ? 0.9 : typing ? 0.5 : 0.2) - th.rotation.x) * Math.min(1, dt * 12);
    }
    }
    const pong = e.mode === "spot" && e.spot && e.spot.kind === "pong";
    P.paddle.visible = pong;
    P.pad.visible = e.mode === "spot" && e.spot && e.spot.kind === "console";
    P.mug.visible = e.state === "idle" && e.mode !== "walk" && !pong && !P.pad.visible && !e.gaming;
    if (P.mug.visible) {
      // qo'l qanday bukilmasin, idish tik turadi; ho'plaganda og'zi tomonga sal egiladi
      root.updateMatrixWorld(true);
      P.handR.getWorldQuaternion(_qHand).invert();
      root.getWorldQuaternion(_qRoot);
      _qTilt.setFromAxisAngle(_axX, -sip(t, e.phase) * 0.6);
      P.mug.quaternion.copy(_qHand).multiply(_qRoot).multiply(_qTilt);
    }
    if (P.clipboard) P.clipboard.visible = e.mode === "walk" || (e.mode === "spot" && e.spot && (e.spot.kind === "stand" || e.spot.kind === "talk"));
    // yordamchi robotlar
    for (const h of e.helpers) {
      const age = now() - h.born;
      const s = Math.min(1, age / 0.45);
      h.g.scale.setScalar(s < 1 ? 0.01 + (1 - Math.pow(1 - s, 3)) * 0.99 : 1);
      h.inner.position.y = 0.1 + Math.sin(t * 3 + h.phase) * 0.06;
      h.inner.rotation.y = Math.sin(t * 1.3 + h.phase) * 0.4;
    }
    // halqa: ochiq — oq, hover — oltin, kutyapti — sariq miltillaydi
    const ring = e.desk.ring;
    const selected = selectedRole === e.role;
    let op = 0, col = "#e5c07b";
    if (selected) { op = 0.85; col = "#ffffff"; }
    else if (hoverRole === e.role || highlightRole === e.role) op = 0.6;
    else if (e.state === "waiting") { op = 0.35 + Math.sin(t * 6) * 0.3; col = "#f2c94c"; }
    ring.material.opacity += (op - ring.material.opacity) * Math.min(1, dt * 10);
    e.ringBusy = Math.abs(op - ring.material.opacity) > 0.01;
    ring.material.color.set(col);
  }

  // --- ping-pong to'pi: ikkala o'yinchi joyida bo'lsa o'ynaladi ---
  function pongActive() {
    return PONG_SPOTS.every((sp) => sp.taken && sp.taken.mode === "spot" && sp.taken.spot === sp);
  }
  function pongPhase() { return pongT % 2; }   // 0..1 — chapdan o'ngga, 1..2 — o'ngdan chapga
  function stepPong(dt) {
    const on = pongActive();
    pongBall.visible = on;
    if (!on) { pongFrom.set(0, 0, 0); pongSeg = -1; return; }
    pongT += dt / 1.1;
    const ph = pongPhase(), goingRight = ph < 1, k = ph % 1;   // k: zarba berilgandan beri 0..1
    // To'p zarba bergan raketkadan uchadi va qabul qiluvchining HOZIRGI raketkasiga yetib boradi — doim tegadi
    const seg = Math.floor(pongT);
    const recv = PONG_SPOTS.find((sp) => sp.side === (goingRight ? 1 : 0)).taken;
    recv.person.blade.updateWorldMatrix(true, false);
    recv.person.blade.getWorldPosition(_pongB);
    _pongB.x += goingRight ? -0.08 : 0.08;                 // raketka yuzasi (to'p radiusi)
    if (seg !== pongSeg) {
      pongSeg = seg;
      if (pongFrom.lengthSq() === 0) {
        const hit = PONG_SPOTS.find((sp) => sp.side === (goingRight ? 0 : 1)).taken;
        hit.person.blade.getWorldPosition(pongFrom);
      } else pongFrom.copy(pongBall.position);
    }
    const bounceAt = 0.62, tableY = PONG.top + 0.07;
    let y;
    if (k < bounceAt) y = pongFrom.y + (tableY - pongFrom.y) * (k / bounceAt) + Math.sin((Math.PI * k) / bounceAt) * 0.35;
    else y = tableY + (_pongB.y - tableY) * ((k - bounceAt) / (1 - bounceAt)) + Math.sin((Math.PI * (k - bounceAt)) / (1 - bounceAt)) * 0.2;
    pongBall.position.set(pongFrom.x + (_pongB.x - pongFrom.x) * k, y, pongFrom.z + (_pongB.z - pongFrom.z) * k);
  }

  // --- kamera animatsiyasi va fokus ---
  let camAnim = null, savedView = null;
  function animateView(target, zoom, az, dur = 0.7) {
    camAnim = { t: 0, dur, fromT: controls.target.clone(), toT: target.clone(), fromZ: camera.zoom, toZ: zoom, fromAz: azimuth(), toAz: az };
    controls.enabled = false;
    invalidate();
  }
  function stepCam(dt) {
    if (!camAnim) return;
    camAnim.t += dt;
    const p = Math.min(1, camAnim.t / camAnim.dur), k = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    controls.target.lerpVectors(camAnim.fromT, camAnim.toT, k);
    camera.zoom = camAnim.fromZ + (camAnim.toZ - camAnim.fromZ) * k;
    camera.updateProjectionMatrix();
    let d = camAnim.toAz - camAnim.fromAz;
    d = ((d + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    setAzimuth(camAnim.fromAz + d * k);
    if (p >= 1) { camAnim = null; controls.enabled = true; controls.update(); }
  }
  function focus(role) {
    selectedRole = role && role !== "rack" ? role : null;
    wake(400);
    if (!role) {
      if (savedView) animateView(savedView.target, savedView.zoom, azimuth());
      savedView = null;
      return;
    }
    let pos;
    if (role === "rack") pos = new THREE.Vector3(13.3, 1, -7.4);
    else {
      const e = ents.get(role);
      if (!e) return;
      pos = e.seatPos.clone().setY(1);
    }
    if (!savedView) savedView = { target: controls.target.clone(), zoom: camera.zoom };
    animateView(pos, Math.max(camera.zoom, 3.2), azimuth());
  }
  function clampTarget() {
    const t = controls.target;
    t.x = Math.max(ROOM.x0, Math.min(ROOM.x1, t.x));
    t.z = Math.max(ROOM.z0, Math.min(ROOM.z1, t.z));
    t.y = 0.8;
  }

  // --- kamera buyruqlari (HUD tugmalari va klaviatura UI'da; bu yerda faqat amal) ---
  const HOME = () => { savedView = null; animateView(new THREE.Vector3(XC, 0.8, ZC), 0.82, Math.PI / 4); };
  function cameraCommand(action, arg = {}) {
    switch (action) {
      case "rotate-left": return animateView(controls.target, camera.zoom, azimuth() - Math.PI / 2, arg.dur || 0.6);
      case "rotate-right": return animateView(controls.target, camera.zoom, azimuth() + Math.PI / 2, arg.dur || 0.6);
      case "zoom-in": return animateView(controls.target, Math.min(4, camera.zoom * (arg.k || 1.35)), azimuth(), arg.dur || 0.3);
      case "zoom-out": return animateView(controls.target, Math.max(0.6, camera.zoom / (arg.k || 1.35)), azimuth(), arg.dur || 0.3);
      case "home": return HOME();
      case "pan": panPixels(arg.dx || 0, arg.dy || 0); return bump(200);
    }
  }

  // --- surish: touchpad, klaviatura ---
  // Ekranda dx, dy piksel surish (kontent qo'l bilan sudralgandek siljiydi)
  const _r = new THREE.Vector3(), _f = new THREE.Vector3();
  function panPixels(dx, dy) {
    if (camAnim) return;
    const upp = (camera.right - camera.left) / camera.zoom / Math.max(1, renderer.domElement.clientWidth);
    _r.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
    camera.getWorldDirection(_f).setY(0).normalize();
    const move = _r.multiplyScalar(-dx * upp).addScaledVector(_f, (dy * upp) / Math.sin(ISO_EL));
    const before = controls.target.clone();
    controls.target.add(move);
    clampTarget();
    camera.position.add(controls.target.clone().sub(before));
    controls.update();
  }
  // Touchpad'da 2 barmoq bilan surish — surish; sichqoncha g'ildiragi va chimdish (Ctrl+g'ildirak) — zoom
  // Ajratish: touchpad kichik qadamlar oqimini (ko'pincha deltaX bilan) yuboradi, g'ildirak — katta alohida qadamlar
  let padStreamUntil = 0;
  function onWheel(ev) {
    if (ev.target !== renderer.domElement && !(labelLayer && labelLayer.contains(ev.target))) return;
    bump(300);
    const now = performance.now();
    const pad = !ev.ctrlKey && ev.deltaMode === 0 && (ev.deltaX !== 0 || Math.abs(ev.deltaY) < 50 || now < padStreamUntil);
    if (!pad) return;                                // g'ildirak yoki chimdish — OrbitControls zoom qiladi
    padStreamUntil = now + 150;
    ev.preventDefault();
    ev.stopPropagation();
    panPixels(-ev.deltaX, -ev.deltaY);
  }
  wrap.addEventListener("wheel", onWheel, { capture: true, passive: false });
  // --- sichqoncha: bosish va hover ---
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let hoverRole = null, hoverRack = false, lastHover = 0, mouseIn = false, down = null;
  function pickAt(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hits = ray.intersectObjects([...pickables, ...rackGroup.children], true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.role && !o.userData.rack) o = o.parent;
      if (o && o.userData.role) return { role: o.userData.role };
      if (o && o.userData.rack) return { rack: true };
      if (h.object.parent && h.object.parent.parent === rackGroup) return { rack: true };
    }
    return null;
  }
  renderer.domElement.addEventListener("pointerdown", (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; });
  renderer.domElement.addEventListener("pointerup", (ev) => {
    if (!down) return;
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
    down = null;
    if (moved > 6 || ev.button !== 0) return;
    const h = pickAt(ev.clientX, ev.clientY);
    if (!h) return emit("select", null);
    if (h.rack) return emit("select", { kind: "rack" });
    openRole(h.role);
  });
  renderer.domElement.addEventListener("pointerdown", () => bump(300));
  // kursor harakati: 1 s davomida 60 fps (hodisalar orasida rejim uzilib qolmasin)
  renderer.domElement.addEventListener("pointermove", (ev) => { mouse.cx = ev.clientX; mouse.cy = ev.clientY; mouseIn = true; bump(1000); });
  renderer.domElement.addEventListener("pointerleave", () => { mouseIn = false; setHover(null, false); renderer.domElement.style.cursor = ""; wake(300); });
  function setHover(role, rack) {
    if (role === hoverRole && rack === hoverRack) return;
    hoverRole = role;
    hoverRack = rack;
    emit("hover", role ? { kind: "agent", role } : rack ? { kind: "rack" } : null);
  }
  function stepHover() {
    if (!mouseIn || performance.now() - lastHover < 90) return;
    lastHover = performance.now();
    const h = pickAt(mouse.cx, mouse.cy);
    setHover(h && h.role ? h.role : null, !!(h && h.rack));
    renderer.domElement.style.cursor = h ? "pointer" : "grab";
  }

  // --- kun/tun ---
  function dayFactor() {
    if (timeOfDay === "day") return 1;
    if (timeOfDay === "night") return 0;
    const d = new Date(), x = d.getHours() + d.getMinutes() / 60;
    return smooth(6, 8, x) * (1 - smooth(17.5, 19.5, x));
  }
  let lastDay = -1;
  function stepDay() {
    const d = dayFactor();
    if (Math.abs(d - lastDay) < 0.01) return;
    lastDay = d;
    sun.intensity = 0.35 + 2.7 * d;
    sun.color.set(d > 0.3 ? "#fff1d6" : "#9fb4ff");
    hemi.intensity = 0.45 + 0.5 * d;
    for (const l of lamps) { l.intensity = (1 - d) * 16; l.visible = l.intensity > 0.01; }   // kunduzi chiroqlar o'chiq (shader bir marta qayta kompilyatsiya)
    if (lampShade) lampShade.material.emissiveIntensity = (1 - d) * 1.5;
    const night = d < 0.4;
    if (night !== skyNight) { skyNight = night; skyTex.redraw(night); for (const v of skyViews) v.needsUpdate = true; }
    renderer.toneMappingExposure = 0.95 + d * 0.15;
  }

  // --- har kadr ---
  function resize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    camera.left = (-VIEW_H * aspect) / 2;
    camera.right = (VIEW_H * aspect) / 2;
    camera.top = VIEW_H / 2;
    camera.bottom = -VIEW_H / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    wake(200);
  }
  const clockT = new THREE.Clock();
  let lastScreens = 0, lastClock = 0, lastU = 0, lastAz = 0;

  // ---------- render-on-demand ----------
  // interactive (kamera tween/damping, kursor) — 60 fps; ambient (yurish, busy, konvert, pong/TV) — 30 fps;
  // idle — 0: rAF so'ralmaydi, faqat invalidate() bitta kadr chizadi. document.hidden — kadr yo'q.
  function invalidate() {
    if (!rafId && !disposed && !document.hidden) rafId = requestAnimationFrame(tick);
  }
  function bump(ms) { interactiveUntil = Math.max(interactiveUntil, performance.now() + ms); invalidate(); }
  function wake(ms) { settleUntil = Math.max(settleUntil, performance.now() + ms); invalidate(); }
  function modeAt(t) {
    if (camAnim || t < interactiveUntil) return "interactive";
    if (animating || t < settleUntil) return "ambient";
    return "idle";
  }
  function tick(ts) {
    rafId = 0;
    if (disposed || document.hidden) return;
    const m = modeAt(ts);
    if (m !== "idle" && ts - lastFrame < 1000 / (m === "interactive" ? 60 : 30) - 2) { rafId = requestAnimationFrame(tick); return; }
    lastFrame = ts;
    const t0 = performance.now();
    renderFrame();
    frameMs = performance.now() - t0;
    frameTimes.push(ts);
    while (frameTimes.length && frameTimes[0] < ts - 1000) frameTimes.shift();
    mode = modeAt(performance.now());
    if (mode !== "idle" && !rafId) rafId = requestAnimationFrame(tick);
  }
  controls.addEventListener("change", () => bump(120));
  const onVisibility = () => { if (!document.hidden) wake(300); };
  document.addEventListener("visibilitychange", onVisibility);
  // Jim paytda (kadr yo'q) ham vaqtga bog'liq ishlar uyg'otadi: tanaffus/o'yin vaqti, soat daqiqasi
  let lastMinute = new Date().getMinutes();
  const idleTimer = setInterval(() => {
    if (rafId || document.hidden || disposed) return;
    const m = new Date().getMinutes();
    if (m !== lastMinute) { lastMinute = m; return invalidate(); }
    const tn = now();
    for (const e of ents.values()) {
      if (e.mode === "seat" && e.state === "idle" && (tn > e.nextBreak || tn > (e.nextGame || 0))) return invalidate();
      if (e.mode === "spot" && tn > e.dwellUntil) return invalidate();
    }
  }, 1000);

  function entityAnimating(e, tn) {
    return e.mode !== "seat" || e.state === "busy" || e.state === "waiting" || e.gaming || e.helpers.length > 0 || e.ringBusy
      || tn < (e.sitUntil || 0) || tn < (e.holdUntil || 0);
  }

  function renderFrame() {
    renderer.info.reset();
    const dt = Math.min(0.2, clockT.getDelta()), t = clockT.elapsedTime;
    stepCam(dt);
    if (!camAnim && controls.update()) bump(120);
    clampTarget();
    updateWalls();
    stepHover();
    for (const e of ents.values()) stepEntity(e, dt, t);
    stepPong(dt);
    const tvOn = SPOTS.some((sp) => sp.kind === "console" && sp.taken && sp.taken.mode === "spot" && sp.taken.spot === sp);
    if (tvOn !== tvPlay.on) { tvPlay.on = tvOn; if (tvOn) tvPlay.game = "football"; tvTex.redraw(t); }
    for (let i = envelopes.length - 1; i >= 0; i--) {
      const v = envelopes[i];
      v.t += dt;
      const p = Math.min(1, v.t / v.dur);
      v.g.position.lerpVectors(v.a, v.b, p);
      v.g.position.y += Math.sin(p * Math.PI) * 3;
      v.g.rotation.y += dt * 5;
      if (p >= 1) { v.g.removeFromParent(); envelopes.splice(i, 1); }
    }
    // ekran teksturalari ~4 Hz (faqat chizilayotgan kadrlarda)
    if (t - lastScreens > 0.25) {
      lastScreens = t;
      for (const d of desks.values()) if (d.screenState === "busy" || d.screenState === "waiting" || d.screenState === "game") d.screenTex.redraw(d.screenState, t, d.accent);
      if (tvPlay.on) tvTex.redraw(t);
      arcadeTex.redraw(t);
    }
    if (t - lastClock > 1) { lastClock = t; clockTex.redraw(); stepDay(); }
    services.forEach((s, i) => {
      const L = rackLeds[i];
      if (!L) return;
      const on = s.running ? (Math.sin(t * 3 + L.phase) > -0.6) : true;
      L.ledStatus.material.emissive.set(s.running ? (on ? "#2dff6a" : "#0b4a1e") : "#ff2d2d");
      L.ledAct.material.emissive.set(s.running && Math.sin(t * 17 + L.phase * 3) > 0.2 ? "#ffb347" : "#000000");
    });
    for (let i = services.length; i < rackLeds.length; i++) { rackLeds[i].ledStatus.material.emissive.set("#000000"); rackLeds[i].ledAct.material.emissive.set("#000000"); }
    if (coffeeLed) coffeeLed.visible = Math.sin(t * 2) > -0.3;
    for (const e of ents.values()) emitActivity(e);
    // yozuvlar o'lchami zoom'ga qarab (1 dunyo birligi necha piksel) — UI 'view' hodisasi bilan yorliqlarni moslaydi
    const u = (wrap.clientHeight * camera.zoom) / VIEW_H, az = azimuth();
    if (Math.abs(u - lastU) > 0.3 || Math.abs(az - lastAz) > 0.05) {
      lastU = u;
      lastAz = az;
      emit("view", { zoom: camera.zoom, azimuth: az, pxPerUnit: u });
    }
    renderer.render(scene, camera);
    lastCalls = renderer.info.render.calls;
    lastTris = renderer.info.render.triangles;
    labelRenderer.render(scene, camera);
    const tn = now();
    animating = envelopes.length > 0 || pongBall.visible || tvPlay.on || [...ents.values()].some((e) => entityAnimating(e, tn));
  }

  // ---------- sifat: GTAO yo'q (foydalanuvchi qarori 2026-12-03); farq — pixelRatio va soya ----------
  let quality = "med";
  function setQuality(level) {
    quality = QUALITY[level] ? level : "med";
    const Q = QUALITY[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio));
    if (renderer.shadowMap.type !== Q.shadowType) {
      renderer.shadowMap.type = Q.shadowType;
      scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    }
    if (sun.shadow.mapSize.x !== Q.shadowMap) {
      sun.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    resize();
  }
  function setTimeOfDay(m) {
    timeOfDay = ["day", "night"].includes(m) ? m : "auto";
    lastDay = -1;
    stepDay();
    wake(200);
  }
  function setHighlight(role) {
    if (role === highlightRole) return;
    highlightRole = role || null;
    wake(400);
  }

  const _proj = new THREE.Vector3();
  function projectToScreen(key) {
    let obj = null;
    const lab = labels.get(key);
    if (lab && lab.obj.parent) obj = lab.obj;
    else if (key === "rack") _proj.copy(RACK_LABEL_POS);
    else if (ents.get(key)) obj = ents.get(key).person.root;
    else return null;
    if (obj) obj.getWorldPosition(_proj);
    _proj.project(camera);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    return { x: (_proj.x * 0.5 + 0.5) * w, y: (-_proj.y * 0.5 + 0.5) * h, visible: Math.abs(_proj.x) <= 1 && Math.abs(_proj.y) <= 1 && _proj.z <= 1 };
  }

  function stats() {
    const tn = performance.now();
    while (frameTimes.length && frameTimes[0] < tn - 1000) frameTimes.shift();
    return { fps: frameTimes.length, calls: lastCalls, tris: lastTris, frameMs: Math.round(frameMs * 100) / 100, mode: rafId || frameTimes.length ? mode : "idle" };
  }

  function dispose() {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearInterval(idleTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    wrap.removeEventListener("wheel", onWheel, { capture: true });
    controls.dispose();
    for (const key of [...labels.keys()]) detachLabel(key);
    const seen = new Set();
    scene.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      for (const m of o.material ? [].concat(o.material) : []) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const v of Object.values(m)) if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
        m.dispose();
      }
    });
    if (scene.environment) scene.environment.dispose();
    pmrem.dispose();
    if (sun.shadow.map) sun.shadow.map.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    if (!labelLayer) labelRenderer.domElement.remove();
  }

  setQuality(opts.quality || "med");
  stepDay();
  invalidate();
  // haqiqiy odam modellari (fon rejimida yuklanadi; tayyor bo'lgach xodimlar almashtiriladi)
  loadHumanKit(opts.assetsBase || "models/").then((k) => {
    if (disposed) return;
    kit = k;
    for (const e of [...ents.values()]) removeEntity(e);
    const o = office;
    office = null;
    if (o) update(o);
    for (const key of labels.keys()) placeLabel(key);
    wake(1500);
    emit("ready", {});
  }).catch((err) => {
    console.warn("odam modellari yuklanmadi — oddiy odamlar qoladi", err);
    emit("error", { stage: "assets", err });
    emit("ready", {});
  });

  return {
    update, resize, focus, setHighlight, cameraCommand, setQuality, setTimeOfDay, invalidate,
    attachLabel, detachLabel, projectToScreen, stats, dispose,
    debug: { camera, controls, scene, renderer, ents, spots: SPOTS, goVisit: (a, b) => goVisit(ents.get(a), ents.get(b)) },
  };
}
