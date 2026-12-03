// Diqqat banneri (design-system §7.2, handoff §7.2 va 5-qadam, screens S1): joriy ofisdagi waiting xodimlar.
// 1 ta — "{rol} ruxsat kutyapti: {detail} · {vaqt}" + tugmalar; 2+ — "N xodim ruxsat kutyapti" + "Ko'rish ▾" ro'yxati
// (har qator: avatar · rol · detail · tugmalar). Tugmalar — permit.js variant 'banner' (type tool: Ha / Yo'q / Ochish,
// boshqalarida faqat Ochish); permission yo'q yoki mehmon — faqat "Ochish" (mehmonda guestcard ochiladi).
// Sheet ochiq, ofis yo'q yoki conn "denied" bo'lsa — yashirin. Global klaviatura yo'q (faqat sichqoncha/Tab).
import { h, icon, setText, setAttr } from "./dom.js";
import { S } from "./strings.js";
import { agentInitials, personVar, permText } from "./util.js";
import { mountPermit } from "./permit.js";

export function mount(el, ctx) {
  const { store, actions, bus } = ctx;
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM ----------
  const live = h("span", { class: "co-sr", role: "status", "aria-live": "polite" });
  const head = h("span", { class: "co-attention__head" });
  const listId = "co-attention-list";
  const moreBtn = h("button", {
    type: "button", class: "co-btn co-btn--warning co-btn--sm co-attention__more", "aria-expanded": "false", "aria-controls": listId,
    onclick: () => setList(list.hidden),
  }, S.attn.more, icon("chevdown", "co-icon--sm"));
  const list = h("div", { class: "co-attention__list co-solid", id: listId, role: "group", "aria-label": S.attn.listLabel, hidden: true });
  const root = h("div", { class: "co-attention", role: "region", "aria-label": S.attn.region, hidden: true, "data-hint-anchor": "waiting" },
    icon("alert"), head, moreBtn, list, live);
  el.append(root);

  // ---------- qatorlar (role bo'yicha; permit nusxasi qator bilan yashaydi) ----------
  const recs = new Map();

  function createRec(role) {
    const ini = h("span", { class: "co-avatar__ini" });
    const avatar = h("span", { class: "co-avatar co-attention__avatar", "aria-hidden": "true" }, ini);
    const label = h("span", { class: "co-attention__label" });
    const detail = h("code", { class: "co-attention__detail" });
    const when = h("span", { class: "co-muted co-num co-attention__when" });
    const slot = h("span", { class: "co-attention__permit" });
    const openT = h("span", null, S.attn.open);
    const open = h("button", { type: "button", class: "co-btn co-btn--warning co-btn--sm co-attention__open", onclick: () => actions.openAgent(role) },
      openT, icon("chevright", "co-icon--sm"));
    const row = h("div", { class: "co-attention__row", "data-role": role },
      avatar, h("span", { class: "co-attention__who" }, h("b", null, role), label), detail, when, slot, open);
    const permit = mountPermit(slot, ctx, { variant: "banner", role });   // mehmonda o'zi bo'sh qoladi
    return { row, ini, avatar, label, detail, when, permit, openT };
  }

  function updateRec(r, a, office) {
    const d = permText(a.permission);
    setText(r.ini, agentInitials(office, a.role));
    const pv = personVar(a.color);
    if (pv) r.avatar.style.setProperty("--person", pv); else r.avatar.style.removeProperty("--person");
    const guest = !!store.get().guest;
    setText(r.label, guest ? ` ${S.attn.guestWaits}` : d ? ` ${S.attn.waits}:` : ` ${S.attn.waits}`);
    setText(r.openT, guest ? S.attn.guestOpen : S.attn.open);
    setText(r.detail, d);
    r.detail.hidden = !d;
    setAttr(r.detail, "title", d || null);
    setText(r.when, a.when ? `· ${a.when}` : "");
  }

  // ---------- render ----------
  function waiting() {
    const o = store.get().office;
    return o ? o.agents.filter((a) => a.state === "waiting") : [];
  }

  function render() {
    const { office, current, conn } = store.get();
    const ws = waiting();
    const seen = new Set();
    for (const a of ws) {
      seen.add(a.role);
      let r = recs.get(a.role);
      if (!r) { r = createRec(a.role); recs.set(a.role, r); }
      updateRec(r, a, office);
    }
    for (const [role, r] of recs) if (!seen.has(role)) { r.permit.destroy(); r.row.remove(); recs.delete(role); }

    root.hidden = !ws.length || !!current || conn === "denied";
    const many = ws.length > 1;
    root.classList.toggle("is-many", many);
    moreBtn.hidden = !many;
    if (many) {
      head.replaceChildren(S.attn.many(ws.length));
      const rows = ws.map((a) => recs.get(a.role).row);
      rows.forEach((row, i) => { if (list.children[i] !== row) list.insertBefore(row, list.children[i] || null); });
    } else {
      setList(false);
      if (ws.length) {
        const row = recs.get(ws[0].role).row;
        if (head.firstChild !== row || head.childNodes.length !== 1) head.replaceChildren(row);
      } else head.replaceChildren();
    }
    if (root.hidden) setList(false);

    // ekran o'quvchiga qisqa xulosa (faqat o'zgarganda)
    const sum = !ws.length ? "" : many ? S.attn.many(ws.length)
      : store.get().guest ? `${ws[0].role} ${S.attn.guestWaits}`
        : `${ws[0].role} ${S.attn.waits}${permText(ws[0].permission) ? `: ${permText(ws[0].permission)}` : ""}`;
    setText(live, root.hidden ? "" : sum);
  }

  function setList(open) {
    if (open === !list.hidden) return;
    const hadFocus = list.contains(document.activeElement);
    list.hidden = !open;
    setAttr(moreBtn, "aria-expanded", String(open));
    moreBtn.classList.toggle("is-open", open);
    if (!open && hadFocus) moreBtn.focus();
  }

  // ro'yxat: Esc / tashqariga bosish yopadi
  function onKey(e) {
    if (e.key !== "Escape" || list.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    setList(false);
  }
  function onDown(e) {
    if (!list.hidden && !root.contains(e.target)) setList(false);
  }
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onDown, true);

  // bus "attention-open" (bildirishnoma eslatmasi toast'i): 2+ — ro'yxat ochiladi, 1 — bannerning birinchi amali fokuslanadi
  const firstAction = (box) => [...box.querySelectorAll("button")].find((b) => b.getClientRects().length && !b.disabled);
  if (bus) offs.push(bus.on("attention-open", () => {
    if (root.hidden) return;
    if (root.classList.contains("is-many")) {
      setList(true);
      const b = firstAction(list);
      if (b) b.focus();
    } else {
      const b = firstAction(head);
      if (b) b.focus();
    }
  }));

  // ---------- obunalar ----------
  render();
  sub((s) => (s.office ? s.office.agents : null), render);
  sub((s) => s.current, render);
  sub((s) => s.conn, render);
  sub((s) => s.guest, render);

  return {
    destroy() {
      for (const off of offs) off();
      for (const r of recs.values()) r.permit.destroy();
      recs.clear();
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      root.remove();
    },
  };
}
