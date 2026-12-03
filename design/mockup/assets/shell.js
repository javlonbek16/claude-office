// Claude Office — mockup "qobiq": umumiy topbar, xodimlar paneli, sahna yorliqlari, HUD.
// Statik mockup uchun. Markup — frontend uchun namuna (klasslar components.css da).
(function () {
  const I = (id, cls = "") => `<svg class="co-icon ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  // Demo ma'lumot (hozirgi ?demo holatlariga mos). x,y — sahna rasmidagi % (bosh ustidagi anchor).
  // Demo ma'lumot — technical-artist prototipidagi 5 xodimga mos (scene-*-v2.png). x,y — rasmdagi % (bosh ustidagi anchor).
  const AGENTS = [
    { n: 1, role: "team-lead", short: "lead", ini: "TL", person: "orange", state: "busy", when: "4m", what: "SendMessage backend-developer", model: "opus", tok: "2.4M", ctx: 30, x: 75.0, y: 48.6, helpers: [] },
    { n: 2, role: "backend-developer", short: "backend", ini: "BE", person: "blue", state: "busy", when: "3m", what: "Agent coder", model: "opus", tok: "920k", ctx: 47, x: 45.3, y: 36.4, helpers: ["coder", "runner"], collapse: true /* frontend bubble bilan to'qnashadi → LOD 1–2 da nuqtaga qisqaradi */ },
    { n: 3, role: "frontend-developer", short: "frontend", ini: "FE", person: "yellow", state: "waiting", when: "1m", what: "Bash npm install — ruxsat?", model: "opus", tok: "410k", ctx: 38, x: 50.6, y: 35.0, helpers: [] },
    { n: 4, role: "qa-engineer", short: "QA", ini: "QA", person: "green", state: "idle", when: "5m", what: "", model: "opus", tok: "560k", ctx: 66, x: 35.4, y: 45.4, helpers: [] },
    { n: 5, role: "database-engineer", short: "DB-eng", ini: "DE", person: "purple", state: "off", when: "", what: "", model: "sonnet", tok: "450k", ctx: 12, x: 41.4, y: 51.4, helpers: [] },
  ];
  const STATE_LABEL = { busy: "ishlayapti", waiting: "sizni kutyapti", idle: "tayyor", off: "uxlayapti", error: "to'xtagan", talk: "gaplashyapti" };
  const STATE_ICON = { busy: "terminal", waiting: "alert", idle: "check", off: "zzz", error: "alert", talk: "message" };
  const OFFICES = [
    { name: "auth-service", active: true },
    { name: "chatbot-product" },
    { name: "claude-office", waiting: 1 },
    { name: "javlonbek", busy: 2 },
    { name: "mms" },
    { name: "oos-service" },
    { name: "warehouse-backend", busy: 4 },
  ];
  const ORDER = { waiting: 0, busy: 1, talk: 2, idle: 3, off: 4 };
  const pv = (a) => `--person: var(--co-person-${a.person})`;

  function topbar({ guest = false, bell = 3, bellOpen = false, conn = null } = {}) {
    const tabs = OFFICES.map((o) => `
      <button class="co-tab ${o.active ? "is-active" : ""}" ${o.active ? 'aria-current="page"' : ""}>
        ${o.waiting ? '<span class="co-dot" data-state="waiting" title="Ruxsat kutayotgan xodim bor"></span>' : ""}
        ${o.name}
        ${o.busy ? `<span class="co-tab__n" title="${o.busy} xodim ishlayapti">${o.busy}</span>` : ""}
      </button>`).join("");
    return `
    <header class="co-topbar co-glass" role="banner">
      <div class="co-brand"><span class="co-brand__mark">${I("logo")}</span>Claude Office</div>
      <span class="co-topbar__sep"></span>
      <nav class="co-tabs" aria-label="Ofislar">${tabs}</nav>
      <button class="co-btn co-btn--sm co-topbar__office-select">auth-service ${I("chevdown", "co-icon--sm")}</button>
      <span class="co-topbar__spacer"></span>
      <div class="co-topbar__meta">
        ${conn ? `<span class="co-conn">${I("wifi")} ${conn}</span>` : ""}
        <span class="co-chip" title="Git branch">${I("branch")} <b>main</b></span>
        <span class="co-chip co-chip--accent co-num" title="Shu ofis bugun ishlatgan tokenlar (yordamchilar bilan)">${I("token")} bugun <b>8.6M</b></span>
      </div>
      <span class="co-topbar__sep"></span>
      ${guest
        ? `<span class="co-guest-chip" title="Terminal va boshqaruv faqat ofis egasiga ochiq">${I("eye", "co-icon--sm")} Mehmon · faqat ko'rish</span>`
        : `<button class="co-iconbtn ${bellOpen ? "is-active" : ""}" aria-label="Bildirishnomalar, ${bell} ta o'qilmagan" aria-expanded="${bellOpen}">${I("bell", "co-icon--lg")}${bell ? `<span class="co-count">${bell}</span>` : ""}</button>
           <button class="co-btn co-btn--primary">${I("plus")} Ofis ochish</button>`}
    </header>`;
  }

  function agentRow(a, selected) {
    const helpers = a.helpers.length ? `<div class="co-agent__helpers">${a.helpers.map((h) => `<span class="co-helper">${I("robot")}${h}</span>`).join("")}</div>` : "";
    const what = a.state === "off" ? "uxlayapti — xabar kelsa uyg'onadi" : a.state === "idle" ? `tayyor · ${a.when} bo'sh` : a.what;
    return `
      <button class="co-agent ${selected === a.role ? "is-selected" : ""}" data-state="${a.state}" style="${pv(a)}" title="${a.role} — ${STATE_LABEL[a.state]}">
        <span class="co-avatar">${a.ini}<span class="co-dot"></span></span>
        <span class="co-agent__body">
          <span class="co-agent__role">${a.role}</span>
          <span class="co-agent__what">${what}</span>
          ${a.state === "busy" ? helpers : ""}
        </span>
        <span class="co-agent__side"><span class="co-num">${a.state === "off" ? "" : a.when}</span><span>${a.model}</span></span>
      </button>`;
  }

  function rail({ selected = null, collapsed = false, agents = AGENTS } = {}) {
    const sorted = [...agents].sort((p, q) => ORDER[p.state] - ORDER[q.state] || p.n - q.n);
    const groups = [
      ["Sizni kutyapti", sorted.filter((a) => a.state === "waiting")],
      ["Ishlayapti", sorted.filter((a) => a.state === "busy")],
      ["Bo'sh", sorted.filter((a) => a.state === "idle" || a.state === "off")],
    ].filter(([, l]) => l.length);
    const cnt = (s) => agents.filter((a) => a.state === s).length;
    return `
    <aside class="co-rail co-glass ${collapsed ? "is-collapsed" : ""}" aria-label="Xodimlar">
      <div class="co-rail__head">
        <div style="flex:1;min-width:0"><div class="co-rail__title">Xodimlar</div><div class="co-rail__sub">${AGENTS.length} ta · auth-service</div></div>
        <button class="co-iconbtn co-iconbtn--sm" aria-label="Panelni yig'ish" title="Panelni yig'ish ( [ )">${I("panel")}</button>
      </div>
      <div class="co-rail__summary">
        <span class="co-pill" data-state="waiting"><span class="co-dot"></span>${cnt("waiting")}</span>
        <span class="co-pill" data-state="busy"><span class="co-dot"></span>${cnt("busy")} ishlayapti</span>
        <span class="co-pill" data-state="idle"><span class="co-dot"></span>${cnt("idle") + cnt("off")} bo'sh</span>
      </div>
      <div class="co-rail__list">
        ${groups.map(([g, l]) => `<div class="co-rail__group">${g} · ${l.length}</div>${l.map((a) => agentRow(a, selected)).join("")}`).join("")}
        <div class="co-rail__group">Servislar</div>
        <button class="co-agent" data-state="error"><span class="co-avatar" style="--person: var(--co-error)">${I("server")}<span class="co-dot"></span></span>
          <span class="co-agent__body"><span class="co-agent__role">servislar 2/3</span><span class="co-agent__what" style="color:var(--co-error)">worker to'xtagan (kod 1)</span></span></button>
      </div>
      <div class="co-rail__foot">${I("keyboard", "co-icon--sm")}<span><span class="co-kbd">1</span>–<span class="co-kbd">9</span> xodimni ochish · <span class="co-kbd">/</span> qidirish</span></div>
    </aside>`;
  }

  function label(a, selected) {
    let bubble = "";
    if (a.state === "waiting") bubble = `<div class="co-bubble co-bubble--waiting">⚠ ${a.what}</div>`;
    else if (a.state === "busy") bubble = `<div class="co-bubble"><span class="co-bubble__t">${a.when}</span>${a.what}</div>`;
    const helpers = a.helpers.length && a.state === "busy" ? `<div class="co-label__helpers">${a.helpers.map((h) => `<span class="co-helper">${h}</span>`).join("")}</div>` : "";
    return `
      <div class="co-label ${selected === a.role ? "is-selected" : ""} ${a.collapse ? "is-collapsed" : ""}" data-state="${a.state}" style="left:${a.x}%;top:${a.y}%;${pv(a)}">
        ${bubble}
        <button class="co-label__chip" aria-label="${a.role}, ${STATE_LABEL[a.state]}">
          <span class="co-dot"></span>
          <span class="co-label__num">${a.n}</span>
          <span class="co-label__full">${a.role}</span><span class="co-label__short">${a.short}</span>
          <span class="co-label__meta">${a.model}</span><span class="co-label__meta co-label__meta--tok co-num">· ${a.tok}</span>
        </button>
        <span class="co-label__tick"></span>
      </div>`;
  }

  function scene({ img = "assets/scene-day-v2.png", lod = 2, selected = null, labels = true, agents = AGENTS } = {}) {
    return `
    <div class="mk-scene" aria-label="3D ofis sahnasi">
      <img src="${img}" alt="" draggable="false">
      ${labels ? `<div class="co-labels lod-${lod}">
        ${agents.map((a) => label(a, selected)).join("")}
      </div>` : ""}
    </div>`;
  }

  function hud({ time = "auto", raised = 0 } = {}) {
    const t = (k, ic, tt) => `<button class="co-iconbtn ${time === k ? "is-active" : ""}" title="${tt}" aria-pressed="${time === k}">${I(ic)}</button>`;
    return `
    <div class="co-hud" style="${raised ? `bottom:${raised}` : ""}">
      <div class="co-hud__group co-glass" role="group" aria-label="Kun vaqti">${t("auto", "auto", "Avto (soat bo'yicha)")}${t("day", "sun", "Kunduz")}${t("evening", "moon", "Kech")}</div>
      <div class="co-hud__group co-glass" role="group" aria-label="Kamera">
        <button class="co-iconbtn" title="Yaqinlashtirish (+)">${I("zoomin")}</button>
        <button class="co-iconbtn" title="Uzoqlashtirish (−)">${I("zoomout")}</button>
        <button class="co-iconbtn" title="Chapga burish (Q)">${I("rotl")}</button>
        <button class="co-iconbtn" title="O'ngga burish (E)">${I("rotr")}</button>
        <button class="co-iconbtn" title="Boshlang'ich ko'rinish (Home)">${I("home")}</button>
      </div>
    </div>`;
  }

  function helpBtn() {
    return `<button class="co-hud__help co-btn co-btn--sm co-glass" style="border-radius:999px">${I("keyboard", "co-icon--sm")} Boshqaruv <span class="co-kbd">?</span></button>`;
  }

  window.CO = { I, AGENTS, STATE_LABEL, STATE_ICON, topbar, rail, scene, hud, helpBtn, label };
})();

// Mockup navigatsiyasi: "N" tugmasi — sahifalar ro'yxatini ko'rsatish/yashirish.
(function () {
  const PAGES = [["index.html", "Galereya"], ["office.html", "Ofis"], ["office.html?t=evening", "Kech"], ["drawer.html", "Drawer"], ["notifications.html", "Bildirishnoma"], ["open-office.html", "Ofis ochish"], ["guest.html", "Mehmon"], ["empty.html", "Bo'sh ofis"], ["login.html", "Login"], ["components.html", "Komponentlar"]];
  document.addEventListener("DOMContentLoaded", () => {
    const here = location.pathname.split("/").pop() + location.search;
    const nav = document.createElement("nav");
    nav.className = "mk-nav";
    nav.innerHTML = PAGES.map(([h, t]) => `<a href="${h}" class="${here === h ? "is-active" : ""}">${t}</a>`).join("");
    document.body.appendChild(nav);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "n" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) document.body.classList.toggle("mk-shownav"); });
})();
