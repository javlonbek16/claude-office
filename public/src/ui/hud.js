// Sahna HUD: kamera tugmalari, yordam matni, kamera klaviaturasi va servis shkafi menyusi.
// Kamera amallari scene.cameraCommand orqali (bo'lmasa tugmalar yashiriladi).
import { el } from "../core/format.js";

export function mount(wrap, { store, bus, actions, scene }) {
  if (scene.cameraCommand) {
    const ctl = el("div", "view-ctl");
    const btn = (txt, title, action) => {
      const b = el("button", null, txt);
      b.title = title;
      b.onclick = () => actions.camera(action);
      ctl.appendChild(b);
    };
    btn("⟲", "Chapga 90° burish", "rotate-left");
    btn("⟳", "O'ngga 90° burish", "rotate-right");
    btn("＋", "Yaqinlashtirish", "zoom-in");
    btn("－", "Uzoqlashtirish", "zoom-out");
    btn("⌂", "Boshlang'ich ko'rinish", "home");
    wrap.appendChild(ctl);
    wrap.appendChild(el("div", "view-help", "Sudrash yoki touchpad'da 2 barmoq — surish · g'ildirak / chimdish (Ctrl) — zoom · o'ng tugma, Shift+sudrash yoki Q/E — aylantirish · strelkalar/WASD — surish · Home — boshiga"));

    // Klaviatura: strelkalar/WASD — surish, Q/E — 90° burish, +/- — zoom, Home — boshlang'ich ko'rinish
    addEventListener("keydown", (ev) => {
      const a = document.activeElement;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (a && (a.closest("#drawer") || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
      if (store.get().ui.modal) return;
      const step = 60, k = ev.key, lk = k.toLowerCase ? k.toLowerCase() : k;
      const pans = { ArrowLeft: [step, 0], a: [step, 0], ArrowRight: [-step, 0], d: [-step, 0], ArrowUp: [0, step], w: [0, step], ArrowDown: [0, -step], s: [0, -step] };
      const p = pans[k] || pans[lk];
      if (p) { scene.cameraCommand("pan", { dx: p[0], dy: p[1] }); ev.preventDefault(); return; }
      if (lk === "q") scene.cameraCommand("rotate-left", { dur: 0.5 });
      else if (lk === "e") scene.cameraCommand("rotate-right", { dur: 0.5 });
      else if (k === "+" || k === "=") scene.cameraCommand("zoom-in", { k: 1.25, dur: 0.25 });
      else if (k === "-" || k === "_") scene.cameraCommand("zoom-out", { k: 1.25, dur: 0.25 });
      else if (k === "Home") scene.cameraCommand("home");
      else return;
      ev.preventDefault();
    });
  }

  // servislar ko'p bo'lsa — shkaf bosilganda menyu
  let menu = null;
  bus.on("rack-menu", (services) => {
    if (menu) menu.remove();
    menu = el("div", "card rack-menu");
    for (const s of services) {
      const b = el("button", "btn", `${s.running ? "🟢" : "🔴"} ${s.name}${s.running ? "" : ` (kod ${s.code})`}`);
      b.onclick = (e) => { e.stopPropagation(); menu.remove(); menu = null; actions.openService(s.name); };
      menu.appendChild(b);
    }
    wrap.appendChild(menu);
    const m = menu;
    setTimeout(() => document.addEventListener("click", () => { m.remove(); if (menu === m) menu = null; }, { once: true }), 0);
  });
}
