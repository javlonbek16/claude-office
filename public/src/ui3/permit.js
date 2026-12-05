// Ruxsat paneli "Ha / Ha, doim / Yo'q" (handoff-frontend §7, arch §3.6.1, security M7).
// mountPermit(el, ctx, { variant: 'sheet'|'banner'|'rail', role, onShowTerminal, scope? }) → { destroy }
//  - scope: klaviatura shu element ichidagi fokusga tegishli (standart: el.closest(".co-sheet") || el).
//  - sheet: to'liq panel (.co-permit) + klaviatura; banner: matn + [Ha][Yo'q][Ochish] (faqat type tool); rail: matn + "Javob berish".
//  - Ma'lumot: store'dagi agent.permission (role bo'yicha). Noma'lum type, mehmon yoki permission yo'q → DOM bo'sh.
//  - Variantsiz dialog (masalan trust — options: []): faqat terminalda javob beriladi. Sheet: sarlavha + matn +
//    "Terminalda javob bering" + "Terminalda ko'rish", tugma va klaviatura yo'q (1–9 roster'niki); banner/rail: faqat Ochish.
//  - prompt/detail/label — ishonchsiz matn, faqat textContent. Klient label'ni parse qilmaydi: tarjima faqat kind bo'yicha.
//  - Ikki bosqichli (allow_always, tool/plan dagi other, trust dagi deny): bosish/key faqat qurollaydi; tasdiq — alohida
//    tugma, faqat sichqoncha/tap (event.detail === 0 → e'tiborsiz), CONFIRM_GUARD dan keyin. Enter/Space/raqam tasdiqlamaydi.
//  - Klaviatura (faqat sheet): document capture bosqichida; panel ko'rinib turganda o'z key'larini yutadi
//    (preventDefault + stopImmediatePropagation) — roster 1–9 shu sababli 1–3 ni olmaydi. Roster'ning document
//    listener'i bubble bosqichida bo'lgani uchun unga yetib bormaydi; boshqa joyda ishlatilsa `event.defaultPrevented` ni tekshirsin.
import { h, icon, setText, setAttr, isEditable } from "./dom.js";
import { S } from "./strings.js";
import { closingTracker } from "./closing.js";
import { can } from "../core/store.js";

// Matnlar (keyin strings.js ga ko'chadi)
export const STR = {
  title: { tool: "Ruxsat so'ralyapti", plan: "Rejani tasdiqlash", trust: "Papkaga ishonch", question: "Savol" },
  allow: "Ha",
  always: "Ha, doim",
  deny: "Yo'q",
  trustDeny: "Yo'q, chiqish",
  confirm: { always: "Tasdiqlash: doim", other: "Tasdiqlash", trust: "Tasdiqlash: chiqish" },
  armAlways: "Keyingi safar so'ralmaydi: ",
  armOther: "Tasdiqlang: ",
  armTrust: "Xodim sessiyasi yopiladi: ",
  armHint: "Tasdiqlash uchun tugmani bosing · Esc — bekor",
  truncated: "Variant matni to'liq emas — terminalda ko'ring",
  sending: "Yuborilmoqda…",
  error: "Javob yetib bormadi. Terminalni tekshirib, qayta urinib ko'ring.",
  connOff: "Aloqa tiklanganda javob berish mumkin",
  denied: "Sessiya eskirgan — qayta kirgandan keyin javob berish mumkin",
  answer: "Javob berish",
  open: "Ochish",
  more: "Batafsil",
  less: "Yig'ish",
  showTerm: "Terminalda ko'rish",
  termOnly: "Terminalda javob bering",
  stale: "Dialog yopilgan — terminalni tekshiring",
  done: {
    allow: (r) => `${r}: ruxsat berildi`,
    allow_always: (r) => `${r}: doimiy ruxsat berildi`,
    deny: (r) => `${r}: rad etildi`,
    other: (r) => `${r}: javob yuborildi`,
  },
  announce: (r, d) => `${r} ruxsat so'rayapti: ${d}`,
};

// Vaqtlar (son, birligi — millisekund)
const GUARD = 400;           // paydo bo'lgandan / id almashgandan keyin bosish e'tiborsiz
const CONFIRM_GUARD = 500;   // tasdiq tugmasi paydo bo'lgandan keyin aria-disabled
const ARM_TIMEOUT = 6000;    // qurollanish harakatsizlikda bekor bo'ladi
const RESULT_TIMEOUT = 5000; // yuborilgandan keyin dialog yo'qolmasa — xato qatori
const FOCUS_TTL = 2000;      // rail "Javob berish" → sheet panelidagi Ha ga fokus so'rovi muddati
const TICK = 16;             // taymer chegarasi ustidan qayta chizish (bir kadr)

const TYPES = new Set(["tool", "trust", "question", "plan"]);
const KINDS = new Set(["allow", "allow_always", "deny", "other"]);
const KEY_RE = /^[1-9yn]$/;
const TOOLS = new Set(["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit", "Read", "WebFetch", "WebSearch", "Glob", "Grep", "Task"]);
const DIFF_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const OTHER_MAX = 40;        // other label tugmada shu belgigacha (to'liq matn title'da)
const DONE_STATE = { allow: "busy", allow_always: "busy", deny: "idle", other: "busy" };

/** Server permission'ini tekshirib, ko'rsatiladigan shaklga keltiradi; noma'lum type → null (fail closed). */
export function normPermission(p) {
  if (!p || typeof p !== "object" || !TYPES.has(p.type) || p.id == null) return null;
  const options = (Array.isArray(p.options) ? p.options : [])
    .filter((o) => o && KEY_RE.test(String(o.key)))
    .map((o) => ({ key: String(o.key), label: String(o.label ?? ""), kind: KINDS.has(o.kind) ? o.kind : "other" }));
  return { id: String(p.id), type: p.type, prompt: String(p.prompt ?? ""), detail: String(p.detail ?? ""), truncated: p.truncated === true, options };
}

/** Ikki bosqichli tasdiq kerakmi (§7.1a). */
export const needsConfirm = (p, o) =>
  o.kind === "allow_always" || (o.kind === "other" && (p.type === "tool" || p.type === "plan")) || (o.kind === "deny" && p.type === "trust");

function btnText(p, o) {
  if (o.kind === "allow") return STR.allow;
  if (o.kind === "allow_always") return STR.always;
  if (o.kind === "deny") return p.type === "trust" ? STR.trustDeny : STR.deny;
  return o.label;
}
function btnClass(p, o) {
  if (o.kind === "allow") return "co-btn--warning";
  if (o.kind === "deny") return p.type === "trust" ? "co-btn--danger" : "co-btn--ghost";
  return "";
}
function confirmText(p, o) {
  if (o.kind === "allow_always") return [STR.armAlways, STR.confirm.always];
  if (o.kind === "deny") return [STR.armTrust, STR.confirm.trust];
  return [STR.armOther, STR.confirm.other];
}
/** Y/N qaysi variantga tegishli (question'da yo'q). */
function ynOption(p, letter) {
  if (p.type === "question") return null;
  const exact = p.options.find((o) => o.key === letter);
  if (exact) return exact;
  if (letter === "y") { const al = p.options.filter((o) => o.kind === "allow"); return al.length === 1 ? al[0] : null; }
  return p.options.find((o) => o.kind === "deny") || null;
}
/** Asbob nomi (detail ning birinchi so'zi, faqat tanilgan asboblar) va qolgan matn. */
function splitTool(p) {
  if (p.type !== "tool") return { tool: null, rest: p.detail };
  const m = /^([A-Za-z]+)\b(?:\s+(?:command|file)\b)?\s*(?:·\s*)?/.exec(p.detail);
  if (!m || !TOOLS.has(m[1])) return { tool: null, rest: p.detail };
  return { tool: m[1], rest: p.detail.slice(m[0].length) || p.detail };
}

// sheet panellari ro'yxati (fokus hech birida bo'lmasa klaviaturani oxirgi ko'rinib turgani oladi)
const sheets = new Set();
// rail "Javob berish" → sheet panelidagi Ha ga fokus
let focusReq = null;

let uid = 0;

export function mountPermit(el, ctx, { variant = "sheet", role, onShowTerminal, scope } = {}) {
  const { store, bus, ws, actions } = ctx;
  const offs = [];
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const clear = (t) => { if (t) { clearTimeout(t); timers.delete(t); } };
  const now = () => performance.now();
  const n = ++uid;

  const agentOf = (s) => (s.office ? s.office.agents.find((a) => a.role === role) : undefined);

  // ---------- holat (faqat joriy id uchun) ----------
  let perm = null;          // normPermission natijasi
  let agentId = null;
  let guardUntil = 0;
  let guardT = null;
  let armed = null;         // { id, opt, at, trunc } — trunc: qurollanmadi, "terminalda ko'ring" ko'rsatiladi
  let refocus = null;       // { id, key } — qurollanish bekor bo'lgach fokus bosilgan variant tugmasiga qaytadi
  let armT = null;
  let confirmT = null;
  let sending = null;       // { id, opt, stale? }
  let resultT = null;
  let errShown = false;
  let expanded = false;
  let built = null;         // joriy id uchun DOM refs

  const live = variant === "sheet" ? h("span", { class: "co-sr", "aria-live": "polite" }) : null;
  if (live) el.append(live);

  const st = () => store.get();
  const closing = closingTracker(ws, store);
  const officeClosing = () => !!st().office && closing.isClosing(st().office.sess);   // close-office.md §3
  const blocked = () => !can(st(), "permit") || st().conn !== "open" || officeClosing();
  // permPending (boshqa nusxa — banner/sheet — yuborgan): RESULT_TIMEOUT dan oshsa yoki o'zimiz xato ko'rsatgan id bo'lsa e'tiborsiz
  let pendSince = now();
  let pendIgnore = null;
  const pendingElsewhere = () => !!perm && !sending && pendIgnore !== perm.id && st().permPending && st().permPending[agentId] === perm.id
    && now() - pendSince < RESULT_TIMEOUT;
  const canAct = () => !!perm && !blocked() && !sending && !pendingElsewhere() && now() >= guardUntil;

  // ---------- harakatlar ----------
  function choose(opt) {
    if (!canAct()) return;
    if (variant === "sheet" && needsConfirm(perm, opt)) {
      if (armed && armed.id === perm.id && armed.opt.key === opt.key) { if (!armed.trunc) restartArmTimer(); return; }   // qayta bosish — no-op
      arm(opt);
      return;
    }
    if (needsConfirm(perm, opt)) return;   // banner/rail'da ikki bosqichli variant yo'q
    disarm(false);
    send(opt);
  }

  function arm(opt) {
    armed = { id: perm.id, opt, at: now(), trunc: perm.truncated };
    restartArmTimer();
    clear(confirmT);
    if (!armed.trunc) confirmT = later(render, CONFIRM_GUARD + TICK);
    render();
  }
  function restartArmTimer() { clear(armT); armT = later(() => disarm(), ARM_TIMEOUT); }
  function disarm(rerender = true) {
    if (!armed) return;
    // fokus tasdiq blokida edi (blok yashirinadi) → bosilgan variant tugmasiga qaytaramiz
    if (built && built.note && built.note.contains(document.activeElement)) refocus = { id: armed.id, key: armed.opt.key };
    armed = null;
    clear(armT); clear(confirmT);
    if (rerender) render();
  }

  function onConfirm(e) {
    // Faqat haqiqiy sichqoncha/tap: klaviatura (Enter/Space) click'ida detail === 0
    if (!e.isTrusted || e.detail === 0) return;
    if (!armed || armed.trunc || !perm || armed.id !== perm.id) return;
    if (now() - armed.at < CONFIRM_GUARD || !canAct()) return;
    const opt = armed.opt;
    disarm(false);
    send(opt);
  }

  function send(opt) {
    sending = { id: perm.id, opt };
    errShown = false;
    const r = opt.kind === "allow_always"
      ? actions.answerPermission(agentId, perm.id, opt.key, { confirm: "always" })
      : actions.answerPermission(agentId, perm.id, opt.key);
    if (r === false) return fail();
    clear(resultT);
    resultT = later(fail, RESULT_TIMEOUT);
    render();
  }

  function fail() {
    clear(resultT);
    if (perm) pendIgnore = perm.id;
    sending = null;
    if (variant === "banner") actions.toast(STR.error, { warn: true });
    else errShown = true;
    render();
  }

  function onResult(m) {
    // faqat o'zimiz kutayotgan id (agentId/id/choice null kelishi mumkin)
    if (!m || !sending || m.id == null || String(m.id) !== sending.id) return;
    if (m.agentId != null && m.agentId !== agentId) return;
    if (m.ok) return;                                  // toast — dialog yo'qolganda (onPerm)
    if (m.err === "stale") {
      sending.stale = true;                            // keyingi state gacha disabled; 5 s da yo'qolmasa — xato qatori
      actions.toast(STR.stale, { warn: true });
      return;
    }
    fail();
  }

  // ---------- store → holat ----------
  function sync() {
    const s = st();
    const a = agentOf(s);
    const next = can(s, "permit") ? normPermission(a && a.permission) : null;
    const prev = perm;
    if (prev && (!next || next.id !== prev.id)) {
      // dialog yopildi yoki almashdi: qurollanish shu render'da bekor; o'zimiz yuborgan bo'lsak — toast
      disarm(false);
      if (sending && sending.id === prev.id && !sending.stale) {
        const k = sending.opt.kind;
        actions.toast(STR.done[k](role), { state: DONE_STATE[k] });
      }
      sending = null;
      clear(resultT);
      errShown = false;
      built = null;
      if (live && !next) setText(live, "");
    }
    if (next && (!prev || next.id !== prev.id)) {
      guardUntil = now() + GUARD;
      clear(guardT);
      guardT = later(render, GUARD + TICK);
      expanded = false;
      if (live) setText(live, STR.announce(role, next.detail || next.prompt));
    }
    perm = next;
    agentId = a ? a.agentId : null;
    render();
  }

  // ---------- render ----------
  function render() {
    if (!perm) { el.querySelectorAll("[data-permit]").forEach((x) => x.remove()); built = null; return; }
    if (variant !== "sheet" && !perm.options.length) return renderOpenOnly();   // variantsiz — faqat terminalda
    if (variant === "banner" && perm.type !== "tool") return renderOpenOnly();
    if (!built) build();
    if (variant === "sheet") renderSheet();
    else if (variant === "banner") renderBanner();
    else renderRail();
  }

  function mkBtn(opt, cls) {
    const label = h("span", { class: "co-permit__label" });
    const kbd = variant === "sheet" ? h("span", { class: "co-kbd", "aria-hidden": "true" }, opt.key.toUpperCase()) : null;
    const alert = icon("alert", "co-icon--sm");
    alert.setAttribute("hidden", "");   // SVGElement'da .hidden xossasi yo'q
    if (kbd) kbd.append(alert);         // ⚠ kbd o'rnida chiqadi — qurollanganda tugma o'lchami o'zgarmaydi (R1)
    const b = h("button", {
      type: "button", class: `co-btn co-btn--sm co-permit__btn ${cls}`.trim(), title: opt.label, "data-key": opt.key,
      onclick: () => choose(opt),
    }, kbd ? null : alert, label, kbd);
    return { opt, b, label, kbd, alert };
  }

  function build() {
    el.querySelectorAll("[data-permit]").forEach((x) => x.remove());
    const p = perm;
    if (variant === "sheet") {
      const hid = `co-permit-h${n}`;
      const termOnly = !p.options.length;   // variantsiz — faqat terminalda javob
      const { tool, rest } = splitTool(p);
      const when = h("span", { class: "co-muted" });
      const head = h("div", { class: "co-permit__head", id: hid }, STR.title[p.type], tool ? h("span", { class: "co-chip" }, tool) : null, when);
      const main = h("div", { class: "co-permit__prompt" }, p.detail ? rest : p.prompt);
      const ask = p.detail && p.prompt ? h("div", { class: "co-permit__ask" }, p.prompt) : null;
      const btns = p.options.map((o) => mkBtn(o, btnClass(p, o)));
      for (const x of btns) {
        const ks = [x.opt.key.toUpperCase()];
        if (/\d/.test(x.opt.key)) for (const l of ["y", "n"]) if (ynOption(p, l) === x.opt) ks.push(l.toUpperCase());
        x.b.setAttribute("aria-keyshortcuts", ks.join(" "));
        let t = btnText(p, x.opt);
        if (x.opt.kind === "other" && p.type !== "question" && t.length > OTHER_MAX) t = `${t.slice(0, OTHER_MAX - 1)}…`;
        x.label.textContent = t;
      }
      const actionsEl = h("div", { class: "co-permit__actions", hidden: termOnly }, btns.map((x) => x.b));
      const termNote = termOnly ? h("div", { class: "co-permit__note co-permit__termonly" }, STR.termOnly) : null;
      const moreT = h("span");
      const more = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm co-permit__more", hidden: true,
        onclick: () => { expanded = !expanded; render(); } }, moreT, icon("chevdown", "co-icon--sm"));
      const showTerm = (termOnly || p.truncated || DIFF_TOOLS.has(tool)) && typeof onShowTerminal === "function"
        ? h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm", onclick: () => onShowTerminal() }, icon("terminal", "co-icon--sm"), STR.showTerm)
        : null;
      const tools = h("div", { class: "co-permit__tools" }, more, showTerm);
      const note = h("div", { class: "co-permit__note co-permit__confirm", role: "group", tabindex: "-1", hidden: true });
      const err = h("div", { class: "co-permit__note co-field__error", role: "alert", hidden: true }, icon("alert", "co-icon--sm"), STR.error);
      const root = h("section", {
        class: `co-permit${p.type === "question" ? " co-permit--column" : ""}${termOnly ? " is-terminal-only" : ""}`, role: "group", "aria-labelledby": hid,
        "data-permit": "", "data-type": p.type,
      }, icon("alert"), head, main, ask, actionsEl, termNote, tools, note, err);   // ask actions'dan oldin: question'da savol variantlar ustida
      el.append(root);
      built = { root, when, main, actionsEl, btns, more, moreT, tools, showTerm, note, err, armKey: null, measured: false };
      requestAnimationFrame(measure);
    } else if (variant === "banner") {
      const text = h("code", { class: "co-permit-mini__text" }, p.detail || p.prompt);
      const btns = [];
      const allow = p.options.find((o) => o.kind === "allow");
      const deny = p.options.find((o) => o.kind === "deny");
      if (allow) btns.push(mkBtn(allow, "co-btn--warning"));
      if (deny) btns.push(mkBtn(deny, "co-btn--ghost"));
      for (const x of btns) x.label.textContent = btnText(p, x.opt);
      const open = h("button", { type: "button", class: "co-btn co-btn--sm", onclick: () => actions.openAgent(role) }, STR.open);
      const root = h("span", { class: "co-permit-mini", "data-permit": "" }, text, h("span", { class: "co-permit-mini__actions" }, btns.map((x) => x.b), open));
      el.append(root);
      built = { root, btns, actionsEl: root };
    } else {
      const text = h("span", { class: "co-permit-rail__text" }, p.detail || p.prompt);
      const btn = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm co-permit-rail__answer", onclick: answerFromRail }, STR.answer);
      const root = h("span", { class: "co-permit-rail", "data-permit": "" }, text, btn);
      el.append(root);
      built = { root, btns: [], actionsEl: root };
    }
  }

  function renderOpenOnly() {
    if (built && built.openOnly) return;
    el.querySelectorAll("[data-permit]").forEach((x) => x.remove());
    const open = h("button", { type: "button", class: "co-btn co-btn--sm", onclick: () => actions.openAgent(role) }, STR.open);
    const root = h("span", { class: "co-permit-mini", "data-permit": "" }, h("span", { class: "co-permit-mini__actions" }, open));
    el.append(root);
    built = { root, openOnly: true };
  }

  function answerFromRail() {
    focusReq = { role, t: now() };
    actions.openAgent(role);
    if (bus) bus.emit("permit-focus", { role });
  }

  /** Tugmalarning umumiy holati (sheet va banner). */
  function renderButtons() {
    const off = blocked();
    const offText = officeClosing() ? S.closeOffice.closingTab
      : st().conn === "denied" ? STR.denied : STR.connOff;   // denied: qayta ulanish yo'q — sessiya eskirgan
    const guard = now() < guardUntil;
    const busy = !!sending || pendingElsewhere();
    setAttr(built.actionsEl, "aria-disabled", guard ? "true" : null);
    setAttr(built.actionsEl, "aria-busy", busy ? "true" : null);
    setAttr(built.actionsEl, "title", off ? offText : null);
    for (const x of built.btns) {
      const isSending = sending && sending.opt.key === x.opt.key;
      x.b.disabled = off || busy;
      if (off) x.b.title = offText; else x.b.title = x.opt.label;
      const isArmed = !!(armed && !armed.trunc && armed.opt.key === x.opt.key);   // truncated — qurollanmaydi (P4b)
      x.b.classList.toggle("is-armed", isArmed);
      setAttr(x.b, "aria-pressed", needsConfirm(perm, x.opt) && variant === "sheet" ? String(isArmed) : null);
      setAttr(x.alert, "hidden", !isArmed);
      x.b.classList.toggle("is-sending", !!isSending);
      if (isSending && !x.spin) {
        x.spin = h("span", { class: "co-permit__spin", "aria-hidden": "true" });
        x.saved = x.label.textContent;
        x.b.prepend(x.spin);
        x.label.textContent = STR.sending;
      } else if (!isSending && x.spin) {
        x.spin.remove();
        x.spin = null;
        x.label.textContent = x.saved;
      }
    }
  }

  function renderSheet() {
    const b = built;
    const a = agentOf(st());
    setText(b.when, a && a.when ? a.when : "");
    renderButtons();
    b.root.classList.toggle("is-expanded", expanded);
    setText(b.moreT, expanded ? STR.less : STR.more);
    setAttr(b.more, "aria-expanded", String(expanded));
    renderTyping();

    // qurollanish / truncated qatori
    const key = armed ? `${armed.id}:${armed.opt.key}:${armed.trunc}` : null;
    if (key !== b.armKey) {
      b.armKey = key;
      b.note.replaceChildren();
      b.confirm = null;
      if (armed && armed.trunc) {
        b.note.append(h("span", null, `⚠ ${STR.truncated}`));   // "Terminalda ko'rish" tools qatorida bor
      } else if (armed) {
        const [pre, cta] = confirmText(perm, armed.opt);
        b.confirm = h("button", { type: "button", class: "co-btn co-btn--sm co-permit__btn is-armed", onclick: onConfirm }, icon("alert", "co-icon--sm"), cta);
        // Bekor — faqat tor/touch ko'rinishda (CSS); qurollanishni bekor qiladi, hech narsa yubormaydi
        const cancel = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm co-permit__cancel", onclick: () => disarm() }, S.permitCancel);
        // desktop: "⚠ {pre}: {label}" bir oqimda + maslahat qatori; tor ekranda: sarlavha / scope (mono, 1 qator) / [Bekor] [Tasdiqlash]
        b.note.append(
          h("span", { class: "co-permit__armtext" },
            h("span", { class: "co-permit__full" },
              h("span", { class: "co-permit__armhead" }, `⚠ ${pre.replace(/:\s*$/, "")}`, h("span", { class: "co-permit__colon" }, ": ")),
              h("span", { class: "co-permit__scope", title: armed.opt.label }, armed.opt.label)),
            h("br", { class: "co-permit__armbr" }), h("span", { class: "co-muted co-permit__armhint" }, STR.armHint)),
          h("span", { class: "co-permit__armbtns" }, cancel, b.confirm),
        );
        b.root.style.setProperty("--permit-actions-top", String(b.actionsEl.offsetTop));
      }
      b.note.hidden = !armed;
      setAttr(b.note, "aria-label", b.confirm ? b.note.querySelector(".co-permit__full").textContent : null);
      // qurollanganda fokus blok konteyneriga (tabindex=-1) — hech qachon tasdiq tugmasiga emas (M7)
      if (b.confirm) b.note.focus({ preventScroll: true });
    }
    if (refocus) {
      const x = perm && refocus.id === perm.id ? b.btns.find((y) => y.opt.key === refocus.key) : null;
      const ae = document.activeElement;
      if (!x || (ae && ae !== document.body && !b.root.contains(ae))) refocus = null;   // fokus boshqa joyga ketgan — tortib olmaymiz
      else if (!x.b.disabled) { refocus = null; x.b.focus(); }                         // yuborilayotgan bo'lsa — tugma qaytib yoqilganda
    }
    if (b.confirm) {
      const early = now() - armed.at < CONFIRM_GUARD;
      setAttr(b.confirm, "aria-disabled", early || !canAct() ? "true" : null);
    }
    b.err.hidden = !errShown;

    // rail → "Javob berish" so'rovi
    if (focusReq && focusReq.role === role && now() - focusReq.t < FOCUS_TTL && b.root.getClientRects().length) {
      focusReq = null;
      const target = b.btns.find((x) => x.opt.kind === "allow") || b.btns[0];
      if (target) target.b.focus();
    }
  }

  function renderBanner() { renderButtons(); }
  function renderRail() { /* matn build'da; o'zgaruvchi holat yo'q */ }

  /** Batafsil (detail 2 qatordan uzun) va sig'magan plan → ustun. */
  function measure() {
    const b = built;
    if (!b || variant !== "sheet" || !b.root.isConnected) return;
    if (!expanded) b.more.hidden = b.main.scrollHeight <= b.main.clientHeight + 1;
    // tor ekranda tasdiq bloki variantlar qatori ustida joylashadi (CSS shu qiymatdan foydalanadi)
    b.root.style.setProperty("--permit-actions-top", String(b.actionsEl.offsetTop));
    if (perm.type === "plan") {
      b.root.classList.remove("co-permit--column");
      const tooWide = b.actionsEl.scrollWidth > b.actionsEl.clientWidth + 1 || b.actionsEl.offsetWidth > b.root.clientWidth * 0.6;
      b.root.classList.toggle("co-permit--column", tooWide);
    }
  }

  function renderTyping() {
    if (built && built.root) built.root.classList.toggle("is-typing", isEditable(document.activeElement));
  }

  // ---------- klaviatura (faqat sheet) ----------
  const scopeEl = scope || el.closest(".co-sheet") || el;
  const inst = { scopeEl, visible: () => !!(built && built.root && built.root.isConnected && built.root.getClientRects().length) };

  function inScope() {
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae !== document.documentElement) {
      if (scopeEl.contains(ae)) return true;
      for (const o of sheets) if (o !== inst && o.scopeEl.contains(ae)) return false;
    }
    let last = null;
    for (const o of sheets) if (o.visible()) last = o;
    return last === inst;
  }

  function optForCode(code) {
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (m) return perm.options.find((o) => o.key === m[1]) || null;
    if (code === "KeyY") return ynOption(perm, "y");
    if (code === "KeyN") return ynOption(perm, "n");
    return null;
  }

  function onKey(e) {
    if (!perm || built?.openOnly || !perm.options.length || !inst.visible() || isEditable(e.target) || !inScope()) return;
    if (e.code === "Escape" || e.key === "Escape") {
      if (!armed) return;   // qurollanmagan — eski xulq (sheet yopiladi). Esc hech qachon "Yo'q" emas
      e.preventDefault();
      e.stopImmediatePropagation();
      disarm();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const opt = optForCode(e.code);
    // panel ko'rinib turganda 1–3 va Y/N doim panelniki (P9, DA-1.9): mos variant bo'lmasa ham xodim almashmaydi
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    const reserved = (m && Number(m[1]) <= 3) || e.code === "KeyY" || e.code === "KeyN";
    if (!opt && !reserved) return;
    e.preventDefault();
    e.stopImmediatePropagation();   // roster 1–9 shu key'ni olmasin
    if (e.repeat || !opt) return;
    choose(opt);                    // ikki bosqichli variantda faqat qurollaydi
  }

  const onFocus = () => renderTyping();
  const onResize = () => { if (built && variant === "sheet") requestAnimationFrame(measure); };

  if (variant === "sheet") {
    sheets.add(inst);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onFocus);
    window.addEventListener("resize", onResize);
    // roster "Javob berish" (yoki boshqa joy) → bus permit-focus: shu panelning Ha tugmasiga fokus (FOCUS_TTL ichida)
    if (bus) offs.push(bus.on("permit-focus", (m) => { if (m && m.role === role) { focusReq = { role, t: now() }; render(); } }));
  }

  // ---------- obunalar ----------
  offs.push(store.subscribe((s) => { const a = agentOf(s); return a && a.permission; }, sync));
  offs.push(store.subscribe((s) => s.caps, sync));
  offs.push(store.subscribe((s) => s.conn, render));
  offs.push(closing.subscribe(render));
  offs.push(store.subscribe((s) => { const a = agentOf(s); return a ? a.agentId : null; }, sync));
  offs.push(store.subscribe((s) => (agentId && s.permPending ? s.permPending[agentId] : null), (id) => {
    if (id) { pendSince = now(); later(render, RESULT_TIMEOUT + TICK); }
    render();
  }));
  offs.push(store.subscribe((s) => { const a = agentOf(s); return a ? a.when : null; }, render));
  if (ws && ws.on) offs.push(ws.on("permission-result", onResult));
  sync();

  return {
    destroy() {
      for (const off of offs) off();
      for (const t of timers) clearTimeout(t);
      timers.clear();
      sheets.delete(inst);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onFocus);
      window.removeEventListener("resize", onResize);
      el.querySelectorAll("[data-permit]").forEach((x) => x.remove());
      if (live) live.remove();
    },
  };
}
