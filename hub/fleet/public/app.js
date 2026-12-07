// Fleet v0 panel — hub API'ni 3 s da so'raydi (brauzer WS yo'q), yagona amal "Kirish".
// CSP default-src 'self': inline skript yo'q, ma'lumot faqat textContent orqali chiqadi (innerHTML yo'q).
// Kontrakt: hub/fleet/README.md (HTTP API).
"use strict";

(() => {
  const POLL_MS = 3000;
  const BUSY_MS = 5000;     // hub "busy" — runner javobi kutilmoqda (enter timeout 5 s)
  const RATE_MS = 60000;    // hub "rate" — sessiyaga minutiga 10 urinish
  const LINK_TTL_MS = 60000; // egasi bir martalik kodi TTL
  const STATUS_LABEL = { busy: "ishlayapti", waiting: "kutyapti", idle: "bo'sh", off: "o'chiq" };

  const $ = (id) => document.getElementById(id);
  const st = {
    view: "boot",
    pollTimer: null,
    polling: false,
    devices: [],
    renderKey: "",
    pending: new Map(),   // deviceId -> "req" (so'rov ketdi) | ms (busy tugash vaqti)
    rateUntil: 0,
    wakeTimer: null,
    noticeTimer: null,
  };

  // ── HTTP ──
  async function api(path, body) {
    const opt = { method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store", headers: {} };
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch("/fleet/api/" + path, opt); } catch { return { status: 0, data: {} }; }
    let data = {};
    if ((res.headers.get("content-type") || "").includes("application/json")) {
      try { data = (await res.json()) || {}; } catch { data = {}; }
    }
    return { status: res.status, data };
  }

  // ── DOM yordamchilari ──
  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = String(text);
    return el;
  }

  function show(view) {
    st.view = view;
    $("boot").hidden = view !== "boot";
    $("login").hidden = view !== "login";
    $("panel").hidden = view !== "panel";
    $("logout").hidden = view !== "panel";
    $("sync").hidden = view !== "panel";
  }

  function rel(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "noma'lum";
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 10) return "hozir";
    if (s < 60) return `${s} s oldin`;
    if (s < 3600) return `${Math.floor(s / 60)} daq oldin`;
    if (s < 86400) return `${Math.floor(s / 3600)} soat oldin`;
    return new Date(t).toLocaleString();
  }

  function notice(text, kind = "error", link) {
    const el = $("notice");
    el.replaceChildren(h("span", null, text));
    if (link) {
      const a = h("a", "fl-banner__link", "Ochish");
      a.href = link;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.addEventListener("click", () => hideNotice());
      el.append(" ", a);
    }
    el.className = `fl-banner fl-banner--${kind}`;
    el.hidden = false;
    clearTimeout(st.noticeTimer);
    // Havolada bir martalik kod (#c=, 60 s) bor — kod eskirganda banner ham yo'qoladi
    st.noticeTimer = setTimeout(hideNotice, link ? LINK_TTL_MS : kind === "ok" ? 6000 : 12000);
  }
  function hideNotice() { const el = $("notice"); el.hidden = true; el.replaceChildren(); }

  // ── Login ──
  function showLogin(msg) {
    stopPoll();
    st.devices = [];
    st.renderKey = "";
    st.pending.clear();
    show("login");
    const err = $("login-error");
    err.textContent = msg || "";
    err.hidden = !msg;
    $("code").value = "";
    $("code").focus();
  }

  async function onLogin(ev) {
    ev.preventDefault();
    const code = $("code").value.trim();
    const err = $("login-error");
    const fail = (m) => { err.textContent = m; err.hidden = false; $("code").focus(); };
    if (!code) return fail("Kodni kiriting.");
    const btn = $("login-btn");
    btn.disabled = true;
    const r = await api("login", { code });
    btn.disabled = false;
    if (r.status === 204 || r.status === 200) { err.hidden = true; return startPanel(); }
    if (r.status === 401) return fail("Kod noto'g'ri yoki muddati o'tgan. Yangi kod oling.");
    if (r.status === 429) return fail("Juda ko'p noto'g'ri urinish. 1 daqiqadan keyin qayta urinib ko'ring.");
    if (r.status === 0) return fail("Hub bilan aloqa yo'q.");
    return fail(`Hub kutilmagan javob berdi (HTTP ${r.status}).`);
  }

  async function onLogout() {
    const r = await api("logout", {});
    if (r.status === 204 || r.status === 200 || r.status === 401) return showLogin();
    notice(r.status ? `Chiqish bajarilmadi (HTTP ${r.status}). Qayta urinib ko'ring.` : "Chiqish bajarilmadi: hub bilan aloqa yo'q.");
  }

  // ── Poll ──
  function startPanel() {
    show("panel");
    poll();
  }
  function stopPoll() { clearTimeout(st.pollTimer); st.pollTimer = null; }
  function schedule() { stopPoll(); st.pollTimer = setTimeout(poll, POLL_MS); }

  async function poll() {
    if (st.view !== "panel" || st.polling) return;
    stopPoll();
    if (document.hidden) return;   // tab yashirin — visibilitychange'da davom etadi
    st.polling = true;
    const r = await api("devices");
    st.polling = false;
    if (st.view !== "panel") return;
    if (r.status === 401) return showLogin("Sessiya tugadi — qayta kiring.");
    const sync = $("sync");
    if (r.status === 200 && Array.isArray(r.data.devices)) {
      st.devices = r.data.devices;
      sync.textContent = "Yangilandi " + new Date().toLocaleTimeString([], { hour12: false });
      sync.classList.remove("fl-sync--bad");
      render();
    } else {
      sync.textContent = r.status ? `Hub xatosi (HTTP ${r.status}), qayta urinilmoqda…` : "Aloqa uzildi, qayta urinilmoqda…";
      sync.classList.add("fl-sync--bad");
    }
    schedule();
  }

  // ── Kirish ──
  function blocked(devId) {
    const p = st.pending.get(devId);
    return p === "req" || (typeof p === "number" && p > Date.now());
  }

  // Vaqtinchalik blok (busy/rate) tugaganda tugmalarni qayta yoqish
  function wakeAt(ms) {
    clearTimeout(st.wakeTimer);
    const next = [st.rateUntil, ...[...st.pending.values()].filter((v) => typeof v === "number")]
      .filter((v) => v > Date.now());
    if (ms) next.push(ms);
    if (!next.length) return;
    st.wakeTimer = setTimeout(() => { st.renderKey = ""; render(); wakeAt(); }, Math.min(...next) - Date.now() + 50);
  }

  function safeUrl(u) {
    try {
      const url = new URL(u);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch { return null; }
  }

  async function enter(dev, office, officeName) {
    if (blocked(dev.id) || st.rateUntil > Date.now()) return;
    // Tab sinxron ochiladi: await'dan keyin window.open popup blokerga tushadi.
    const win = window.open("", "_blank");
    if (win) { try { win.opener = null; } catch { /* e'tiborsiz */ } }
    st.pending.set(dev.id, "req");
    st.renderKey = "";
    render();
    const r = await api("enter", { deviceId: dev.id, office });
    st.pending.delete(dev.id);
    const who = `${dev.name || dev.id} / ${officeName}`;
    const url = r.status === 200 ? safeUrl(r.data.url) : null;
    if (url) {
      if (win) { win.location.replace(url); notice(`${who} yangi tabda ochildi.`, "ok"); }
      else notice(`${who}: brauzer yangi tabni to'sdi.`, "warn", url);
    } else {
      if (win) win.close();
      const e = r.data && typeof r.data.error === "string" ? r.data.error : "";
      if (r.status === 401) return showLogin("Sessiya tugadi — qayta kiring.");
      if (r.status === 429 && e === "busy") {
        st.pending.set(dev.id, Date.now() + BUSY_MS);
        notice(`${dev.name}: oldingi Kirish hali tugamagan. Bir necha soniyadan keyin qayta urinib ko'ring.`, "warn");
      } else if (r.status === 429) {
        st.rateUntil = Date.now() + RATE_MS;
        notice("Juda ko'p urinish (daqiqasiga 10 tadan ortiq). 1 daqiqadan keyin qayta urinib ko'ring.", "warn");
      } else if (r.status === 409) {
        notice(`${dev.name} oflayn.`);
        poll();
      } else if (r.status === 403) {
        notice(`${dev.name}: Kirish o'chiq (runner'da CO_FLEET_ENTER=1 emas yoki enter_url berilmagan).`);
      } else if (r.status === 404) {
        notice("Qurilma topilmadi — ro'yxat yangilanmoqda.");
        poll();
      } else if (r.status === 504) {
        notice(`${who}: runner 5 s ichida javob bermadi.`);
      } else if (r.status === 502) {
        notice(`${who}: runner xatosi${e ? ": " + e.slice(0, 160) : ""}.`);
      } else if (r.status === 200) {
        notice("Hub yaroqsiz manzil qaytardi.");
      } else if (r.status === 0) {
        notice("Hub bilan aloqa yo'q.");
      } else {
        notice(`Kirish bajarilmadi (HTTP ${r.status}${e ? ", " + e.slice(0, 60) : ""}).`);
      }
    }
    st.renderKey = "";
    render();
    wakeAt();
  }

  // ── Chizish ──
  function agentChip(a) {
    const status = STATUS_LABEL[a.status] ? a.status : "off";
    const chip = h("li", `fl-agent fl-agent--${status}`);
    chip.append(h("span", "fl-dot"), h("span", "fl-agent__role", a.role || a.agentId || "—"));
    chip.title = `${a.role || a.agentId || ""} — ${STATUS_LABEL[status]}${a.model ? " · " + a.model : ""}`;
    return chip;
  }

  function officeRow(dev, o, rateLocked) {
    const name = o.name || o.office;
    const row = h("li", "fl-office");
    const head = h("div", "fl-office__head");
    const title = h("div", "fl-office__title");
    title.append(h("span", "fl-office__name", name));

    const agents = Array.isArray(o.agents) ? o.agents : [];
    const counts = agents.reduce((m, a) => ((m[a.status] = (m[a.status] || 0) + 1), m), {});
    const sum = ["busy", "waiting", "idle", "off"].filter((k) => counts[k]).map((k) => `${counts[k]} ${STATUS_LABEL[k]}`);
    title.append(h("span", "fl-office__sum", sum.length ? sum.join(" · ") : "xodim yo'q"));

    const btn = h("button", "fl-btn fl-btn--primary fl-btn--sm");
    btn.type = "button";
    btn.dataset.key = `enter:${dev.id}:${o.office}`;
    const p = st.pending.get(dev.id);
    btn.textContent = p === "req" ? "Ochilmoqda…" : blocked(dev.id) ? "Kutilmoqda…" : "Kirish";
    let why = "";
    if (!dev.online) why = "Qurilma oflayn";
    else if (!dev.enter) why = "Kirish o'chiq: runner'da CO_FLEET_ENTER=1 yoki enter_url yo'q";
    else if (rateLocked) why = "Juda ko'p urinish — 1 daqiqa kuting";
    else if (blocked(dev.id)) why = "Oldingi Kirish hali tugamagan";
    btn.disabled = !!why;
    btn.title = why || `${name} ofisini yangi tabda ochish`;
    btn.setAttribute("aria-label", `${name} — Kirish`);
    btn.addEventListener("click", () => enter(dev, o.office, name));

    head.append(title, btn);
    row.append(head);
    if (agents.length) {
      const list = h("ul", "fl-agents");
      agents.forEach((a) => list.append(agentChip(a)));
      row.append(list);
    }
    return row;
  }

  function deviceCard(dev, rateLocked) {
    const card = h("article", "fl-card" + (dev.online ? "" : " fl-card--off"));
    const head = h("header", "fl-card__head");
    head.append(h("h2", "fl-card__name", dev.name || dev.id));
    const pill = h("span", "fl-pill " + (dev.online ? "fl-pill--on" : "fl-pill--off"));
    pill.append(h("span", "fl-dot"), document.createTextNode(dev.online ? "Onlayn" : "Oflayn"));
    head.append(pill);
    card.append(head);

    const meta = [];
    meta.push(dev.runnerVersion ? `runner ${dev.runnerVersion}` : "runner versiyasi noma'lum");
    if (!dev.online) meta.push(dev.lastSeenAt ? `oxirgi ko'rinish: ${rel(dev.lastSeenAt)}` : "hali ulanmagan");
    if (dev.online && !dev.enter) meta.push("Kirish o'chiq");
    card.append(h("p", "fl-card__meta", meta.join(" · ")));

    const offices = Array.isArray(dev.offices) ? dev.offices : [];
    if (offices.length) {
      const list = h("ul", "fl-offices");
      offices.forEach((o) => list.append(officeRow(dev, o, rateLocked)));
      card.append(list);
    } else {
      card.append(h("p", "fl-muted fl-card__empty", dev.online ? "Ochiq ofis yo'q." : "Qurilma oflayn — ofislar ko'rinmaydi."));
    }
    return card;
  }

  function render() {
    if (st.view !== "panel") return;
    const rateLocked = st.rateUntil > Date.now();
    // O'zgarish bo'lmasa DOM tegilmaydi (fokus/hover saqlanadi); nisbiy vaqt uchun 30 s da bir yangilanadi
    const key = JSON.stringify(st.devices) + "|" + rateLocked + "|" + Math.floor(Date.now() / 30000);
    if (key === st.renderKey) return;
    st.renderKey = key;

    const focusKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
    const box = $("devices");
    box.replaceChildren(...st.devices.map((d) => deviceCard(d, rateLocked)));
    $("empty").hidden = st.devices.length > 0;
    if (focusKey) {
      const el = [...box.querySelectorAll("[data-key]")].find((x) => x.dataset.key === focusKey);
      if (el && !el.disabled) el.focus();
    }
  }

  // ── Boshlash ──
  async function boot() {
    $("login-form").addEventListener("submit", onLogin);
    $("logout").addEventListener("click", onLogout);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
    const r = await api("me");
    if (r.status === 200) return startPanel();
    if (r.status === 401) return showLogin();
    show("login");
    const err = $("login-error");
    err.textContent = r.status ? `Hub kutilmagan javob berdi (HTTP ${r.status}).` : "Hub bilan aloqa yo'q.";
    err.hidden = false;
  }

  boot();
})();
