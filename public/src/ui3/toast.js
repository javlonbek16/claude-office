// Toast (design-system §7.8): bus 'toast' { text, warn?, ms?, onClick?, meta?, state? } va server ws 'toast' { text }.
// Ko'pi bilan 3 ta (yangisi tepada, ortig'i — eng eskisi yo'qoladi). Muddat: ms yoki CSS tokeni
// (.co-toasts --co-toast-dur / --co-toast-dur-warn). Hover/fokus — timer to'xtaydi. Bosish → onClick, ✕ → yopish.
import { h, icon } from "./dom.js";
import { S, STATE_ICON } from "./strings.js";

const MAX = 3;
const STATES = ["busy", "waiting", "error", "idle"];

/** CSS vaqt qiymati (soniya "s" yoki millisoniya "ms" birligida) → millisoniya. */
function cssTime(v) {
  const m = /^\s*([\d.]+)\s*(m?s)\s*$/.exec(v || "");
  if (!m) return 0;
  return Number(m[1]) * (m[2] === "s" ? 1000 : 1);
}

export function mount(el, { bus, ws }) {
  const offs = [];
  const root = h("div", { class: "co-toasts" });
  el.append(root);
  const live = new Set();

  function duration(t) {
    if (Number(t.ms) > 0) return Number(t.ms);
    const cs = getComputedStyle(root);
    return cssTime(cs.getPropertyValue(t.warn ? "--co-toast-dur-warn" : "--co-toast-dur")) || cssTime(cs.getPropertyValue("--co-toast-dur"));
  }

  function show(t) {
    if (!t || t.text == null || t.text === "") return;
    const state = STATES.includes(t.state) ? t.state : t.warn ? "waiting" : "busy";
    const onClick = typeof t.onClick === "function" ? t.onClick : null;
    const timer = h("span", { class: "co-toast__timer", "aria-hidden": "true" });
    const closeBtn = h("button", {
      type: "button", class: "co-iconbtn co-iconbtn--sm co-toast__close", title: S.toastClose, "aria-label": S.toastClose,
      onclick: (e) => { e.stopPropagation(); dismiss(); },
    }, icon("x", "co-icon--sm"));
    const node = h("div", {
      class: `co-toast co-glass${onClick ? "" : " is-static"}`, "data-state": state, role: t.warn ? "alert" : "status",
      onclick: () => { if (onClick) { dismiss(); onClick(); } },
    },
      h("span", { class: "co-toast__icon", "aria-hidden": "true" }, icon(STATE_ICON[state] || "check")),
      h("div", { class: "co-toast__text" },
        h("div", { class: "co-toast__title" }, String(t.text)),
        t.meta ? h("div", { class: "co-toast__meta" }, String(t.meta)) : null),
      onClick ? h("button", { type: "button", class: "co-btn co-btn--sm co-toast__action", onclick: (e) => { e.stopPropagation(); dismiss(); onClick(); } }, S.toastOpen) : null,
      closeBtn, timer,
    );

    // timer: hover/fokusda to'xtaydi, qolgan vaqt saqlanadi
    let left = duration(t);
    let started = 0;
    let handle = null;
    timer.style.animationDuration = `${left / 1000}s`;
    const run = () => { started = performance.now(); handle = setTimeout(dismiss, left); };
    const pause = () => {
      if (!handle) return;
      clearTimeout(handle); handle = null;
      left = Math.max(0, left - (performance.now() - started));
      node.classList.add("is-paused");
    };
    const resume = () => {
      if (handle || !node.isConnected || node.matches(":hover") || node.contains(document.activeElement)) return;
      node.classList.remove("is-paused");
      run();
    };
    node.addEventListener("pointerenter", pause);
    node.addEventListener("pointerleave", resume);
    node.addEventListener("focusin", pause);
    node.addEventListener("focusout", () => setTimeout(resume));

    const rec = { node, stop: () => { clearTimeout(handle); handle = null; } };
    function dismiss() {
      rec.stop();
      live.delete(rec);
      node.remove();
    }
    rec.dismiss = dismiss;

    root.prepend(node);
    live.add(rec);
    while (root.children.length > MAX) {
      const old = [...live].find((r) => r.node === root.lastElementChild);
      if (old) old.dismiss(); else root.lastElementChild.remove();
    }
    if (left > 0) run();
  }

  offs.push(bus.on("toast", show));
  offs.push(ws.on("toast", (m) => show({ text: m.text })));

  return {
    /** Testlar/integratsiya uchun: to'g'ridan-to'g'ri ko'rsatish. */
    show,
    destroy() {
      for (const off of offs) off();
      for (const r of [...live]) r.dismiss();
      root.remove();
    },
  };
}
