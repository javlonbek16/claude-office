// "Mualliflar va litsenziyalar" oynasi (F-6, ADR-0029). Ochiq = store.ui.modal === 'credits' (HUD kamera, roster 1–9,
// sheet Esc va maslahatlar modal ochiqligini shu orqali biladi). hud.js "Boshqaruv" popover'idagi tugma → open(opener).
// "Asset paketlari" — packs/index.json → har packs/<id>/pack.json (parallel; 404/yaroqsiz — jim o'tkaziladi: tijoriy build
// commercial:false paketlarni index'dan ham, papkadan ham olib tashlaydi). Birinchi ochilishda yuklanadi, natija keshlanadi.
// "Platforma" — statik ro'yxat; to'liq matnlar repo ildizidagi THIRD_PARTY_NOTICES da.
// Manifest — tashqi ma'lumot: id faqat [a-z0-9-], havola faqat http(s), license.file faqat nisbiy yo'l (.. / : yo'q),
// hammasi matn tugunlari (h()), innerHTML yo'q. Cheklov: 32 paket, har birida 32 atributsiya.
// Sof yordamchilar (normalizePack, loadCredits) DOM'siz — test/client/credits.test.js.
import { h, icon, setAttr } from "./dom.js";
import { S } from "./strings.js";

export const MAX_PACKS = 32;
export const MAX_ITEMS = 32;
export const INDEX_URL = "packs/index.json";
const MODAL = "credits";
const KINDS = ["character", "props"];
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

// platforma kutubxonalari va shriftlar (copyright satrlari — node_modules/*/LICENSE, vendor/fonts/OFL.txt)
export const PLATFORM = [
  { title: "three.js", license: "MIT", url: "https://github.com/mrdoob/three.js", copy: ["© 2010-2024 three.js authors"] },
  {
    title: "xterm.js", license: "MIT", url: "https://github.com/xtermjs/xterm.js",
    copy: ["© 2017-2019 The xterm.js authors", "© 2014-2016 SourceLair Private Company", "© 2012-2013 Christopher Jeffrey"],
  },
  {
    title: "ws", license: "MIT", url: "https://github.com/websockets/ws", server: true,
    copy: ["© 2011 Einar Otto Stangvik", "© 2013 Arnout Kazemier and contributors", "© 2016 Luigi Pinca and contributors"],
  },
  { title: "Inter", license: "SIL OFL 1.1", url: "https://github.com/rsms/inter", copy: ["© 2016 The Inter Project Authors"] },
  {
    title: "JetBrains Mono", license: "SIL OFL 1.1", url: "https://github.com/JetBrains/JetBrainsMono",
    copy: ["© 2020 The JetBrains Mono Project Authors"],
  },
];

// ---------- sof yordamchilar ----------

const text = (v, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Paket id: faqat [a-z0-9-], aks holda null. */
export function safeId(v) {
  return typeof v === "string" && v.length <= 64 && /^[a-z0-9-]+$/.test(v) ? v : null;
}

/** Faqat http(s) mutlaq URL — havola sifatida; boshqasi (javascript:, data:, nisbiy) — null (oddiy matn bo'ladi). */
export function safeUrl(v) {
  const s = text(v, 2048);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch { return null; }
}

/** license.file: ilova ildiziga nisbiy yo'l (models/…); `..`, `/` boshi, `\`, `:` (sxema) — null. */
export function safeFile(v) {
  const s = text(v, 256);
  if (!s || s.startsWith("/") || s.includes("..") || s.includes(":") || s.includes("\\")) return null;
  return s;
}

/**
 * pack.json → { id, kind, name, version, author, source, spdx, commercial, file, notes, items, active:false } yoki null.
 * `id` berilsa (index'dagi id) — u ustun; aks holda json.id. Noma'lum kind — "".
 */
export function normalizePack(json, id) {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const pid = id != null ? safeId(id) : safeId(json.id);
  if (!pid) return null;
  const lic = json.license && typeof json.license === "object" ? json.license : {};
  const nm = json.name;
  const name = (typeof nm === "string" ? text(nm) : nm && typeof nm === "object" ? text(nm.uz) || text(nm.en) : "") || pid;
  const spdx = text(lic.spdx, 64);
  const raw = Array.isArray(lic.attribution) ? lic.attribution.slice(0, MAX_ITEMS) : [];
  const items = [];
  for (const a of raw) {
    if (!a || typeof a !== "object") continue;
    const item = {
      title: text(a.title), author: text(a.author), url: safeUrl(a.url),
      license: text(a.license, 64) || spdx, changes: text(a.changes, 500),
    };
    if (item.title || item.author) items.push(item);
  }
  const source = text(json.source, 16);
  return {
    id: pid,
    kind: KINDS.includes(json.kind) ? json.kind : "",
    name,
    version: text(json.version, 32),
    author: text(json.author),
    source: source === "biz" || source === "mijoz" ? source : "",
    spdx,
    commercial: lic.commercial === true,
    file: safeFile(lic.file),
    notes: text(lic.notes, 500),
    items,
    active: false,
  };
}

async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { credentials: "same-origin", cache: "no-cache" });
  if (!r || !r.ok) throw new Error(`${url}: ${r ? r.status : "javob yo'q"}`);
  return r.json();
}

/**
 * index → paketlar (parallel). Index yuklanmasa/yaroqsiz — throw (oyna xato holatini ko'rsatadi);
 * alohida paket 404/yaroqsiz — o'tkaziladi. Faol personaj paketi (index.active, bo'lmasa default) — active:true.
 */
export async function loadCredits(fetchFn) {
  if (typeof fetchFn !== "function") throw new Error("fetch yo'q");
  const index = await getJson(fetchFn, INDEX_URL);
  if (!index || typeof index !== "object" || !Array.isArray(index.packs)) throw new Error("index yaroqsiz");
  const ids = [...new Set(index.packs.map(safeId).filter(Boolean))].slice(0, MAX_PACKS);
  const activeId = safeId(index.active) || safeId(index.default);
  const list = await Promise.all(ids.map((id) => getJson(fetchFn, `packs/${id}/pack.json`)
    .then((j) => normalizePack(j, id), () => null)));
  const packs = list.filter(Boolean);
  for (const p of packs) p.active = p.kind === "character" && p.id === activeId;
  return { packs };
}

// ---------- komponent ----------

let seq = 0;

/**
 * mount(el, { store, actions, fetch? }) → { open(opener?), close(), isOpen(), destroy() }.
 * `fetch` — sukut window.fetch (harness soxta fetch beradi). Mehmon ham ko'radi (packs/ mehmon auth ortida).
 */
export function mount(el, { store, actions, fetch: fetchOpt }) {
  const offs = [];
  const id = `co-credits-${++seq}`;
  const fetchFn = fetchOpt || (typeof fetch === "function" ? fetch.bind(globalThis) : null);

  // ---------- DOM ----------
  const closeBtn = h("button", { type: "button", class: "co-iconbtn", title: S.close, "aria-label": S.close, onclick: () => close() }, icon("x"));
  const packsBox = h("div", { class: "co-credits__packs", "aria-live": "polite" });
  const body = h("div", { class: "co-modal__body co-credits__body", tabindex: "0", role: "region", "aria-labelledby": `${id}-title` },
    h("section", { class: "co-credits__section", "aria-labelledby": `${id}-packs` },
      h("h3", { class: "co-credits__heading", id: `${id}-packs` }, S.credits.packs),
      packsBox),
    h("section", { class: "co-credits__section", "aria-labelledby": `${id}-platform` },
      h("h3", { class: "co-credits__heading", id: `${id}-platform` }, S.credits.platform),
      h("ul", { class: "co-credits__list" }, PLATFORM.map(platformRow))));
  const modal = h("div", {
    class: "co-modal co-credits", role: "dialog", "aria-modal": "true", "aria-labelledby": `${id}-title`, "aria-describedby": `${id}-desc`, tabindex: "-1",
  },
    h("header", { class: "co-modal__head" },
      h("span", { class: "co-modal__icon", "aria-hidden": "true" }, icon("users", "co-icon--lg")),
      h("div", { class: "co-modal__headtext" },
        h("h2", { class: "co-modal__title", id: `${id}-title` }, S.credits.title),
        h("p", { class: "co-modal__desc", id: `${id}-desc` }, S.credits.desc)),
      closeBtn),
    body,
    h("footer", { class: "co-modal__foot" },
      h("span", { class: "co-modal__note" }, `${S.credits.note} `, h("code", { class: "co-mono" }, S.credits.notices)),
      h("button", { type: "button", class: "co-btn co-btn--ghost", onclick: () => close() }, S.credits.close)));
  const root = h("div", { class: "co-scrim", hidden: true }, modal);
  el.append(root);

  // ---------- holat: idle | loading | ready | error ----------
  let phase = "idle";
  let data = null;
  let opener = null;
  const isOpen = () => store.get().ui.modal === MODAL;

  function load() {
    if (phase === "loading" || phase === "ready") return;
    phase = "loading";
    render();
    Promise.resolve().then(() => loadCredits(fetchFn)).then(
      (d) => { data = d; phase = "ready"; render(); },
      () => { phase = "error"; render(); });
  }

  function link(url, label) {
    return url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, label) : label;
  }

  function platformRow(p) {
    return h("li", { class: "co-credits__item" },
      h("div", { class: "co-credits__line" },
        h("span", { class: "co-credits__title" }, link(safeUrl(p.url), p.title),
          p.server ? h("span", { class: "co-muted" }, ` · ${S.credits.server}`) : null),
        h("span", { class: "co-chip" }, p.license)),
      h("div", { class: "co-credits__meta" }, p.copy.join(" · ")));
  }

  // "nom — muallif (havola)"; muallif yo'q bo'lsa havola nomda
  function itemRow(a) {
    return h("li", { class: "co-credits__item" },
      h("div", { class: "co-credits__line" },
        h("span", { class: "co-credits__title" }, a.author ? a.title : link(a.url, a.title),
          a.author && a.title ? " — " : null, a.author ? link(a.url, a.author) : null),
        a.license ? h("span", { class: "co-chip" }, a.license) : null),
      a.changes ? h("div", { class: "co-credits__meta" }, a.changes) : null);
  }

  function packCard(p) {
    const meta = [p.author, p.version ? `v${p.version}` : ""].filter(Boolean).join(" · ");
    return h("li", { class: "co-credits__pack", "data-pack": p.id },
      h("div", { class: "co-credits__packhead" },
        h("span", { class: "co-credits__name" }, p.name),
        p.kind ? h("span", { class: "co-chip" }, S.credits.kind[p.kind]) : null,
        p.spdx ? h("span", { class: "co-chip" }, p.spdx) : null,
        p.active ? h("span", { class: "co-credits__badge co-credits__badge--active", title: S.credits.activeTitle }, S.credits.active) : null,
        p.commercial ? null : h("span", { class: "co-credits__badge", title: S.credits.personalTitle }, S.credits.personal)),
      meta || p.file ? h("div", { class: "co-credits__meta" }, meta,
        meta && p.file ? " · " : null,
        p.file ? h("a", { href: p.file, target: "_blank", rel: "noopener" }, S.credits.file) : null) : null,
      p.notes ? h("p", { class: "co-credits__notes" }, p.notes) : null,
      p.items.length ? h("ul", { class: "co-credits__list" }, p.items.map(itemRow)) : null);
  }

  function render() {
    setAttr(packsBox, "aria-busy", phase === "loading" ? "true" : null);
    if (phase === "loading" || phase === "idle") {
      packsBox.replaceChildren(h("div", { class: "co-credits__state", role: "status" }, h("span", { class: "co-spinner", "aria-hidden": "true" }), S.credits.loading));
      return;
    }
    if (phase === "error") {
      packsBox.replaceChildren(h("div", { class: "co-credits__state co-field__error", role: "alert" },
        icon("alert", "co-icon--sm"), S.credits.error,
        h("button", { type: "button", class: "co-btn co-btn--sm", onclick: () => { phase = "idle"; load(); } }, S.credits.retry)));
      return;
    }
    const packs = data ? data.packs : [];
    packsBox.replaceChildren(packs.length
      ? h("ul", { class: "co-credits__list co-credits__list--packs" }, packs.map(packCard))
      : h("div", { class: "co-credits__state co-muted" }, S.credits.empty));
  }

  // ---------- ochish / yopish, fokus ----------
  function open(from) {
    opener = from || document.activeElement;
    if (!isOpen()) actions.setUi({ modal: MODAL });
    else renderOpen();
  }
  function close() { if (isOpen()) actions.setUi({ modal: null }); }

  function renderOpen() {
    const show = isOpen();
    if (show === !root.hidden) return;
    if (show) {
      if (!opener) opener = document.activeElement;
      root.hidden = false;
      load();
      render();
      closeBtn.focus();
    } else {
      const active = document.activeElement;
      const had = root.contains(active) || !active || active === document.body;
      root.hidden = true;
      if (had && opener && opener.isConnected && opener !== document.body) opener.focus();
      opener = null;
    }
  }

  // fokus tuzog'i + Esc (capture: sheet/HUD Esc'iga yetmaydi)
  function onKey(e) {
    if (root.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== "Tab") return;
    const f = [...modal.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (!modal.contains(document.activeElement) || document.activeElement === modal) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener("keydown", onKey, true);
  // fonga bosish "click"da yopadi: pointerdown'da yopilsa mousedown amali opener'ga qaytgan
  // fokusni body'ga oladi. Bosish fonda boshlanib fonda tugashi kerak (ichdan sudrash yopmaydi).
  let downOnScrim = false;
  root.addEventListener("pointerdown", (e) => { downOnScrim = e.target === root; });
  root.addEventListener("click", (e) => { if (downOnScrim && e.target === root) close(); downOnScrim = false; });

  renderOpen();
  offs.push(store.subscribe((s) => s.ui.modal, renderOpen));

  return {
    open,
    close,
    isOpen,
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey, true);
      root.remove();
    },
  };
}
