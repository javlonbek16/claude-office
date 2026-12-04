// Xodimlar paneli — rail (design-system §7.3). Guruhlar: Sizni kutyapti → (To'xtagan) → Ishlayapti → Bo'sh → Servislar.
// Qator DOM'i role bo'yicha saqlanadi va faqat o'zgargan agent obyekti qayta chiziladi.
// Hover/fokus → actions.highlight(target|null); bosish → actions.openAgent(role); 1–9 → n-xodim; [ → yig'ish;
// / → qidiruv (FILTER_MIN+ xodimda filter input; Esc tozalaydi, Enter birinchisini ochadi).
import { h, icon, setText, setAttr, plainKey } from "./dom.js";
import { S, STATE_LABEL, stateLabel } from "./strings.js";
import { officeName, initialsFor, personVar, groupOf, GROUP_ORDER, agentWhat } from "./util.js";
import { can } from "../core/store.js";

const FILTER_MIN = 10;   // DS §7.3: 10+ xodimda qidiruv

export function mount(el, { store, actions, bus }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM (bir marta) ----------
  const title = h("div", { class: "co-rail__title" }, S.staff);
  const subT = h("div", { class: "co-rail__sub" });
  const toggleBtn = h("button", { type: "button", class: "co-iconbtn co-iconbtn--sm co-rail__toggle", onclick: () => toggle() }, icon("panel"));
  // drawer (<720): yig'ish o'rnida ✕ — drawer'ni yopadi
  const closeBtn = h("button", { type: "button", class: "co-iconbtn co-rail__close", title: S.railClose, "aria-label": S.railClose, onclick: () => closeDrawer() }, icon("x"));
  const pill = (state) => h("span", { class: "co-pill", "data-state": state }, h("span", { class: "co-dot" }), h("span", { class: "co-num" }));
  const pillWaiting = pill("waiting");
  const pillError = pill("error");
  const pillBusy = pill("busy");
  const pillIdle = pill("idle");
  const filterIn = h("input", {
    class: "co-input", type: "search", placeholder: S.filterPh, "aria-label": S.filterLabel,
    autocomplete: "off", spellcheck: "false", "aria-keyshortcuts": "/",
  });
  const filterBox = h("div", { class: "co-rail__filter", hidden: true },
    h("label", { class: "co-input-wrap co-input-wrap--sm" }, icon("search", "co-icon--sm"), filterIn, h("span", { class: "co-kbd", "aria-hidden": "true" }, "/")));
  const noMatch = h("div", { class: "co-rail__nomatch", role: "status", hidden: true }, S.filterEmpty);
  const list = h("div", { class: "co-rail__list" });
  const root = h("aside", { class: "co-rail co-glass", "aria-label": S.staff },
    h("div", { class: "co-rail__head" }, h("div", { class: "co-rail__headtext" }, title, subT), toggleBtn, closeBtn),
    h("div", { class: "co-rail__summary", "data-hint-anchor": "rail" }, pillWaiting, pillError, pillBusy, pillIdle),
    filterBox,
    list,
    h("div", { class: "co-rail__foot" }, icon("keyboard", "co-icon--sm"),
      h("span", null, h("span", { class: "co-kbd" }, "1"), "–", h("span", { class: "co-kbd" }, "9"), ` ${S.railHint} · `,
        h("span", { class: "co-kbd" }, "["), ` ${S.railHintCollapse}`)),
  );
  // <720 (DS §11): rail yashirin, topbar "Xodimlar" tugmasi (ui.railDrawer) uni pastdan drawer qilib ochadi
  const backdrop = h("div", { class: "co-rail-backdrop", hidden: true, onclick: () => closeDrawer() });
  el.append(backdrop, root);
  const narrowMq = matchMedia("(max-width: 45em)");   // = components.css dagi 720 tor ekran chegarasi (media'da 1em = 16)
  const drawerOpen = () => !!store.get().ui.railDrawer && narrowMq.matches;
  function closeDrawer() { if (store.get().ui.railDrawer) actions.setUi({ railDrawer: false }); }

  // ---------- agent qatorlari (role bo'yicha) ----------
  const recs = new Map();       // role -> rec
  const svcRecs = new Map();    // name -> rec
  const headers = new Map();    // guruh -> sarlavha elementi

  function header(key) {
    if (!headers.has(key)) headers.set(key, h("div", { class: "co-rail__group", role: "heading", "aria-level": "3" }));
    return headers.get(key);
  }

  function createRec(role) {
    const dot = h("span", { class: "co-dot" });
    const ini = h("span", { class: "co-avatar__ini" });
    const num = h("span", { class: "co-agent__num co-num", "aria-hidden": "true" });
    const name = h("span", { class: "co-agent__name" });
    const what = h("span", { class: "co-agent__what" });
    const helpers = h("span", { class: "co-agent__helpers", hidden: true });
    const when = h("span", { class: "co-num" });
    const model = h("span");
    const btn = h("button", {
      type: "button", class: "co-agent",
      onclick: () => actions.openAgent(role),
      onpointerenter: () => actions.highlight({ kind: "agent", role }),
      onpointerleave: () => actions.highlight(null),
      onfocus: () => actions.highlight({ kind: "agent", role }),
      onblur: () => actions.highlight(null),
    },
      h("span", { class: "co-avatar", "aria-hidden": "true" }, ini, dot),
      h("span", { class: "co-agent__body" }, h("span", { class: "co-agent__role" }, num, name), what, helpers),
      h("span", { class: "co-agent__side" }, when, model),
    );
    // "Javob berish": sheet ochiladi va fokus ruxsat panelining "Ha" tugmasiga o'tadi (permit.js permit-focus)
    const answer = h("button", {
      type: "button", class: "co-btn co-btn--ghost co-btn--sm co-agent__answer co-owner-only", hidden: true,
      onclick: () => { if (actions.openAgent(role) !== false && bus) bus.emit("permit-focus", { role }); },
    }, S.answer);
    // zone — tugma atrofidagi bosilmaydigan hoshiya: qatorning asosiy maydonidan ≥ 8 masofa (tasodifan xodim ochilmasin)
    const zone = h("span", { class: "co-agent__answerzone" }, answer);
    const wrap = h("div", { class: "co-agent-row", "data-role": role }, btn, zone);
    return { wrap, btn, ini, num, name, what, helpers, when, model, answer, agent: null, n: 0, guest: null, permit: null, iniTxt: "" };
  }

  // guest — faqat matn (holat yorlig'i); "Javob berish" tugmasi — "permit" cap
  function updateRec(r, a, n, guest, permit, ini) {
    if (r.agent === a && r.n === n && r.guest === guest && r.permit === permit && r.iniTxt === ini) return;
    r.agent = a; r.n = n; r.guest = guest; r.permit = permit; r.iniTxt = ini;
    const st = STATE_LABEL[a.state] ? a.state : "off";
    setAttr(r.btn, "data-state", st);
    setAttr(r.btn, "data-hint-anchor", st === "waiting" ? "waiting" : null);   // hints.js: banner yo'q bo'lsa shu qator
    const pv = personVar(a.color);
    if (pv) r.btn.style.setProperty("--person", pv); else r.btn.style.removeProperty("--person");
    setText(r.ini, ini);
    setText(r.num, n <= 9 ? String(n) : "");
    r.num.hidden = n > 9;
    setText(r.name, a.role);
    setText(r.what, agentWhat(a));
    setText(r.when, st === "off" ? "" : a.when || "");
    setText(r.model, a.model || "");
    setAttr(r.btn, "title", `${a.role} — ${stateLabel(st, guest)}${a.when && st !== "off" ? ` · ${a.when}` : ""}`);
    setAttr(r.btn, "aria-keyshortcuts", n <= 9 ? String(n) : null);
    const hs = st === "busy" && Array.isArray(a.helpers) ? a.helpers : [];
    r.helpers.hidden = !hs.length;
    r.helpers.replaceChildren(...hs.map((x) => h("span", { class: "co-helper", title: x.desc || null }, icon("robot"), x.type || "")));
    r.answer.hidden = !permit || !(st === "waiting" && a.permission);
    r.wrap.classList.toggle("has-answer", !r.answer.hidden);
  }

  function createSvcRec(name) {
    const what = h("span", { class: "co-agent__what" });
    const btn = h("button", {
      type: "button", class: "co-agent co-agent--service",
      onclick: () => actions.openService(name),
      onpointerenter: () => actions.highlight({ kind: "rack" }),
      onpointerleave: () => actions.highlight(null),
      onfocus: () => actions.highlight({ kind: "rack" }),
      onblur: () => actions.highlight(null),
    },
      h("span", { class: "co-avatar", "aria-hidden": "true" }, icon("server"), h("span", { class: "co-dot" })),
      h("span", { class: "co-agent__body" }, h("span", { class: "co-agent__role" }, h("span", { class: "co-agent__name" }, name)), what),
    );
    const wrap = h("div", { class: "co-agent-row", "data-service": name }, btn);
    return { wrap, btn, what, svc: null };
  }

  function updateSvcRec(r, s) {
    if (r.svc === s) return;
    r.svc = s;
    const st = s.running ? "busy" : "error";
    setAttr(r.btn, "data-state", st);
    r.btn.style.setProperty("--person", s.running ? "var(--co-busy)" : "var(--co-error)");
    const txt = s.running ? S.serviceRunning : S.serviceStopped(s.code);
    setText(r.what, txt);
    setAttr(r.btn, "title", `${S.servicePrefix}: ${s.name} — ${txt}`);
  }

  /** Ro'yxat tugunlarini kerakli tartibga keltiradi (faqat joyi o'zgargan tugun ko'chadi). */
  function order(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      if (list.children[i] !== nodes[i]) list.insertBefore(nodes[i], list.children[i] || null);
    }
    while (list.children.length > nodes.length) list.lastElementChild.remove();
  }

  function renderList() {
    const { office, guest } = store.get();
    const permit = can(store.get(), "permit");
    const agents = office ? office.agents : [];
    const services = office ? office.services || [] : [];
    root.hidden = !office || (!agents.length && !services.length);

    // qidiruv: FILTER_MIN+ xodimda; kamaysa filtr tozalanadi
    const canFilter = agents.length >= FILTER_MIN;
    if (!canFilter && filterIn.value) filterIn.value = "";
    filterBox.hidden = !canFilter;
    const fq = filterIn.value.trim().toLowerCase();
    const match = (name) => !fq || String(name).toLowerCase().includes(fq);

    const seen = new Set();
    const groups = { waiting: [], error: [], busy: [], idle: [] };
    const inis = initialsFor(agents.map((a) => a.role));
    agents.forEach((a, i) => {
      seen.add(a.role);
      let r = recs.get(a.role);
      if (!r) { r = createRec(a.role); recs.set(a.role, r); }
      updateRec(r, a, i + 1, !!guest, permit, inis.get(a.role));
      if (match(a.role)) groups[groupOf(a.state)].push(r.wrap);
    });
    for (const role of [...recs.keys()]) if (!seen.has(role)) { recs.get(role).wrap.remove(); recs.delete(role); }

    const sseen = new Set();
    const svcNodes = [];
    for (const s of services) {
      sseen.add(s.name);
      let r = svcRecs.get(s.name);
      if (!r) { r = createSvcRec(s.name); svcRecs.set(s.name, r); }
      updateSvcRec(r, s);
      if (match(s.name)) svcNodes.push(r.wrap);
    }
    for (const n of [...svcRecs.keys()]) if (!sseen.has(n)) { svcRecs.get(n).wrap.remove(); svcRecs.delete(n); }

    const nodes = [];
    for (const g of GROUP_ORDER) {
      if (!groups[g].length) continue;
      const hd = header(g);
      setText(hd, `${g === "waiting" && guest ? S.groups.waitingGuest : S.groups[g]} · ${groups[g].length}`);
      nodes.push(hd, ...groups[g]);
    }
    if (svcNodes.length) {
      const hd = header("services");
      const shown = services.filter((s) => match(s.name));
      setText(hd, `${S.groups.services} · ${shown.filter((s) => s.running).length}/${shown.length}`);
      nodes.push(hd, ...svcNodes);
    }
    order(nodes);
    noMatch.hidden = !fq || nodes.length > 0;
    if (!noMatch.hidden) list.append(noMatch);

    // sarlavha va xulosa
    setText(subT, office ? S.staffSub(agents.length, officeName(office.sess)) : "");
    setAttr(subT, "title", office ? officeName(office.sess) : null);   // uzun nom 1 qatorda kesiladi (E4)
    const cnt = (f) => agents.filter(f).length;
    const w = cnt((a) => a.state === "waiting");
    const err = cnt((a) => a.state === "error");
    const busy = cnt((a) => a.state === "busy" || a.state === "talk");
    const idle = cnt((a) => a.state === "idle" || a.state === "off");
    // 0 bo'lgan pill yashirin (DS §7.3)
    pillWaiting.hidden = !w;
    pillError.hidden = !err;
    pillBusy.hidden = !busy;
    pillIdle.hidden = !idle;
    setText(pillWaiting.lastChild, S.sumWaitingPill(w));
    setAttr(pillWaiting, "title", guest ? S.sumWaitingGuest(w) : S.sumWaiting(w));
    setText(pillError.lastChild, S.sumError(err));
    setAttr(pillError, "title", S.sumErrorTitle(err));
    setText(pillBusy.lastChild, S.sumBusy(busy));
    setText(pillIdle.lastChild, S.sumIdle(idle));
    renderSelection();
  }

  function renderSelection() {
    const cur = store.get().current;
    for (const [role, r] of recs) {
      const on = !!cur && cur.kind === "agent" && cur.role === role;
      r.btn.classList.toggle("is-selected", on);
      setAttr(r.btn, "aria-current", on ? "true" : null);
    }
    for (const [name, r] of svcRecs) {
      const on = !!cur && cur.kind === "service" && cur.name === name;
      r.btn.classList.toggle("is-selected", on);
      setAttr(r.btn, "aria-current", on ? "true" : null);
    }
  }

  // ---------- yig'ish: pref (ui.railCollapsed) + sheet ≥64vh da avtomatik + vaqtinchalik "peek" ----------
  let peek = false;
  const snapOf = (ui) => (ui.sheetMax ? 92 : ui.sheetSnap || 64);
  // mehmonda sheet ixcham karta (rail'ni yopmaydi) — avtomatik yig'ish yo'q
  const sheetSnap = () => { const { current, ui, guest } = store.get(); return current && !guest ? snapOf(ui) : null; };
  const autoCollapsed = () => (sheetSnap() || 0) >= 64;
  const looksCollapsed = () => getComputedStyle(title).display === "none";   // tor ekranda CSS o'zi yig'adi

  function renderCollapse() {
    const { ui } = store.get();
    const drawer = drawerOpen();
    const collapsed = (autoCollapsed() || !!ui.railCollapsed) && !peek && !drawer;
    root.classList.toggle("is-collapsed", collapsed);
    root.classList.toggle("is-open", peek || drawer);
    root.classList.toggle("is-drawer", drawer);
    backdrop.hidden = !drawer;
    const snap = sheetSnap();
    setAttr(root, "data-sheet", snap ? String(snap) : null);
    const label = collapsed || looksCollapsed() ? S.railExpand : S.railCollapse;
    setAttr(toggleBtn, "aria-label", label);
    setAttr(toggleBtn, "title", `${label} ( [ )`);
    setAttr(toggleBtn, "aria-expanded", String(!(collapsed || looksCollapsed())));
  }

  function toggle() {
    const ui = store.get().ui;
    if (peek) peek = false;
    else if (autoCollapsed() || (!ui.railCollapsed && looksCollapsed())) peek = true;
    else return actions.setUi({ railCollapsed: !ui.railCollapsed });
    renderCollapse();
  }

  // ---------- qidiruv ----------
  filterIn.addEventListener("input", renderList);
  filterIn.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();   // sheet Esc'i ishlamasin
      if (filterIn.value) { filterIn.value = ""; renderList(); return; }
      filterIn.blur();
      if (peek) { peek = false; renderCollapse(); }
    } else if (e.key === "Enter" && !e.isComposing) {
      const first = list.querySelector(".co-agent");
      if (!first) return;
      e.preventDefault();
      first.click();
    }
  });

  function focusFilter() {
    if (root.classList.contains("is-collapsed") || looksCollapsed()) { peek = true; renderCollapse(); }
    filterIn.focus();
    filterIn.select();
  }

  // ---------- klaviatura ----------
  function onKey(e) {
    if (e.key === "Escape" && drawerOpen() && !e.defaultPrevented) { e.preventDefault(); return closeDrawer(); }
    // ruxsat paneli ko'rinib turganda 1–3 uniki (P9): u preventDefault qiladi
    if (e.defaultPrevented || !plainKey(e) || root.hidden) return;
    const st = store.get();
    if (st.ui.modal) return;
    if ((e.key === "/" || e.code === "Slash") && !e.shiftKey && !filterBox.hidden) {
      e.preventDefault();
      return focusFilter();
    }
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) {
      const a = st.office && st.office.agents[Number(m[1]) - 1];
      if (!a) return;
      e.preventDefault();
      actions.openAgent(a.role);
    } else if (e.code === "BracketLeft") {
      e.preventDefault();
      toggle();
    }
  }
  document.addEventListener("keydown", onKey);

  // ---------- boshlang'ich chizish va obunalar ----------
  renderList();
  renderCollapse();
  sub((s) => s.office, renderList);
  sub((s) => s.guest, () => { renderList(); renderCollapse(); });
  sub((s) => s.caps, renderList);
  sub((s) => s.current, (c) => { peek = false; if (c) closeDrawer(); renderSelection(); renderCollapse(); });
  sub((s) => s.ui.railDrawer, renderCollapse);
  // keng ekranga qaytilsa drawer yopiladi
  const onMq = () => { if (!narrowMq.matches) closeDrawer(); renderCollapse(); };
  narrowMq.addEventListener("change", onMq);
  sub((s) => s.ui.railCollapsed, renderCollapse);
  sub((s) => snapOf(s.ui), renderCollapse);

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey);
      narrowMq.removeEventListener("change", onMq);
      backdrop.remove();
      root.remove();
    },
  };
}
