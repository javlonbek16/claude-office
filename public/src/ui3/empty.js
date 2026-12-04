// Bo'sh holat (design-system §7.10, §7.11, screens S6):
// - ochiq ofis yo'q → markazda karta "Ofis hali bo'sh" + "Ofis ochish" (faqat egasi) + `cpanel ~/loyiha` nusxa tugmasi;
// - ofis bor, xodim yo'q → "Ofisda hali xodim yo'q" (CTA'siz);
// - aloqa uzilib tiklansa → toast "Aloqa tiklandi" (pill — topbar.js);
// - conn === "denied" (token/sessiya eskirgan, qayta ulanish to'xtagan) → doimiy banner: authMode "owner" —
//   `cpanel-office` buyrug'i + nusxa, "guest" — login sahifasiga havola ("./"). Bo'sh karta bu holatda yashirin.
// el ga data-empty="none|office|agents" qo'yiladi (sahna xiralashtirish/attract uchun main.js shunga qaraydi).
import { h, icon, setText, setAttr } from "./dom.js";
import { S } from "./strings.js";
import { can } from "../core/store.js";

export function mount(el, { store, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM (bir marta) ----------
  const title = h("h2", { class: "co-empty__title" });
  const text = h("p", { class: "co-empty__text" });
  const cta = h("button", {
    type: "button", class: "co-btn co-btn--primary co-btn--lg co-btn--block co-owner-only",
    onclick: () => actions.setUi({ modal: "open-office" }),
  }, icon("plus"), S.openOffice);
  const copyBtn = h("button", {
    type: "button", class: "co-iconbtn co-iconbtn--sm", title: S.empty.copy, "aria-label": S.empty.copy, onclick: () => copy(S.modal.cmd),
  }, icon("copy", "co-icon--sm"));
  const cmd = h("div", { class: "co-empty__cmd co-owner-only" },
    h("div", { class: "co-empty__or" }, S.empty.or),
    h("div", { class: "co-codecopy" }, h("span", { class: "t-dim", "aria-hidden": "true" }, "$"), h("span", null, S.modal.cmd), copyBtn));
  const root = h("section", { class: "co-empty co-glass", role: "region", "aria-label": S.empty.region, hidden: true },
    h("span", { class: "co-empty__art", "aria-hidden": "true" }, icon("users")),
    title, text, cta, cmd);

  // sessiya eskirgan banneri (DS §7.11 + store-api conn "denied")
  const deniedOwner = h("span", { class: "co-authbar__msg" }, `${S.denied.ownerPre} `,
    h("code", null, S.denied.cmd),
    h("button", {
      type: "button", class: "co-iconbtn co-iconbtn--sm", title: S.empty.copy, "aria-label": `${S.empty.copy}: ${S.denied.cmd}`,
      onclick: () => copy(S.denied.cmd),
    }, icon("copy", "co-icon--sm")),
    ` ${S.denied.ownerPost}`);
  const deniedGuest = h("span", { class: "co-authbar__msg" }, S.denied.guest,
    h("a", { class: "co-btn co-btn--sm co-authbar__login", href: "./" }, S.denied.login));
  const banner = h("div", { class: "co-attention co-attention--error co-authbar", role: "alert", hidden: true },
    icon("lock"), deniedOwner, deniedGuest);
  el.append(root, banner);

  async function copy(textToCopy) {
    try {
      await navigator.clipboard.writeText(textToCopy);
      actions.toast(S.empty.copied);
    } catch {
      actions.toast(S.empty.copyFail, { warn: true });
    }
  }

  // ---------- render ----------
  function kind() {
    const { office } = store.get();
    if (!office) return "office";
    return !(office.agents || []).length && !(office.services || []).length ? "agents" : "none";
  }

  function render() {
    const k = kind();
    const guest = !!store.get().guest;
    el.dataset.empty = k;
    root.hidden = k === "none" || store.get().conn === "denied";
    if (root.hidden) return;
    root.dataset.kind = k;
    // mehmon: ulashilgan ofis yo'q (offices bo'sh) — "Egasi hali ofis ulashmagan" (guest-mode.md §1)
    const noShare = k === "office" && guest && !(store.get().offices || []).length;
    setText(title, noShare ? S.empty.guestNoOfficeTitle : k === "office" ? S.empty.title : S.empty.noAgentsTitle);
    setText(text, noShare ? S.empty.guestNoOfficeText : k === "agents" ? S.empty.noAgentsText : guest ? S.empty.guestText : S.empty.text);
    cta.hidden = k !== "office" || !can(store.get(), "open");   // "Ofis ochish" — "open" cap; cmd — egasiga matn
    cmd.hidden = k !== "office" || guest;
  }

  // aloqa tiklandi (oldin ochiq bo'lgan bo'lsa)
  let wasOpen = store.get().conn === "open";
  let lost = false;
  function renderConn() {
    const c = store.get().conn;
    if (c === "open") {
      if (lost && wasOpen) actions.toast(S.empty.connBack);
      wasOpen = true;
      lost = false;
    } else if (wasOpen) lost = true;
    renderDenied();
  }

  function renderDenied() {
    const { conn, authMode, guest } = store.get();
    const denied = conn === "denied";
    banner.hidden = !denied;
    el.dataset.denied = denied ? "1" : "0";
    const asGuest = authMode ? authMode === "guest" : !!guest;
    deniedOwner.hidden = !denied || asGuest;
    deniedGuest.hidden = !denied || !asGuest;
    setAttr(banner, "data-auth", denied ? (asGuest ? "guest" : "owner") : null);
    render();
  }

  // ---------- boshlang'ich chizish va obunalar ----------
  renderDenied();
  sub(kind, render);
  sub((s) => s.guest, renderDenied);
  sub((s) => s.offices, render);
  sub((s) => s.caps, render);
  sub((s) => s.authMode, renderDenied);
  sub((s) => s.conn, renderConn);

  return {
    destroy() {
      for (const off of offs) off();
      root.remove();
      banner.remove();
      delete el.dataset.empty;
      delete el.dataset.denied;
    },
  };
}
