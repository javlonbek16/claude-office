"use strict";
// Haqiqiy oqimlar (egasi v2, egasi v1, mehmon): server yuborgan HAR xabar schemas.cjs ga mos bo'lishi shart
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { check, SERVER, GUEST_SERVER } = require("./schemas.cjs");
const { startServer, tick } = require("./harness");
// F-5a (§6.4): server hello hammaga bir xil — v:3, caps (egasi — hammasi, mehmon — view), catalogVersion "" (R3 gacha)
const HELLO = { t: "hello", guest: false, v: 3, caps: ["view", "watch", "input", "task", "model", "permit", "open", "close", "convos"], catalogVersion: "" };
const GUEST_HELLO = { t: "hello", guest: true, v: 3, caps: ["view"], catalogVersion: "" };

// Har xabar sxemaga mos va turi ma'lum; ko'rilgan turlar to'plamini qaytaradi
function conforms(c, opts = {}) {
  const seen = new Set();
  for (const m of c.msgs) {
    const r = check("server", m, opts);
    assert.deepStrictEqual(r.errors, [], `${r.type}: ${JSON.stringify(m).slice(0, 300)}`);
    seen.add(r.type);
  }
  return seen;
}

// Testda klient yuboradigan to'g'ri xabarlar ham klient sxemasiga mos bo'lsin (sxema va testlar bir-biridan uzoqlashmasin)
const sendValid = (c, m) => {
  assert.deepStrictEqual(check("client", m).errors, [], JSON.stringify(m));
  c.send(m);
};

test("egasi v2: to'liq oqim — har xabar sxemaga mos, barcha server turlari uchraydi", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    assert.strictEqual(await c.opened, "open");
    sendValid(c, { t: "hello", v: 2 });
    const hello = await c.wait("hello");
    assert.deepStrictEqual(hello, HELLO);
    assert.strictEqual(c.msgs[0].t, "hello", "birinchi xabar — hello");
    const init = await c.wait("notifs");
    assert.strictEqual(init.initial, true);
    assert.strictEqual(init.items.length, 2);
    const st = await c.wait("state", (m) => m.office && m.office.sess === "cp-a");
    assert.deepStrictEqual(st.offices, ["cp-a", "cp-secret"], "faqat cp-* ofislar");
    assert.strictEqual(st.office.branch, "feature/secret-branch");
    const lead = st.office.agents.find((a) => a.pane === "%1");
    assert.strictEqual(lead.permission.type, "tool");
    assert.ok(Number.isInteger(lead.permission.since) && Math.abs(lead.permission.since - Date.now()) < 60000, "since — epoch ms");
    assert.deepStrictEqual(lead.helpers, [{ type: "tester", desc: "maxfiy vazifa tavsifi" }]);
    assert.ok(!("permission" in st.office.agents.find((a) => a.pane === "%3")), "dialog topilmasa maydon umuman yo'q");
    assert.strictEqual(st.guestShare, null, "guestShare fayli yo'q — null");

    // mehmonga ulashish holati: fayl yozilgach egasiga obyekt (normalize: faqat 3 maydon, noto'g'ri nomlar tashlanadi)
    await s.writeGuestShare({ enabled: true, port: 7799, offices: ["cp-a", "cp-a", "x; rm"], showBranch: false, since: "2026-12-03" });
    const shared = await c.wait("state", (m) => m.guestShare);
    assert.deepStrictEqual(shared.guestShare, { enabled: true, offices: ["cp-a"], showBranch: false });

    // ofis almashish
    sendValid(c, { t: "office", sess: "cp-secret" });
    await c.next("state", (m) => m.office && m.office.sess === "cp-secret");
    sendValid(c, { t: "office", sess: "cp-a" });
    await c.next("state", (m) => m.office && m.office.sess === "cp-a");

    // terminal ko'zgusi: watch, fit, scroll (tarix — cursor 0), input; o'lgan servis pane'i
    sendValid(c, { t: "watch", pane: "%1" });
    const scr = await c.next("screen", (m) => m.pane === "%1");
    assert.deepStrictEqual([scr.cols, scr.rows, scr.cx, scr.cy, scr.cursor, scr.dead, scr.back], [80, 24, 3, 5, 1, 0, 0]);
    sendValid(c, { t: "fit", pane: "%1", cols: 100, rows: 30 });
    sendValid(c, { t: "scroll", pane: "%1", up: true, n: 2, x: 5, y: 5 });
    const back = await c.next("screen", (m) => m.back > 0);
    assert.strictEqual(back.cursor, 0, "tarixda kursor ko'rsatilmaydi");
    sendValid(c, { t: "input", pane: "%1", data: "ls\r" });
    await tick(20);
    assert.ok(s.world.calls.some((x) => x[1] === "resize-window" && x.includes("100") && x.includes("30")));
    assert.ok(s.world.calls.some((x) => x[1] === "send-keys" && x.includes("-H") && x.includes("6c")), "input -> send-keys -H");
    sendValid(c, { t: "watch", pane: "%9" });
    const dead = await c.next("screen", (m) => m.pane === "%9");
    assert.strictEqual(dead.dead, 1);
    sendValid(c, { t: "watch", pane: null });

    // topshiriq: uxlayotgan xodim — toast; send-keys xatosi — toast ✗
    sendValid(c, { t: "task", pane: "%3", text: "testlarni yur" });
    assert.match((await c.next("toast")).text, /uyg'onyapti/);
    s.world.failSendKeys.add("%2");
    sendValid(c, { t: "task", pane: "%2", text: "x" });
    assert.match((await c.next("toast", (m) => m.text.startsWith("✗"))).text, /topshiriq yuborilmadi/);

    // model: muvaffaqiyat, sessiya yo'q, noma'lum model
    sendValid(c, { t: "model", pane: "%1", model: "sonnet" });
    assert.deepStrictEqual(await c.next("model-result"), { t: "model-result", ok: true, role: "team-lead", model: "sonnet" });
    sendValid(c, { t: "model", pane: "%3", model: "haiku" });
    const noSess = await c.next("model-result");
    assert.deepStrictEqual([noSess.ok, noSess.role], [false, "qa"]);
    c.send({ t: "model", pane: "%1", model: "gpt-9" });
    assert.deepStrictEqual(await c.next("model-result"), { t: "model-result", ok: false, role: "team-lead", err: "noma'lum model" });

    // suhbatlar va ofis ochish
    sendValid(c, { t: "convos", dir: "~/loyiha" });
    const cv = await c.next("convos");
    assert.strictEqual(cv.dir, path.join(s.tmp, "loyiha"), "dir serverda uy papkasiga nisbatan yo'lga aylanadi");
    assert.deepStrictEqual(cv.list, [{ id: "11111111-2222-4333-8444-555555555555", when: "2h", title: "Birinchi suhbat" }]);
    c.send({ t: "open", dir: s.tmp, resume: "-rf" });
    assert.deepStrictEqual(await c.next("opened"), { t: "opened", ok: false, err: "noto'g'ri suhbat id" });
    sendValid(c, { t: "open", dir: path.join(s.tmp, "yoq") });
    assert.strictEqual((await c.next("opened")).ok, false);
    sendValid(c, { t: "open", dir: s.tmp, resume: "11111111-2222-4333-8444-555555555555" });
    assert.deepStrictEqual(await c.next("opened"), { t: "opened", ok: true, err: "" });

    // ruxsat javobi: allow_always tasdiqsiz — choice, terminal-only (auto mode) — choice, eski id — stale, to'g'risi — ok
    const perm = lead.permission;
    sendValid(c, { t: "answer_permission", pane: "%1", id: perm.id, choice: "2" });
    assert.strictEqual((await c.next("permission-result")).err, "choice");
    sendValid(c, { t: "answer_permission", pane: "%1", id: perm.id, choice: "3" });
    assert.strictEqual((await c.next("permission-result")).err, "choice");
    sendValid(c, { t: "answer_permission", pane: "%1", id: "000000000000", choice: "1" });
    assert.strictEqual((await c.next("permission-result")).err, "stale");
    sendValid(c, { t: "answer_permission", pane: "%1", id: perm.id, choice: "1" });
    assert.deepStrictEqual(await c.next("permission-result"), { t: "permission-result", ok: true, pane: "%1", id: perm.id, choice: "1" });
    // dialog yopildi — kick bilan yangi state, permission maydonisiz (kick kutilmaydi: state natijadan oldin kelishi mumkin)
    await c.wait("state", (m) => m.office && m.office.sess === "cp-a" && !m.office.agents.find((a) => a.pane === "%1").permission);
    assert.ok(s.audits.length >= 4, "har urinish audit'da");

    // bildirishnomalar: v2 — notif-add (faqat yangilari), rotate — to'liq notifs
    await s.appendNotif(3);
    const add = await c.wait("notif-add");
    assert.deepStrictEqual(add.items.map((n) => n.msg), ["✓ team-lead tugatdi 3"]);
    await s.writeGuestShare("{buzilgan");
    await c.wait("state", (m) => m.guestShare === null && c.msgs.indexOf(m) > c.msgs.indexOf(shared));
    await s.rotateNotifs(7);
    const full = await c.wait("notifs", (m) => !m.initial);
    assert.deepStrictEqual([full.items.length, "initial" in full], [1, false]);

    // ofisni yopish: band ofis force'siz — busy (rollar bilan); bo'sh ofis — closing -> close-result ok -> closed,
    // ofis darhol ro'yxatdan chiqadi; tasdiqsiz kadr — javobsiz
    c.send({ t: "close_office", office: "cp-secret" });
    sendValid(c, { t: "close_office", office: "cp-a", confirm: "close" });
    assert.deepStrictEqual(await c.next("close-result"), { t: "close-result", ok: false, office: "cp-a", err: "busy", busy: ["team-lead", "coder", "qa"] });
    const from = c.msgs.length;
    sendValid(c, { t: "close_office", office: "cp-secret", confirm: "close" });
    assert.deepStrictEqual(await c.next("close-result"), { t: "close-result", ok: true, office: "cp-secret" });
    await c.wait("office-closing", (m) => m.office === "cp-secret" && m.state === "closed");
    assert.deepStrictEqual(c.msgs.slice(from).filter((m) => m.t === "office-closing" || m.t === "close-result").map((m) => m.state || m.t),
      ["closing", "close-result", "closed"]);
    await c.wait("state", (m) => c.msgs.indexOf(m) > from && m.offices.length === 1 && m.offices[0] === "cp-a" && m.office && m.office.sess === "cp-a");
    sendValid(c, { t: "close_office", office: "cp-secret", confirm: "close" });
    assert.deepStrictEqual(await c.next("close-result"), { t: "close-result", ok: false, office: "cp-secret", err: "unknown" });
    assert.deepStrictEqual(s.closeCalls(), ["ui\tclose\tcp-a", "ui\tclose\tcp-secret"], "faqat close, ofis; CPANEL_CLOSE_BY=ui");

    // ko'rinish: yashirin — keyin ko'ringanda oxirgi state darhol
    sendValid(c, { t: "visibility", hidden: true });
    await tick(10);
    sendValid(c, { t: "visibility", hidden: false });
    await c.next("state");

    const seen = conforms(c);
    assert.deepStrictEqual([...seen].sort(), Object.keys(SERVER).sort(), "barcha server xabar turlari uchradi");
  } finally {
    await s.close();
  }
});

test("egasi v1 va v2 bir vaqtda: v1 — hello'siz ishlaydi, notif-add o'rniga to'liq notifs", async () => {
  const s = await startServer();
  try {
    const v1 = s.connect(), v1h = s.connect(), v2 = s.connect();
    await Promise.all([v1.opened, v1h.opened, v2.opened]);
    // v1: hello umuman yubormaydi; v1h: hello yuboradi, lekin v < 2 yoki noto'g'ri tur
    v1h.send({ t: "hello", v: 1 });
    v1h.send({ t: "hello", v: "ikki" });
    v2.send({ t: "hello", v: 2 });
    for (const c of [v1, v1h, v2]) {
      await c.wait("state", (m) => m.office);
      assert.deepStrictEqual(c.msgs[0], HELLO, "server hello har doim bir xil (v:3)");
    }
    await s.appendNotif(3);
    // fs.watch ham o'qishi mumkin — xabar appendNotif tugashidan oldin kelishi mumkin, shuning uchun wait
    const f1 = await v1.wait("notifs", (m) => !m.initial);
    const f1h = await v1h.wait("notifs", (m) => !m.initial);
    const a2 = await v2.wait("notif-add");
    assert.deepStrictEqual(f1.items.map((n) => n.id), [1, 2, 3].map((i) => `17960174${i}.27%1`), "v1 — to'liq ro'yxat");
    assert.deepStrictEqual(f1h, f1);
    assert.strictEqual(a2.items.length, 1);
    assert.deepStrictEqual([a2.items[0].office, a2.items[0].kind, a2.items[0].key], ["cp-a", "done", "cp-a:team-lead:done"], "hook yozuviga office/kind/key qo'shiladi");

    // servis to'xtadi (running true -> false): v2 ga notif-add, v1 ga to'liq notifs (shu yozuv bilan)
    const srv = (n) => n.kind === "error" && n.service === "app";
    await s.stopService();
    const a3 = await v2.wait("notif-add", (m) => m.items.some(srv));
    assert.strictEqual(a3.items.length, 1);
    const ev = a3.items[0];
    assert.deepStrictEqual({ ...ev, id: "-", ts: 0 }, {
      id: "-", ts: 0, sess: "cp-a", office: "cp-a", role: "", service: "app", kind: "error", msg: "app to'xtadi", warn: false, key: "cp-a:app:error",
    });
    assert.ok(ev.ts > 1e9 && ev.ts < 1e11, "ts — soniyada");
    for (const c of [v1, v1h]) {
      const full = await c.wait("notifs", (m) => !m.initial && m.items.some(srv));
      assert.strictEqual(full.items.length, 4, "v1 — to'liq ro'yxat (3 hook + 1 servis)");
    }
    await v2.wait("state", (m) => m.office && m.office.services[0].running === false);
    // takror poll — to'xtab turgan servis yangi hodisa emas
    await s.poller.kick("cp-a");
    await tick(20);
    assert.strictEqual(v2.of("notif-add").filter((m) => m.items.some(srv)).length, 1);
    // ofis yopilishi: v1 klientlar ham office-closing oladi (noma'lum t — e'tiborsiz), so'rovchi close-result
    v2.send({ t: "close_office", office: "cp-secret", confirm: "close" });
    assert.strictEqual((await v2.next("close-result")).ok, true);
    for (const c of [v1, v1h]) {
      await c.wait("office-closing", (m) => m.state === "closed");
      assert.strictEqual(c.of("close-result").length, 0, "natija faqat so'rovchiga");
      await c.wait("state", (m) => m.offices.length === 1);
    }
    for (const c of [v1, v1h]) {
      conforms(c);
      assert.strictEqual(c.of("notif-add").length, 0, "v1 notif-add olmaydi");
    }
    conforms(v2);
  } finally {
    await s.close();
  }
});

test("mehmon: faqat hello/state/permission-result; guestView — pane/dir/branch bo'sh, permission yo'q, faqat ulashilgan ofis", async () => {
  const s = await startServer({ guest: true });
  try {
    const g = s.connect();
    assert.strictEqual(await g.opened, "open");
    g.send({ t: "hello", v: 2 });
    assert.deepStrictEqual(await g.wait("hello"), GUEST_HELLO);
    const st = await g.wait("state", (m) => m.office);
    assert.deepStrictEqual(st.offices, ["cp-a"]);
    assert.strictEqual(st.office.agents[0].what, "ruxsat kutyapti");
    // ulashilmagan ofisga o'tish — baribir cp-a
    g.send({ t: "office", sess: "cp-secret" });
    const again = await g.next("state");
    assert.strictEqual(again.office.sess, "cp-a");
    // amallar jim tashlanadi; answer_permission — err guest
    const perm = s.poller.stateOf("cp-a").agents[0].permission;
    assert.ok(perm, "egasi holatida dialog bor (enricher ishladi)");
    for (const m of [
      { t: "watch", pane: "%1" }, { t: "fit", pane: "%1", cols: 80, rows: 24 }, { t: "scroll", pane: "%1", up: true },
      { t: "input", pane: "%1", data: "x" }, { t: "task", pane: "%1", text: "x" }, { t: "model", pane: "%1", model: "opus" },
      { t: "convos", dir: "/tmp" }, { t: "open", dir: s.tmp },
    ]) g.send(m);
    g.send({ t: "answer_permission", pane: "%1", id: perm.id, choice: "1" });
    assert.deepStrictEqual(await g.next("permission-result"), { t: "permission-result", ok: false, pane: "%1", id: perm.id, choice: "1", err: "guest" });
    g.send({ t: "close_office", office: "cp-a", confirm: "close", force: true });
    assert.deepStrictEqual(await g.next("close-result"), { t: "close-result", ok: false, office: "cp-a", err: "guest" });
    assert.deepStrictEqual(s.closeCalls(), [], "mehmon so'rovi buyruqqa yetmadi");
    g.send({ t: "visibility", hidden: true });
    g.send({ t: "visibility", hidden: false });
    await g.next("state");
    // guestShare fayli bor (mehmon serverida ham ulangan) — mehmon state'ida maydon baribir yo'q
    await s.writeGuestShare({ enabled: true, offices: ["cp-a"], showBranch: true });
    g.send({ t: "visibility", hidden: true });
    g.send({ t: "visibility", hidden: false });
    await g.next("state");
    // servis to'xtashi ham mehmonga bildirishnoma bo'lib bormaydi (state'da faqat running:false)
    await s.stopService();
    await g.wait("state", (m) => m.office && m.office.services[0].running === false);
    // bildirishnoma broadcast'i mehmonga yetmaydi
    s.api.broadcastNotifs({ added: [{ id: "x" }], reset: false }, [{ id: "x" }]);
    s.api.broadcastNotifs({ added: [{ id: "x" }], reset: true }, [{ id: "x" }]);
    await tick(30);

    const seen = conforms(g, { guest: true });
    assert.ok([...seen].every((t) => t in GUEST_SERVER), [...seen].join(","));
    assert.ok(!s.world.calls.some((x) => ["send-keys", "resize-window"].includes(x[1]) || x[0] === "cpanel-sessions" || x[0] === "cpanel"),
      "mehmon amallari tmux/cpanel'ga yetmadi");
    // xom kadrlar: ulashilmagan ofis, pane id'lar, papka, branch, buyruq va dialog matni yo'q
    assert.ok(g.raw.length > 3 && !g.raw.some((r) => r.includes("guestShare")), "hech bir mehmon kadrida guestShare yo'q");
    const raw = g.raw.filter((r) => !r.includes('"permission-result"')).join("\n");
    for (const secret of ["guestShare", "to'xtadi", "cp-secret", "%1", "%9", s.tmp, "secret-branch", "curl", "Do you want", "maxfiy", "/home/u/secret", '"permission"']) {
      assert.ok(!raw.includes(secret), `mehmonga ketdi: ${secret}`);
    }
  } finally {
    await s.close();
  }
});

test("server: noto'g'ri klient xabarlari (JSON emas, noma'lum t, massiv) — javobsiz, ulanish ochiq", async () => {
  const s = await startServer();
  try {
    const c = s.connect();
    await c.opened;
    await c.wait("state", (m) => m.office);
    const n = c.msgs.length;
    for (const raw of ["{buzilgan", "[]", "null", "42", JSON.stringify({ t: "nomalum" }), JSON.stringify({ t: "__proto__" }), JSON.stringify({ v: 2 })]) c.send(raw);
    await tick(40);
    assert.strictEqual(c.msgs.length, n, "javob yo'q");
    assert.strictEqual(c.sock.readyState, 1);
    conforms(c);
  } finally {
    await s.close();
  }
});
