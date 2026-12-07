// Yangi sahna uchun dev harness (UI'siz). Parametrlar:
//  ?n=12 (xodimlar) · ?q=low|med|high · ?tod=day|evening|auto · ?hud=0 · ?labels=0 · ?focus=<role> · ?zoom=2.2&az=45
//  ?brand=<config/…json url> (devordagi brend belgisi; sukut ../public/config/brand.json) · ?insets=76,304,16,16 (top,left,right,bottom) · ?cycle=1 (holatlar 4 s da almashadi) · ?mail=1 (SendMessage konverti)
//  ?chars=<paket id> (public/packs: quaternius-ubc — sukut, ow — shaxsiy) · ?ow=<glb url>[,<glb url>…] (OW paketi, erkak asoslari o'rniga; ?ow=0 — UBC) · ?owf=<glb url>[,…] (ayol asoslari) · ?mocap=0 (real yozish mocap'isiz — eski engashib yozish) · ?helpers=1 · ?services=1 (bittasi to'xtagan) · ?rm=1 (reduced motion) · ?states=busy,waiting,idle,off …
import * as THREE from "three";
import { createScene } from "../public/src/scene/new.js";
import { colorOf } from "../public/src/core/roles.js";

const qs = new URLSearchParams(location.search);
const N = +(qs.get("n") || 12);
const ROLES = ["team-lead", "system-architect", "backend-developer", "frontend-developer", "qa-engineer", "ui-ux-designer", "technical-artist",
  "project-manager", "business-analyst", "database-engineer", "database-architect", "security-engineer", "frontend-developer-2", "backend-developer-2",
  "technical-artist-2", "devops-engineer", "mobile-developer", "game-designer", "qa-engineer-2", "system-architect-2"];
// tmux @color (cpanel) — jonli ofisdagi rol ranglari (2026-12-04); sahnaga ilovadagi kabi colorOf() orqali (chip tokeni)
const TMUX = { "team-lead": "yellow", "system-architect": "colour39", "project-manager": "magenta", "business-analyst": "cyan",
  "backend-developer": "blue", "frontend-developer": "green", "qa-engineer": "colour177", "database-engineer": "colour208",
  "database-architect": "colour141", "security-engineer": "red", "ui-ux-designer": "colour45", "technical-artist": "colour214",
  "frontend-developer-2": "green", "technical-artist-2": "colour214", "backend-developer-2": "blue" };
const EXTRA = ["colour118", "colour99", "colour170", "colour37", "colour203"];
const STATES = (qs.get("states") || "busy,busy,waiting,idle,busy,off,busy,idle,busy,waiting,busy,idle").split(",");

const labelLayer = document.getElementById("labels");
const scene = createScene(document.getElementById("stage"), {
  assetsBase: "../public/models/", quality: qs.get("q") || "med", labelLayer, reducedMotion: qs.has("rm"),
  timeOfDay: qs.get("tod") || "day", autoQuality: false, debug: true, brandUrl: qs.get("brand") || undefined, ow: qs.get("ow") !== "0", characters: qs.get("chars") || (qs.get("ow") && qs.get("ow") !== "0" ? "ow" : undefined), owUrl: (qs.get("ow") !== "0" && qs.get("ow")) || undefined, owFemaleUrl: qs.get("owf") || undefined, mocapUrl: qs.get("mocap") === "0" ? false : undefined,
});
window.__scene = scene;
window.__THREE = THREE;   // tools/qa/pose-probe.js (cho'qqi skinning)
window.__stats = () => scene.stats();

let agents = ROLES.slice(0, N).map((role, i) => ({
  role, state: STATES[i % STATES.length], tmux: TMUX[role] || EXTRA[i % EXTRA.length], model: "opus",
  helpers: qs.has("helpers") && i % 3 === 1 ? [{ type: "Explore" }, { type: "coder" }].slice(0, 1 + (i % 2)) : [],
  what: "",
}));
const services = qs.has("services") ? [{ name: "api", running: true }, { name: "web", running: true }, { name: "db", running: false }, { name: "redis", running: true }] : [];
const push = () => scene.setOffice({ sess: "claude-office", repo: "claude-office", agents: agents.map(({ tmux, ...a }) => ({ ...a, color: colorOf({ color: tmux }) })), services });
push();

if (qs.get("labels") !== "0") {
  for (const a of agents) {
    const el = document.createElement("div"); el.className = "lbl";
    el.style.setProperty("--person", colorOf({ color: a.tmux }));
    const chip = document.createElement("span");
    chip.innerHTML = `<i style="background:var(--c)"></i>${a.role}`;
    el.append(chip);
    labelLayer.append(el);
    const set = () => el.style.setProperty("--c", { busy: "#3FD08A", waiting: "#FFB84D", idle: "#6CB6FF", off: "#868EA1" }[a.state]);
    set(); a._set = set;
    scene.attachLabel(a.role, el, { anchor: "head" });
  }
  if (services.length) {
    const el = document.createElement("div"); el.className = "lbl";
    el.style.setProperty("--person", colorOf({ color: a.tmux })); el.innerHTML = "<span>servislar 3/4</span>";
    labelLayer.append(el); scene.attachLabel("rack", el);
  }
}
if (qs.has("insets")) { const [top, left, right, bottom] = qs.get("insets").split(",").map(Number); scene.setViewportInsets({ top, left, right, bottom }); }
if (qs.has("cycle")) setInterval(() => {
  const order = ["busy", "waiting", "idle", "off"];
  const i = Math.floor(Math.random() * agents.length);
  agents[i].state = order[(order.indexOf(agents[i].state) + 1) % 4];
  agents[i]._set && agents[i]._set();
  push();
}, 4000);
if (qs.has("mail")) setInterval(() => {
  const a = agents.find((x) => x.state === "busy"), b = agents[Math.floor(Math.random() * agents.length)];
  if (a && b && a !== b) { a.what = `SendMessage claude-office-${b.role}`; push(); setTimeout(() => { a.what = ""; push(); }, 2500); }
}, 3000);
scene.on("select", (t) => { console.log("[dev] select", JSON.stringify(t)); scene.focus(t); });
scene.on("hover", (t) => console.log("[dev] hover", JSON.stringify(t)));
scene.on("ready", () => {
  console.log("[dev] ready");
  if (qs.has("focus")) scene.focus({ kind: qs.get("focus") === "rack" ? "rack" : "agent", role: qs.get("focus") });
  if (qs.has("zoom") || qs.has("az")) {      // ?zoom= (1 = 72.6 px/m) &az= (gradus) &tx=&tz= — skrinshot kadri
    const { rig } = scene._debug, d = scene._debug.camera;
    const ppm = +(qs.get("zoom") || 1) * 72.6, z = ppm / (d.top * 2 > 0 ? (innerHeight / ((d.top - d.bottom))) : 1);
    const t = rig.controls.target.clone();
    if (qs.has("tx")) t.x = +qs.get("tx"); if (qs.has("tz")) t.z = +qs.get("tz");
    rig.focusOn(t, z);
    if (qs.has("az")) setTimeout(() => { const cur = rig.azimuth() * 180 / Math.PI, want = +qs.get("az"); const steps = Math.round((want - cur) / 90); for (let i = 0; i < Math.abs(steps); i++) scene.cameraCommand(steps > 0 ? "rotate-right" : "rotate-left"); }, 700);
  }
  if (qs.has("spin")) { const c = scene._debug.rig.controls; c.autoRotate = true; c.autoRotateSpeed = 1.5; scene.invalidate(); }   // FPS o'lchovi: doim interactive
  window.__ready = true;
});
scene.on("error", (e) => console.error("[dev] error", e.stage, e.err));
scene.on("activity", (a) => console.log("[dev] activity", JSON.stringify(a)));
const hud = document.getElementById("hud");
if (qs.get("hud") === "0") hud.classList.add("hide");
let view = {};
scene.on("view", (v) => (view = v));
scene.on("stats", (s) => {
  const st = scene.stats();
  hud.textContent = `fps ${s.fps.toFixed(0)}  ${s.mode}  frame ${s.frameMs.toFixed(1)} ms (CPU)\ncalls ${s.calls}   tris ${(s.tris / 1000).toFixed(0)}k\n${st.quality} · eve ${st.evening.toFixed(2)} · pr ${st.pixelRatio} · ${st.agents} xodim · ${st.pods} pod\nzoom ${view.zoom} az ${view.azimuth}`;
});
window.addEventListener("keydown", (e) => {
  if (e.key === "q" || e.key === "Q") scene.cameraCommand("rotate-left");
  if (e.key === "e" || e.key === "E") scene.cameraCommand("rotate-right");
  if (e.key === "h" || e.key === "H") scene.cameraCommand("home");
  if (e.key === "t" || e.key === "T") scene.setTimeOfDay(scene.stats().evening > 0.5 ? "day" : "evening");
  if (e.key === "Escape") scene.focus(null);
});
