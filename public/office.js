// Claude Office — piksel ofis. Sahna canvas'da (400x230 mantiqiy piksel) chiziladi, matnlar HTML ustqatlamda.
"use strict";

const W = 540, H = 240;
const canvas = document.getElementById("scene");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const wrap = document.getElementById("scene-wrap");

// tmux rang nomlari → hex (cpanel'dagi @color)
const TMUX_COLORS = {
  yellow: "#e5c07b", blue: "#61afef", green: "#98c379", colour141: "#b48ead",
  colour208: "#e07b39", magenta: "#c678dd", cyan: "#56b6c2", red: "#e06c75", colour39: "#4fb3e8", colour177: "#d787ff",
  colour45: "#00d7ff", colour214: "#ffaf00", colour118: "#87ff00", colour203: "#ff5f5f", colour99: "#875fff",
  colour37: "#00afaf", colour220: "#ffd700", colour170: "#d75fd7", white: "#e6e6e6",
};

// Stollar joylashuvi (stol usti chizig'i y)
const LAYOUT = {
  "team-lead": { x: 62, y: 114, boss: true },
  "system-architect": { x: 172, y: 110 }, "project-manager": { x: 248, y: 110 }, "business-analyst": { x: 324, y: 110 },
  "security-engineer": { x: 400, y: 110 },
  "backend-developer": { x: 150, y: 194 }, "frontend-developer": { x: 226, y: 194 }, "qa-engineer": { x: 302, y: 194 },
  "database-engineer": { x: 378, y: 194 }, "database-architect": { x: 454, y: 194 },
};
const SPARE = [{ x: 62, y: 194 }];

// Har bir xodimning tashqi ko'rinishi
const LOOK = {
  "team-lead": { hair: "#3b2a1a", skin: "#e0b48a", acc: "tie" },
  "system-architect": { hair: "#6b6b6b", skin: "#d39a6a", acc: "tie" },
  "project-manager": { hair: "#2c2c54", skin: "#b97a50", acc: "clipboard" },
  "business-analyst": { hair: "#7a4b24", skin: "#f1c9a5", acc: "glasses" },
  "backend-developer": { hair: "#1d1d1d", skin: "#c68e5f", acc: "hood" },
  "frontend-developer": { hair: "#b8862d", skin: "#d9a06b", acc: "headphones" },
  "qa-engineer": { hair: "#8e3b46", skin: "#f0c8a0", acc: "clipboard" },
  "database-engineer": { hair: "#5a3825", skin: "#eac09b", acc: "cap" },
  "database-architect": { hair: "#9a9a9a", skin: "#e8c39e", acc: "glasses" },
  "security-engineer": { hair: "#111111", skin: "#a8744f", acc: "headband" },
};
// Yordamchilar (subagentlar) — stol yonidagi shogirdlar
const HELPER_COLORS = {
  coder: "#61afef", tester: "#98c379", runner: "#b48ead", "gitlab-mr": "#e07b39",
  jira: "#c678dd", "tg-browser": "#56b6c2", reviewer: "#e5c07b", Explore: "#9aa5b8",
};
// Sahna kichik bo'lganda (drawer ochiq) yorliqlarda qisqa nom
const SHORT = {
  "team-lead": "lead", "system-architect": "sys-arch", "project-manager": "PM", "business-analyst": "BA",
  "backend-developer": "backend", "frontend-developer": "frontend", "qa-engineer": "QA", "devops-engineer": "DevOps", "mobile-developer": "mobile", "database-engineer": "DB-eng",
  "database-architect": "DB-arch", "security-engineer": "security",
};
const RACK = { x: 494, y: 100, w: 38, h: 100 };
const MODEL_LIST = ["opus", "sonnet", "haiku", "fable"];

let office = null;        // serverdan kelgan holat
// ?demo — barcha holatlarni ko'rsatish uchun soxta holatlar (ko'rinishni sinash, taqdimot)
const DEMO = new URLSearchParams(location.search).has("demo");
const DEMO_STATES = [
  ["busy", "4m", "SendMessage warehouse-backend-backend-developer", ["jira"]], ["busy", "2m", "Agent jira", ["jira"]],
  ["idle", "5m", "", []], ["busy", "1m", "Agent reviewer", ["reviewer", "tester"]],
  ["busy", "3m", "Agent coder", ["coder", "runner"]], ["waiting", "1m", "Bash npm install — ruxsat?", []],
  ["busy", "40s", "Agent coder", ["coder"]], ["off", "", "", []], ["busy", "6m", "Agent Explore", ["Explore"]],
  ["busy", "2m", "Agent runner", ["runner", "tg-browser"]],
];
let offices = [];
let scale = 2;
let hover = null;
let current = null;       // ochiq drawer: {kind:'agent'|'service', role|name, pane}

// ---------- chizish yordamchilari ----------

function px(x, y, w, h, c) {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// Stol joyi: ma'lum rollar o'z joyida; eski/noma'lum rollar (masalan, eski paneldagi coder, tester)
// bo'sh qolgan stollarga navbat bilan o'tiradi. "boshqaruvchi" — team-lead stoli.
const ALIAS = { boshqaruvchi: "team-lead" };
let seatCache = { key: "", map: {} };
function deskOf(role) {
  const agents = office ? office.agents : [];
  const key = agents.map((a) => a.role).join(",");
  if (seatCache.key !== key) {
    const map = {};
    const taken = new Set();
    for (const a of agents) {
      const known = LAYOUT[ALIAS[a.role] || a.role];
      if (known) { map[a.role] = known; taken.add(ALIAS[a.role] || a.role); }
    }
    const free = [...Object.keys(LAYOUT).filter((r) => !taken.has(r)).map((r) => ({ ...LAYOUT[r], boss: false })), ...SPARE];
    for (const a of agents) if (!map[a.role]) map[a.role] = free.shift() || SPARE[0];
    seatCache = { key, map };
  }
  return seatCache.map[role] || SPARE[0];
}

function drawRoom(frame) {
  const hour = new Date().getHours();
  const day = hour >= 7 && hour < 18;
  // devor
  px(0, 0, W, 52, "#2e3650");
  px(0, 44, W, 4, "#283047");
  px(0, 48, W, 4, "#1c2133");
  // derazalar
  for (const wx of [134, 252]) {
    px(wx - 2, 6, 64, 36, "#1a1f2e");
    px(wx, 8, 60, 32, day ? "#7ec8f0" : "#0e1a3a");
    if (day) {
      px(wx + 8 + (frame % 40) / 4, 14, 12, 3, "#ffffff");
      px(wx + 34, 22, 9, 2, "#e8f6ff");
    } else {
      for (let i = 0; i < 7; i++) if ((frame + i * 5) % 18 > 2) px(wx + 5 + i * 8, 11 + ((i * 7) % 20), 1, 1, "#fff8c0");
      px(wx + 46, 12, 5, 5, "#f4f1c9");
    }
    px(wx + 29, 8, 2, 32, "#1a1f2e");
    px(wx, 23, 60, 2, "#1a1f2e");
  }
  // soat (haqiqiy vaqt)
  const now = new Date();
  const cx0 = 222, cy0 = 22;
  px(cx0 - 7, cy0 - 7, 14, 14, "#d9d4c5");
  px(cx0 - 6, cy0 - 6, 12, 12, "#f6f2e6");
  ctx.strokeStyle = "#222";
  ctx.lineWidth = 1;
  const hand = (len, ang) => {
    ctx.beginPath();
    ctx.moveTo(cx0 + 0.5, cy0 + 0.5);
    ctx.lineTo(cx0 + 0.5 + Math.sin(ang) * len, cy0 + 0.5 - Math.cos(ang) * len);
    ctx.stroke();
  };
  hand(3, ((now.getHours() % 12) + now.getMinutes() / 60) * (Math.PI / 6));
  hand(5, now.getMinutes() * (Math.PI / 30));
  // vivеска
  px(14, 14, 100, 18, "#1b2030");
  px(15, 15, 98, 16, "#262d42");
  // kanban doska: stikerlar = xodimlar holati (yashil — ishlayapti, sariq — kutyapti, kulrang — tayyor)
  px(338, 6, 132, 38, "#d9d4c5");
  px(340, 8, 128, 34, "#f6f2e6");
  for (const x of [382, 426]) px(x, 8, 1, 34, "#c8c2b0");
  const agents = office ? office.agents : [];
  const col = { busy: [], waiting: [], idle: [] };
  for (const a of agents) (col[a.state === "off" ? "idle" : a.state] || col.idle).push(a);
  const notes = [["waiting", 344, "#f2c94c"], ["busy", 386, "#8fd694"], ["idle", 430, "#cfd6e4"]];
  for (const [k, x, c] of notes) {
    col[k].slice(0, 6).forEach((a, i) => {
      const nx = x + (i % 3) * 12, ny = 12 + Math.floor(i / 3) * 14;
      px(nx, ny, 10, 10, c);
      px(nx + 2, ny + 3, 6, 1, "rgba(0,0,0,0.35)");
      px(nx + 2, ny + 6, 4, 1, "rgba(0,0,0,0.35)");
    });
  }
  // pol (yog'och)
  for (let y = 52; y < H; y += 8) {
    for (let x = (((y - 52) / 8) % 2) * 12 - 12; x < W; x += 24) px(x, y, 24, 8, ((x + y) / 8) % 2 ? "#4a3b2f" : "#45372c");
    px(0, y, W, 1, "#3a2e25");
  }
  // team-lead kabineti: gilam va shisha devor
  px(16, 126, 92, 26, "#5b2b35");
  px(18, 128, 88, 22, "#6d3540");
  px(120, 52, 3, 108, "rgba(170,215,240,0.45)");
  px(120, 52, 3, 2, "#9fb8c9");
  px(0, 158, 123, 3, "rgba(170,215,240,0.35)");
  // o'simliklar
  for (const [x, y] of [[128, 56], [8, 56], [476, 58]]) {
    px(x, y + 10, 10, 9, "#8a5a3c");
    px(x + 1, y + 2, 8, 8, "#3f8f4a");
    px(x - 1, y + 4, 4, 5, "#4fa65b");
    px(x + 7, y, 4, 6, "#4fa65b");
  }
  // oshxona burchagi: stol, kofe apparati, kuler
  px(14, 206, 82, 6, "#6b4f3a");
  px(14, 212, 82, 16, "#56402f");
  px(22, 190, 16, 16, "#222");
  px(24, 193, 12, 6, "#3a3a3a");
  px(33, 202, 2, 2, frame % 6 < 3 ? "#e74c3c" : "#7a1f17");
  px(42, 201, 5, 5, "#f2f2f2");
  px(50, 201, 5, 5, "#e5c07b");
  px(82, 178, 10, 28, "#cfd8dc");
  px(83, 170, 8, 9, "#64b5f6");
}

// Yordamchi (subagent) — kichik shogird, stol yonida turadi
function drawHelper(x, y, color, frame, i) {
  const bob = (frame + i * 2) % 4 < 2 ? 0 : 1;
  px(x - 3, y - 20 + bob, 7, 6, "#e8c39e");      // bosh
  px(x - 3, y - 20 + bob, 7, 2, shade(color, 0.6)); // soch/kepka
  px(x - 2, y - 17 + bob, 1, 1, "#1a1a1a");
  px(x + 2, y - 17 + bob, 1, 1, "#1a1a1a");
  px(x - 4, y - 14 + bob, 9, 9, color);           // tana
  px(x - 3, y - 5, 3, 5, "#2e3342");              // oyoqlar
  px(x + 1, y - 5, 3, 5, "#2e3342");
  // qo'lida papka/noutbuk — ishlayotganini bildiradi
  px(x + 4, y - 11 + bob, 4, 5, "#d9dde6");
  if (frame % 6 < 3) px(x + 5, y - 10 + bob, 2, 1, color);
}

function drawPerson(x, deskY, look, color, state, frame) {
  const shirt = color;
  if (state === "off") {
    // stolda boshini qo'yib uxlayapti
    px(x - 8, deskY - 9, 16, 9, shirt);
    px(x - 5, deskY - 13, 10, 7, look.hair);
    px(x - 4, deskY - 8, 8, 2, look.skin);
    const z = frame % 14;
    if (z < 11) {
      ctx.fillStyle = "#cfd6ff";
      ctx.font = "bold 7px monospace";
      ctx.fillText("z", x + 7, deskY - 14 - z / 2);
      if (z > 5) ctx.fillText("Z", x + 11, deskY - 20 - z / 2);
    }
    return;
  }
  const bob = state === "busy" && frame % 4 < 2 ? 1 : 0;
  const hy = deskY - 30 + bob; // boshi tepasi
  // tana va yelkalar
  px(x - 8, hy + 10, 16, deskY - hy - 10, shirt);
  px(x - 8, hy + 10, 16, 2, shade(shirt, 1.18));
  px(x - 1, hy + 10, 2, 3, shade(shirt, 0.7));
  if (look.acc === "hood") { px(x - 7, hy + 2, 2, 9, shade(shirt, 0.8)); px(x + 5, hy + 2, 2, 9, shade(shirt, 0.8)); }
  // bo'yin va bosh
  px(x - 2, hy + 9, 4, 2, shade(look.skin, 0.85));
  px(x - 5, hy, 10, 9, look.skin);
  px(x - 5, hy, 10, 3, look.hair);
  px(x - 5, hy + 3, 1, 3, look.hair);
  px(x + 4, hy + 3, 1, 3, look.hair);
  px(x - 4, hy + 3, 2, 1, look.hair);
  // ko'zlar (vaqti-vaqti bilan pirpiraydi), og'iz
  const blink = frame % 37 === 0;
  if (!blink) { px(x - 3, hy + 5, 2, 2, "#1a1a1a"); px(x + 1, hy + 5, 2, 2, "#1a1a1a"); px(x - 3, hy + 5, 1, 1, "#fff"); px(x + 1, hy + 5, 1, 1, "#fff"); }
  else { px(x - 3, hy + 6, 2, 1, "#1a1a1a"); px(x + 1, hy + 6, 2, 1, "#1a1a1a"); }
  if (state === "waiting") px(x - 1, hy + 7, 2, 2, "#7a2e2e");
  else px(x - 1, hy + 8, 3, 1, shade(look.skin, 0.7));
  // aksessuarlar
  switch (look.acc) {
    case "tie": px(x - 1, hy + 11, 2, 7, "#c0392b"); px(x - 3, hy + 10, 2, 2, "#eee"); px(x + 1, hy + 10, 2, 2, "#eee"); break;
    case "glasses": px(x - 4, hy + 4, 8, 1, "#222"); px(x - 4, hy + 4, 3, 3, "rgba(150,210,255,0.45)"); px(x + 1, hy + 4, 3, 3, "rgba(150,210,255,0.45)"); break;
    case "headband": px(x - 5, hy + 2, 10, 2, "#e74c3c"); break;
    case "cap": px(x - 5, hy - 2, 10, 4, "#e24329"); px(x + 3, hy + 1, 5, 2, "#c13a22"); break;
    case "headphones": px(x - 5, hy - 2, 10, 2, "#333"); px(x - 7, hy + 3, 2, 5, "#2aa1da"); px(x + 5, hy + 3, 2, 5, "#2aa1da"); break;
  }
  if (state === "busy") {
    // ekran nuri yuzda, klaviaturada yozayotgan qo'llar
    ctx.fillStyle = "rgba(140,200,255,0.18)";
    ctx.fillRect(x - 4, hy + 3, 8, 6);
    px(x - 11, deskY - 3 - (frame % 2), 4, 3, look.skin);
    px(x + 7, deskY - 2 - ((frame + 1) % 2), 4, 3, look.skin);
  } else if (state === "waiting") {
    // qo'l ko'tarilgan
    px(x + 8, hy - 5, 3, 17, shirt);
    px(x + 8, hy - 9, 3, 4, look.skin);
  } else {
    // kofe ichyapti
    px(x + 4, hy + 11, 6, 6, "#f2f2f2");
    px(x + 10, hy + 12, 2, 3, "#f2f2f2");
    px(x + 5, hy + 11, 4, 1, "#6b3e26");
    px(x + 2, hy + 14, 3, 3, look.skin);
    if (frame % 8 < 6) {
      px(x + 6 + (frame % 2), hy + 8 - (frame % 3), 1, 2, "rgba(255,255,255,0.55)");
      px(x + 8 - (frame % 2), hy + 5 - (frame % 3), 1, 2, "rgba(255,255,255,0.35)");
    }
  }
}

function drawDesk(d, agent, frame, hovered) {
  const { x, y, boss } = d;
  const w = boss ? 66 : 54;
  const color = TMUX_COLORS[agent.color] || "#8899aa";
  const look = LOOK[ALIAS[agent.role] || agent.role] || { hair: "#333", skin: "#e0b48a", acc: "" };
  const st = agent.state;
  // stul suyanchig'i
  px(x - 11, y - 34, 22, 30, boss ? "#5a3a28" : "#2b2b38");
  px(x - 10, y - 33, 20, 3, boss ? "#6e4a33" : "#363648");
  drawPerson(x, y, look, color, st, frame);
  // stol
  if (hovered) px(x - w / 2 - 2, y - 2, w + 4, 24, "rgba(229,192,123,0.35)");
  px(x - w / 2, y, w, 4, boss ? "#7a4a26" : "#8b5a2b");
  px(x - w / 2, y + 4, w, 13, boss ? "#5e381c" : "#6b4423");
  px(x - w / 2, y + 4, w, 1, "#4a2f18");
  px(x - w / 2 + 2, y + 17, 3, 3, "#3b2616");
  px(x + w / 2 - 5, y + 17, 3, 3, "#3b2616");
  // noutbuk (qopqog'ining orqasi bizga qaragan)
  if (st !== "off") {
    px(x - 8, y - 9, 16, 9, "#8f98aa");
    px(x - 7, y - 8, 14, 7, "#b7bfcf");
    px(x - 1, y - 6, 2, 2, st === "busy" ? color : "#e8ecf3");
    if (st === "busy") {
      ctx.fillStyle = color;
      for (let i = 0; i < 4; i++) {
        const fx = x - 7 + ((frame * 3 + i * 5) % 15);
        const fy = y - 11 - ((frame + i * 3) % 10);
        ctx.fillRect(fx, fy, 1, 1);
      }
    }
  } else {
    px(x - 8, y - 2, 16, 2, "#7d8596");
  }
  // stol buyumlari
  if (look.acc === "clipboard") { px(x + 14, y - 3, 7, 4, "#d8c39a"); px(x + 16, y - 4, 3, 1, "#888"); }
  if (boss) { px(x - 28, y - 3, 8, 3, "#e8e2d0"); px(x + 21, y - 6, 5, 6, "#2d6a4f"); px(x + 22, y - 9, 3, 3, "#3f8f4a"); }
  px(x + w / 2 - 10, y - 1, 6, 1, "#ddd"); // qog'oz
  // ishlayotgan yordamchilar: stolning chap va o'ng yonida (qolganlari yorliq ostidagi belgilarda)
  (agent.helpers || []).slice(0, 2).forEach((hlp, i) => {
    const hx = i === 0 ? x - w / 2 - 5 : x + w / 2 + 5;
    drawHelper(hx, y + 14, HELPER_COLORS[hlp.type] || "#aab", frame, i);
  });
}

function drawRack(frame, hovered) {
  const { x, y, w, h } = RACK;
  const services = office ? office.services : [];
  if (hovered) px(x - 2, y - 2, w + 4, h + 4, "rgba(229,192,123,0.35)");
  px(x, y, w, h, "#1e2129");
  px(x + 1, y + 1, w - 2, h - 2, "#262a35");
  const slots = Math.max(6, services.length);
  for (let i = 0; i < slots; i++) {
    const sy = y + 4 + i * 13;
    if (sy + 10 > y + h) break;
    px(x + 3, sy, w - 6, 10, "#14161c");
    px(x + 5, sy + 4, 18, 1, "#2e3342");
    const s = services[i];
    let led = "#2a2f3a";
    if (s) led = s.running ? ((frame + i) % 4 < 3 ? "#5cff7a" : "#2c7a3a") : "#ff4d4d";
    px(x + w - 9, sy + 3, 3, 3, led);
    if (s && s.running) px(x + w - 14, sy + 3, 2, 3, (frame + i * 2) % 3 ? "#ffd166" : "#7a6320");
  }
}

// ---------- sahna sikli ----------

// 3D ko'rinish (office3d.js) ulangan bo'lsa, 2D sahna chizilmaydi
let view3d = null;
window.setView3d = (v) => {
  view3d = v;
  document.body.classList.add("three");
  renderOverlay();
  resize();
};

function render() {
  if (view3d) return;
  const frame = Math.floor(performance.now() / 160);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, W, H);
  drawRoom(frame);
  const agents = office ? office.agents : [];
  const placed = agents.map((a, i) => ({ a, d: deskOf(a.role, i) })).sort((p, q) => p.d.y - q.d.y);
  for (const { a, d } of placed) drawDesk(d, a, frame, hover && hover.role === a.role);
  drawRack(frame, hover && hover.rack);
  requestAnimationFrame(render);
}

// Token soni: 1234567 -> "1.2M", 45600 -> "46k"
function fmtTok(n) {
  n = n || 0;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function place(e, x, y) {
  e.style.left = `${x * scale}px`;
  e.style.top = `${y * scale}px`;
  overlay.appendChild(e);
}

function renderOverlay() {
  overlay.textContent = "";
  if (view3d) return view3d.update(office);
  if (!office) return;
  const sign = el("div", "tag", `ISHONCH IT · ${office.repo}`);
  sign.style.fontSize = `${Math.max(9, 4.5 * scale)}px`;
  place(sign, 64, 17);
  const board = el("div", "tag", "kanban");
  board.style.opacity = "0.75";
  place(board, 404, 44);
  office.agents.forEach((a, i) => {
    const d = deskOf(a.role, i);
    const tag = el("div", "tag");
    const tok = a.tokens && a.tokens.today ? ` · ${fmtTok(a.tokens.today)}` : "";
    if (scale < 2) tag.append(`${i + 1} ${SHORT[a.role] || a.role}`);
    else tag.append(`${i + 1} ${a.role} `, el("small", null, `${a.model || ""}${tok}`));
    place(tag, d.x, d.y + 21);
    let text = "", cls = "bubble";
    if (a.state === "busy") text = `${a.when ? a.when + " · " : ""}${a.what || "ishlayapti…"}`;
    else if (a.state === "waiting") { text = `⚠ ${a.what || "sizni kutyapti"}`; cls += " warn"; }
    else if (a.state === "off") { text = "💤 ishlamayapti"; cls += " off"; }
    else { text = `☕ tayyor${a.when ? " · " + a.when : ""}`; cls += " idle"; }
    if (text) place(el("div", cls, text), d.x, d.y - (a.state === "waiting" ? 40 : 36));
    if (a.helpers && a.helpers.length) {
      const chips = el("div", "chips");
      for (const hlp of a.helpers) {
        const c = el("span", "htag", hlp.type);
        c.style.borderColor = HELPER_COLORS[hlp.type] || "#aab";
        chips.appendChild(c);
      }
      place(chips, d.x, d.y + 30);
    }
  });
  const n = office.services.length;
  const dead = office.services.filter((s) => !s.running).length;
  const rackTag = el("div", "tag", n ? `🗄 servislar ${n - dead}/${n}` : "🗄 servislar");
  place(rackTag, RACK.x + RACK.w / 2, RACK.y + RACK.h + 3);
}

function resize() {
  if (view3d) {
    view3d.resize();
    if (current) fitTerm();
    return;
  }
  const stage = document.getElementById("stage").getBoundingClientRect();
  const s = Math.min((stage.width - 24) / W, (stage.height - 16) / H);
  scale = Math.max(1, Math.floor(s * 2) / 2);
  canvas.style.width = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
  overlay.style.setProperty("--s", scale);
  renderOverlay();
  if (current) fitTerm();
}

// ---------- sichqoncha ----------

function hitTest(ev) {
  const r = canvas.getBoundingClientRect();
  const lx = (ev.clientX - r.left) / scale, ly = (ev.clientY - r.top) / scale;
  if (lx >= RACK.x && lx <= RACK.x + RACK.w && ly >= RACK.y && ly <= RACK.y + RACK.h) return { rack: true };
  if (!office) return null;
  for (let i = 0; i < office.agents.length; i++) {
    const a = office.agents[i], d = deskOf(a.role, i);
    if (Math.abs(lx - d.x) < (d.boss ? 52 : 46) && ly > d.y - 40 && ly < d.y + 22) return { role: a.role, agent: a };
  }
  return null;
}

canvas.addEventListener("mousemove", (ev) => {
  hover = hitTest(ev);
  canvas.style.cursor = hover ? "pointer" : "default";
});
canvas.addEventListener("mouseleave", () => (hover = null));
canvas.addEventListener("click", (ev) => {
  const h = hitTest(ev);
  if (!h) return closeDrawer();
  if (h.rack) return openRack();
  openAgent(h.agent);
});

// ---------- drawer va terminal ko'zgusi ----------

const drawer = document.getElementById("drawer");
const termEl = document.getElementById("term");
const term = new Terminal({
  fontSize: 13, fontFamily: "ui-monospace, 'DejaVu Sans Mono', monospace", scrollback: 0,
  cursorBlink: false, theme: { background: "#0f1117" },
});
term.open(termEl);
term.onData((data) => current && send({ t: "input", pane: current.pane, data }));
let lastScreen = null;

// Nusxalash Claude terminalidagidek: matn sichqoncha bilan tanlansa — qo'yib yuborilganda o'zi nusxalanadi
// (ikki/uch marta bosish — so'z/qator ham). Tanlash paytida ekran yangilanmaydi, aks holda tanlov o'chib ketadi.
let selecting = false;
termEl.addEventListener("mousedown", (ev) => { if (ev.button === 0) selecting = true; });
document.addEventListener("mouseup", () => {
  if (!selecting) return;
  selecting = false;
  setTimeout(() => {
    const text = term.hasSelection() ? term.getSelection() : "";
    if (text.trim()) copyText(text).then((ok) => toast(ok ? "📋 Nusxalandi" : "Nusxalab bo'lmadi", !ok, null, 1500));
    fitTerm();   // tanlash paytida kelgan ekranni chizamiz
  }, 0);
});
term.attachCustomKeyEventHandler((ev) => {
  if (ev.type === "keydown" && ev.ctrlKey && ev.shiftKey && ev.code === "KeyC") {
    if (term.hasSelection()) copyText(term.getSelection()).then((ok) => ok && toast("📋 Nusxalandi", false, null, 1500));
    return false;
  }
  return true;
});
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = el("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    term.focus();
    return ok;
  }
}
let lastStart = 0; // ko'rsatilayotgan birinchi qator (ekran qirqilganda)

// Sichqoncha g'ildiragi → agentga (Claude o'z tarixini scroll qiladi; servis logi — tmux tarixidan)
termEl.addEventListener("wheel", (ev) => {
  if (!current || !lastScreen) return;
  ev.preventDefault();
  ev.stopPropagation();
  const scr = termEl.querySelector(".xterm-screen").getBoundingClientRect();
  const x = Math.floor((ev.clientX - scr.left) / (scr.width / term.cols)) + 1;
  const y = Math.floor((ev.clientY - scr.top) / (scr.height / term.rows)) + 1 + lastStart;
  const n = Math.min(5, Math.max(1, Math.round(Math.abs(ev.deltaY) / 50)));
  send({ t: "scroll", pane: current.pane, up: ev.deltaY < 0, n, x, y });
}, { capture: true, passive: false });

function openAgent(a) {
  current = { kind: "agent", role: a.role, pane: a.pane };
  if (view3d) view3d.focus(a.role);
  document.getElementById("task").placeholder =
    a.role === "boshqaruvchi" ? "Boshqaruvchiga topshiriq — u ishni ishchilarga bo'lib beradi…" : `${a.role} ga topshiriq yozing va Enter bosing…`;
  showDrawer();
}

function openService(s) {
  current = { kind: "service", name: s.name, pane: s.pane };
  if (view3d) view3d.focus("rack");
  document.getElementById("task").placeholder = "Servis terminaliga buyruq (masalan: Ctrl+C uchun terminalni bosing)…";
  showDrawer();
}

function openRack() {
  const services = office ? office.services : [];
  if (!services.length) return toast("Hozircha servis yo'q — runner'ga 'servislarni ishga tushir' deb yozing.");
  if (services.length === 1) return openService(services[0]);
  const menu = el("div", "card");
  Object.assign(menu.style, { position: "absolute", right: "8px", top: view3d ? "60px" : `${RACK.y * scale - 10}px`, pointerEvents: "auto", background: "#1d2029", border: "1px solid #2c3040", borderRadius: "8px", padding: "6px", display: "flex", flexDirection: "column", gap: "4px", zIndex: 3 });
  for (const s of services) {
    const b = el("button", "btn", `${s.running ? "🟢" : "🔴"} ${s.name}${s.running ? "" : ` (kod ${s.code})`}`);
    b.onclick = (e) => { e.stopPropagation(); menu.remove(); openService(s); };
    menu.appendChild(b);
  }
  overlay.appendChild(menu);
  setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
}

function showDrawer() {
  drawer.hidden = false;
  document.body.classList.add("drawer-open");
  lastScreen = null;
  document.getElementById("d-hist").hidden = true;
  term.reset();
  send({ t: "watch", pane: current.pane });
  updateDrawerHead();
  // Ochilishi bilan yozishga tayyor: klaviatura to'g'ridan-to'g'ri xodimning terminaliga (qayta bosish shart emas)
  const focusTerm = () => { if (!drawer.hidden && !document.body.classList.contains("guest")) term.focus(); };
  focusTerm();
  setTimeout(() => { resize(); requestFit(); focusTerm(); }, 220);
}

function closeDrawer() {
  if (!current) return;
  current = null;
  if (view3d) view3d.focus(null);
  drawer.hidden = true;
  document.body.classList.remove("drawer-open", "drawer-max");
  send({ t: "watch", pane: null });
  setTimeout(resize, 220);
}

const modelSel = document.getElementById("d-model");
const tokPill = document.getElementById("d-tok");
for (const m of MODEL_LIST) modelSel.appendChild(Object.assign(el("option", null, m), { value: m }));
let modelSwitching = false;
modelSel.onchange = () => {
  if (!current || current.kind !== "agent" || modelSwitching) return;
  const a = office && office.agents.find((x) => x.role === current.role);
  if (a && a.model === modelSel.value) return;
  modelSwitching = true;
  modelSel.disabled = true;
  send({ t: "model", pane: current.pane, model: modelSel.value });
  toast(`${current.role}: ${modelSel.value} modeliga o'tkazilmoqda (suhbat saqlanadi)…`);
  modelSel.blur();
};

function updateDrawerHead() {
  if (!current || !office) return;
  const title = document.getElementById("d-title");
  const pill = document.getElementById("d-state");
  const what = document.getElementById("d-what");
  const dot = document.getElementById("d-dot");
  if (current.kind === "agent") {
    const a = office.agents.find((x) => x.role === current.role);
    if (!a) return;
    title.textContent = a.role;
    modelSel.hidden = false;
    if (!modelSwitching && document.activeElement !== modelSel && a.model) modelSel.value = a.model;
    dot.style.background = TMUX_COLORS[a.color] || "#888";
    const label = { busy: "● ishlayapti", waiting: "⚠ sizni kutyapti", idle: "✓ tayyor", off: "○ ishlamayapti" }[a.state];
    pill.textContent = `${label}${a.when ? " · " + a.when : ""}`;
    pill.className = `pill ${a.state}`;
    what.textContent = a.what || "";
    const t = a.tokens || { today: 0, total: 0, ctx: 0, helpers: 0, parts: [] };
    const [tin = 0, tcw = 0, tcr = 0, tout = 0] = t.parts;
    tokPill.hidden = false;
    tokPill.textContent = `bugun ${fmtTok(t.today)} tok · kontekst ${fmtTok(t.ctx)}`;
    tokPill.title = [
      `Bugun: ${t.today.toLocaleString()} token (yordamchilar: ${t.helpers.toLocaleString()})`,
      `  kirish ${tin.toLocaleString()} · kesh yozish ${tcw.toLocaleString()}`,
      `  kesh o'qish ${tcr.toLocaleString()} (arzon, ~10% narx) · chiqish ${tout.toLocaleString()}`,
      `Butun suhbat: ${t.total.toLocaleString()} token`,
      `Joriy kontekst: ${t.ctx.toLocaleString()} token — katta bo'lsa /compact yoki yangi suhbat`,
    ].join("\n");
  } else {
    tokPill.hidden = true;
    const s = office.services.find((x) => x.name === current.name);
    title.textContent = `servis: ${current.name}`;
    modelSel.hidden = true;
    dot.style.background = s && s.running ? "#5cff7a" : "#ff4d4d";
    pill.textContent = s ? (s.running ? "● ishlayapti" : `✗ to'xtagan (kod ${s.code})`) : "yopilgan";
    pill.className = `pill ${s && s.running ? "busy" : "off"}`;
    what.textContent = "";
  }
}

// Monospace belgi o'lchami (px) — terminal shriftida o'lchanadi
const charCache = {};
function charSize(font) {
  if (!charCache[font]) {
    const probe = el("span", null, "M".repeat(100));
    Object.assign(probe.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre", fontFamily: term.options.fontFamily, fontSize: `${font}px`, lineHeight: "normal" });
    document.body.appendChild(probe);
    const r = probe.getBoundingClientRect();
    probe.remove();
    charCache[font] = { w: r.width / 100, h: Math.ceil(r.height) + 1 };
  }
  return charCache[font];
}

// Agent oynasini drawer o'lchamiga moslashni so'raymiz: Claude o'qiladigan shriftda butun ekranni qayta chizadi
const FIT_FONT = 13;
let fitTimer = null;
function requestFit() {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    if (!current) return;
    const c = charSize(FIT_FONT);
    const cols = Math.floor((drawer.clientWidth - 40) / c.w);
    const rows = Math.floor((termEl.clientHeight - 14) / c.h);
    send({ t: "fit", pane: current.pane, cols, rows });
  }, 250);
}

function fitTerm() {
  if (!lastScreen || selecting) return;
  const { cols, rows } = lastScreen;
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2) return;
  const w = drawer.clientWidth - 40, h = termEl.clientHeight - 14;
  // Butun ekran sig'adigan eng katta shrift (14 dan 9 gacha); sig'masa — pastki qismi ko'rsatiladi
  let font = 14;
  while (font > 9) {
    const c = charSize(font);
    if (c.w * cols <= w && c.h * rows <= h) break;
    font--;
  }
  if (charSize(font).w * cols > w) font = Math.max(7, Math.floor(w / (cols * charSize(10).w / 10)));
  if (term.options.fontSize !== font) term.options.fontSize = font;
  const vis = Math.max(5, Math.min(rows, Math.floor(h / charSize(font).h)));
  if (term.cols !== cols || term.rows !== vis) term.resize(cols, vis);
  // Hamma qator sig'masa: oxiridagi bo'sh qatorlarni tashlab, mazmunli qismning pastini ko'rsatamiz
  const lines = lastScreen.screen.replace(/\n$/, "").split("\n");
  const plain = (l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim();
  let end = lines.length;
  if (vis < lines.length) {
    while (end > 0 && !plain(lines[end - 1])) end--;
    if (lastScreen.cursor) end = Math.max(end, lastScreen.cy + 1);
    end = Math.max(end, Math.min(lines.length, vis));
  }
  const start = Math.max(0, end - vis);
  lastStart = start;
  const shown = lines.slice(start, end);
  const cy = lastScreen.cy - start;
  let out = "\x1b[?25l\x1b[H\x1b[2J\x1b[0m" + shown.join("\r\n\x1b[0m");
  if (lastScreen.cursor && cy >= 0 && cy < vis) out += `\x1b[${cy + 1};${lastScreen.cx + 1}H\x1b[?25h`;
  term.write(out);
}

document.getElementById("d-close").onclick = closeDrawer;
document.getElementById("d-max").onclick = () => {
  document.body.classList.toggle("drawer-max");
  setTimeout(() => { resize(); requestFit(); if (!document.body.classList.contains("guest")) term.focus(); }, 220);
};
// Topshiriqlar tarixi (terminaldagidek ↑/↓), brauzerda saqlanadi
const HIST_KEY = "claude-office-task-history";
let taskHist = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
let histPos = taskHist.length;
let histDraft = "";
const taskInput = document.getElementById("task");
taskInput.addEventListener("keydown", (ev) => {
  if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
  if (!taskHist.length) return;
  ev.preventDefault();
  if (histPos === taskHist.length) histDraft = taskInput.value;
  histPos = Math.max(0, Math.min(taskHist.length, histPos + (ev.key === "ArrowUp" ? -1 : 1)));
  taskInput.value = histPos === taskHist.length ? histDraft : taskHist[histPos];
  taskInput.setSelectionRange(taskInput.value.length, taskInput.value.length);
});

document.getElementById("task-form").onsubmit = (ev) => {
  ev.preventDefault();
  const input = document.getElementById("task");
  const text = input.value.trim();
  if (!text || !current) return;
  send({ t: "task", pane: current.pane, text });
  if (taskHist[taskHist.length - 1] !== text) taskHist.push(text);
  taskHist = taskHist.slice(-100);
  localStorage.setItem(HIST_KEY, JSON.stringify(taskHist));
  histPos = taskHist.length;
  toast(`→ ${current.role || current.name} ga yuborildi`);
  input.value = "";
};

// ---------- ofislar, modal ----------

function renderOffices() {
  const nav = document.getElementById("offices");
  nav.textContent = "";
  for (const s of offices) {
    const b = el("button", office && office.sess === s ? "active" : "", s.slice(3));
    b.onclick = () => { closeDrawer(); send({ t: "office", sess: s }); };
    nav.appendChild(b);
  }
  document.getElementById("branch").textContent = office && office.branch ? `⎇ ${office.branch}` : "";
  const tokTotal = document.getElementById("tok-total");
  tokTotal.textContent = "";
  if (office) tokTotal.append("bugun ", el("b", null, fmtTok(office.agents.reduce((sum, a) => sum + ((a.tokens && a.tokens.today) || 0), 0))), " token");
  document.getElementById("empty").hidden = !!office;
}

const modal = document.getElementById("modal");
document.getElementById("btn-open").onclick = () => {
  document.getElementById("m-dir").value = office ? office.dir : "";
  document.getElementById("m-convos").textContent = "";
  modal.hidden = false;
};
document.getElementById("m-cancel").onclick = () => (modal.hidden = true);
document.getElementById("m-load").onclick = () => send({ t: "convos", dir: document.getElementById("m-dir").value.trim() });
document.getElementById("m-go").onclick = () => {
  const dir = document.getElementById("m-dir").value.trim();
  if (!dir) return;
  const pick = document.querySelector("input[name=convo]:checked");
  send({ t: "open", dir, resume: pick && pick.value ? pick.value : null });
  modal.hidden = true;
  toast("Ofis ochilmoqda…");
};

function renderConvos(list) {
  const box = document.getElementById("m-convos");
  box.textContent = "";
  const add = (value, text, sub, checked) => {
    const l = el("label");
    const r = el("input");
    Object.assign(r, { type: "radio", name: "convo", value, checked });
    l.append(r, text);
    if (sub) l.append(" ", el("small", null, sub));
    box.appendChild(l);
  };
  add("", "Yangi suhbat", "", true);
  for (const c of list) add(c.id, c.title, c.when, false);
}

// ---------- bildirishnomalar ----------

let audio = null;
function beep(freq) {
  try {
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.08, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.25);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.25);
  } catch {}
}
function toast(text, warn, onclick, ms) {
  const t = el("div", "toast" + (warn ? " warn" : ""), text);
  t.onclick = () => { t.remove(); onclick && onclick(); };
  document.getElementById("toasts").appendChild(t);
  setTimeout(() => t.remove(), ms || (warn ? 12000 : 6000));
}

// ---------- bildirishnomalar (🔔) ----------
// Xodim ishini tugatdi / ruxsat kutyapti — cpanel-hook yozadi, server yuboradi. Tizim (Ubuntu) bildirishnomasi
// yo'q: hammasi shu ro'yxatda o'qilmagan bo'lib turadi; bosilsa o'qilgan bo'ladi va o'sha xodim ochiladi.
const READ_KEY = "claude-office-notif-read";
let notifs = [];
const readIds = new Set(JSON.parse(localStorage.getItem(READ_KEY) || "[]"));
const seenIds = new Set();
let pendingOpen = null;   // boshqa ofisdagi xodim — ofis almashgach ochiladi
const bell = document.getElementById("btn-bell"), notifPanel = document.getElementById("notif-panel");

function saveRead() {
  localStorage.setItem(READ_KEY, JSON.stringify([...readIds].slice(-500)));
}
function renderNotifs() {
  const unread = notifs.filter((n) => !readIds.has(n.id)).length;
  const badge = document.getElementById("bell-n");
  badge.textContent = unread > 99 ? "99+" : unread || "";
  badge.hidden = !unread;
  const list = document.getElementById("notif-list");
  list.textContent = "";
  if (!notifs.length) list.appendChild(el("div", "notif-empty", "Hozircha bildirishnoma yo'q"));
  for (const n of [...notifs].reverse()) {
    const row = el("div", "notif" + (readIds.has(n.id) ? "" : " unread") + (n.warn ? " warn" : ""));
    const when = new Date(n.ts * 1000);
    const today = when.toDateString() === new Date().toDateString();
    row.append(
      el("div", "notif-msg", n.msg),
      el("div", "notif-meta", `${(n.sess || "").replace(/^cp-/, "")} · ${today ? "" : when.toLocaleDateString("uz-UZ") + " "}${when.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" })}`),
    );
    row.onclick = () => openNotif(n);
    list.appendChild(row);
  }
}
function openNotif(n) {
  readIds.add(n.id);
  saveRead();
  renderNotifs();
  notifPanel.hidden = true;
  if (office && office.sess === n.sess) return openNotifAgent(n);
  pendingOpen = n;
  closeDrawer();
  send({ t: "office", sess: n.sess });
}
function openNotifAgent(n) {
  const a = office.agents.find((x) => x.pane === n.pane) || office.agents.find((x) => x.role === n.role);
  if (a) openAgent(a);
}
function gotNotifs(items, initial) {
  notifs = items || [];
  for (const n of notifs) {
    if (seenIds.has(n.id)) continue;
    seenIds.add(n.id);
    if (initial) continue;   // sahifa ochilganda eski tarix toast bo'lib chiqmaydi
    toast(`${(n.sess || "").replace(/^cp-/, "")} · ${n.msg}`, n.warn, () => openNotif(n));
    beep(n.warn ? 880 : 660);
  }
  renderNotifs();
}
bell.onclick = (ev) => {
  ev.stopPropagation();
  notifPanel.hidden = !notifPanel.hidden;
};
document.getElementById("notif-readall").onclick = () => {
  notifs.forEach((n) => readIds.add(n.id));
  saveRead();
  renderNotifs();
};
notifPanel.onclick = (ev) => ev.stopPropagation();
document.addEventListener("click", () => (notifPanel.hidden = true));

// ---------- klaviatura ----------

document.addEventListener("keydown", (ev) => {
  const inTerm = document.activeElement && document.activeElement.classList.contains("xterm-helper-textarea");
  const inInput = document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) && !inTerm;
  if (inTerm || inInput || !modal.hidden) return;
  if (ev.key === "Escape") closeDrawer();
  const n = ev.key === "0" ? 10 : Number(ev.key); // 0 — 10-xodim
  if (office && n >= 1 && n <= office.agents.length) openAgent(office.agents[n - 1]);
});

// ---------- WebSocket ----------

let ws = null;
function send(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${location.pathname.replace(/[^/]*$/, "")}ws`);
  ws.onopen = () => current && send({ t: "watch", pane: current.pane });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "notifs") {
      gotNotifs(m.items, m.initial);
    } else if (m.t === "hello") {
      document.body.classList.toggle("guest", !!m.guest);
    } else if (m.t === "state") {
      offices = m.offices;
      office = m.office;
      if (DEMO && office) {
        office.agents.forEach((a, i) => {
          const d = DEMO_STATES[i % DEMO_STATES.length];
          [a.state, a.when, a.what] = d;
          a.helpers = d[3].map((type) => ({ type, desc: "" }));
          const today = [2400000, 640000, 310000, 1800000, 920000, 0, 560000, 450000, 380000, 1100000][i % 10];
          a.tokens = { today, total: today * 4, ctx: 30000 + i * 17000, helpers: Math.round(today * 0.4), parts: [today * 0.01, today * 0.12, today * 0.84, today * 0.03].map(Math.round) };
        });
        if (!office.services.length) office.services = [{ name: "app", running: true }, { name: "queue", running: false, code: "1" }, { name: "consumer", running: true }];
      }
      renderOffices();
      renderOverlay();
      if (pendingOpen && office && office.sess === pendingOpen.sess) {
        const n = pendingOpen;
        pendingOpen = null;
        openNotifAgent(n);
      }
      updateDrawerHead();
    } else if (m.t === "screen" && current && m.pane === current.pane) {
      lastScreen = m;
      fitTerm();
      document.getElementById("d-hist").hidden = !(m.back > 0);
      if (m.back > 0) document.getElementById("d-hist").textContent = `↑ tarixda ${m.back} qator yuqorida — pastga aylantiring`;
    } else if (m.t === "model-result") {
      modelSwitching = false;
      modelSel.disabled = false;
      toast(m.ok ? `✓ ${m.role}: endi ${m.model} modelida ishlaydi` : `✗ ${m.err}`, !m.ok);
    } else if (m.t === "convos") {
      renderConvos(m.list);
    } else if (m.t === "toast") {
      toast(m.text);
    } else if (m.t === "opened") {
      toast(m.ok ? "✓ Ofis ochildi" : `Ofis ochilmadi: ${m.err || "xato"}`, !m.ok);
    }
  };
  ws.onclose = () => setTimeout(connect, 1500);
}

// 3D modul uchun ochiq interfeys (office3d.js shu funksiyalarni chaqiradi)
window.officeApi = {
  getCurrent: () => current, openAgent, openRack, closeDrawer, fmtTok, toast,
  TMUX_COLORS, HELPER_COLORS, SHORT, ALIAS,
};
// 2D/3D almashtirish (tanlov brauzerda saqlanadi)
const viewBtn = document.getElementById("btn-view");
viewBtn.textContent = localStorage.getItem("claude-office-view") === "2d" ? "3D ko'rinish" : "2D ko'rinish";
viewBtn.onclick = () => {
  localStorage.setItem("claude-office-view", localStorage.getItem("claude-office-view") === "2d" ? "3d" : "2d");
  location.reload();
};

window.addEventListener("resize", () => { resize(); requestFit(); });
resize();
render();
connect();
