// Pastki panel (hozirgi drawer): sarlavha (holat, model, tokenlar), terminal, topshiriq formasi va ↑/↓ tarix.
// Ko'rinishi office.js dagidek. Sarlavha faqat joriy agent/servis obyekti o'zgarganda yangilanadi.
import { fmtTok, el } from "../core/format.js";
import { MODEL_LIST, TMUX_COLORS } from "../core/roles.js";
import { selCurrentAgent, selCurrentService } from "../core/store.js";
import { mount as mountTerminal } from "./terminal.js";

const STATE_LABEL = { busy: "● ishlayapti", waiting: "⚠ sizni kutyapti", idle: "✓ tayyor", off: "○ ishlamayapti" };

export function mount(drawer, ctx) {
  const { store, ws, actions } = ctx;
  const $ = (id) => drawer.querySelector(`#${id}`);
  const title = $("d-title"), pill = $("d-state"), what = $("d-what"), dot = $("d-dot"), hist = $("d-hist");
  const modelSel = $("d-model"), tokPill = $("d-tok"), taskInput = $("task");
  const term = mountTerminal($("term"), ctx);

  for (const m of MODEL_LIST) modelSel.appendChild(Object.assign(el("option", null, m), { value: m }));
  let modelSwitching = false;
  modelSel.onchange = () => {
    const a = selCurrentAgent(store.get());
    if (!a || modelSwitching) return;
    if (a.model === modelSel.value) return;
    modelSwitching = true;
    modelSel.disabled = true;
    actions.setModel(modelSel.value);
    modelSel.blur();
  };
  ws.on("model-result", (m) => {
    modelSwitching = false;
    modelSel.disabled = false;
    actions.toast(m.ok ? `✓ ${m.role}: endi ${m.model} modelida ishlaydi` : `✗ ${m.err}`, { warn: !m.ok });
  });

  function renderHead() {
    const s = store.get();
    const cur = s.current;
    if (!cur || !s.office) return;
    if (cur.kind === "agent") {
      const a = selCurrentAgent(s);
      if (!a) return;
      title.textContent = a.role;
      modelSel.hidden = false;
      if (!modelSwitching && document.activeElement !== modelSel && a.model) modelSel.value = a.model;
      dot.style.background = TMUX_COLORS[a.color] || "#888";
      pill.textContent = `${STATE_LABEL[a.state] || ""}${a.when ? " · " + a.when : ""}`;
      pill.className = `pill ${a.state}`;
      what.textContent = a.what || "";
      const t = a.tokens || { today: 0, total: 0, ctx: 0, helpers: 0, parts: [] };
      const [tin = 0, tcw = 0, tcr = 0, tout = 0] = t.parts || [];
      tokPill.hidden = false;
      tokPill.textContent = `bugun ${fmtTok(t.today)} tok · kontekst ${fmtTok(t.ctx)}`;
      tokPill.title = [
        `Bugun: ${(t.today || 0).toLocaleString()} token (yordamchilar: ${(t.helpers || 0).toLocaleString()})`,
        `  kirish ${tin.toLocaleString()} · kesh yozish ${tcw.toLocaleString()}`,
        `  kesh o'qish ${tcr.toLocaleString()} (arzon, ~10% narx) · chiqish ${tout.toLocaleString()}`,
        `Butun suhbat: ${(t.total || 0).toLocaleString()} token`,
        `Joriy kontekst: ${(t.ctx || 0).toLocaleString()} token — katta bo'lsa /compact yoki yangi suhbat`,
      ].join("\n");
    } else {
      tokPill.hidden = true;
      const sv = selCurrentService(s);
      title.textContent = `servis: ${cur.name}`;
      modelSel.hidden = true;
      dot.style.background = sv && sv.running ? "#5cff7a" : "#ff4d4d";
      pill.textContent = sv ? (sv.running ? "● ishlayapti" : `✗ to'xtagan (kod ${sv.code})`) : "yopilgan";
      pill.className = `pill ${sv && sv.running ? "busy" : "off"}`;
      what.textContent = "";
    }
  }

  function show(cur) {
    taskInput.placeholder = cur.kind === "service"
      ? "Servis terminaliga buyruq (masalan: Ctrl+C uchun terminalni bosing)…"
      : cur.role === "boshqaruvchi" ? "Boshqaruvchiga topshiriq — u ishni ishchilarga bo'lib beradi…" : `${cur.role} ga topshiriq yozing va Enter bosing…`;
    drawer.hidden = false;
    document.body.classList.add("drawer-open");
    hist.hidden = true;
    term.reset();
    renderHead();
    // Ochilishi bilan yozishga tayyor: klaviatura to'g'ridan-to'g'ri xodimning terminaliga
    const focusTerm = () => { if (!drawer.hidden) term.focus(); };
    setTimeout(focusTerm, 0);   // keyingi tick'da: ochgan tugma (masalan raqam) terminalga tushmasin
    setTimeout(() => { term.fit(); term.requestFit(); focusTerm(); }, 220);
  }
  function hide() {
    drawer.hidden = true;
    document.body.classList.remove("drawer-open", "drawer-max");
  }

  store.subscribe((s) => s.current, (cur) => (cur ? show(cur) : hide()));
  store.subscribe((s) => [selCurrentAgent(s), selCurrentService(s)], renderHead);
  store.subscribe((s) => s.ui.sheetMax, (max) => {
    document.body.classList.toggle("drawer-max", max);
    setTimeout(() => { term.fit(); term.requestFit(); term.focus(); }, 220);
  });

  ws.on("screen", (m) => {
    const cur = store.get().current;
    if (!cur || m.pane !== cur.pane) return;
    hist.hidden = !(m.back > 0);
    if (m.back > 0) hist.textContent = `↑ tarixda ${m.back} qator yuqorida — pastga aylantiring`;
  });

  $("d-close").onclick = () => actions.closeSheet();
  $("d-max").onclick = () => actions.setUi({ sheetMax: !store.get().ui.sheetMax });

  // Topshiriqlar tarixi (terminaldagidek ↑/↓), brauzerda saqlanadi
  let histPos = -1, histDraft = "";
  taskInput.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    const list = actions.taskHistory();
    if (!list.length) return;
    ev.preventDefault();
    if (histPos < 0 || histPos > list.length) histPos = list.length;
    if (histPos === list.length) histDraft = taskInput.value;
    histPos = Math.max(0, Math.min(list.length, histPos + (ev.key === "ArrowUp" ? -1 : 1)));
    taskInput.value = histPos === list.length ? histDraft : list[histPos];
    taskInput.setSelectionRange(taskInput.value.length, taskInput.value.length);
  });
  $("task-form").onsubmit = (ev) => {
    ev.preventDefault();
    if (!actions.sendTask(taskInput.value)) return;
    histPos = -1;
    taskInput.value = "";
  };

  return { term };
}
