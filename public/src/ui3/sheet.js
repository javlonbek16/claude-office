// Pastki sheet (design-system §7.6, mockup drawer.html). Ochiq = store.current != null.
// Grip: sudrash → 40/64/92vh ga snap (actions.setUi({sheetSnap})), ↑/↓ klaviatura; ⤢ → ui.sheetMax.
// Terminal joyi: `.co-sheet__body[data-slot="terminal"]` — xterm'ni boshqa modul (ui/terminal.js) joylaydi.
// el ga data-sheet="open|closed" va data-snap qo'yiladi (rail/HUD/kamera shunga qarab moslashadi).
// Mehmonda sheet ochilmaydi — o'rniga guestcard.js (S5). Ichidagi amallar cap bo'yicha (protocol-v3 §4):
// terminal — "watch", model — "model", composer — "task", ruxsat paneli — "permit".
// Ruxsat paneli (permit.js, variant 'sheet'): terminal va composer orasida, joriy xodim uchun; xodim almashsa qayta, yopilsa destroy.
import { h, icon, setIcon, setText, setAttr, isEditable, plainKey } from "./dom.js";
import { S, STATE_LABEL } from "./strings.js";
import { fmtTok, fmtInt, agentInitials, personVar, ctxInfo, tokensOf, agentWhat, MODEL_LIST } from "./util.js";
import { richTip } from "./tooltip.js";
import { mountPermit } from "./permit.js";
import { closingTracker } from "./closing.js";
import { can } from "../core/store.js";

const SNAPS = [40, 64, 92];
const nearestSnap = (vh) => SNAPS.reduce((b, s) => (Math.abs(s - vh) < Math.abs(b - vh) ? s : b), SNAPS[0]);

export function mount(el, ctx) {
  const { store, actions } = ctx;
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));
  const closing = closingTracker(ctx.ws, store);

  // ---------- DOM (bir marta; agent almashganda faqat matn/atributlar yangilanadi) ----------
  const grip = h("div", {
    class: "co-sheet__grip", role: "separator", tabindex: "0", "aria-orientation": "horizontal", "data-hint-anchor": "sheet",
    "aria-label": S.gripLabel, title: S.grip, "aria-valuemin": "40", "aria-valuemax": "92",
  });
  const avIni = h("span", { class: "co-avatar__ini" });
  const avIcon = icon("server");
  const avatar = h("span", { class: "co-avatar co-avatar--lg", "aria-hidden": "true" }, avIni, avIcon, h("span", { class: "co-dot" }));
  const nameT = h("span", { class: "co-sheet__title" });
  const pillT = h("span");
  const pillTime = h("span", { class: "co-pill__time" });
  const pill = h("span", { class: "co-pill" }, h("span", { class: "co-dot" }), pillT, pillTime);
  const whatB = h("b");
  const whatRest = h("span");
  const what = h("div", { class: "co-sheet__what" }, whatB, whatRest);

  const meterVal = h("b");
  const meterLim = h("span");
  const meterFill = h("i");
  const meter = h("div", { class: "co-meter", role: "meter", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": S.ctx },
    h("div", { class: "co-meter__row" }, h("span", null, S.ctx), h("span", { class: "co-num" }, meterVal, meterLim)),
    h("div", { class: "co-meter__bar" }, meterFill));

  const tokB = h("b");
  const tokChip = h("span", { class: "co-chip co-num", tabindex: "0" }, icon("token"), ` ${S.tokToday} `, tokB);
  const tokWrap = h("span", { class: "co-tipwrap" }, tokChip);

  const select = h("select", { onchange: () => actions.setModel(select.value) });
  const modelSel = h("label", { class: "co-select co-owner-only" }, h("span", { class: "co-sr" }, S.model), select, icon("chevdown"));
  const sep = h("span", { class: "co-topbar__sep co-owner-only" });
  const expandIcon = icon("expand");
  const expandBtn = h("button", { type: "button", class: "co-iconbtn co-owner-only", onclick: () => toggleMax() }, expandIcon);
  const closeBtn = h("button", { type: "button", class: "co-iconbtn", title: S.close, "aria-label": S.close, onclick: () => actions.closeSheet() }, icon("x"));

  const helpers = h("div", { class: "co-sheet__helpers", hidden: true });
  const body = h("div", { class: "co-sheet__body co-owner-only", "data-slot": "terminal", tabindex: "-1" });
  const permitSlot = h("div", { class: "co-sheet__permit co-owner-only" });

  const ta = h("textarea", { rows: "1", "aria-label": S.task });
  const send = h("button", { type: "submit", class: "co-composer__send", title: S.send, "aria-label": S.send, disabled: true }, icon("send"));
  const composer = h("form", { class: "co-composer co-owner-only", onsubmit: (e) => { e.preventDefault(); submit(); } },
    h("label", { class: "co-composer__field" }, ta, send),
    h("div", { class: "co-composer__hint" },
      h("span", { class: "co-kbd" }, "Enter"), ` ${S.sendHint} `, h("span", { class: "co-kbd" }, "⇧ Enter"), ` ${S.newlineHint}`));

  const root = h("section", { class: "co-sheet", role: "dialog", hidden: true },
    grip,
    h("header", { class: "co-sheet__head" },
      h("div", { class: "co-sheet__id" }, avatar, h("div", { class: "co-sheet__idtext" }, h("div", { class: "co-sheet__name" }, nameT, pill), what)),
      h("div", { class: "co-sheet__tools" }, meter, tokWrap, modelSel, sep, expandBtn, closeBtn)),
    helpers, body, permitSlot, composer,
  );
  el.append(root);

  const tip = richTip(tokWrap, tokChip, () => {
    const a = currentData();
    if (!a || store.get().current?.kind !== "agent") return [];
    const t = tokensOf(a);
    const [tin = 0, tcw = 0, tcr = 0, tout = 0] = t.parts || [];
    return [
      S.tip.title,
      [S.tip.today, fmtInt(t.today)],
      [S.tip.helpers, fmtInt(t.helpers), true],
      [S.tip.in, fmtInt(tin), true],
      [S.tip.cacheWrite, fmtInt(tcw), true],
      [S.tip.cacheRead, fmtInt(tcr), true],
      [S.tip.out, fmtInt(tout), true],
      [S.tip.total, fmtInt(t.total)],
      [S.tip.ctx, fmtInt(t.ctx)],
    ];
  });

  // ---------- holat ----------
  function currentData() {
    const { current: c, office: o } = store.get();
    if (!c || !o) return null;
    return c.kind === "agent" ? o.agents.find((a) => a.role === c.role) || null : (o.services || []).find((x) => x.name === c.name) || null;
  }
  const snapOf = (ui) => (ui.sheetMax ? 92 : ui.sheetSnap || 64);

  // ---------- render ----------
  let opener = null;
  let lastKey = null;

  function renderOpen() {
    const c = store.get().current;
    const open = !!c && !!currentData() && !store.get().guest;
    const key = c ? `${c.kind}:${c.role || c.name}` : null;
    if (open && root.hidden) opener = document.activeElement;
    if (!open && !root.hidden && root.contains(document.activeElement) && opener && opener.isConnected) opener.focus();
    root.hidden = !open;
    el.dataset.sheet = open ? "open" : "closed";
    if (key !== lastKey) { ta.value = ""; renderSend(); }   // boshqa xodimga yozilgan matn ketib qolmasin
    lastKey = key;
    renderPermit(open);
    renderHead();
    renderSnap();
  }

  // ruxsat paneli: faqat egasi, faqat xodim (servis emas); rol almashsa qayta mount
  let permit = null;
  let permitRole = null;
  function renderPermit(open) {
    const c = store.get().current;
    const role = open && c.kind === "agent" && can(store.get(), "permit") ? c.role : null;
    if (role === permitRole) return;
    if (permit) { permit.destroy(); permit = null; }
    permitRole = role;
    if (role) permit = mountPermit(permitSlot, ctx, { variant: "sheet", role, scope: root, onShowTerminal: showTerminal });
  }

  /** "Terminalda ko'rish": terminal joyini ko'rinishga olib, fokusni xterm'ga (bo'lmasa konteynerga) beradi. */
  function showTerminal() {
    const t = body.querySelector(".xterm-helper-textarea, textarea, [tabindex]");
    body.scrollIntoView({ block: "nearest" });
    (t || body).focus({ preventScroll: true });
  }

  function renderHead() {
    const c = store.get().current;
    const d = currentData();
    if (!c || !d) return;
    const isAgent = c.kind === "agent";
    const st = isAgent ? (STATE_LABEL[d.state] ? d.state : "off") : (d.running ? "busy" : "error");
    setAttr(root, "data-state", st);
    setAttr(root, "data-kind", c.kind);
    const pv = isAgent ? personVar(d.color) : d.running ? "var(--co-busy)" : "var(--co-error)";
    if (pv) root.style.setProperty("--person", pv); else root.style.removeProperty("--person");

    const title = isAgent ? d.role : `${S.servicePrefix}: ${d.name}`;
    setText(nameT, title);
    setAttr(root, "aria-label", S.sheetLabel(title));
    avIni.hidden = !isAgent;
    setAttr(avIcon, "hidden", isAgent);
    setText(avIni, isAgent ? agentInitials(store.get().office, d.role) : "");

    setText(pillT, isAgent ? STATE_LABEL[st] : d.running ? S.serviceRunning : S.serviceStopped(d.code));
    setText(pillTime, isAgent && d.when && st !== "off" ? ` · ${d.when}` : "");

    const w = isAgent ? agentWhat(d) : "";
    const sp = w.indexOf(" ");
    setText(whatB, sp > 0 ? w.slice(0, sp) : w);
    setText(whatRest, sp > 0 ? w.slice(sp) : "");
    what.hidden = !w;

    // agentga xos qismlar
    meter.hidden = tokWrap.hidden = !isAgent;
    const s = store.get();
    modelSel.hidden = !isAgent || !can(s, "model");
    sep.hidden = modelSel.hidden;   // servisda ⤢ oldidagi ajratgich ham yo'q (DS §7.6)
    composer.hidden = !isAgent || !can(s, "task");
    body.hidden = !can(s, "watch");
    if (isAgent) {
      const t = tokensOf(d);
      const ci = ctxInfo(t, d.model);
      setText(meterVal, fmtTok(ci.ctx));
      const limTxt = ci.limit >= 1e6 ? "1M" : fmtTok(ci.limit);
      setText(meterLim, ` / ${limTxt}`);
      meterFill.style.setProperty("--v", `${ci.pct}%`);
      setAttr(meter, "data-level", ci.level);
      setAttr(meter, "aria-valuenow", String(ci.pct));
      setAttr(meter, "aria-valuetext", `${fmtTok(ci.ctx)} / ${limTxt}, ${ci.pct}%`);
      setAttr(meter, "title", ci.level === "ok" ? S.ctxTitle : `${S.ctxTitle} · ${S.ctxCompact}`);
      setText(tokB, fmtTok(t.today));
      renderModel(d);
      tip.refresh();
    }

    const hs = isAgent && st === "busy" && Array.isArray(d.helpers) ? d.helpers : [];
    helpers.hidden = !hs.length;
    if (hs.length) helpers.replaceChildren(S.helpers, ...hs.map((x) => h("span", { class: "co-helper", title: x.desc || null }, icon("robot"), ` ${x.type || ""}`)));
    else helpers.replaceChildren();
    renderConn();
  }

  function renderModel(a) {
    const models = MODEL_LIST.includes(a.model) || !a.model ? MODEL_LIST : [a.model, ...MODEL_LIST];
    if (select.options.length !== models.length || [...select.options].some((o, i) => o.value !== models[i])) {
      select.replaceChildren(...models.map((m) => h("option", { value: m }, m)));
    }
    if (document.activeElement !== select && a.model) select.value = a.model;
    const busy = a.state === "busy";
    select.disabled = busy || store.get().conn !== "open";
    const conn = store.get().conn;
    setAttr(modelSel, "title", conn !== "open" ? S.connTitle(conn) : busy ? S.modelBusy : S.modelTitle);
  }

  function renderSnap() {
    const ui = store.get().ui;
    const snap = snapOf(ui);
    setAttr(root, "data-snap", String(snap));
    root.classList.toggle("is-max", snap === 92);
    setAttr(grip, "aria-valuenow", String(snap));
    el.dataset.snap = String(snap);
    const max = !!ui.sheetMax;
    setIcon(expandIcon, max ? "shrink" : "expand");
    setAttr(expandBtn, "title", max ? S.shrink : S.expand);
    setAttr(expandBtn, "aria-label", max ? S.shrink : S.expand);
    setAttr(expandBtn, "aria-pressed", String(max));
  }

  function renderConn() {
    const o = store.get().office;
    const closed = !!o && closing.isClosing(o.sess);   // ofis yopilmoqda (close-office.md §3) — server baribir rad etadi
    const off = store.get().conn !== "open" || closed;
    ta.disabled = off;
    const conn = store.get().conn;
    const offTitle = closed ? S.closeOffice.closingTab : S.connTitle(conn);
    setAttr(ta, "title", off ? offTitle : null);
    const c = store.get().current;
    ta.placeholder = off ? (closed ? S.closeOffice.closingTab : S.connPh(conn)) : c && c.kind === "agent" ? S.placeholder(c.role) : "";
    setAttr(send, "title", off ? offTitle : S.send);
    renderSend();
  }

  function renderSend() {
    send.disabled = ta.disabled || !ta.value.trim();
  }

  // ---------- harakatlar ----------
  function submit() {
    const text = ta.value.trim();
    if (!text || ta.disabled) return;
    if (actions.sendTask(text) === false) return;
    ta.value = "";
    renderSend();
  }

  function toggleMax() {
    actions.setUi({ sheetMax: !store.get().ui.sheetMax });
  }

  function setSnap(v) {
    actions.setUi({ sheetSnap: v, sheetMax: false });
  }

  ta.addEventListener("input", renderSend);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });

  // grip: klaviatura
  grip.addEventListener("keydown", (e) => {
    const cur = snapOf(store.get().ui);
    const i = SNAPS.indexOf(cur);
    let next = null;
    if (e.key === "ArrowUp") next = SNAPS[Math.min(SNAPS.length - 1, i + 1)];
    else if (e.key === "ArrowDown") next = SNAPS[Math.max(0, i - 1)];
    else if (e.key === "Home") next = SNAPS[0];
    else if (e.key === "End") next = SNAPS[SNAPS.length - 1];
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); return toggleMax(); }
    if (next == null) return;
    e.preventDefault();
    if (next !== cur || store.get().ui.sheetMax) setSnap(next);
  });
  grip.addEventListener("dblclick", toggleMax);

  // grip: sudrash (pointer events) → eng yaqin snap
  let drag = null;
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = { y: e.clientY, hgt: root.getBoundingClientRect().height, moved: false };
    try { grip.setPointerCapture(e.pointerId); } catch { /* sintetik hodisa */ }
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const vh = ((drag.hgt + drag.y - e.clientY) / window.innerHeight) * 100;
    if (!drag.moved && drag.y === e.clientY) return;
    drag.moved = true;
    drag.vh = Math.max(SNAPS[0] / 2, Math.min(SNAPS[SNAPS.length - 1], vh));
    root.classList.add("is-dragging");
    root.style.height = `${drag.vh}vh`;
  });
  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    root.classList.remove("is-dragging");
    root.style.removeProperty("height");
    if (d.moved) setSnap(nearestSnap(d.vh));
  };
  grip.addEventListener("pointerup", endDrag);
  grip.addEventListener("pointercancel", endDrag);

  // Esc → yopish (terminal fokusda bo'lmasa; modal/popover ochiq bo'lsa ular o'zi yopiladi); F → kattalashtirish
  function onKey(e) {
    if (e.defaultPrevented || root.hidden) return;
    const st = store.get();
    if (st.ui.modal || st.ui.notifOpen) return;
    if (e.code === "KeyF" && plainKey(e) && !e.shiftKey) { e.preventDefault(); return toggleMax(); }
    if (e.key !== "Escape") return;
    if (e.target instanceof Element && e.target.closest(".xterm")) return;
    if (isEditable(e.target) && e.target !== ta) return;
    actions.closeSheet();
  }
  document.addEventListener("keydown", onKey);

  // ---------- boshlang'ich chizish va obunalar ----------
  renderOpen();
  sub((s) => s.current, renderOpen);
  sub(() => currentData(), renderOpen);
  sub((s) => s.ui.sheetSnap, renderSnap);
  sub((s) => s.ui.sheetMax, renderSnap);
  sub((s) => s.guest, renderOpen);
  sub((s) => s.caps, renderOpen);
  sub((s) => s.conn, renderHead);
  offs.push(closing.subscribe(renderConn));

  return {
    /** Terminal konteyneri (xterm shu yerga joylanadi). */
    terminalSlot: body,
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey);
      tip.destroy();
      if (permit) permit.destroy();
      root.remove();
      delete el.dataset.sheet;
      delete el.dataset.snap;
    },
  };
}
