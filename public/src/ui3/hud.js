// Sahna HUD (design-system §7.4, screens S1): o'ng pastda [Avto | Kunduz | Kech] va kamera guruhi,
// chap pastda (rail yonida) "Boshqaruv ?" — sichqoncha/touchpad/klaviatura jadvali (popover).
// Kun vaqti → actions.setTimeOfDay('auto'|'day'|'night'); kamera → actions.camera(action).
// Kamera tugmalari va klaviaturasi (strelkalar/WASD — surish, Q/E, +/−, Home; eski ui/hud.js o'rnida) faqat
// ctx.scene.cameraCommand bo'lsa. Surish: actions.camera('pan', { dx, dy }). Sheet ochiq — HUD ko'tariladi (data-sheet);
// 92vh da HUD paneli va "Boshqaruv" tugmasi yashirin, lekin klaviatura ishlaydi: `?` popover'ni sheet ustida ochadi.
// Popover'dagi "Mualliflar va litsenziyalar" — credits.js oynasi (shu el ichida, ctx.fetch ixtiyoriy).
import { h, icon, setAttr, plainKey, isEditable } from "./dom.js";
import { S } from "./strings.js";
import { mount as mountCredits } from "./credits.js";

const TIMES = [["auto", "auto"], ["day", "sun"], ["night", "moon"]];
const PAN_STEP = 60;   // bir bosishda surish, ekran pikselida (eski ui/hud.js bilan bir xil)
const PAN = {
  ArrowLeft: [PAN_STEP, 0], KeyA: [PAN_STEP, 0], ArrowRight: [-PAN_STEP, 0], KeyD: [-PAN_STEP, 0],
  ArrowUp: [0, PAN_STEP], KeyW: [0, PAN_STEP], ArrowDown: [0, -PAN_STEP], KeyS: [0, -PAN_STEP],
};
const CAMERA = [
  ["zoom-in", "zoomin", "+"], ["zoom-out", "zoomout", "−"],
  ["rotate-left", "rotl", "Q"], ["rotate-right", "rotr", "E"], ["home", "home", "Home"],
];

export function mount(el, { store, actions, scene, bus, fetch }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));
  const hasCamera = !!(scene && typeof scene.cameraCommand === "function");
  // mualliflar oynasi (ui.modal === 'credits' — quyidagi klaviatura modal ochiqligida ishlamaydi); mehmon ham ko'radi
  const credits = mountCredits(el, { store, actions, fetch });

  // ---------- o'ng past: kun vaqti + kamera ----------
  const timeBtns = TIMES.map(([mode, ic]) => h("button", {
    type: "button", class: "co-iconbtn", "data-mode": mode,
    title: S.hud.time[mode], "aria-label": S.hud.time[mode], "aria-pressed": "false",
    onclick: () => { if (store.get().ui.timeOfDay !== mode) actions.setTimeOfDay(mode); },
  }, icon(ic)));
  const camGroup = hasCamera ? h("div", { class: "co-hud__group co-glass", role: "group", "aria-label": S.hud.camera },
    CAMERA.map(([action, ic, key]) => h("button", {
      type: "button", class: "co-iconbtn",
      title: `${S.hud.cam[action]} (${key})`, "aria-label": S.hud.cam[action], "aria-keyshortcuts": key === "−" ? "-" : key,
      onclick: () => actions.camera(action),
    }, icon(ic)))) : null;
  const root = h("div", { class: "co-hud" },
    h("div", { class: "co-hud__group co-glass", role: "group", "aria-label": S.hud.timeLabel }, timeBtns),
    camGroup);

  // ---------- chap past: "Boshqaruv ?" ----------
  const row = (keys, text) => h("div", { class: "co-keys__row" },
    h("span", { class: "co-keys__k" }, keys.map((k) => (Array.isArray(k) ? h("span", { class: "co-kbd" }, k[0]) : k))),
    h("span", { class: "co-keys__v" }, text));
  const K = S.hud.keys;
  const keysId = "co-hud-keys";
  const pop = h("div", { class: "co-hud__keys co-solid", id: keysId, role: "dialog", "aria-label": S.hud.help, tabindex: "-1", hidden: true },
    h("div", { class: "co-keys__title" }, S.hud.help),
    h("div", { class: "co-keys__group" }, K.mouseTitle),
    row([K.drag], K.pan),
    row([K.wheel], K.zoom),
    row([K.rightDrag], K.rotate),
    row([K.click], K.open),
    h("div", { class: "co-keys__group" }, K.kbdTitle),
    hasCamera ? row([["←"], ["↑"], ["→"], ["↓"], " / ", ["W"], ["A"], ["S"], ["D"]], K.pan) : null,
    hasCamera ? row([["Q"], " / ", ["E"]], K.rotate90) : null,
    hasCamera ? row([["+"], " / ", ["−"]], K.zoom) : null,
    hasCamera ? row([["Home"]], K.home) : null,
    row([["1"], "–", ["9"]], K.agent),
    row([["/"]], K.search),
    row([["["]], K.rail),
    row([["F"]], K.max),
    row([["1"], " / ", ["2"], " / ", ["3"], ", ", ["Y"], " / ", ["N"]], K.permit),
    row([["Esc"]], K.close),
    row([["?"]], K.help),
    // mualliflar oynasi (credits.js): popover yopiladi, fokus oyna yopilgach "Boshqaruv" tugmasiga qaytadi
    h("button", { type: "button", class: "co-linkbtn co-credits__open", onclick: () => { setHelp(false); credits.open(); } }, S.credits.open),
    // hints.js: ko'rilgan maslahatlarni tozalaydi (bus "hints-reset")
    bus ? h("button", { type: "button", class: "co-linkbtn co-keys__reset", onclick: () => { bus.emit("hints-reset"); setHelp(false); } }, S.hints.reset) : null);
  const helpBtn = h("button", {
    type: "button", "data-hint-anchor": "camera", class: "co-btn co-btn--sm co-glass", "aria-expanded": "false", "aria-controls": keysId,
    "aria-keyshortcuts": "?", title: `${S.hud.help} (?)`,
    onclick: () => setHelp(pop.hidden),
  }, icon("keyboard", "co-icon--sm"), S.hud.help, h("span", { class: "co-kbd", "aria-hidden": "true" }, "?"));
  const help = h("div", { class: "co-hud__help" }, pop, helpBtn);
  el.append(root, help);

  let opener = null;
  function setHelp(open) {
    if (open === !pop.hidden) return;
    const hadFocus = help.contains(document.activeElement);
    if (open) opener = document.activeElement;
    pop.hidden = !open;
    help.classList.toggle("is-open", open);
    setAttr(helpBtn, "aria-expanded", String(open));
    helpBtn.classList.toggle("is-active", open);
    if (open) pop.focus();
    else if (hadFocus) {
      // 92vh da tugma yashirin — fokus popover'ni ochgan joyga qaytadi
      const back = helpBtn.getClientRects().length ? helpBtn : opener;
      if (back && back.isConnected && back !== document.body) back.focus();
    }
  }

  // ---------- render ----------
  function renderTime() {
    const t = store.get().ui.timeOfDay || "auto";
    for (const b of timeBtns) {
      const on = b.dataset.mode === t;
      b.classList.toggle("is-active", on);
      setAttr(b, "aria-pressed", String(on));
    }
  }

  const snapOf = (ui) => (ui.sheetMax ? 92 : ui.sheetSnap || 64);
  function renderLift() {
    const { current, ui, guest } = store.get();
    const snap = current && !guest ? String(snapOf(ui)) : null;
    setAttr(root, "data-sheet", snap);
    setAttr(help, "data-sheet", snap);
    // mehmonga ofis ulashilmagan — sahna bo'sh, HUD ham yo'q (guest-mode.md §1)
    const noShare = !!guest && !store.get().office;
    root.hidden = noShare;
    help.hidden = noShare;
    if (noShare) setHelp(false);
  }

  // ---------- klaviatura: ? (boshqaruv), kamera (strelkalar/WASD, Q/E, +/−, Home), Esc (popover) ----------
  // Kamera tugmalari: modifikatorsiz, tahrir joyidan (input/textarea/xterm) va sheet/popover/modal ichidan emas
  // (u yerda strelkalar o'z ishini qiladi; 1–9, [, /, F, Y/N — boshqa komponentlarniki). Ushlab turish (repeat) — surish/zoom davom etadi.
  const camScope = (t) => !(t instanceof Element && t.closest(".co-sheet, .co-popover, .co-scrim, .co-modal"));
  function onKey(e) {
    if (e.defaultPrevented || store.get().ui.modal) return;
    if (plainKey(e) && (e.key === "?" || (e.code === "Slash" && e.shiftKey))) {
      e.preventDefault();
      return setHelp(pop.hidden);
    }
    if (!hasCamera || e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target) || !camScope(e.target)) return;
    const pan = PAN[e.code];
    if (pan) {
      e.preventDefault();
      return actions.camera("pan", { dx: pan[0], dy: pan[1] });
    }
    if (e.repeat && (e.code === "KeyQ" || e.code === "KeyE" || e.key === "Home")) return;
    let action = null;
    if (e.code === "KeyQ") action = "rotate-left";
    else if (e.code === "KeyE") action = "rotate-right";
    else if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") action = "zoom-in";
    else if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") action = "zoom-out";
    else if (e.key === "Home") action = "home";
    if (!action) return;
    e.preventDefault();
    actions.camera(action);
  }
  // Esc popover'ni yopadi va sheet'ning Esc'iga yetib bormaydi (capture)
  function onEsc(e) {
    if (e.key !== "Escape" || pop.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    setHelp(false);
  }
  function onDown(e) {
    if (!pop.hidden && !help.contains(e.target)) setHelp(false);
  }
  document.addEventListener("keydown", onKey);
  document.addEventListener("keydown", onEsc, true);
  document.addEventListener("pointerdown", onDown, true);

  renderTime();
  renderLift();
  sub((s) => s.ui.timeOfDay, renderTime);
  sub((s) => s.current, renderLift);
  sub((s) => s.guest, renderLift);
  sub((s) => s.office, renderLift);
  sub((s) => snapOf(s.ui), renderLift);

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keydown", onEsc, true);
      document.removeEventListener("pointerdown", onDown, true);
      credits.destroy();
      root.remove();
      help.remove();
    },
  };
}
