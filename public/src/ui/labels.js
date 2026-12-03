// Sahna yorliqlari `.co-label` (design-system §7.5): tick → chip (holat nuqtasi · raqam · rol · model · token) → bubble.
// DOM'ni UI yaratadi va scene.attachLabel(key, el) bilan beradi; sahna faqat joylashtiradi va to'qnashuvda
// ildizga `data-collapsed` qo'yadi (bu yerda `.is-collapsed` ga aylantiriladi). Matn diff bilan yangilanadi.
// LOD (`.co-labels.lod-1|2|3`) — DS §7.5: nisbiy zoom r = zoom / homeZoom; r < 0.75 → 1, 0.75–1.5 → 2, > 1.5 → 3
// (Home = LOD-2). homeZoom kelmasa (eski sahna) — absolyut: < 0.9 → 1, 0.9–1.6 → 2, > 1.6 → 3.
// LOD-1 dagi qisqa nom = rail avatar initsiallari (ui3/util initialsFor — ofis ichida takrorlanmaydi).
import { fmtTok, el } from "../core/format.js";
import { personVar, initialsFor } from "../ui3/util.js";
import { STATE_LABEL } from "../ui3/strings.js";

/**
 * Pufakcha (bubble): tur va matn. Sof funksiya — test qilinadi.
 * @returns {{kind: 'busy'|'waiting'|'talk'|null, time: string, text: string}}
 */
export function bubbleOf(a, act) {
  if (a.state === "off") return { kind: null, time: "", text: "" };            // off: bubble yo'q (DS §6)
  if (a.state === "waiting") return { kind: "waiting", time: "", text: `⚠ ${a.what || "sizni kutyapti"}` };
  if (act && act.talkTo) return { kind: "talk", time: "", text: act.walking ? `${act.talkTo} yoniga…` : `${act.talkTo} bilan gaplashyapti` };
  if (act && act.listenTo) return { kind: "talk", time: "", text: `${act.listenTo}ni tinglayapti` };
  if (a.state === "busy") return { kind: "busy", time: a.when || "", text: a.what || "ishlayapti…" };
  return { kind: null, time: "", text: "" };                                    // idle: bubble yo'q
}

/** Chipdagi holat: suhbatlashayotgan (talk) — alohida rang; qolgani agent holati. */
export const labelState = (a, act) => (a.state !== "off" && a.state !== "waiting" && act && (act.talkTo || act.listenTo) ? "talk" : a.state);

export function tagSmall(a) {
  const tok = a.tokens && a.tokens.today ? ` · ${fmtTok(a.tokens.today)}` : "";
  return `${a.model || ""}${tok}`;
}

export function lodOf(zoom, homeZoom) {
  if (homeZoom > 0) {
    const r = zoom / homeZoom;
    return r < 0.75 ? 1 : r <= 1.5 ? 2 : 3;
  }
  return zoom < 0.9 ? 1 : zoom <= 1.6 ? 2 : 3;
}

const setText = (node, v) => { if (node.textContent !== v) node.textContent = v; };
const setAttr = (node, k, v) => { if (v == null) { if (node.hasAttribute(k)) node.removeAttribute(k); } else if (node.getAttribute(k) !== v) node.setAttribute(k, v); };

export function mount(layer, { store, bus, actions, scene }) {
  layer.classList.add("co-labels", "lod-2");
  const items = new Map();   // role -> elementlar
  const acts = new Map();    // role -> sahnadagi faoliyat

  function create(role) {
    const anchor = el("div", "co-label-anchor");
    const root = el("div", "co-label");
    root.dataset.collide = "";   // sahna to'qnashuv qutisi: chip + ko'rinib turgan bubble
    const bubble = el("div", "co-bubble");
    const bubbleT = el("span", "co-bubble__t");
    const bubbleX = document.createTextNode("");
    bubble.append(bubbleT, bubbleX);
    const helpers = el("div", "co-label__helpers");
    const chip = el("button", "co-label__chip");
    chip.type = "button";
    const num = el("span", "co-label__num");
    const full = el("span", "co-label__full", role);
    const short = el("span", "co-label__short");
    const model = el("span", "co-label__meta");
    const tok = el("span", "co-label__meta co-label__meta--tok co-num");
    chip.append(el("span", "co-dot"), num, full, short, model, tok);
    chip.addEventListener("click", () => actions.openAgent(role));
    chip.addEventListener("pointerenter", () => actions.highlight({ kind: "agent", role }));
    chip.addEventListener("pointerleave", () => actions.highlight(null));
    root.append(bubble, helpers, chip, el("span", "co-label__tick"));
    anchor.append(root);
    const it = { anchor, root, bubble, bubbleT, bubbleX, helpers, chip, num, short, model, tok, agent: null, i: -1, helperKey: "" };
    items.set(role, it);
    scene.attachLabel(role, anchor, { anchor: "head" });
    return it;
  }

  function renderBubble(it, a) {
    const act = acts.get(a.role);
    const b = bubbleOf(a, act);
    it.bubble.hidden = !b.kind;
    it.bubble.className = `co-bubble${b.kind === "waiting" ? " co-bubble--waiting" : b.kind === "talk" ? " co-bubble--talk" : ""}`;
    setText(it.bubbleT, b.time);
    it.bubbleT.hidden = !b.time;
    if (it.bubbleX.data !== b.text) it.bubbleX.data = b.text;
    const st = labelState(a, act);
    setAttr(it.root, "data-state", st);
    setAttr(it.chip, "aria-label", `${a.role}, ${STATE_LABEL[st] || st}`);
  }

  function renderAgent(a, i, current, ini) {
    const it = items.get(a.role) || create(a.role);
    setText(it.short, ini.get(a.role) || "");
    const sel = !!current && current.kind === "agent" && current.role === a.role;
    it.root.classList.toggle("is-selected", sel);
    if (it.agent === a && it.i === i) return;
    it.agent = a;
    it.i = i;
    const pv = personVar(a.color);
    if (pv) it.root.style.setProperty("--person", pv); else it.root.style.removeProperty("--person");
    setText(it.num, String(i + 1));
    setText(it.model, a.model || "");
    it.model.hidden = !a.model;
    const t = a.tokens && a.tokens.today ? `· ${fmtTok(a.tokens.today)}` : "";
    setText(it.tok, t);
    it.tok.hidden = !t;
    const hk = a.state === "busy" ? (a.helpers || []).map((h) => h.type).join(",") : "";
    if (hk !== it.helperKey) {
      it.helperKey = hk;
      it.helpers.textContent = "";
      for (const type of hk ? hk.split(",") : []) it.helpers.append(el("span", "co-helper", type));
      it.helpers.hidden = !hk;
    }
    renderBubble(it, a);
  }

  // servis shkafi yorlig'i
  const rack = { anchor: el("div", "co-label-anchor"), root: el("div", "co-label co-label--rack"), chip: el("button", "co-label__chip"), text: el("span") };
  rack.chip.type = "button";
  rack.chip.append(el("span", "co-dot"), rack.text);
  rack.chip.addEventListener("click", () => actions.openRack());
  rack.root.append(rack.chip, el("span", "co-label__tick"));
  rack.anchor.append(rack.root);
  let rackShown = false;
  function renderRack(services) {
    if (!rackShown) { scene.attachLabel("rack", rack.anchor, { anchor: "desk" }); rackShown = true; }
    const n = services.length, dead = services.filter((s) => !s.running).length;
    setText(rack.text, n ? `servislar ${n - dead}/${n}` : "servislar");
    setAttr(rack.root, "data-state", !n ? "off" : dead ? "error" : "busy");
    setAttr(rack.chip, "aria-label", n ? `Servislar: ${n - dead} ishlayapti, ${dead} to'xtagan` : "Servislar");
  }

  function render() {
    const { office: o, current } = store.get();
    const agents = o ? o.agents : [];
    const seen = new Set();
    const ini = initialsFor(agents.map((a) => a.role));
    agents.forEach((a, i) => { seen.add(a.role); renderAgent(a, i, current, ini); });
    for (const role of [...items.keys()]) {
      if (seen.has(role)) continue;
      scene.detachLabel(role);
      items.delete(role);
      acts.delete(role);
    }
    renderRack(o ? o.services : []);
  }
  store.subscribe((s) => [s.office, s.current], render);
  render();

  // sahna to'qnashuvi: ildizdagi data-collapsed → .co-label.is-collapsed (components.css)
  new MutationObserver((recs) => {
    for (const r of recs) {
      const inner = r.target.firstElementChild;
      if (inner) inner.classList.toggle("is-collapsed", r.target.hasAttribute("data-collapsed"));
    }
  }).observe(layer, { subtree: true, attributes: true, attributeFilter: ["data-collapsed"] });

  bus.on("scene-activity", (act) => {
    acts.set(act.role, act);
    const it = items.get(act.role);
    if (it && it.agent) renderBubble(it, it.agent);
  });
  // zoom → LOD; eski sahna uchun --u (yordamchi chiplari) ham saqlanadi
  bus.on("scene-view", (v) => {
    const lod = lodOf(v.zoom || 1, v.homeZoom);
    for (const n of [1, 2, 3]) layer.classList.toggle(`lod-${n}`, n === lod);
    if (v.pxPerUnit != null) {
      layer.style.setProperty("--u", v.pxPerUnit.toFixed(1));
      layer.classList.toggle("near", v.pxPerUnit >= 34);
    }
  });
}
