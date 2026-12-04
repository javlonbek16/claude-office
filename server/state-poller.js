// Umumiy holat poller'i: har ofis uchun bitta poll, natija shu ofis obunachilariga tarqatiladi.
// Bitta global tik (setTimeout zanjiri, ustma-ust tushmaydi): `listOffices()` bir marta, keyin faqat ko'rinadigan
// obunachisi bor ofislar uchun `fetchStates()`. Ko'rinadigan klient qolmasa tik butunlay to'xtaydi.
// Holat faqat o'zgarganda (yoki ofislar ro'yxati o'zgarganda) yuboriladi: {t:"state", offices, office}.
// Tik oralig'i moslashuvchan: kuzatilayotgan ofislardan birida agent band/kutmoqda yoki ofis "tez rejim"da
// (klient amalidan keyin fastWindow davomida) — `interval`, aks holda (hamma bo'sh/o'chiq) — `idleInterval`.
// Ichki holat (stateOf, enrich) — runtime snapshot'i: agentlar/servislar agentId/serviceId bilan, pane'siz. Klientga
// ketadigan `state.office` — wire shakli klient versiyasi bo'yicha: egasiga `wires[2|3].state` (server/protocol/v2.js,
// v3.js; index.js beradi), mehmonga guestView (v3 da `{ids: true}`). Har variant (full2|full3|guest2|guest3) o'zgarishda
// ko'pi bilan bir marta va faqat unga muhtoj klient bo'lsa quriladi.
"use strict";

// Bo'sh yoki yarim holat yuborilmaydi — oxirgi holat saqlanadi
const isState = (st) => !!st && typeof st === "object" && Array.isArray(st.agents) && st.agents.length > 0
  && st.agents.every((a) => a && typeof a === "object");

// /health uchun "olindi": manba ofis holatini qaytardi (agentlar soni muhim emas). Yuborish qoidasi — isState
const isFetched = (st) => !!st && typeof st === "object" && Array.isArray(st.agents)
  && st.agents.every((a) => a && typeof a === "object");

const errText = (err) => (err && err.message) || String(err);

// /health: oxirgi shuncha muvaffaqiyatli poll davomiyligidan p95
const POLL_WINDOW = 60;
function p95(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.ceil(0.95 * s.length) - 1];
}

function createPoller({
  source,                     // { listOffices(), fetchStates(sessList) }
  interval = 1000,            // tez tik (band agent yoki tez rejim)
  idleInterval = interval,    // sekin tik (kuzatilayotgan ofislarda hamma agent bo'sh/o'chiq)
  fastWindow = 5000,          // klient amali/kiritishidan keyin ofis shuncha vaqt tez rejimda
  inputGap = 1000,            // kiritish (klaviatura) bo'yicha kick — ofisga shu oraliqda ko'pi bilan bitta
  guestView = (s) => s,
  enrich = async () => {},    // (state, sess) — fetch'dan keyin, dedupe'dan oldin (masalan agents[i].permission)
  send = (client, str) => client.ws && client.ws.readyState === 1 && client.ws.send(str),
  warn = console.warn,
  now = Date.now,
  sourceTimeout = 30000,      // listOffices/fetchStates shundan uzoq javob bermasa — xato (kechikkan natija tashlanadi)
  guestOffices = null,        // mehmonga ruxsat etilgan ofislar (massiv/Set); null — filtr yo'q (egasi rejimi)
  guestShare = null,          // () => {enabled, offices, showBranch}|null — faqat egasi klientlariga state.guestShare (§3.6.2)
  onGuestDenied = null,       // (client, sess) — mehmon ruxsat etilmagan ofisni so'radi (guest-audit office_denied)
  wires = {},                 // wire chekkalari {2: createV2(legacy), 3: createV3()} ({state(st)}); yo'q — holat o'zgarishsiz
}) {
  // Egasi klientiga ketadigan ofis holati. Dedupe v2 JSON bo'yicha: id o'zgarmasa ham pane o'zgarsa (xodim qayta ishga
  // tushdi) v2 klient yangi holatni oladi; ichki holatdagi har o'zgarish v2 JSON'da ham ko'rinadi
  const same = (st) => st;
  const toWire = wires[2] ? (st) => wires[2].state(st) : same;
  const toWire3 = wires[3] ? (st) => wires[3].state(st) : same;
  // Mehmon faqat ruxsat etilgan ofislarni ko'radi va ularga o'tadi; boshqa ofis nomi mehmonga hech qachon ketmaydi
  const allowG = guestOffices == null ? null : new Set(guestOffices);
  const guestOk = (client, sess) => !client.guest || !allowG || allowG.has(sess);
  let guestList = null;        // { key: officesJson, json } — mehmonga ketadigan ofislar ro'yxati (kesh)
  const guestOfficesJson = () => {
    if (!guestList || guestList.key !== officesJson) {
      guestList = { key: officesJson, json: JSON.stringify((offices || []).filter((s) => allowG.has(s))) };
    }
    return guestList.json;
  };
  // Klient uchun standart ofis: mehmonga — birinchi ruxsat etilgan mavjud ofis, aks holda offices[0]
  const defaultOffice = (client) => (offices && offices.find((s) => guestOk(client, s))) || null;
  let emptyStreak = 0;          // ketma-ket bo'sh ro'yxatlar (ofislar bor bo'lgan holatda)
  const EMPTY_CONFIRM = 3;
  let offices = null;          // oxirgi ofislar ro'yxati (null — hali olinmagan)
  let officesJson = "[]";
  let shareJson = "null";      // egasiga ketadigan guestShare (JSON); mehmonga hech qachon
  const entries = new Map();   // sess -> { subs, lastJson, lastState, json3, guestJson, guestJson3, fails, at, msg }
  const clients = new Set();
  const pending = new Set();   // holat yuborilishi kerak bo'lgan klientlar (yangi obuna, ofis almashgan)
  let chain = Promise.resolve();
  let running = false;
  let timer = null;
  let loopGen = 0;
  let polls = 0;
  let kicks = 0;
  let listFails = 0;           // listOffices ketma-ket xatolari
  let pollFails = 0;           // kutilmagan poll xatolari (ketma-ket)
  let lastOkAt = null;         // oxirgi muvaffaqiyatli poll vaqti (/health); null — hali bo'lmagan
  let okFails = 0;             // ketma-ket muvaffaqiyatsiz poll'lar (/health)
  const pollMs = [];           // oxirgi POLL_WINDOW ta muvaffaqiyatli poll davomiyligi, ms (/health: lastPollMs, p95)
  let runningSince = 0;        // tik sikli ishga tushgan vaqt (/health: eskirish shundan hisoblanadi)
  let tickAt = 0;              // joriy tik boshlangan vaqt (taymerni qayta rejalash uchun)
  let tickDelay = interval;    // rejalangan taymerning oralig'i
  const fastUntil = new Map(); // sess -> tez rejim tugash vaqti
  const inputKickAt = new Map(); // sess -> kiritish bo'yicha oxirgi kick vaqti

  // Manba chaqiruvi: throw ham, timeout ham reject bo'ladi
  function guard(label, fn) {
    let t;
    const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label}: timeout`)), sourceTimeout); });
    return Promise.race([Promise.resolve().then(fn), timeout]).finally(() => clearTimeout(t));
  }

  function failed(e, sess, why) {
    e.fails++;
    if (e.fails === 3) warn(`state-poller: ${sess} holati ketma-ket 3 marta olinmadi${why ? ` (${errText(why)})` : ""} — oxirgi holat saqlanmoqda`, { office: sess });
  }

  function entry(sess) {
    let e = entries.get(sess);
    if (!e) entries.set(sess, (e = { subs: new Set(), lastJson: "", lastState: null, json3: null, guestJson: null, guestJson3: null, fails: 0, at: 0, msg: null }));
    return e;
  }

  function place(client, sess) {
    if (sess && !guestOk(client, sess)) sess = defaultOffice(client);
    const old = client.office && entries.get(client.office);
    if (old) old.subs.delete(client);
    client.office = sess || null;
    if (sess && offices && offices.includes(sess)) entry(sess).subs.add(client);
  }

  // Klientga ketadigan tayyor xabar; ro'yxat hali yo'q bo'lsa null.
  // Ofis holati olinmagan bo'lsa ham ro'yxat yuboriladi (office:null) — klient boshqa ofisga o'ta olsin
  function message(client) {
    if (!offices) return null;
    const list = client.guest && allowG ? guestOfficesJson() : officesJson;
    // guestShare faqat egasi klientiga (mehmon xabarida maydon umuman yo'q)
    const share = !client.guest && guestShare ? `,"guestShare":${shareJson}` : "";
    const none = `{"t":"state","offices":${list},"office":null${share}}`;
    if (!client.office || !guestOk(client, client.office)) return none;
    const e = entries.get(client.office);
    if (!e || !e.lastState) return e && e.fails > 0 ? none : null;
    const mkey = `${officesJson}|${shareJson}`;
    if (!e.msg || e.msg.key !== mkey) e.msg = { key: mkey, full2: null, full3: null, guest2: null, guest3: null };
    const v3 = client.v >= 3;
    const kind = (client.guest ? "guest" : "full") + (v3 ? "3" : "2");
    if (!e.msg[kind]) {
      // har variant (guestView ham) o'zgarishda bir marta hisoblanadi
      const slot = client.guest ? (v3 ? "guestJson3" : "guestJson") : v3 ? "json3" : null;
      if (slot && e[slot] == null) {
        try {
          e[slot] = JSON.stringify(!client.guest ? toWire3(e.lastState) : v3 ? guestView(e.lastState, { ids: true }) : guestView(e.lastState));
        } catch (err) {
          warn(`state-poller: ${client.guest ? "guestView" : "v3"} ${client.office}: ${errText(err)}`);
          return null;
        }
      }
      e.msg[kind] = `{"t":"state","offices":${list},"office":${slot ? e[slot] : e.lastJson}${share}}`;
    }
    return e.msg[kind];
  }

  function sendState(client) {
    const msg = message(client);
    if (msg == null) return false;
    pending.delete(client);
    // bitta klientning xatosi boshqalarga yuborishni to'xtatmasin
    try { send(client, msg); } catch (err) { warn(`state-poller: send: ${errText(err)}`); }
    return true;
  }

  // true — muvaffaqiyatli poll (/health): so'ralgan ofislardan kamida bittasining holati olindi (0 agentli ham —
  // u yuborilmaydi, lekin manba ishlayapti), ofis so'ralmagan bo'lsa — ofislar ro'yxati olindi (EMPTY_CONFIRM'dan oldin)
  async function poll({ full = false, extra = [] } = {}) {
    polls++;
    let list = null, listErr = null;
    try { list = await guard("listOffices", () => source.listOffices()); } catch (err) { listErr = err; }
    const listOk = Array.isArray(list);
    if (Array.isArray(list)) {
      list = list.filter((s) => typeof s === "string" && s);
      listFails = 0;
    } else if (++listFails === 3) {
      warn(`state-poller: ofislar ro'yxati ketma-ket 3 marta olinmadi${listErr ? ` (${errText(listErr)})` : ""} — oxirgi ro'yxat saqlanmoqda`);
    }
    // Ofislar bor edi, birdan bo'sh ro'yxat — vaqtinchalik xato bo'lishi mumkin: ketma-ket 3 marta bo'lsagina qabul
    if (Array.isArray(list) && !list.length && offices && offices.length) {
      emptyStreak++;
      if (emptyStreak < EMPTY_CONFIRM) list = null;
    } else emptyStreak = 0;
    let officesChanged = false;
    let guestListChanged = false; // mehmonga ko'rinadigan (filtrlangan) ro'yxat o'zgardimi
    if (Array.isArray(list)) {
      const j = JSON.stringify(list);
      if (offices === null || j !== officesJson) {
        const prevGuest = allowG && offices ? guestOfficesJson() : null;
        officesChanged = true;
        offices = list;
        officesJson = j;
        for (const sess of [...entries.keys()]) if (!offices.includes(sess)) entries.delete(sess);
        for (const sess of [...inputKickAt.keys()]) if (!offices.includes(sess)) inputKickAt.delete(sess);
        guestListChanged = !allowG || guestOfficesJson() !== prevGuest;
      }
    }
    if (!offices) return false; // ro'yxat hali olinmagan (timeout) — keyingi tikda
    // guestShare (fayl, mtime keshi) o'zgarsa — faqat egasi klientlariga qayta yuboriladi
    let shareChanged = false;
    if (guestShare) {
      let j = shareJson;
      try { j = JSON.stringify(guestShare() || null); } catch (err) { warn(`state-poller: guestShare: ${errText(err)}`); }
      if (j !== shareJson) { shareJson = j; shareChanged = true; }
    }
    // Yo'q ofisdagi (yoki ofissiz) klientlar offices[0] ga o'tadi
    for (const c of clients) {
      if (c.office && offices.includes(c.office)) {
        entry(c.office).subs.add(c);
      } else {
        const to = defaultOffice(c);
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
    let got = 0;
    if (want.size) {
      // fetchStates throw/timeout yoki Map bo'lmagan natija — so'ralgan ofislarning hammasi uchun xato
      let fetched = null, why = null;
      try { fetched = await guard("fetchStates", () => source.fetchStates([...want])); } catch (err) { why = err; }
      if (!(fetched instanceof Map)) fetched = new Map();
      await Promise.all([...want].map(async (s) => {
        const e = entries.get(s);
        if (!e) return;
        const st = fetched.get(s);
        let j = null, err2 = why;
        if (isFetched(st)) got++;
        if (isState(st)) {
          if (!Array.isArray(st.services)) st.services = [];
          try { await enrich(st, s); } catch (err) { warn(`state-poller: enrich ${s}: ${errText(err)}`, { office: s }); }
          try { if (isState(st)) j = JSON.stringify(toWire(st)); } catch (err) { err2 = err; }
        }
        if (j == null) return failed(e, s, err2);
        e.fails = 0;
        e.at = now();
        if (j !== e.lastJson) {
          e.lastJson = j;
          e.lastState = st;
          e.json3 = null;
          e.guestJson = null;
          e.guestJson3 = null;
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
      const ok = offices.find((s) => s !== c.office && guestOk(c, s) && entries.get(s) && entries.get(s).lastState);
      const untried = offices.find((s) => s !== c.office && guestOk(c, s) && !(entries.get(s) && entries.get(s).fails > 0));
      const to = ok || untried;
      if (to) {
        place(c, to);
        pending.add(c);
        if (!ok) enqueue({ extra: [to] });
      }
    }

    for (const c of clients) {
      if (!c.visible) continue;
      // mehmon: faqat o'ziga ko'rinadigan ro'yxat o'zgarsa (boshqa ofislar ochilishi/yopilishi vaqt signali bermasin)
      const listChanged = officesChanged && (!c.guest || guestListChanged);
      if (listChanged || (shareChanged && !c.guest) || pending.has(c) || (c.office && changed.has(c.office))) sendState(c);
    }
    return want.size ? got > 0 : listOk;
  }

  function record(ok, ms) {
    if (ok) {
      lastOkAt = now();
      okFails = 0;
      pollMs.push(ms);
      if (pollMs.length > POLL_WINDOW) pollMs.shift();
    } else okFails++;
  }

  // Poll'lar navbat bilan (bir vaqtda bittadan). Kutilmagan xato — ketma-ket 3-sida bitta warn
  function enqueue(opts) {
    let t0 = 0;
    const p = chain.then(() => {
      t0 = now();
      return poll(opts);
    }).then((ok) => {
      pollFails = 0;
      record(ok, now() - t0);
    }, (err) => {
      record(false);
      if (++pollFails === 3) warn(`state-poller: ${errText(err)}`);
    });
    chain = p;
    return p;
  }

  const hasVisible = () => {
    for (const c of clients) if (c.visible) return true;
    return false;
  };

  const ACTIVE = new Set(["busy", "waiting"]);
  const isActive = (st) => !!st && Array.isArray(st.agents) && st.agents.some((a) => a && ACTIVE.has(a.state));

  // Keyingi tik oralig'i: ko'rinadigan klientlar ofislaridan biri band yoki tez rejimda bo'lsa — interval
  function nextDelay() {
    const t = now();
    for (const [s, until] of fastUntil) if (until <= t) fastUntil.delete(s);
    for (const c of clients) {
      if (!c.visible || !c.office) continue;
      if (fastUntil.has(c.office)) return interval;
      const e = entries.get(c.office);
      if (e && isActive(e.lastState)) return interval;
    }
    return idleInterval;
  }

  function schedule(g) {
    tickDelay = nextDelay();
    timer = setTimeout(() => runTick(g), Math.max(0, tickDelay - (now() - tickAt)));
  }

  function ensureLoop() {
    if (running || !hasVisible()) return;
    running = true;
    runningSince = now();
    const g = ++loopGen;
    tickDelay = 0;
    timer = setTimeout(() => runTick(g), 0);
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
    tickAt = now();
    await enqueue({ full: true });
    if (g !== loopGen) return;
    if (!hasVisible()) return stopLoop();
    schedule(g);
  }

  // Taymerdan chaqiriladi: tik ichidagi xato unhandled rejection bo'lmaydi, sikl to'xtab qolmaydi
  function runTick(g) {
    tick(g).catch((err) => {
      warn(`state-poller: tick: ${errText(err)}`);
      if (g === loopGen && running && !timer) timer = setTimeout(() => runTick(g), interval);
    });
  }

  function kick(sess) {
    kicks++;
    return enqueue({ full: false, extra: sess ? [sess] : [] });
  }

  // Ofisni tez rejimga o'tkazadi; sekin tik taymeri kutilayotgan bo'lsa — tez oraliqqa qayta rejalanadi
  function boost(sess) {
    if (!sess) return;
    fastUntil.set(sess, now() + fastWindow);
    if (running && timer && tickDelay > interval) {
      clearTimeout(timer);
      const g = loopGen;
      tickDelay = interval;
      timer = setTimeout(() => runTick(g), Math.max(0, interval - (now() - tickAt)));
    }
  }

  // Klient amali (topshiriq, model, ofis ochish, ruxsat javobi, uyg'otish tugashi): darhol poll + tez rejim
  function activity(sess) {
    boost(sess);
    return kick(sess);
  }

  // Klaviatura: har tugmada poll emas — tez rejim va ofisga inputGap ichida ko'pi bilan bitta kick
  function input(sess) {
    if (!sess) return Promise.resolve();
    boost(sess);
    const t = now();
    const last = inputKickAt.get(sess);
    if (last !== undefined && t - last < inputGap) return Promise.resolve();
    inputKickAt.set(sess, t);
    return kick(sess);
  }

  // Ko'rinadigan klientga oxirgi holat darhol; holat yo'q yoki eskirgan bo'lsa darhol poll
  function refresh(client) {
    pending.add(client);
    if (!client.visible) return Promise.resolve();
    const known = !!offices && (!client.office || offices.includes(client.office));
    const e = client.office && entries.get(client.office);
    if (known) sendState(client);
    const fresh = known && (!client.office || (e && e.lastState && now() - e.at < Math.max(tickDelay, interval) * 2));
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
    if (sess && onGuestDenied && !guestOk(client, sess)) {
      try { onGuestDenied(client, sess); } catch {}
    }
    place(client, sess || defaultOffice(client));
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

  return {
    subscribe, unsubscribe, setVisible, kick, activity, input, stateOf, refresh,
    offices: () => offices || [],
    subscribers: (sess) => {
      const e = entries.get(sess);
      return e ? e.subs.size : 0;
    },
    isRunning: () => running,
    stats: () => ({ running, polls, kicks, clients: clients.size, delay: tickDelay }),
    // /health uchun: staleMs — sikl ishlayotganda oxirgi muvaffaqiyatli poll'dan (yoki sikl boshidan, qaysi
    // keyinroq bo'lsa) o'tgan vaqt; sikl to'xtagan bo'lsa 0 (obunachi yo'q — kutish atayin)
    health: () => {
      const t = now();
      let subscribers = 0;
      for (const c of clients) if (c.visible) subscribers++;
      return {
        running, subscribers, lastOkAgoMs: lastOkAt == null ? null : t - lastOkAt, consecutiveFails: okFails,
        intervalMs: tickDelay || interval, lastPollMs: pollMs.length ? pollMs[pollMs.length - 1] : null,
        pollMsP95: p95(pollMs), staleMs: running ? t - Math.max(lastOkAt == null ? -Infinity : lastOkAt, runningSince) : 0,
      };
    },
    stop: stopLoop,
  };
}

module.exports = { createPoller, isState, p95, POLL_WINDOW };
