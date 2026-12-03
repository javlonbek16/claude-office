// Sahna yorliqlari `.co-label` — ixcham ko'rinish (design/labels-compact.md, reliz-b.2; DS §7.5 anatomiya/bubble/LOD o'rnida).
// Bir xodim — bitta element: chip = holat nuqtasi (+ --person halqasi) · qisqa nom (shortRole, max 140px, -N kesilmaydi).
// Raqam, model, token, yordamchi chiplari sahnada yo'q (rail/sheet'da). Faoliyat qatori ("2m Bash") faqat hover yoki
// tanlanganda chip ustida; matn toolOf() — faqat vosita nomi, yo'l/argument hech qachon. waiting — amber chip, nuqta o'rnida
// "!" va doim ko'rinadigan bitta qisqa pufak. idle/off — pufak yo'q.
// DOM'ni UI yaratadi va scene.attachLabel(key, el) bilan beradi; sahna faqat joylashtiradi va to'qnashuvda
// ildizga `data-collapsed` qo'yadi (bu yerda `.is-collapsed`) — barcha LOD'da 12px nuqtaga qisqaradi, hover'da ochiladi.
// LOD (`.co-labels.lod-1|2|3`): nisbiy zoom r = zoom / homeZoom; r < 0.75 → 1, 0.75–1.5 → 2, > 1.5 → 3 (Home = LOD-2).
// LOD-1 — faqat nuqta; LOD-2 va LOD-3 bir xil. Chip o'lchami zoom'ga bog'liq emas (--u/.near ishlatilmaydi).
import { el } from "../core/format.js";
import { personVar } from "../ui3/util.js";
import { STATE_LABEL, SHORT_ROLE, LABEL_TEXT } from "../ui3/strings.js";

/** Qisqa nom bo'laklari: [asos, "-N"]. backend-developer-2 → ["backend", "-2"]. */
export function shortRoleParts(role) {
  const r = String(role || "");
  const m = /^(.*?)(-\d+)$/.exec(r);
  const base = m && m[1] ? m[1] : r, num = m && m[1] ? m[2] : "";
  let short = Object.prototype.hasOwnProperty.call(SHORT_ROLE, base) ? SHORT_ROLE[base] : base.replace(/-(developer|engineer|designer|manager)$/, "");
  if (!short) short = base;
  return [short, num];
}
export const shortRole = (role) => shortRoleParts(role).join("");

// permit.js TOOLS bilan bir xil + labels-compact §2 qo'shimchalari (permit.js DOM'li — bu modul DOM'siz import qilinadi)
const TOOLS = new Set(["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit", "Read", "WebFetch", "WebSearch", "Glob", "Grep", "Task",
  "Agent", "TodoWrite", "SendMessage", "Skill", "ToolSearch"]);

/** Faqat vosita nomi ("" — noma'lum). "Bash cd /home/x" → "Bash", "Agent coder …" → "Agent · coder", "mcp__srv__x" → "MCP". */
export function toolName(what) {
  const w = String(what || "").trim().split(/\s+/);
  const t = (/^[A-Za-z_][\w]*/.exec(w[0] || "") || [""])[0];
  if (t.startsWith("mcp__")) return "MCP";
  if (!TOOLS.has(t)) return "";
  if ((t === "Agent" || t === "Task") && /^[a-z-]{1,20}$/.test(w[1] || "")) return `${t} · ${w[1]}`;
  return t;
}
/** labels-compact §2: vosita nomi, bo'lmasa "ishlayapti". */
export const toolOf = (what) => toolName(what) || LABEL_TEXT.busy;

/**
 * Faoliyat qatori / pufak: tur, vaqt, matn. Sof funksiya — test qilinadi.
 * busy/talk — faqat hover yoki tanlanganda ko'rinadi (CSS); waiting — doim. idle/off — yo'q.
 * @returns {{kind: 'busy'|'waiting'|'talk'|null, time: string, text: string}}
 */
export function bubbleOf(a, act) {
  if (a.state === "off") return { kind: null, time: "", text: "" };
  if (a.state === "waiting") { const t = toolName(a.what); return { kind: "waiting", time: "", text: t ? `⚠ ${t}` : LABEL_TEXT.waiting }; }
  if (act && act.talkTo) return { kind: "talk", time: "", text: act.walking ? `${act.talkTo} yoniga…` : `${act.talkTo} bilan gaplashyapti` };
  if (act && act.listenTo) return { kind: "talk", time: "", text: `${act.listenTo}ni tinglayapti` };
  if (a.state === "busy") {
    const n = (a.helpers || []).length;
    return { kind: "busy", time: a.when || "", text: `${toolOf(a.what)}${n ? ` +${n}` : ""}` };
  }
  return { kind: null, time: "", text: "" };                                    // idle: pufak yo'q
}

/** Chipdagi holat: suhbatlashayotgan (talk) — alohida rang; qolgani agent holati. */
export const labelState = (a, act) => (a.state !== "off" && a.state !== "waiting" && act && (act.talkTo || act.listenTo) ? "talk" : a.state);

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
    root.dataset.collide = "";   // sahna to'qnashuv qutisi: chip + ko'rinib turgan qator/pufak
    const line = el("div", "co-label__line");
    const lineT = el("span", "co-label__time");
    const lineX = el("span", "co-label__act");
    line.append(lineT, lineX);
    line.hidden = true;
    const chip = el("button", "co-label__chip");
    chip.type = "button";
    const [base, num] = shortRoleParts(role);
    const name = el("span", "co-label__name");
    name.append(el("span", "co-label__base", base));
    if (num) name.append(el("span", "co-label__n", num));
    chip.append(el("span", "co-dot"), name);
    chip.addEventListener("click", () => actions.openAgent(role));
    chip.addEventListener("pointerenter", () => actions.highlight({ kind: "agent", role }));
    chip.addEventListener("pointerleave", () => actions.highlight(null));
    root.append(line, chip);
    anchor.append(root);
    const it = { anchor, root, line, lineT, lineX, chip, agent: null };
    items.set(role, it);
    scene.attachLabel(role, anchor, { anchor: "head" });
    return it;
  }

  function renderBubble(it, a) {
    const act = acts.get(a.role);
    const b = bubbleOf(a, act);
    it.line.hidden = !b.kind;
    setAttr(it.line, "data-kind", b.kind || null);
    setText(it.lineT, b.time);
    it.lineT.hidden = !b.time;
    setText(it.lineX, b.text);
    const st = labelState(a, act);
    setAttr(it.root, "data-state", st);
    setAttr(it.anchor, "data-state", st);   // ustuvorlik bo'yicha z-index (CSS)
    const say = `${a.role}, ${STATE_LABEL[st] || st}`;
    setAttr(it.chip, "aria-label", say);
    setAttr(it.chip, "title", say);
  }

  function renderAgent(a, current) {
    const it = items.get(a.role) || create(a.role);
    const sel = !!current && current.kind === "agent" && current.role === a.role;
    it.root.classList.toggle("is-selected", sel);
    it.anchor.classList.toggle("is-selected", sel);
    if (it.agent === a) return;
    it.agent = a;
    const pv = personVar(a.color);
    if (pv) it.root.style.setProperty("--person", pv); else it.root.style.removeProperty("--person");
    renderBubble(it, a);
  }

  // servis shkafi yorlig'i
  const rack = { anchor: el("div", "co-label-anchor"), root: el("div", "co-label co-label--rack"), chip: el("button", "co-label__chip"), text: el("span", "co-label__name") };
  rack.root.dataset.collide = "";
  rack.chip.type = "button";
  rack.chip.append(el("span", "co-dot"), rack.text);
  rack.chip.addEventListener("click", () => actions.openRack());
  rack.root.append(rack.chip);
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
    agents.forEach((a) => { seen.add(a.role); renderAgent(a, current); });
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
  // zoom → faqat LOD sinfi; yorliq o'lchami zoom bilan o'zgarmaydi
  bus.on("scene-view", (v) => {
    const lod = lodOf(v.zoom || 1, v.homeZoom);
    for (const n of [1, 2, 3]) layer.classList.toggle(`lod-${n}`, n === lod);
  });
}
