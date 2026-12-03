// Umumiy holat poller'i: har ofis uchun bitta poll, natija shu ofis obunachilariga tarqatiladi.
// Bitta global tik (setTimeout zanjiri, ustma-ust tushmaydi): `listOffices()` bir marta, keyin faqat ko'rinadigan
// obunachisi bor ofislar uchun `fetchStates()`. Ko'rinadigan klient qolmasa tik butunlay to'xtaydi.
// Holat faqat o'zgarganda (yoki ofislar ro'yxati o'zgarganda) yuboriladi: {t:"state", offices, office}.
"use strict";

// Holatdagi barcha pane'lar (agentlar + servislar) — amallar uchun pane tekshiruvi shunga tayanadi
function panesOf(state) {
  const out = new Set();
  if (!state) return out;
  for (const a of state.agents || []) if (a && a.pane) out.add(a.pane);
  for (const x of state.services || []) if (x && x.pane) out.add(x.pane);
  return out;
}

// Bo'sh yoki yarim holat yuborilmaydi — oxirgi holat saqlanadi
const isState = (st) => !!st && typeof st === "object" && Array.isArray(st.agents) && st.agents.length > 0;

function createPoller({
  source,                     // { listOffices(), fetchStates(sessList) }
  interval = 1000,
  guestView = (s) => s,
  enrich = async () => {},    // (state, sess) — fetch'dan keyin, dedupe'dan oldin (masalan agents[i].permission)
  send = (client, str) => client.ws && client.ws.readyState === 1 && client.ws.send(str),
  warn = console.warn,
  now = Date.now,
}) {
  let emptyStreak = 0;          // ketma-ket bo'sh ro'yxatlar (ofislar bor bo'lgan holatda)
  const EMPTY_CONFIRM = 3;
  let offices = null;          // oxirgi ofislar ro'yxati (null — hali olinmagan)
  let officesJson = "[]";
  const entries = new Map();   // sess -> { subs, lastJson, lastState, guestJson, fails, at, msg }
  const clients = new Set();
  const pending = new Set();   // holat yuborilishi kerak bo'lgan klientlar (yangi obuna, ofis almashgan)
  let chain = Promise.resolve();
  let running = false;
  let timer = null;
  let loopGen = 0;
  let polls = 0;

  function entry(sess) {
    let e = entries.get(sess);
    if (!e) entries.set(sess, (e = { subs: new Set(), lastJson: "", lastState: null, guestJson: null, fails: 0, at: 0, msg: null }));
    return e;
  }

  function place(client, sess) {
    const old = client.office && entries.get(client.office);
    if (old) old.subs.delete(client);
    client.office = sess || null;
    if (sess && offices && offices.includes(sess)) entry(sess).subs.add(client);
  }

  // Klientga ketadigan tayyor xabar; ro'yxat hali yo'q bo'lsa null.
  // Ofis holati olinmagan bo'lsa ham ro'yxat yuboriladi (office:null) — klient boshqa ofisga o'ta olsin
  function message(client) {
    if (!offices) return null;
    const none = `{"t":"state","offices":${officesJson},"office":null}`;
    if (!client.office) return none;
    const e = entries.get(client.office);
    if (!e || !e.lastState) return e && e.fails > 0 ? none : null;
    if (!e.msg || e.msg.key !== officesJson) e.msg = { key: officesJson, full: null, guest: null };
    const kind = client.guest ? "guest" : "full";
    if (!e.msg[kind]) {
      // guestView har o'zgarishda bir marta hisoblanadi
      if (client.guest && e.guestJson == null) e.guestJson = JSON.stringify(guestView(e.lastState));
      e.msg[kind] = `{"t":"state","offices":${officesJson},"office":${client.guest ? e.guestJson : e.lastJson}}`;
    }
    return e.msg[kind];
  }

  function sendState(client) {
    const msg = message(client);
    if (msg == null) return false;
    pending.delete(client);
    send(client, msg);
    return true;
  }

  async function poll({ full = false, extra = [] } = {}) {
    polls++;
    let list = await source.listOffices();
    // Ofislar bor edi, birdan bo'sh ro'yxat — vaqtinchalik xato bo'lishi mumkin: ketma-ket 3 marta bo'lsagina qabul
    if (Array.isArray(list) && !list.length && offices && offices.length) {
      emptyStreak++;
      if (emptyStreak < EMPTY_CONFIRM) list = null;
    } else emptyStreak = 0;
    let officesChanged = false;
    if (Array.isArray(list)) {
      const j = JSON.stringify(list);
      if (offices === null || j !== officesJson) {
        officesChanged = true;
        offices = list;
        officesJson = j;
        for (const sess of [...entries.keys()]) if (!offices.includes(sess)) entries.delete(sess);
      }
    }
    if (!offices) return; // ro'yxat hali olinmagan (timeout) — keyingi tikda
    // Yo'q ofisdagi (yoki ofissiz) klientlar offices[0] ga o'tadi
    for (const c of clients) {
      if (c.office && offices.includes(c.office)) {
        entry(c.office).subs.add(c);
      } else {
        const to = offices[0] || null;
        if (c.office !== to) {
          place(c, to);
          pending.add(c);
        }
      }
    }

    const want = new Set(extra.filter((s) => s && offices.includes(s)));
    for (const c of clients) {
      if (!c.visible || !c.office) continue;
      const e = entries.get(c.office);
      if (full || (pending.has(c) && !(e && e.lastState))) want.add(c.office);
    }

    const changed = new Set();
    if (want.size) {
      const fetched = await source.fetchStates([...want]);
      await Promise.all([...want].map(async (s) => {
        const e = entries.get(s);
        if (!e) return;
        const st = fetched.get(s);
        if (isState(st)) {
          try { await enrich(st, s); } catch (err) { warn(`state-poller: enrich ${s}: ${err && err.message}`); }
        }
        if (!isState(st)) {
          e.fails++;
          if (e.fails === 3) warn(`state-poller: ${s} holati ketma-ket 3 marta olinmadi — oxirgi holat saqlanmoqda`);
          return;
        }
        e.fails = 0;
        e.at = now();
        const j = JSON.stringify(st);
        if (j !== e.lastJson) {
          e.lastJson = j;
          e.lastState = st;
          e.guestJson = null;
          e.msg = null;
          changed.add(s);
        }
      }));
    }

    // Ofisi avtomatik tanlangan klient: holati olinmayotgan ofisdan holati bor (yoki hali sinalmagan) keyingisiga
    for (const c of clients) {
      if (!c.visible || !c.autoOffice || !c.office) continue;
      const e = entries.get(c.office);
      if (!e || e.lastState || e.fails === 0) continue;
      const ok = offices.find((s) => s !== c.office && entries.get(s) && entries.get(s).lastState);
      const untried = offices.find((s) => s !== c.office && !(entries.get(s) && entries.get(s).fails > 0));
      const to = ok || untried;
      if (to) {
        place(c, to);
        pending.add(c);
        if (!ok) enqueue({ extra: [to] });
      }
    }

    for (const c of clients) {
      if (!c.visible) continue;
      if (officesChanged || pending.has(c) || (c.office && changed.has(c.office))) sendState(c);
    }
  }

  // Poll'lar navbat bilan (bir vaqtda bittadan)
  function enqueue(opts) {
    const p = chain.then(() => poll(opts)).catch((err) => warn(`state-poller: ${err && err.message}`));
    chain = p;
    return p;
  }

  const hasVisible = () => {
    for (const c of clients) if (c.visible) return true;
    return false;
  };

  function ensureLoop() {
    if (running || !hasVisible()) return;
    running = true;
    const g = ++loopGen;
    timer = setTimeout(() => tick(g), 0);
  }

  function stopLoop() {
    if (!running) return;
    running = false;
    loopGen++;
    clearTimeout(timer);
    timer = null;
  }

  async function tick(g) {
    timer = null;
    if (g !== loopGen) return;
    if (!hasVisible()) return stopLoop();
    const t0 = now();
    await enqueue({ full: true });
    if (g !== loopGen) return;
    if (!hasVisible()) return stopLoop();
    timer = setTimeout(() => tick(g), Math.max(0, interval - (now() - t0)));
  }

  function kick(sess) {
    return enqueue({ full: false, extra: sess ? [sess] : [] });
  }

  // Ko'rinadigan klientga oxirgi holat darhol; holat yo'q yoki eskirgan bo'lsa darhol poll
  function refresh(client) {
    pending.add(client);
    if (!client.visible) return Promise.resolve();
    const known = !!offices && (!client.office || offices.includes(client.office));
    const e = client.office && entries.get(client.office);
    if (known) sendState(client);
    const fresh = known && (!client.office || (e && e.lastState && now() - e.at < interval * 2));
    if (!running) {
      ensureLoop(); // birinchi tik darhol, shu ofisni ham oladi
      return Promise.resolve();
    }
    return fresh ? Promise.resolve() : kick(client.office);
  }

  function subscribe(client, sess) {
    clients.add(client);
    if (typeof client.visible !== "boolean") client.visible = true;
    client.autoOffice = !sess; // ofisni klient o'zi tanlamagan — holati olinmasa keyingisiga o'tadi
    place(client, sess || (offices && offices[0]) || null);
    return refresh(client);
  }

  function unsubscribe(client) {
    clients.delete(client);
    pending.delete(client);
    const e = client.office && entries.get(client.office);
    if (e) e.subs.delete(client);
    if (!hasVisible()) stopLoop();
  }

  function setVisible(client, visible) {
    client.visible = !!visible;
    if (!clients.has(client)) return Promise.resolve();
    if (visible) return refresh(client);
    if (!hasVisible()) stopLoop();
    return Promise.resolve();
  }

  const stateOf = (sess) => {
    const e = sess && entries.get(sess);
    return e ? e.lastState : null;
  };

  // Pane qaysi ofisning oxirgi holatida bor (topilmasa null)
  const findOffice = (pane) => {
    if (!pane || !offices) return null;
    for (const [sess, e] of entries) if (offices.includes(sess) && panesOf(e.lastState).has(pane)) return sess;
    return null;
  };

  return {
    subscribe, unsubscribe, setVisible, kick, stateOf, findOffice,
    allowedPanes: (sess) => panesOf(stateOf(sess)),
    offices: () => offices || [],
    subscribers: (sess) => {
      const e = entries.get(sess);
      return e ? e.subs.size : 0;
    },
    isRunning: () => running,
    stats: () => ({ running, polls, clients: clients.size }),
    stop: stopLoop,
  };
}

module.exports = { createPoller, panesOf, isState };
