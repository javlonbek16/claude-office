// Sahna yorliqlari: xodim yorlig'i + gap pufakchasi va servis shkafi yorlig'i.
// DOM'ni UI yaratadi va scene.attachLabel(key, el) orqali beradi; sahna faqat joylashtiradi.
// Matn diff bilan yangilanadi: textContent/className faqat o'zgarganda yoziladi.
import { fmtTok, el } from "../core/format.js";
import { colorOf } from "../core/roles.js";

/** Pufakcha matni va klassi (agent holati + sahnadagi faoliyat). Sof funksiya — test qilinadi. */
export function bubbleOf(a, act) {
  let text, cls = "l3-bubble";
  if (a.state === "busy") text = `${a.when ? a.when + " · " : ""}${a.what || "ishlayapti…"}`;
  else if (a.state === "waiting") { text = `⚠ ${a.what || "sizni kutyapti"}`; cls += " warn"; }
  else if (a.state === "off") { text = ""; cls += " off"; }   // off: pufakcha yo'q (DS §6), sahnada "z z" bor
  else {
    const doing = act && act.doing === "game" ? `🎮 ${act.game || "o'yin"}`
      : act && act.doing === "pong" ? "🏓 ping-pong"
      : act && act.doing === "console" ? `🎮 ${act.game || ""}`
      : "☕ tayyor";
    text = `${doing}${a.when ? " · " + a.when : ""}`;
    cls += " idle";
  }
  if (act && act.talkTo && a.state !== "off") {
    text = act.walking ? `🚶 ${act.talkTo} yoniga…` : `💬 ${act.talkTo} bilan gaplashyapti`;
    cls = "l3-bubble talk";
  } else if (act && act.listenTo && a.state !== "off") {
    text = `👂 ${act.listenTo}ni tinglayapti`;
    cls = "l3-bubble talk";
  }
  return { text, cls };
}

export function tagSmall(a) {
  const tok = a.tokens && a.tokens.today ? ` · ${fmtTok(a.tokens.today)}` : "";
  return `${a.model || ""}${tok}`;
}

const setText = (node, v) => { if (node.textContent !== v) node.textContent = v; };
const setCls = (node, v) => { if (node.className !== v) node.className = v; };

export function mount(layer, { store, bus, actions, scene }) {
  const items = new Map();   // role -> { root, num, name, small, bubble, bubbleIn, agent, act, i }
  const acts = new Map();    // role -> activity (sahnadan)

  function create(role) {
    const root = el("div", "l3-label");
    const tag = el("div", "l3-tag");
    const num = el("b");
    const name = document.createTextNode("");
    const small = el("small");
    tag.append(num, name, small);
    tag.addEventListener("click", () => actions.openAgent(role));
    const bubble = el("div", "l3-bubble");
    const bubbleIn = el("div", "l3-bubble-in");
    bubble.appendChild(bubbleIn);
    root.append(bubble, tag);
    const it = { root, tag, num, name, small, bubble, bubbleIn, agent: null, i: -1, color: "" };
    items.set(role, it);
    scene.attachLabel(role, root, { anchor: "head" });
    return it;
  }
  function renderBubble(it, a) {
    const { text, cls } = bubbleOf(a, acts.get(a.role));
    setCls(it.bubble, cls);
    setText(it.bubbleIn, text);
    if (it.bubble.hidden !== !text) it.bubble.hidden = !text;
  }
  function renderAgent(a, i) {
    const it = items.get(a.role) || create(a.role);
    if (it.agent === a && it.i === i) return;
    it.agent = a;
    it.i = i;
    const color = colorOf(a);
    if (it.color !== color) { it.color = color; it.tag.style.setProperty("--c", color); }
    setText(it.num, String(i + 1));
    setText(it.name, ` ${a.role} `);
    setText(it.small, tagSmall(a));
    renderBubble(it, a);
  }

  // servis shkafi yorlig'i
  const rack = el("div", "l3-rack", "🗄 servislar");
  rack.addEventListener("click", () => actions.openRack());
  let rackShown = false;
  function renderRack(services) {
    if (!rackShown) { scene.attachLabel("rack", rack, { anchor: "desk" }); rackShown = true; }
    const n = services.length, dead = services.filter((s) => !s.running).length;
    setText(rack, n ? `🗄 servislar ${n - dead}/${n}` : "🗄 servislar");
    rack.classList.toggle("bad", dead > 0);
  }

  function render() {
    const o = store.get().office;
    const agents = o ? o.agents : [];
    const seen = new Set();
    agents.forEach((a, i) => { seen.add(a.role); renderAgent(a, i); });
    for (const role of [...items.keys()]) {
      if (seen.has(role)) continue;
      scene.detachLabel(role);
      items.delete(role);
      acts.delete(role);
    }
    renderRack(o ? o.services : []);
  }
  store.subscribe((s) => s.office, render);
  render();

  bus.on("scene-activity", (act) => {
    acts.set(act.role, act);
    const it = items.get(act.role);
    if (it && it.agent) renderBubble(it, it.agent);
  });
  // zoom → yozuv o'lchami (--u = 1 dunyo birligi necha piksel) va LOD klasslari
  bus.on("scene-view", (v) => {
    if (v.pxPerUnit == null) return;
    const u = v.pxPerUnit;
    layer.style.setProperty("--u", u.toFixed(1));
    layer.classList.toggle("small", u < 22);
    layer.classList.toggle("near", u >= 34);   // yordamchi nomlari faqat yaqindan
  });
}
