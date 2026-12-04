// Sahna yuklanish kartasi (guest-mode.md G2): store.ui.sceneState = 'loading' | 'ready' | 'error' | 'off' (core).
// loading — markazda "Ofis yuklanmoqda…" + progress (ctx.scene 'progress' {ratio} bersa — aniq, bermasa — noaniq);
// SLOW_AFTER dan keyin ham tayyor bo'lmasa — "sekin yuklanmoqda" + "Sahnasiz davom etish" (actions.skipScene → 'off').
// error — "3D sahna ishga tushmadi" + "Sahnasiz davom etish". ready/off — karta --co-dur-slow ichida yo'qoladi.
// Bo'sh holat kartasi (empty.js) ko'rinadigan paytda chiqmaydi. Rail va topbar karta bilan bir vaqtda ishlaydi.
import { h, icon, setText, setAttr } from "./dom.js";
import { S } from "./strings.js";

const SLOW_AFTER = 15000;   // millisekund
const narrowMq = matchMedia("(max-width: 45em)");   // = components.css dagi 720 tor ekran chegarasi (rail drawer'da)

export function mount(el, { store, actions, scene }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM ----------
  const title = h("h2", { class: "co-empty__title" });
  const text = h("p", { class: "co-empty__text", hidden: true });
  const fill = h("i");
  const bar = h("div", { class: "co-progress is-indeterminate", role: "progressbar", "aria-label": S.loading.progress, "aria-valuemin": "0", "aria-valuemax": "100" }, fill);
  const skip = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm", hidden: true, onclick: () => actions.skipScene() }, S.loading.skip);
  const root = h("section", { class: "co-empty co-glass co-loading", role: "status", "aria-live": "polite", hidden: true },
    h("span", { class: "co-brand__mark", "aria-hidden": "true" }, icon("logo")), title, bar, text, skip);
  el.append(root);

  // ---------- holat ----------
  let ratio = null;     // birinchi 'progress' gacha null — noaniq chiziq
  let slow = false;
  let slowT = null;

  const sceneState = () => store.get().ui.sceneState || "ready";
  /** empty.js kartasi ko'rinadimi (ofis yo'q yoki xodim/servis yo'q) — u ustun. */
  const emptyShown = () => {
    const o = store.get().office;
    return !o || (!(o.agents || []).length && !(o.services || []).length);
  };

  function render() {
    const st = sceneState();
    const show = (st === "loading" || st === "error") && !emptyShown();
    if (st === "loading" && !slowT && !slow) slowT = setTimeout(() => { slow = true; slowT = null; render(); }, SLOW_AFTER);
    if (st !== "loading") { clearTimeout(slowT); slowT = null; }
    el.dataset.sceneState = st;

    if (!show) return leave();
    root.hidden = false;
    root.classList.remove("is-leaving");
    const err = st === "error";
    root.dataset.state = err ? "error" : slow ? "slow" : "loading";
    setText(title, err ? S.loading.errorTitle : S.loading.title);
    const narrow = narrowMq.matches;
    setText(text, err ? (narrow ? S.loading.errorTextNarrow : S.loading.errorText) : narrow ? S.loading.slowNarrow : S.loading.slow);
    text.hidden = !err && !slow;
    skip.hidden = !err && !slow;
    bar.hidden = err;
    bar.classList.toggle("is-indeterminate", ratio == null);
    const pct = ratio == null ? null : Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    if (pct != null) fill.style.setProperty("--v", `${pct}%`); else fill.style.removeProperty("--v");
    setAttr(bar, "aria-valuenow", pct == null ? null : String(pct));
  }

  /** Karta --co-dur-slow ichida yo'qoladi (reduced-motion'da darhol). */
  function leave() {
    if (root.hidden || root.classList.contains("is-leaving")) return;
    const dur = parseFloat(getComputedStyle(root).transitionDuration) || 0;
    if (!dur) { root.hidden = true; return; }
    root.classList.add("is-leaving");
    const done = (e) => {
      if (e && e.target !== root) return;
      root.removeEventListener("transitionend", done);
      if (root.classList.contains("is-leaving")) { root.hidden = true; root.classList.remove("is-leaving"); }
    };
    root.addEventListener("transitionend", done);
  }

  // sahna progress'i (ixtiyoriy kontrakt: { loaded, total, ratio, stage })
  if (scene && typeof scene.on === "function") {
    const off = scene.on("progress", (p) => {
      if (!p || typeof p.ratio !== "number") return;
      ratio = p.ratio;
      render();
    });
    if (typeof off === "function") offs.push(off);
  }

  render();
  narrowMq.addEventListener("change", render);
  sub((s) => s.ui.sceneState, render);
  sub((s) => s.office, render);

  return {
    destroy() {
      for (const off of offs) off();
      clearTimeout(slowT);
      narrowMq.removeEventListener("change", render);
      root.remove();
      delete el.dataset.sceneState;
    },
  };
}
