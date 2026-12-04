// "Ofisni yopish" UI — serversiz harness (ui-dev.html) bo'yicha design/close-office.md §9 qabul mezonlari.
// node harness-ui.js <port>   (cd public && python3 -m http.server <port> --bind 127.0.0.1)
// Haqiqiy server yo'q: soxta ws (window.__ui3.ws). Skrinshotlar /tmp/qa-close/ui/shots.
const { chromium } = require("/home/everlast/.npm/_npx/9833c18b2d85bc59/node_modules/playwright-core");
const fs = require("fs");
const PORT = +process.argv[2];
const ONLY = process.argv[3] || "";
const SHOTS = "/tmp/qa-close/ui/shots"; fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = []; const ok = (id, pass, d = "") => { R.push({ id, pass, d }); console.log(`${pass ? "PASS" : "FAIL"} ${id} ${d}`); };
let browser;

async function open(params, vp = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.__errs = [];
  page.on("pageerror", (e) => page.__errs.push(String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error") page.__errs.push(m.text().slice(0, 200)); });
  const q = new URLSearchParams("scenario=normal&hints=0&dev=0"); for (const [k, v] of new URLSearchParams(params)) q.set(k, v);
  await page.goto(`http://127.0.0.1:${PORT}/ui-dev.html?${q}`);
  await page.waitForSelector(".co-tab", { timeout: 15000, state: "attached" });
  await page.evaluate(() => {
    window.__sent = [];
    const ws = window.__ui3.ws; const o = ws.send.bind(ws);
    ws.send = (m) => { window.__sent.push(JSON.parse(JSON.stringify(m))); return o(m); };
  });
  await sleep(300);
  return { ctx, page };
}
const idleAll = (page) => page.evaluate(() => { const s = window.__ui3.store; const o = s.get().office; s.set({ office: { ...o, agents: o.agents.map((a) => ({ ...a, state: "idle", permission: null })) } }); });
const st = (page) => page.evaluate(() => {
  const vis = (e) => !!e && !e.hidden && !e.closest("[hidden]") && e.getBoundingClientRect().width > 0;
  const menu = document.querySelector(".co-menu"); const scrim = document.querySelector(".co-scrim:has(.co-closeoffice)");
  const m = document.querySelector(".co-closeoffice"); const sub = m && m.querySelector("button[type=submit]");
  const err = m && m.querySelector(".co-field__error");
  const s = window.__ui3.store.get();
  return {
    menuOpen: vis(menu), menuTitle: menu && menu.querySelector(".co-menu__title").textContent,
    itemDisabled: menu && menu.querySelector(".co-menu__item").getAttribute("aria-disabled"), noteVis: menu && vis(menu.querySelector(".co-menu__note")),
    modalOpen: vis(scrim), title: m && m.querySelector(".co-modal__title").textContent,
    subDisabled: sub && sub.disabled, subText: sub && sub.textContent.trim(), spin: sub && vis(sub.querySelector(".co-spin")),
    okMark: m && vis(m.querySelector(".co-closeoffice__ok")), busyVis: m && vis(m.querySelector('.co-callout[data-tone="waiting"]')),
    busyText: m && m.querySelector('.co-callout[data-tone="waiting"]').textContent, selfVis: m && vis(m.querySelector('.co-callout[data-tone="error"]')),
    forceChecked: m && m.querySelector('input[type=checkbox]').checked, inputDisabled: m && m.querySelector("input.co-input").disabled,
    cancelDisabled: m && m.querySelector(".co-btn--ghost").disabled,
    err: err && vis(err) ? err.textContent.trim() : null, errRole: err && err.getAttribute("role"), cmdVis: m && vis(m.querySelector(".co-codecopy")),
    active: document.activeElement && (document.activeElement.className || document.activeElement.tagName) + (document.activeElement.type ? `[${document.activeElement.type}]` : ""),
    tabs: [...document.querySelectorAll(".co-tab")].map((t) => t.dataset.sess), cur: s.office && s.office.sess, conn: s.conn,
    tabSpin: [...document.querySelectorAll(".co-tab")].filter((t) => vis(t.querySelector(".co-tab__spin"))).map((t) => t.dataset.sess),
    toasts: [...document.querySelectorAll(".co-toast")].map((t) => t.textContent.replace(/\s+/g, " ").trim()),
    modalUi: s.ui.modal,
  };
});
const openModalFor = async (page, sess) => {
  if (sess) await page.click(`.co-tab[data-sess="${sess}"]`, { button: "right" });
  else await page.click(".co-tab__more");
  await page.click(".co-menu__item");
  await sleep(150);
};
const typeName = (page, v) => page.fill(".co-closeoffice input.co-input", v);
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === "close_office"));
async function run(name, fn) {
  if (ONLY && !name.startsWith(ONLY)) return;
  let c;
  try { c = await fn(); } catch (e) { ok(name, false, "EXC " + e.message.split("\n")[0]); }
  finally { if (c && c.page && c.page.__errs.length) console.log(`   ${name} console errors:`, c.page.__errs.slice(0, 3)); if (c) await c.ctx.close(); }
}

(async () => {
  browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });

  // §9.1 mehmon
  await run("9.1", async () => {
    const c = await open("scenario=guest"); const p = c.page;
    const more = await p.$$(".co-tab__more, .co-topbar__more:not([hidden])");
    const moreVis = await p.evaluate(() => [...document.querySelectorAll(".co-tab__more, .co-topbar__more")].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none").length);
    const prevented = await p.evaluate(() => { const t = document.querySelector(".co-tab"); const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true }); t.dispatchEvent(e); return e.defaultPrevented; });
    await sleep(150); const s = await st(p);
    ok("9.1 mehmon: ⋯ yo'q", moreVis === 0, `ko'rinadigan=${moreVis} dom=${more.length}`);
    ok("9.1 mehmon: contextmenu brauzerniki (preventDefault yo'q), menyu chiqmaydi", !prevented && !s.menuOpen, `prevented=${prevented} menu=${s.menuOpen}`);
    // mehmonga aylanib qolsa (egasi → guest) ochiq menyu/modal yopiladi
    return c;
  });

  // §9.2 ⋯ faqat faol tabda; hover kenglik; o'ng tugma boshqa tabda
  await run("9.2", async () => {
    const c = await open(""); const p = c.page;
    const info = await p.evaluate(() => ({ groups: document.querySelectorAll(".co-tabgroup").length, mores: [...document.querySelectorAll(".co-tab__more")].map((m) => m.dataset.sess), active: window.__ui3.store.get().office.sess }));
    ok("9.2 ⋯ faqat faol tabda", info.mores.length === 1 && info.mores[0] === info.active, JSON.stringify(info));
    const w = () => p.evaluate(() => [...document.querySelectorAll(".co-tab")].map((t) => Math.round(t.getBoundingClientRect().width * 10) / 10).join(","));
    const w0 = await w();
    const tabs = await p.$$(".co-tab"); let changed = [];
    for (const t of tabs) { await t.hover(); await sleep(250); const w1 = await w(); if (w1 !== w0) changed.push(w1); }
    await p.hover(".co-tab__more"); await sleep(250); if ((await w()) !== w0) changed.push("more:" + (await w()));
    ok("9.2 hover'da tab kengligi o'zgarmaydi", changed.length === 0, changed.length ? `${w0} → ${changed[0]}` : w0);
    const other = await p.evaluate(() => [...document.querySelectorAll(".co-tab")].map((t) => t.dataset.sess).find((x) => x !== window.__ui3.store.get().office.sess && x !== "cp-javlonbek"));
    await p.click(`.co-tab[data-sess="${other}"]`, { button: "right" }); await sleep(200);
    const s = await st(p);
    ok("9.2 o'ng tugma: menyu shu ofis uchun, ofis almashmaydi", s.menuOpen && s.menuTitle === other.replace(/^cp-/, "") && s.cur === info.active, `menu=${s.menuOpen} title=${s.menuTitle} cur=${s.cur}`);
    ok("9.2 menyu ochilganda fokus bandda", /co-menu__item/.test(s.active || ""), s.active);
    await p.screenshot({ path: `${SHOTS}/9.2-menu-other.png` });
    // Shift+F10 klaviaturadan (tabda)
    await p.keyboard.press("Escape"); await sleep(100);
    await p.focus(`.co-tab[data-sess="${other}"]`); await p.keyboard.press("Shift+F10"); await sleep(200);
    const s2 = await st(p);
    ok("9.2 Shift+F10 tabda menyu ochadi (ofis almashmaydi)", s2.menuOpen && s2.menuTitle === other.replace(/^cp-/, "") && s2.cur === info.active, `menu=${s2.menuOpen} title=${s2.menuTitle}`);
    return c;
  });

  // §9.3 klaviatura
  await run("9.3", async () => {
    const c = await open(""); const p = c.page; await idleAll(p);
    // Tab bilan ⋯ ga yetib borish
    await p.focus(".co-tab.is-active"); await p.keyboard.press("Tab");
    const onMore = await p.evaluate(() => document.activeElement.classList.contains("co-tab__more"));
    ok("9.3 Tab: faol tabdan keyin ⋯", onMore, "");
    await p.focus(".co-tab__more"); await p.keyboard.press("Enter"); await sleep(150);
    let s = await st(p);
    const exp = await p.getAttribute(".co-tab__more", "aria-expanded");
    ok("9.3 Enter → menyu, fokus bandda, aria-expanded=true", s.menuOpen && /co-menu__item/.test(s.active) && exp === "true", `${s.menuOpen} ${s.active} ${exp}`);
    await p.keyboard.press("Escape"); await sleep(150); s = await st(p);
    const back1 = await p.evaluate(() => document.activeElement.classList.contains("co-tab__more"));
    ok("9.3 Esc menyuni yopadi, fokus ⋯ ga", !s.menuOpen && back1 && (await p.getAttribute(".co-tab__more", "aria-expanded")) === "false", `${s.menuOpen} back=${back1}`);
    await p.keyboard.press("Enter"); await sleep(100); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter"); await sleep(200);
    s = await st(p);
    ok("9.3 ↓/Enter → modal, fokus inputda", s.modalOpen && /co-input/.test(s.active) && s.modalUi === "close-office", `${s.modalOpen} ${s.active} ui.modal=${s.modalUi}`);
    // fokus tuzog'i
    const seq = [];
    for (let i = 0; i < 8; i++) { await p.keyboard.press("Tab"); seq.push(await p.evaluate(() => document.querySelector(".co-closeoffice").contains(document.activeElement))); }
    ok("9.3 modal fokus tuzog'i (Tab modal ichida qoladi)", seq.every(Boolean), seq.join(","));
    await p.keyboard.press("Escape"); await sleep(200); s = await st(p);
    const back2 = await p.evaluate(() => document.activeElement.classList.contains("co-tab__more"));
    ok("9.3 Esc modalni yopadi, fokus ⋯ ga qaytadi", !s.modalOpen && back2 && s.modalUi == null, `${s.modalOpen} back=${back2} ui=${s.modalUi}`);
    ok("9.3 hech narsa yuborilmadi", (await sent(p)).length === 0, "");
    // scrim bosilsa yopiladi
    await openModalFor(p); await p.mouse.click(5, 450); await sleep(150); s = await st(p);
    ok("9.3 scrim bosilsa modal yopiladi (pending emas)", !s.modalOpen, "");
    return c;
  });

  // §9.4 nom tasdiqlash
  await run("9.4", async () => {
    const c = await open(""); const p = c.page; await idleAll(p);
    await openModalFor(p);
    const name = (await st(p)).cur.replace(/^cp-/, "");
    let s = await st(p); ok("9.4 bo'sh: tugma disabled, ✓ yo'q", s.subDisabled && !s.okMark, s.subText);
    await typeName(p, (await st(p)).cur); s = await st(p); ok("9.4 cp- prefiksli to'liq nom: disabled", s.subDisabled && !s.okMark, "");
    await typeName(p, name.slice(0, -1)); s = await st(p); ok("9.4 chala nom: disabled", s.subDisabled, "");
    await typeName(p, name.toUpperCase()); s = await st(p); ok("9.4 katta harf: disabled", s.subDisabled, "");
    await typeName(p, `  ${name} `); s = await st(p); ok("9.4 bo'sh joy bilan (trim) — qabul", !s.subDisabled && s.okMark, "");
    await typeName(p, name); s = await st(p); ok("9.4 to'g'ri nom: ✓ va tugma faol, matn 'Ofisni yopish'", !s.subDisabled && s.okMark && s.subText === "Ofisni yopish", s.subText);
    await p.keyboard.press("Enter"); await sleep(100);
    const f = await sent(p); ok("9.4 Enter → bitta close_office, confirm:'close', force:false", f.length === 1 && f[0].confirm === "close" && f[0].force === false && f[0].office === s.cur, JSON.stringify(f));
    return c;
  });

  // §9.5 busy
  await run("9.5", async () => {
    const c = await open(""); const p = c.page;
    const busy = await p.evaluate(() => window.__ui3.store.get().office.agents.filter((a) => a.state === "busy" || a.state === "waiting").map((a) => a.role + ":" + a.state));
    if (!busy.length) await p.evaluate(() => { const s = window.__ui3.store; const o = s.get().office; s.set({ office: { ...o, agents: o.agents.map((a, i) => (i < 2 ? { ...a, state: "busy" } : a)) } }); });
    await openModalFor(p);
    const name = (await st(p)).cur.replace(/^cp-/, "");
    await typeName(p, name);
    let s = await st(p);
    ok("9.5 busy blok + ro'yxat + checkbox ko'rinadi", s.busyVis && /band/.test(s.busyText), `fixture busy=${busy.join(",")} | ${s.busyText.slice(0, 120)}`);
    ok("9.5 checkbox belgilanmaguncha 'Baribir yopish' faol emas", s.subDisabled && s.subText === "Baribir yopish", s.subText);
    await p.check(".co-closeoffice input[type=checkbox]"); s = await st(p);
    ok("9.5 checkbox → faol", !s.subDisabled, "");
    await p.screenshot({ path: `${SHOTS}/9.5-busy.png` });
    await p.click(".co-closeoffice button[type=submit]"); await sleep(100);
    const f = await sent(p); ok("9.5 kadrda force:true", f.length === 1 && f[0].force === true, JSON.stringify(f));
    return c;
  });

  // §9.6 modal ochiq turganda busy bo'lib qolsa
  await run("9.6", async () => {
    const c = await open(""); const p = c.page; await idleAll(p);
    await openModalFor(p); const name = (await st(p)).cur.replace(/^cp-/, ""); await typeName(p, name);
    let s = await st(p); const before = !s.subDisabled && !s.busyVis;
    await p.evaluate(() => { const s = window.__ui3.store; const o = s.get().office; s.set({ office: { ...o, agents: o.agents.map((a, i) => (i === 0 ? { ...a, state: "busy" } : a)) } }); });
    await sleep(150); s = await st(p);
    ok("9.6 busy paydo bo'ldi: blok chiqadi, tugma faolligini yo'qotadi", before && s.busyVis && s.subDisabled, `before=${before} busy=${s.busyVis} dis=${s.subDisabled}`);
    await p.check(".co-closeoffice input[type=checkbox]"); s = await st(p); const en = !s.subDisabled;
    await p.evaluate(() => { const s = window.__ui3.store; const o = s.get().office; s.set({ office: { ...o, agents: o.agents.map((a, i) => (i === 1 ? { ...a, state: "waiting" } : a)) } }); });
    await sleep(150); s = await st(p);
    ok("9.6 YANGI band xodim → rozilik qayta so'raladi (checkbox tushadi)", en && !s.forceChecked && s.subDisabled, `en=${en} checked=${s.forceChecked} dis=${s.subDisabled} | ${s.busyText.slice(0, 80)}`);
    return c;
  });

  // §9.7 pending
  await run("9.7", async () => {
    const c = await open("close=hang"); const p = c.page; await idleAll(p);
    await openModalFor(p); await typeName(p, (await st(p)).cur.replace(/^cp-/, ""));
    await p.click(".co-closeoffice button[type=submit]"); await sleep(1000);
    let s = await st(p);
    ok("9.7 pending: tugmada spinner, 'Yopilmoqda…'", s.spin && s.subText === "Yopilmoqda…" && s.subDisabled, s.subText);
    ok("9.7 pending: input/cancel disabled", s.inputDisabled && s.cancelDisabled, "");
    ok("9.7 pending: tabda spinner", s.tabSpin.includes(s.cur), JSON.stringify(s.tabSpin));
    await p.screenshot({ path: `${SHOTS}/9.7-pending.png` });
    await p.keyboard.press("Escape"); await p.mouse.click(5, 450); await sleep(200); s = await st(p);
    ok("9.7 pending: Esc va scrim ishlamaydi", s.modalOpen, "");
    const composer = await p.evaluate(() => { window.__ui3.actions.openAgent(window.__ui3.store.get().office.agents[0].role); return new Promise((r) => setTimeout(() => { const ta = document.querySelector(".co-sheet textarea"); r(ta ? { dis: ta.disabled, ph: ta.placeholder } : null); }, 400)); });
    ok("9.7 yopilayotgan ofis composer'i disabled ('Ofis yopilmoqda')", !composer || (composer.dis && /yopilmoqda/.test(composer.ph)), JSON.stringify(composer));
    // klient 25 s timeout
    await sleep(25000); s = await st(p);
    ok("9.7/9.9 klient 25 s timeout → timeout matni, 'Qayta urinish', tab spinneri yo'q", s.err === "Javob o'z vaqtida kelmadi. Yopilgan bo'lsa tab o'zi yo'qoladi." && s.subText === "Qayta urinish" && !s.tabSpin.length && !s.subDisabled, `${s.err} | ${s.subText} | spin=${s.tabSpin}`);
    return c;
  });

  // §9.8 ok
  await run("9.8", async () => {
    const c = await open("close=ok"); const p = c.page; await idleAll(p);
    const cur0 = (await st(p)).cur;
    await openModalFor(p); await typeName(p, cur0.replace(/^cp-/, ""));
    await p.click(".co-closeoffice button[type=submit]"); await sleep(700 + 1500 + 200);
    let s = await st(p);
    ok("9.8 ok: modal yopiladi, toast 'yopildi' + qayerga o'tilgani", !s.modalOpen && s.toasts.some((t) => t.includes(`${cur0.replace(/^cp-/, "")} yopildi`) && /ofisiga o'tdingiz/.test(t)), JSON.stringify(s.toasts));
    await sleep(1000); s = await st(p);
    ok("9.8 ok: tab yo'qoladi, boshqa ofis ochiladi", !s.tabs.includes(cur0) && s.cur && s.cur !== cur0, `cur=${s.cur} tabs=${s.tabs.length}`);
    const nameInToast = s.toasts.find((t) => /o'tdingiz/.test(t)) || "";
    ok("9.8 toast'dagi ofis = haqiqatda ochilgan ofis", nameInToast.includes(`${s.cur.replace(/^cp-/, "")} ofisiga`), `${nameInToast} | cur=${s.cur}`);
    ok("9.8 'yopildi' toast'i takrorlanmaydi", s.toasts.filter((t) => t.includes("yopildi")).length === 1, JSON.stringify(s.toasts));
    await p.screenshot({ path: `${SHOTS}/9.8-ok.png` });
    // boshqa (faol emas) ofisni yopish — meta "Qayta ochish"
    const other = s.tabs.find((x) => x !== s.cur && x !== "cp-javlonbek" && x !== "cp-claude-office");
    const cur0Next = s.cur;
    await openModalFor(p, other); await typeName(p, other.replace(/^cp-/, ""));
    await p.click(".co-closeoffice button[type=submit]");
    for (let i = 0; i < 16; i++) { await sleep(500); s = await st(p); if (s.toasts.some((t) => t.includes("Qayta ochish")) && !s.tabs.includes(other)) break; }
    const curBefore = cur0Next;
    ok("9.8 faol bo'lmagan ofis: toast meta 'Qayta ochish — «Ofis ochish»', joriy ofis o'zgarmaydi", s.toasts.some((t) => t.includes(`${other.replace(/^cp-/, "")} yopildi`) && t.includes("Qayta ochish")) && !s.tabs.includes(other) && s.cur === curBefore, JSON.stringify(s.toasts.slice(-1)) + ` cur=${s.cur} other=${other}`);
    return c;
  });

  // §9.9 xatolar
  const ERRS = {
    busy: null,
    refused: ["Bu ofisni UI'dan yopib bo'lmaydi.", true],
    personal: ["Shaxsiy ofis — UI'dan yopilmaydi", true],
    failed: ["Ofisni yopib bo'lmadi. Terminalda tekshiring:", false, "Qayta urinish"],
    timeout: ["Javob o'z vaqtida kelmadi. Yopilgan bo'lsa tab o'zi yo'qoladi.", false, "Qayta urinish"],
    "busy-request": ["Boshqa yopish so'rovi bajarilyapti — tugashini kuting.", false, "Ofisni yopish"],
  };
  for (const [mode, exp] of Object.entries(ERRS)) {
    await run(`9.9-${mode}`, async () => {
      const c = await open(`close=${mode}`); const p = c.page; await idleAll(p);
      await openModalFor(p); const nm = (await st(p)).cur.replace(/^cp-/, ""); await typeName(p, nm);
      await p.click(".co-closeoffice button[type=submit]"); await sleep(700 + 1500 + 300);
      const s = await st(p);
      if (mode === "busy") {
        ok("9.9 busy (server ro'yxati): modal ochiq, blok, checkbox belgilanmagan, fokus checkbox'da, nom saqlangan", s.modalOpen && s.busyVis && !s.forceChecked && /checkbox/.test(s.active) && s.subText === "Baribir yopish" && !s.tabSpin.length,
          `${s.busyText.slice(0, 90)} | active=${s.active} | spin=${s.tabSpin}`);
        const val = await p.inputValue(".co-closeoffice input.co-input");
        ok("9.9 busy: yozilgan nom saqlanadi", val === nm, val);
        await p.screenshot({ path: `${SHOTS}/9.9-busy.png` });
        // 1 s dan keyin (agents yangilanishi) blok yo'qolmasligi kerak — server busy ro'yxati
        await p.evaluate(() => { const s = window.__ui3.store; const o = s.get().office; s.set({ office: { ...o, agents: o.agents.map((a) => ({ ...a })) } }); });
        await sleep(200); const s2 = await st(p);
        ok("9.9 busy: keyingi state (agents yangilandi, hammasi idle) — server busy bloki saqlanadimi", s2.busyVis && s2.subText === "Baribir yopish", `busyVis=${s2.busyVis} sub=${s2.subText}`);
        return c;
      }
      const [msg, dis, btn] = exp;
      ok(`9.9 ${mode}: modal ichida matn (role=alert)`, s.modalOpen && s.err === msg && s.errRole === "alert", `${s.err}`);
      ok(`9.9 ${mode}: tugma ${dis ? "faol emas" : `faol, '${btn}'`}`, dis ? s.subDisabled : !s.subDisabled && s.subText === btn, `${s.subDisabled} ${s.subText}`);
      ok(`9.9 ${mode}: tab spinneri yo'q, toast yo'q`, !s.tabSpin.length && !s.toasts.some((t) => t.includes(msg)), `${s.tabSpin} ${JSON.stringify(s.toasts)}`);
      if (mode === "failed") ok("9.9 failed: mono buyruq + nusxa tugmasi", s.cmdVis && (await p.textContent(".co-codecopy")).includes(`cpanel-office close ${s.cur}`), "");
      if (dis) { await typeName(p, nm + "x"); await typeName(p, nm); const s3 = await st(p); ok(`9.9 ${mode}: nomni qayta yozsa ham tugma faol emas`, s3.subDisabled, ""); }
      await p.screenshot({ path: `${SHOTS}/9.9-${mode}.png` });
      return c;
    });
  }
  await run("9.9-unknown", async () => {
    const c = await open("close=unknown"); const p = c.page; await idleAll(p);
    await openModalFor(p); await typeName(p, (await st(p)).cur.replace(/^cp-/, ""));
    await p.click(".co-closeoffice button[type=submit]"); await sleep(1100); const s = await st(p);
    ok("9.9 unknown: modal yopiladi, info toast 'Ofis allaqachon yopilgan'", !s.modalOpen && s.toasts.some((t) => t.includes("Ofis allaqachon yopilgan")) && !s.tabSpin.length, JSON.stringify(s.toasts));
    return c;
  });
  await run("9.9-guest", async () => {
    const c = await open("close=guest"); const p = c.page; await idleAll(p);
    await openModalFor(p); await typeName(p, (await st(p)).cur.replace(/^cp-/, ""));
    await p.click(".co-closeoffice button[type=submit]"); await sleep(1100); const s = await st(p);
    ok("9.9 err guest: UI'da xato/toast yo'q, pending tugaydi", s.modalOpen && !s.err && !s.spin && !s.tabSpin.length && !s.toasts.length, JSON.stringify(s));
    return c;
  });
  await run("9.9-conn", async () => {
    const c = await open("close=conn-drop"); const p = c.page; await idleAll(p);
    await openModalFor(p); await typeName(p, (await st(p)).cur.replace(/^cp-/, ""));
    await p.click(".co-closeoffice button[type=submit]"); await sleep(700 + 1500 + 300);
    let s = await st(p);
    ok("9.9 aloqa uzildi: matn, tugma disabled, tab spinneri yo'q", s.err === "Aloqa uzildi — natija noma'lum. Ulangach tablarni tekshiring." && s.subDisabled && !s.tabSpin.length && s.conn !== "open", `${s.err} dis=${s.subDisabled} conn=${s.conn}`);
    await sleep(3300); s = await st(p);
    ok("9.9 aloqa tiklandi: tugma yana faol", s.conn === "open" && !s.subDisabled, `conn=${s.conn} dis=${s.subDisabled} err=${s.err}`);
    return c;
  });
  // aloqa yo'q paytida yuborish
  await run("9.9-offline", async () => {
    const c = await open("close=ok"); const p = c.page; await idleAll(p);
    await openModalFor(p); await typeName(p, (await st(p)).cur.replace(/^cp-/, ""));
    await p.evaluate(() => window.__ui3.store.set({ conn: "closed" })); await sleep(100);
    const s = await st(p); const ttl = await p.getAttribute(".co-closeoffice button[type=submit]", "title");
    ok("9.9 aloqa yo'q: tugma disabled + izoh (title)", s.subDisabled && !!ttl, ttl);
    return c;
  });

  // boshqa klient yopdi (modal ochiq, pending emas)
  await run("9.x-other", async () => {
    const c = await open(""); const p = c.page; await idleAll(p);
    await openModalFor(p); const cur = (await st(p)).cur;
    await p.evaluate((o) => { const ws = window.__ui3.ws; ws.emit("office-closing", { office: o, state: "closing" }); setTimeout(() => ws.emit("office-closing", { office: o, state: "closed" }), 300); }, cur);
    await sleep(150); let s = await st(p);
    const spinDuring = s.tabSpin.includes(cur);
    await sleep(500); s = await st(p);
    ok("boshqa klient yopdi: tab spinneri, modal yopiladi, info toast '{nom} ofisi yopildi'", spinDuring && !s.modalOpen && s.toasts.some((t) => t.includes(`${cur.replace(/^cp-/, "")} ofisi yopildi`)), `spin=${spinDuring} modal=${s.modalOpen} ${JSON.stringify(s.toasts)}`);
    await p.evaluate((o) => { const st = window.__ui3.store; st.set({ offices: st.get().offices.filter((x) => x !== o) }); }, cur); await sleep(200); s = await st(p);
    ok("boshqa klient yopdi: offices'dan chiqqanda ikkinchi toast yo'q", s.toasts.filter((t) => t.includes("yopildi")).length === 1, JSON.stringify(s.toasts));
    return c;
  });

  // §9.10 self va personal
  await run("9.10", async () => {
    const c = await open(""); const p = c.page;
    await p.click('.co-tab[data-sess="cp-claude-office"]', { button: "right" }); await p.click(".co-menu__item"); await sleep(150);
    let s = await st(p); ok("9.10 cp-claude-office: shu-jamoa bloki", s.modalOpen && s.selfVis, "");
    await p.screenshot({ path: `${SHOTS}/9.10-self.png` });
    await p.keyboard.press("Escape"); await sleep(100);
    await p.click('.co-tab[data-sess="cp-javlonbek"]', { button: "right" }); await sleep(150);
    s = await st(p); ok("9.10 cp-javlonbek: band aria-disabled + izoh", s.menuOpen && s.itemDisabled === "true" && s.noteVis, `${s.itemDisabled} note=${s.noteVis}`);
    await p.screenshot({ path: `${SHOTS}/9.10-personal.png` });
    await p.click(".co-menu__item", { force: true }); await p.keyboard.press("Enter"); await sleep(150); s = await st(p);
    ok("9.10 cp-javlonbek: bosish/Enter modal ochmaydi, hech narsa yuborilmaydi", !s.modalOpen && (await sent(p)).length === 0, `${s.modalOpen}`);
    return c;
  });

  // §9.11 390px
  await run("9.11", async () => {
    const c = await open("", { width: 390, height: 844 }); const p = c.page; await idleAll(p);
    const m0 = await p.evaluate(() => { const b = document.querySelector(".co-topbar__more"); const r = b && b.getBoundingClientRect(); return r ? { w: r.width, h: r.height, vis: r.width > 0 } : null; });
    ok("9.11 <720: select yonida ⋯ 44×44", m0 && m0.vis && m0.w >= 44 && m0.h >= 44, JSON.stringify(m0));
    await p.click(".co-topbar__more"); await sleep(200);
    const mm = await p.evaluate(() => { const m = document.querySelector(".co-menu"); const r = m.getBoundingClientRect(); const it = m.querySelector(".co-menu__item").getBoundingClientRect(); return { l: r.left, r: r.right, vw: document.documentElement.clientWidth, itemH: it.height, sx: document.documentElement.scrollWidth }; });
    ok("9.11 menyu ekranga sig'adi, band ≥44", mm.l >= 0 && mm.r <= mm.vw && mm.itemH >= 44 && mm.sx <= mm.vw, JSON.stringify(mm));
    await p.screenshot({ path: `${SHOTS}/9.11-menu-390.png` });
    await p.click(".co-menu__item"); await sleep(200);
    await p.evaluate(() => { const s = window.__ui3.store; const o = s.get().office; s.set({ office: { ...o, agents: o.agents.map((a, i) => (i < 7 ? { ...a, state: "busy" } : a)) } }); });
    await sleep(200);
    const md = await p.evaluate(() => {
      const m = document.querySelector(".co-closeoffice"); const r = m.getBoundingClientRect(); const vw = document.documentElement.clientWidth;
      const small = [...m.querySelectorAll("button, input, label.co-check")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const lab = e.type === "checkbox" && e.closest("label"); const b = (lab || e).getBoundingClientRect(); return { c: (e.className || e.type) + (lab ? " (label:" + lab.className + ")" : ""), w: Math.round(b.width), h: Math.round(b.height) }; }).filter((x) => x.h < 44 || (x.w < 44 && x.c !== "checkbox"));
      return { l: r.left, r: r.right, top: r.top, bottom: r.bottom, vh: innerHeight, vw, sx: document.documentElement.scrollWidth, mx: m.scrollWidth > m.clientWidth, small };
    });
    ok("9.11 modal 390px ga sig'adi, gorizontal scroll yo'q", md.l >= 0 && md.r <= md.vw && md.sx <= md.vw && !md.mx, JSON.stringify({ ...md, small: undefined }));
    ok("9.11 modal bosiladigan zonalar ≥44", md.small.length === 0, JSON.stringify(md.small));
    await p.screenshot({ path: `${SHOTS}/9.11-modal-390.png` });
    return c;
  });

  // §9.12 backdrop-filter
  await run("9.12", async () => {
    const c = await open("closemodal=1"); const p = c.page;
    await sleep(300);
    const bf = await p.evaluate(() => [".co-menu", ".co-scrim", ".co-closeoffice", ".co-closeoffice *", ".co-tab__more", ".co-tabgroup", ".co-tab__spin"].flatMap((sel) => [...document.querySelectorAll(sel)]).filter((e) => { const cs = getComputedStyle(e); return (cs.backdropFilter && cs.backdropFilter !== "none") || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== "none"); }).map((e) => e.className));
    ok("9.12 yangi elementlarda backdrop-filter yo'q", bf.length === 0, JSON.stringify(bf));
    const s = await st(p); ok("9.12 &closemodal=1 harness modalni ochadi", s.modalOpen, "");
    return c;
  });

  await browser.close();
  const f = R.filter((r) => !r.pass);
  console.log(`\nJAMI ${R.length}, FAIL ${f.length}`); for (const x of f) console.log(" -", x.id, x.d);
})().catch(async (e) => { console.error("ERR", e); if (browser) await browser.close(); process.exit(1); });
