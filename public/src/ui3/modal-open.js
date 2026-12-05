// "Ofis ochish" modal (design-system §7.9, screens S4). Ochiq = store.ui.modal === 'open-office' (faqat egasi).
// Papka → actions.loadConvos(dir) → ws 'convos' { dir, list: [{ id, when, title }] } (yuklanayotganda 3 skeleton) →
// "Yangi suhbat" (standart) yoki davom ettirish → actions.openOffice(dir, resume) → ws 'opened' { ok, err }:
// ok — modal yopiladi + toast; xato — input qizil + matn. Esc/✕/Bekor → actions.setUi({ modal: null }).
// "Oxirgi" papkalar — localStorage 'claude-office-recent-dirs' (3 ta; prefs'da kalit yo'q, integratsiyada core/prefs.js ga ko'chadi).
import { h, icon, setText, setAttr, onScrimClick } from "./dom.js";
import { S } from "./strings.js";
import { can } from "../core/store.js";

const RECENT_KEY = "claude-office-recent-dirs";
const RECENT_MAX = 3;
const baseName = (dir) => String(dir).replace(/\/+$/, "").split("/").pop() || dir;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

let memRecent = [];
function readRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY));
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string" && x).slice(0, RECENT_MAX);
  } catch { /* localStorage yo'q */ }
  return memRecent.slice();
}
function saveRecent(dir) {
  const list = [dir, ...readRecent().filter((x) => x !== dir)].slice(0, RECENT_MAX);
  memRecent = list;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* xotirada qoladi */ }
}

let seq = 0;

export function mount(el, { store, ws, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));
  const id = `co-modal-open-${++seq}`;

  // ---------- DOM (bir marta) ----------
  const input = h("input", {
    id: `${id}-dir`, class: "co-input co-input--mono", placeholder: S.modal.dirPh, autocomplete: "off", spellcheck: "false",
    "aria-describedby": `${id}-hint`,
  });
  const loadBtn = h("button", { type: "button", class: "co-btn co-btn--sm", onclick: () => load() }, icon("search", "co-icon--sm"), S.modal.load);
  const wrap = h("div", { class: "co-input-wrap" }, icon("folder"), input, loadBtn);
  const errText = h("span");
  const err = h("div", { class: "co-field__error", id: `${id}-err`, role: "alert", hidden: true }, icon("alert", "co-icon--sm"), errText);
  const hint = h("div", { class: "co-field__hint", id: `${id}-hint`, hidden: true });

  const options = h("div", { class: "co-options", role: "radiogroup", "aria-labelledby": `${id}-convo` });
  const convoField = h("div", { class: "co-field", hidden: true },
    h("div", { class: "co-field__label", id: `${id}-convo` }, S.modal.convo, " ", h("span", { class: "co-field__sub" }, S.modal.convoSub)),
    options);

  const closeBtn = h("button", { type: "button", class: "co-iconbtn", title: S.close, "aria-label": S.close, onclick: () => close() }, icon("x"));
  const cancelBtn = h("button", { type: "button", class: "co-btn co-btn--ghost", onclick: () => close() }, S.modal.cancel);
  const openLabel = h("span", null, S.modal.open);
  const spinner = h("span", { class: "co-spinner", "aria-hidden": "true", hidden: true });
  const openBtn = h("button", { type: "submit", class: "co-btn co-btn--primary" }, spinner, openLabel);

  const modal = h("form", {
    class: "co-modal", role: "dialog", "aria-modal": "true", "aria-labelledby": `${id}-title`, "aria-describedby": `${id}-desc`,
    novalidate: true, onsubmit: (e) => { e.preventDefault(); submit(); },
  },
    h("header", { class: "co-modal__head" },
      h("span", { class: "co-modal__icon", "aria-hidden": "true" }, icon("folder", "co-icon--lg")),
      h("div", { class: "co-modal__headtext" },
        h("h2", { class: "co-modal__title", id: `${id}-title` }, S.modal.title),
        h("p", { class: "co-modal__desc", id: `${id}-desc` }, S.modal.desc)),
      closeBtn),
    h("div", { class: "co-modal__body" },
      h("div", { class: "co-field" }, h("label", { class: "co-field__label", for: input.id }, S.modal.dir), wrap, err, hint),
      convoField),
    h("footer", { class: "co-modal__foot" },
      h("span", { class: "co-modal__note" }, icon("terminal", "co-icon--sm"), ` ${S.modal.note} `, h("code", { class: "co-mono" }, S.modal.cmd)),
      cancelBtn, openBtn),
  );
  const root = h("div", { class: "co-scrim", hidden: true }, modal);
  el.append(root);

  // ---------- holat ----------
  // phase: idle (suhbatlar yo'q) | loading | list
  let phase = "idle";
  let loadingDir = "";
  let convos = [];
  let pick = "";
  let error = "";
  let opening = false;
  let initialDir = "";
  const dir = () => input.value.trim();
  const connOk = () => store.get().conn === "open";
  const connErr = () => (store.get().conn === "denied" ? S.modal.denied : S.modal.connOff);
  const isOpen = () => store.get().ui.modal === "open-office" && can(store.get(), "open");
  const canConvos = () => can(store.get(), "convos");   // suhbatlar ro'yxati; yo'q bo'lsa — faqat "yangi suhbat"

  function close() { actions.setUi({ modal: null }); }

  function reset() {
    phase = "idle"; loadingDir = ""; convos = []; pick = ""; error = ""; opening = false;
    input.value = "";
    initialDir = "";
  }

  function load() {
    const d = dir();
    if (!d || phase === "loading" || opening || !canConvos()) return;
    error = "";
    if (actions.loadConvos(d) === false) { error = connErr(); render(); return; }
    phase = "loading"; loadingDir = d; convos = []; pick = "";
    render();
  }

  function submit() {
    const d = dir();
    if (!d || error || opening || phase === "loading" || !connOk()) return;
    if (actions.openOffice(d, pick || null) === false) { error = connErr(); render(); return; }
    opening = true;
    render();
  }

  function setPick(v) { pick = v; }

  // ---------- render ----------
  function renderOptions() {
    const name = `${id}-c`;
    const opt = (value, title, meta, first) => {
      const r = h("input", { type: "radio", name, value, onchange: () => setPick(value) });
      r.checked = value === pick;
      return h("label", { class: "co-option" }, r,
        h("span", { class: "co-option__title" }, first ? icon("plus", "co-icon--sm") : null, first ? ` ${title}` : title),
        meta ? h("span", { class: "co-option__meta" }, meta) : null);
    };
    if (phase === "loading") {
      options.replaceChildren(h("span", { class: "co-sr", role: "status" }, S.modal.loading),
        ...[1, 2, 3].map(() => h("div", { class: "co-skel co-option-skel", "aria-hidden": "true" })));
      setAttr(options, "aria-busy", "true");
      return;
    }
    setAttr(options, "aria-busy", null);
    const nodes = [opt("", S.modal.newConvo, S.modal.newConvoMeta, true),
      ...convos.map((c) => opt(String(c.id || ""), String(c.title || c.id || ""), c.when ? String(c.when) : "", false))];
    if (!convos.length && canConvos()) nodes.push(h("div", { class: "co-field__hint" }, S.modal.noConvos));
    options.replaceChildren(...nodes);
  }

  function renderRecent() {
    const list = readRecent();
    hint.hidden = !list.length || !!error;
    if (hint.hidden) return hint.replaceChildren();
    const items = [];
    list.forEach((d, i) => {
      if (i) items.push(" · ");
      items.push(h("button", { type: "button", class: "co-linkbtn", title: d, onclick: () => { input.value = d; onInput(); input.focus(); load(); } }, baseName(d)));
    });
    hint.replaceChildren(`${S.modal.recent} `, ...items);
  }

  function render() {
    const d = dir();
    const off = !connOk();
    wrap.classList.toggle("is-invalid", !!error);
    setAttr(input, "aria-invalid", error ? "true" : null);
    setAttr(input, "aria-errormessage", error ? err.id : null);
    err.hidden = !error;
    setText(errText, error);
    renderRecent();

    convoField.hidden = phase === "idle";
    if (phase !== "idle") renderOptions();

    input.readOnly = opening;
    loadBtn.disabled = !d || phase === "loading" || opening || off;
    setAttr(loadBtn, "title", !d ? S.modal.needDir : off ? S.connTitle(store.get().conn) : S.modal.loadTitle);
    openBtn.disabled = !d || !!error || opening || phase === "loading" || off;
    setAttr(openBtn, "title", !d ? S.modal.needDir : off ? S.connTitle(store.get().conn) : null);
    spinner.hidden = !opening;
    setText(openLabel, opening ? S.modal.opening : S.modal.open);
    setAttr(modal, "aria-busy", opening || phase === "loading" ? "true" : null);
  }

  function onInput() {
    const d = dir();
    if (error) error = "";
    if (phase !== "idle" && d !== loadingDir) { phase = "idle"; convos = []; pick = ""; }
    render();
  }
  input.addEventListener("input", onInput);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); load(); }
  });

  // ---------- ochish / yopish, fokus ----------
  let opener = null;
  function renderOpen() {
    const open = isOpen();
    if (open === !root.hidden) return;
    if (open) {
      opener = document.activeElement;
      reset();
      root.hidden = false;
      render();
      input.focus();
    } else {
      // fon bosilganda mousedown fokusni body'ga olgan bo'ladi — u holda ham opener'ga qaytaramiz
      const a = document.activeElement;
      const had = root.contains(a) || !a || a === document.body;
      root.hidden = true;
      if (had && opener && opener.isConnected) opener.focus();
      opener = null;
    }
  }

  // fokus tuzog'i + Esc
  function onKey(e) {
    if (root.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    const f = [...modal.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (!modal.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener("keydown", onKey, true);

  // scrim bosilsa — forma o'zgarmagan bo'lsa yopiladi
  onScrimClick(root, () => {
    if (!opening && dir() === initialDir && phase === "idle") close();
  });

  // ---------- server javoblari ----------
  offs.push(ws.on("convos", (m) => {
    if (root.hidden || phase !== "loading") return;
    if (m.dir != null && String(m.dir).trim() !== loadingDir) return;
    convos = Array.isArray(m.list) ? m.list : [];
    phase = "list";
    pick = "";
    render();
  }));
  offs.push(ws.on("opened", (m) => {
    const wasOpening = opening;
    opening = false;
    if (m.ok) {
      if (wasOpening) saveRecent(dir());
      actions.toast(S.modal.opened);
      if (!root.hidden) close();
      return;
    }
    const msg = m.err ? `${S.modal.failed}: ${m.err}` : S.modal.failed;
    if (!root.hidden && wasOpening) { error = m.err ? String(m.err) : S.modal.failed; render(); input.focus(); }
    else actions.toast(msg, { warn: true, state: "error" });
  }));

  // ---------- boshlang'ich chizish va obunalar ----------
  renderOpen();
  sub((s) => s.ui.modal, renderOpen);
  sub((s) => s.caps, () => { if (!can(store.get(), "open") && store.get().ui.modal === "open-office") close(); renderOpen(); });
  sub((s) => s.conn, () => { if (!root.hidden) render(); });

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey, true);
      root.remove();
    },
  };
}
