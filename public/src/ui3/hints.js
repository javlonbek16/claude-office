// Birinchi ochilish maslahatlari `.co-hint` (design-system §7.13, mockup hints.html?h=1..4).
// 1 rail · 2 waiting (egasi) · 3 sheet (egasi) · 4 camera. Bir vaqtda bittasi, navbat 1→4 (sharti bajarilgan birinchisi),
// IDLE_DELAY jimlikdan keyin; modal/popover ochiq, ruxsat qurollangan yoki yozish paytida chiqmaydi (kutadi).
// Sessiyada ≤ SESSION_MAX ta. Ko'rilganlar — localStorage["co.hints.v1"] (id'lar massivi); bus "hints-reset" tozalaydi.
// Anchor — komponentlardagi [data-hint-anchor="rail|waiting|sheet|camera"] (id emas). Fokus o'g'irlanmaydi. Tor ekranda (MIN_WIDTH dan kichik) — yo'q.
import { h, setAttr, isEditable } from "./dom.js";
import { S } from "./strings.js";

const KEY = "co.hints.v1";
const SESSION_KEY = "co.hints.v1.session";   // shu sessiyada ko'rsatilganlar (sessionStorage)
const IDLE_DELAY = 800;                      // millisekund: oxirgi harakatdan keyin
const SESSION_MAX = 2;
const MIN_WIDTH = 720;
const ORDER = ["rail", "waiting", "sheet", "camera"];
const SIDE = { rail: "right", waiting: "bottom", sheet: "top", camera: "top" };
// maslahat bular bilan kesishmaydi — kesishsa pastga suriladi, strelka anchor'da qoladi (DS §7.13)
const OBSTACLES = ".co-attention, .co-authbar, .co-toast, .co-popover, .co-hud__keys, .co-sheet";   // .co-authbar — sessiya banneri
const CAMERA_KEYS = new Set(["KeyQ", "KeyE", "KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Equal", "Minus", "NumpadAdd", "NumpadSubtract", "Home"]);

const readList = (storage, key) => {
  try { const v = JSON.parse(storage.getItem(key) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
};
const writeList = (storage, key, list) => { try { storage.setItem(key, JSON.stringify(list)); } catch { /* saqlanmasa ham ishlayveradi */ } };

const visible = (e) => {
  if (!e || !e.isConnected || !e.getClientRects().length || getComputedStyle(e).visibility === "hidden") return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
};

export function mount(el, { store, bus }) {
  const offs = [];
  const seen = new Set(readList(localStorage, KEY));
  const shown = new Set(readList(sessionStorage, SESSION_KEY));
  const laterVisit = seen.has("rail");   // 2-tashrif: 1-maslahat oldingi tashrifda ko'rilgan
  let sheetClosed = false;               // shu sessiyada sheet bir marta yopildimi (4-maslahat sharti)

  // ---------- DOM ----------
  const step = h("span", { class: "co-hint__step" });
  const titleId = "co-hint-title";
  const title = h("h2", { class: "co-hint__title", id: titleId });
  const text = h("p", { class: "co-hint__text" });
  const box = h("section", { class: "co-hint", role: "dialog", "aria-labelledby": titleId, hidden: true },
    step, title, text,
    h("div", { class: "co-hint__foot" },
      h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm", onclick: () => skipAll() }, S.hints.skipAll),
      h("button", { type: "button", class: "co-btn co-btn--primary co-btn--sm", onclick: () => dismiss(cur) }, S.hints.ok)));
  el.append(box);

  let cur = null;        // ko'rinib turgan maslahat id
  let target = null;     // .co-hint__target olgan anchor
  let timer = null;

  // ---------- shartlar ----------
  const st = () => store.get();
  const ownerOnly = (id) => id === "waiting" || id === "sheet";
  function condition(id) {
    const s = st();
    const agents = s.office ? s.office.agents : [];
    if (s.guest && ownerOnly(id)) return false;
    if (id === "rail") return agents.length > 0;
    if (id === "waiting") return agents.some((a) => a.state === "waiting");
    if (id === "sheet") return !!s.current;
    if (id === "camera") return sheetClosed || laterVisit;
    return false;
  }
  function anchor(id) {
    const all = [...document.querySelectorAll(`[data-hint-anchor="${id}"]`)].filter(visible);
    // waiting: banner birinchi, bo'lmasa rail qatori
    return all.find((e) => e.classList.contains("co-attention")) || all[0] || null;
  }
  /** Hozir maslahat ko'rsatish mumkin emas: modal, popover, ruxsat qurollangan, yozish, tor ekran. */
  function busy() {
    const s = st();
    // aloqa yo'q / sessiya eskirgan — banner muhimroq, maslahat kutadi (ochig'i yopiladi, ko'rilgan hisoblanmaydi)
    if (innerWidth < MIN_WIDTH || s.ui.modal || s.ui.notifOpen || s.conn !== "open") return true;
    if (isEditable(document.activeElement)) return true;
    return [...document.querySelectorAll(".co-popover, .co-hud__keys, .co-attention__list, .co-scrim, .co-permit__btn.is-armed")]
      .some((e) => e.getClientRects().length > 0);   // ko'rinib turgan popover / modal / qurollangan ruxsat
  }
  const candidate = () => ORDER.find((id) => !seen.has(id) && condition(id) && anchor(id));

  // ---------- ko'rsatish / yashirish ----------
  function evaluate() {
    if (cur) {
      // ko'rinib turgan maslahat: sharti yo'qolsa (anchor amali bajarilgan) — yopiladi; vaqtincha band — yashiriladi
      if (!condition(cur)) return dismiss(cur);
      if (busy() || !anchor(cur)) return hide();
      if (!place()) hide();
      return;
    }
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (cur || seenAll()) return;
    if (shown.size >= SESSION_MAX && !candidateShown()) return;
    if (!candidate()) return;
    timer = setTimeout(() => { timer = null; tryShow(); }, IDLE_DELAY);
  }
  const seenAll = () => ORDER.every((id) => seen.has(id));
  const candidateShown = () => { const c = candidate(); return !!c && shown.has(c); };

  function tryShow() {
    if (cur || busy()) return schedule();
    const id = candidate();
    if (!id) return;
    if (!shown.has(id) && shown.size >= SESSION_MAX) return;
    cur = id;
    const n = ORDER.indexOf(id) + 1;
    step.textContent = S.hints.step(n, ORDER.length);
    title.textContent = S.hints[id].title;
    text.replaceChildren(...S.hints[id].text(!!st().guest).map((p) => (Array.isArray(p)
      ? h(p[1] === "b" ? "b" : "span", { class: p[1] === "b" ? null : "co-kbd" }, p[0]) : p)));
    setAttr(box, "data-hint", id);
    box.hidden = false;
    // joy topilmasa (masalan, sheet ostida qoladi) — ko'rsatilmaydi va sessiya hisobiga kirmaydi; keyin qayta urinadi
    if (!place()) {
      box.hidden = true;
      cur = null;
      if (target) target.classList.remove("co-hint__target");
      target = null;
      return;
    }
    if (!shown.has(id)) { shown.add(id); writeList(sessionStorage, SESSION_KEY, [...shown]); }
  }

  function hide() {
    box.hidden = true;
    if (target) target.classList.remove("co-hint__target");
    target = null;
    cur = null;
    schedule();
  }

  function dismiss(id) {
    if (!id) return;
    seen.add(id);
    writeList(localStorage, KEY, [...seen]);
    if (cur === id) hide(); else schedule();
  }
  function skipAll() {
    for (const id of ORDER) seen.add(id);
    writeList(localStorage, KEY, [...seen]);
    hide();
  }

  /** Anchor yonida joylash: ekran chetidan --co-inset ichkarida, strelka anchor markaziga. Qiymatlar CSS'da px ga aylanadi. */
  function place() {
    if (!cur) return false;
    const a = anchor(cur);
    if (!a) return false;
    if (a !== target) {
      if (target) target.classList.remove("co-hint__target");
      target = a;
      target.classList.add("co-hint__target");
    }
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--co-inset")) || 0;
    const r = a.getBoundingClientRect();
    const w = box.offsetWidth;
    const hh = box.offsetHeight;
    // waiting: banner bo'lmasa rail qatori — maslahat uning o'ng tomonida
    const side = cur === "waiting" && !a.classList.contains("co-attention") ? "right" : SIDE[cur];
    setAttr(box, "data-side", side);
    let x;
    let y;
    let arrow;
    if (side === "right") {
      x = r.right + gap;
      y = r.top;
      arrow = Math.max(gap, Math.min(hh - 2 * gap, r.height / 2));
    } else {
      x = r.left + r.width / 2 - w / 2;
      y = side === "bottom" ? r.bottom + gap : r.top - hh - gap;
    }
    const cx = Math.max(gap, Math.min(innerWidth - w - gap, x));
    let cy = Math.max(gap, Math.min(innerHeight - hh - gap, y));
    cy = avoid(a, cx, cy, w, hh);
    if (cy == null || cy + hh > innerHeight - gap) return false;   // to'siqlar ostiga sig'madi
    if (side === "right") arrow = Math.max(gap, Math.min(hh - 2 * gap, r.top + r.height / 2 - cy));
    else arrow = Math.max(gap, Math.min(w - 2 * gap, r.left + r.width / 2 - cx));
    box.style.setProperty("--hint-x", String(Math.round(cx)));
    box.style.setProperty("--hint-y", String(Math.round(cy)));
    box.style.setProperty("--hint-arrow", String(Math.round(arrow)));
    return true;
  }

  /** Banner/toast/popover/sheet bilan kesishsa — ularning ostiga (+ --co-space-4) suradi; anchor'ning o'z konteyneri hisobga olinmaydi. */
  function avoid(a, cx, cy, w, hh) {
    const root = getComputedStyle(document.documentElement);
    const pad = parseFloat(root.getPropertyValue("--co-space-4")) || 0;
    const obs = [...document.querySelectorAll(OBSTACLES)]
      .filter((o) => o !== box && !o.contains(a) && o.getClientRects().length)
      .map((o) => o.getBoundingClientRect());
    for (let i = 0; i < obs.length + 1; i++) {
      const hit = obs.find((o) => cx < o.right && cx + w > o.left && cy < o.bottom && cy + hh > o.top);
      if (!hit) break;
      cy = hit.bottom + pad;
    }
    return cy;
  }

  // ---------- anchor amallari va jimlik ----------
  function onInput(e) {
    if (timer) schedule();   // jimlik qaytadan sanaladi
    if (e.type !== "keydown" || e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return;
    if (e.key === "Escape" && cur && !box.hidden) {
      e.preventDefault();
      e.stopPropagation();
      return dismiss(cur);
    }
    if (e.code === "BracketLeft") dismiss("rail");                                  // [ — yig'ish
    if (CAMERA_KEYS.has(e.code) || e.key === "?" || e.key === "+" || e.key === "-") dismiss("camera");
  }
  function onPointer(e) {
    if (timer) schedule();
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    // kamera harakatlandi: HUD kamera tugmasi (kun/kech emas) yoki sahnani sudrash / g'ildirak
    if ((t.closest(".co-hud .co-iconbtn") && !t.closest("[data-mode]")) || t.closest("canvas")) dismiss("camera");
    if (t.closest(".co-sheet__grip") && e.type === "pointerdown") gripDown = true;
  }
  let gripDown = false;
  function onUp() { gripDown = false; }
  function onSubmit(e) { if (e.target instanceof Element && e.target.closest(".co-composer")) dismiss("sheet"); }

  document.addEventListener("keydown", onInput, true);
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("wheel", onPointer, { capture: true, passive: true });
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("focusin", evaluate);
  document.addEventListener("focusout", evaluate);
  window.addEventListener("resize", evaluate);
  document.addEventListener("transitionend", evaluate, true);

  // store: anchor amallari (xodim ochildi, sheet o'lchami/yopilishi) va umumiy qayta baholash
  offs.push(store.subscribe((s) => s.current, (c, prev) => {
    if (c && c.kind === "agent") {
      dismiss("rail");
      const w = st().office && st().office.agents.find((a) => a.role === c.role);
      if (w && w.state === "waiting") dismiss("waiting");
    }
    if (prev && !c) { sheetClosed = true; dismiss("sheet"); }
    evaluate();
  }));
  offs.push(store.subscribe((s) => [s.ui.sheetSnap, s.ui.sheetMax], () => { if (gripDown || cur === "sheet") dismiss("sheet"); evaluate(); }));
  offs.push(store.subscribe((s) => s.ui.railCollapsed, () => { dismiss("rail"); evaluate(); }));
  offs.push(store.subscribe((s) => s.office, evaluate));
  offs.push(store.subscribe((s) => s.ui, evaluate));
  offs.push(store.subscribe((s) => s.guest, evaluate));
  offs.push(store.subscribe((s) => s.conn, evaluate));
  if (bus) offs.push(bus.on("hints-reset", () => {
    seen.clear();
    shown.clear();
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(SESSION_KEY); } catch { /* yo'q */ }
    if (cur) hide(); else schedule();
  }));

  // boshqa komponentlar (anchor egalari) shu kadrda mount bo'lishi mumkin — birinchi baholash keyingi kadrda
  const raf = requestAnimationFrame(() => schedule());

  return {
    destroy() {
      for (const off of offs) off();
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onInput, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("wheel", onPointer, { capture: true });
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("focusin", evaluate);
      document.removeEventListener("focusout", evaluate);
      window.removeEventListener("resize", evaluate);
      document.removeEventListener("transitionend", evaluate, true);
      if (target) target.classList.remove("co-hint__target");
      box.remove();
    },
  };
}
