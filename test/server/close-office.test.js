"use strict";
// Ofisni yopish (docs/tasks/close-office.md §2): close_office -> soxta CLOSE_CMD (sh skript, temp papkada) -> close-result.
// Haqiqiy cpanel-office va tmux hech qachon chaqirilmaydi. Skript cpanel-office chiqishini aynan takrorlaydi:
// bitta JSON qator stdout'ga; 0 — yopildi, 2 — unknown, 3 — personal | busy, 1 — usage | failed
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const exec = require("../../server/runtime/tmux-cpanel/exec");
const { createRouter } = require("../../server/ws");
const { createOfficeCloser: createCloser } = require("../../server/office-close");
const { parseRefusal } = require("../../server/runtime/tmux-cpanel/office-close");
const { tmuxRuntime } = require("../helpers");

// R2b: yopish runtime porti orqali — avvalgi cmd injeksiyasi adapter config'iga beriladi
const createOfficeCloser = ({ cmd, ...rest }) => createCloser({ ...rest, runtime: tmuxRuntime({}, cmd ? { commands: { close: cmd } } : {}) });
const { createGuestAudit } = require("../../server/guest-audit");
const { fakeClient, fakeRefs, sleep } = require("./helpers");

// shart bajarilguncha kutish (ko'pi bilan 5 s) — qat'iy sleep o'rniga
async function until(cond, what) {
  for (const end = Date.now() + 5000; !cond(); await sleep(5)) if (Date.now() > end) throw new Error(`until: ${what}`);
}

// Ofis nomi xulqni belgilaydi. Har chaqiruv: "<CPANEL_CLOSE_BY>\t<arg>\t<arg>..." qatori calls fayliga
function fakeCloseCmd() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-close-"));
  const calls = path.join(dir, "calls.log");
  const gate = path.join(dir, "gate");
  const cmd = path.join(dir, "cpanel-office");
  fs.writeFileSync(cmd, `#!/bin/sh
{ printf '%s' "$CPANEL_CLOSE_BY"; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n'; } >> '${calls}'
case "$2" in
  cp-ok) echo '{"ok":true,"office":"cp-ok"}'; exit 0 ;;
  cp-gone) echo '{"ok":false,"err":"unknown"}'; exit 2 ;;
  cp-busy)
    if [ "$3" = "--force" ]; then echo '{"ok":true,"office":"cp-busy"}'; exit 0; fi
    echo '{"ok":false,"err":"busy","busy":["coder","qa"]}'; exit 3 ;;
  cp-personal) echo '{"ok":false,"err":"personal"}'; exit 3 ;;
  cp-junk) echo 'maxfiy-stdout'; exit 3 ;;
  cp-fail) echo '{"ok":false,"err":"failed"}'; echo 'maxfiy-stderr' >&2; exit 1 ;;
  cp-usage) echo '{"ok":false,"err":"usage"}'; exit 1 ;;
  cp-slow) exec sleep 5 ;;
  cp-gated) while [ ! -f '${gate}' ]; do sleep 0.02; done; echo '{"ok":true,"office":"cp-gated"}'; exit 0 ;;
esac
echo '{"ok":false,"err":"failed"}'; exit 1
`, { mode: 0o755 });
  return {
    dir, cmd,
    calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").split("\n").filter(Boolean) : []),
    open: () => fs.writeFileSync(gate, ""),
    rm: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const OFFICES = ["cp-ok", "cp-gone", "cp-busy", "cp-personal", "cp-junk", "cp-fail", "cp-usage", "cp-slow", "cp-gated", "cp-shaxsiy"];
// Himoyalangan ofis (jonli muhitda OFFICE_PROTECTED beradi; bu yerda closer va router'ga aniq beriladi)
const PROTECTED = ["cp-shaxsiy"];
const STATES = {
  "cp-gated": { sess: "cp-gated", agents: [{ pane: "%7", state: "idle" }], services: [{ name: "app", pane: "%8" }] },
  "cp-ok": { sess: "cp-ok", agents: [{ pane: "%1", state: "idle" }], services: [] },
};
// F-5a: ichki id'lar (runtime resolve) va v2 pane tarjimasi
const REFS = fakeRefs(STATES);
const A7 = REFS.id("%7"), A1 = REFS.id("%1");

// Router: soxta poller, haqiqiy closer (soxta CLOSE_CMD), klientlar to'plami (broadcast va mirror'lar).
// Qisqa timeout faqat cp-slow ga (doim uxlaydi); qolganlari standart 20 s — yuklangan mashinada sh ishga tushishi
// sekinlashsa ham kutilmagan "timeout" bo'lmaydi
function setup({ guest = false, slowTimeout = 150, audit } = {}) {
  const fake = fakeCloseCmd();
  const warns = [], infos = [], kicks = [], calls = [];
  const poller = {
    offices: () => OFFICES,
    stateOf: (s) => STATES[s] || null,
    kick: async (s) => { kicks.push(s === undefined ? "all" : s); },
    activity: async () => {},
    input: async () => {},
  };
  const actions = {
    task: async (c, m) => calls.push(["task", m.target]),
    model: async (c, m) => calls.push(["model", m.target]),
  };
  const clients = new Set();
  const normal = createOfficeCloser({ cmd: fake.cmd, protectedOffices: PROTECTED });
  const slow = createOfficeCloser({ cmd: fake.cmd, timeout: slowTimeout, protectedOffices: PROTECTED });
  const closeOffice = (office, force) => (office === "cp-slow" ? slow : normal)(office, force);
  const router = createRouter({
    guest, home: "/h", poller, actions, clients, closeOffice, audit, protectedOffices: PROTECTED, runtime: REFS.runtime, legacy: REFS.legacy,
    warn: (w) => warns.push(w), info: (w) => infos.push(w),
    answerPermission: async () => { calls.push(["answer"]); return { ok: true }; },
  });
  // Klient: office — qaysi ofisda; mirror — kuzatilayotgan pane va chaqiruvlar
  const client = (office = "cp-ok", { watched = null, g = guest } = {}) => {
    const c = fakeClient({ guest: g });
    c.office = office;
    if (!g) {
      c.mirror = {
        watched,
        watch: async (p) => { calls.push(["watch", p]); c.mirror.watched = p || null; },
        fit: async (p) => calls.push(["fit", p]),
        scroll: (p) => calls.push(["scroll", p]),
        input: async (p) => calls.push(["input", p]),
      };
    }
    clients.add(c);
    return c;
  };
  const send = (c, m) => router.handle(c, JSON.stringify(m));
  const close = (c, office, extra = {}) => send(c, { t: "close_office", office, confirm: "close", ...extra });
  return { fake, warns, infos, kicks, calls, router, client, send, close, clients };
}

const results = (c) => c.msgs("close-result");
const strip = ({ t, ...r }) => r;

test("closer: chiqish kodlari va stdout xato kodlariga aylanadi; args — faqat close, ofis, --force; CPANEL_CLOSE_BY=ui", async () => {
  const fake = fakeCloseCmd();
  try {
    const close = createOfficeCloser({ cmd: fake.cmd, protectedOffices: PROTECTED });
    assert.deepStrictEqual(await close("cp-ok"), { ok: true });
    assert.deepStrictEqual(await close("cp-gone"), { ok: false, err: "unknown" });
    assert.deepStrictEqual(await close("cp-busy"), { ok: false, err: "busy", busy: ["coder", "qa"] });
    assert.deepStrictEqual(await close("cp-busy", true), { ok: true });
    assert.deepStrictEqual(await close("cp-personal"), { ok: false, err: "personal" });
    assert.deepStrictEqual(await close("cp-junk"), { ok: false, err: "refused" });
    assert.deepStrictEqual(await close("cp-fail"), { ok: false, err: "failed" });
    assert.deepStrictEqual(await close("cp-usage"), { ok: false, err: "failed" });
    // shaxsiy ofis va noto'g'ri nom — buyruq umuman chaqirilmaydi
    const n = fake.calls().length;
    assert.deepStrictEqual(await close("cp-shaxsiy", true), { ok: false, err: "personal" });
    assert.deepStrictEqual(await close("--force"), { ok: false, err: "refused" });
    assert.strictEqual(fake.calls().length, n);
    assert.deepStrictEqual(fake.calls(), [
      "ui\tclose\tcp-ok", "ui\tclose\tcp-gone", "ui\tclose\tcp-busy", "ui\tclose\tcp-busy\t--force",
      "ui\tclose\tcp-personal", "ui\tclose\tcp-junk", "ui\tclose\tcp-fail", "ui\tclose\tcp-usage",
    ]);
    // buyruq topilmasa — failed
    assert.deepStrictEqual(await createOfficeCloser({ cmd: path.join(fake.dir, "yoq") })("cp-ok"), { ok: false, err: "failed" });
  } finally {
    fake.rm();
  }
});

test("closer: timeout (soxta buyruq uxlaydi, qisqa test timeout'i)", async () => {
  const fake = fakeCloseCmd();
  try {
    const t0 = Date.now();
    assert.deepStrictEqual(await createOfficeCloser({ cmd: fake.cmd, timeout: 150 })("cp-slow"), { ok: false, err: "timeout" });
    assert.ok(Date.now() - t0 < 2000);
  } finally {
    fake.rm();
  }
});

test("parseRefusal: busy rollari tekshiriladi (satr 1–64, ko'pi bilan 32), personal — personal, boshqa JSON — refused", () => {
  const roles = Array.from({ length: 40 }, (_, i) => `r${i}`);
  const r = parseRefusal(JSON.stringify({ ok: false, err: "busy", busy: ["x".repeat(65), 7, "", null, { a: 1 }, ...roles] }) + "\n");
  assert.deepStrictEqual(r, { ok: false, err: "busy", busy: roles.slice(0, 32) });
  assert.deepStrictEqual(parseRefusal('{"ok":false,"err":"personal"}\n'), { ok: false, err: "personal" });
  assert.deepStrictEqual(parseRefusal('{"ok":false,"err":"boshqa"}\n'), { ok: false, err: "refused" });
  assert.deepStrictEqual(parseRefusal('{"ok":false,"err":"busy","busy":"coder"}'), { ok: false, err: "refused" });
  assert.deepStrictEqual(parseRefusal(""), { ok: false, err: "refused" });
  assert.deepStrictEqual(parseRefusal("[1]\nnull"), { ok: false, err: "refused" });
});

test("exec.runFull keepOutput: xatoda ham stdout va exit kodi; odatiy natija shakli o'zgarmaydi", async () => {
  const r = await exec.runFull("sh", ["-c", "echo salom; exit 3"], { keepOutput: true });
  assert.deepStrictEqual([r.ok, r.stdout, r.exit, r.timedOut], [false, "salom\n", 3, false]);
  const ok = await exec.runFull("sh", ["-c", "echo x"], { keepOutput: true });
  assert.deepStrictEqual([ok.ok, ok.stdout, ok.exit], [true, "x\n", 0]);
  const plain = await exec.runFull("sh", ["-c", "echo salom; exit 3"]);
  assert.deepStrictEqual(plain, { ok: false, stdout: "", stderr: "", timedOut: false, code: null });
});

test("mehmon: close-result err guest, buyruq chaqirilmaydi, guest-audit'da close_denied (ip, sid, req)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-close-audit-"));
  const file = path.join(dir, "guest-audit.jsonl");
  const audit = createGuestAudit({ file, warn: () => {} });
  const s = setup({ guest: true, audit });
  try {
    const g = s.client("cp-ok");
    g.ip = "10.0.0.7";
    g.sid = "0011aabb";
    await s.close(g, "cp-ok", { force: true });
    assert.deepStrictEqual(results(g).map(strip), [{ ok: false, office: "cp-ok", err: "guest" }]);
    assert.deepStrictEqual(g.msgs("office-closing"), [], "mehmonga broadcast yo'q");
    assert.deepStrictEqual(s.fake.calls(), []);
    assert.deepStrictEqual(s.warns, ["close_office cp-ok force=true -> guest"]);
    audit.flush();
    const lines = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepStrictEqual(lines.map(({ ts, ...l }) => l), [{ ev: "close_denied", ip: "10.0.0.7", sid: "0011aabb", req: "cp-ok" }]);
    // tasdiqsiz kadr mehmonga ham javobsiz
    await s.send(g, { t: "close_office", office: "cp-ok" });
    assert.strictEqual(results(g).length, 1);
  } finally {
    audit.stop();
    s.fake.rm();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("egasi: noma'lum ofis — unknown, cp-shaxsiy — personal; ikkalasida buyruq chaqirilmaydi, broadcast yo'q", async () => {
  const s = setup();
  try {
    const c = s.client();
    await s.close(c, "cp-yoq");
    await s.close(c, "cp-shaxsiy", { force: true });
    assert.deepStrictEqual(results(c).map(strip), [
      { ok: false, office: "cp-yoq", err: "unknown" }, { ok: false, office: "cp-shaxsiy", err: "personal" },
    ]);
    assert.deepStrictEqual(c.msgs("office-closing"), []);
    assert.deepStrictEqual(s.fake.calls(), []);
    assert.deepStrictEqual(s.kicks, []);
    assert.deepStrictEqual(s.warns, ["close_office cp-yoq force=false -> unknown", "close_office cp-shaxsiy force=true -> personal"]);
  } finally {
    s.fake.rm();
  }
});

test("egasi: confirm yo'q yoki \"close\" emas, office yo'q — kadr tashlanadi (javob ham, buyruq ham yo'q)", async () => {
  const s = setup();
  try {
    const c = s.client();
    for (const m of [
      { t: "close_office", office: "cp-ok" }, { t: "close_office", office: "cp-ok", confirm: "yes" },
      { t: "close_office", office: "cp-ok", confirm: true }, { t: "close_office", confirm: "close" },
      { t: "close_office", office: "cp-ok;reboot", confirm: "close" }, { t: "close_office", office: "cp-ok", confirm: "close", force: "1" },
    ]) await s.send(c, m);
    assert.deepStrictEqual(c.sent, []);
    assert.deepStrictEqual(s.fake.calls(), []);
    assert.ok(s.warns.every((w) => w.startsWith("ws: kadr rad etildi") && !w.includes("reboot")), s.warns.join("; "));
  } finally {
    s.fake.rm();
  }
});

test("egasi: muvaffaqiyat — office-closing closing -> close-result ok -> closed (barcha egasi klientlariga), poller.kick", async () => {
  const s = setup();
  try {
    const a = s.client("cp-ok"), b = s.client("cp-busy");
    const g = s.client("cp-ok", { g: true });
    await s.close(a, "cp-ok");
    const seq = (c) => c.msgs().filter((m) => m.t === "office-closing" || m.t === "close-result").map(strip);
    assert.deepStrictEqual(seq(a), [
      { office: "cp-ok", state: "closing" }, { ok: true, office: "cp-ok" }, { office: "cp-ok", state: "closed" },
    ]);
    assert.deepStrictEqual(seq(b), [{ office: "cp-ok", state: "closing" }, { office: "cp-ok", state: "closed" }]);
    assert.deepStrictEqual(g.sent, [], "mehmon klientiga hech narsa");
    assert.deepStrictEqual(s.kicks, ["all"], "ofislar ro'yxati darhol yangilanadi");
    assert.deepStrictEqual(s.infos, ["close_office cp-ok force=false -> ok"]);
    assert.deepStrictEqual(s.fake.calls(), ["ui\tclose\tcp-ok"]);
  } finally {
    s.fake.rm();
  }
});

test("egasi: busy (rollar bilan), keyin force — --force uzatiladi; failed/timeout — chiqish matni klientga ketmaydi", async () => {
  const s = setup();
  try {
    const a = s.client(), b = s.client();
    await s.close(a, "cp-busy");
    await s.close(a, "cp-busy", { force: true });
    await s.close(a, "cp-personal");
    await s.close(a, "cp-junk");
    await s.close(a, "cp-fail");
    await s.close(a, "cp-slow");
    await s.close(a, "cp-gone");
    assert.deepStrictEqual(results(a).map(strip), [
      { ok: false, office: "cp-busy", err: "busy", busy: ["coder", "qa"] },
      { ok: true, office: "cp-busy" },
      { ok: false, office: "cp-personal", err: "personal" },
      { ok: false, office: "cp-junk", err: "refused" },
      { ok: false, office: "cp-fail", err: "failed" },
      { ok: false, office: "cp-slow", err: "timeout" },
      { ok: false, office: "cp-gone", err: "unknown" },
    ]);
    assert.deepStrictEqual(b.msgs("office-closing").filter((m) => m.state !== "closing").map(strip), [
      { office: "cp-busy", state: "error", err: "busy" }, { office: "cp-busy", state: "closed" },
      { office: "cp-personal", state: "error", err: "personal" }, { office: "cp-junk", state: "error", err: "refused" },
      { office: "cp-fail", state: "error", err: "failed" }, { office: "cp-slow", state: "error", err: "timeout" },
      { office: "cp-gone", state: "error", err: "unknown" },
    ]);
    assert.deepStrictEqual(s.kicks, ["all"], "faqat muvaffaqiyatdan keyin");
    const raw = a.sent.join("\n") + b.sent.join("\n");
    assert.ok(!raw.includes("maxfiy") && !raw.includes("usage") && !raw.includes("\"ok\":false,\"err\":\"personal\"}"), "stdout/stderr uzatilmaydi");
    assert.ok(s.fake.calls().every((l) => /^ui\tclose\tcp-[a-z]+(\t--force)?$/.test(l)), s.fake.calls().join("; "));
    assert.ok(s.fake.calls().includes("ui\tclose\tcp-busy\t--force"));
    assert.deepStrictEqual(s.warns, [
      "close_office cp-busy force=false -> busy", "close_office cp-personal force=false -> personal",
      "close_office cp-junk force=false -> refused", "close_office cp-fail force=false -> failed",
      "close_office cp-slow force=false -> timeout", "close_office cp-gone force=false -> unknown",
    ]);
  } finally {
    s.fake.rm();
  }
});

test("busy-request: bitta klient ikki marta, ikki klient bitta ofisni; qulf tugagach yana mumkin", async () => {
  const s = setup();
  try {
    const a = s.client(), b = s.client();
    const first = s.close(a, "cp-gated");
    await s.close(a, "cp-ok");            // shu klient — boshqa ofis ham
    await s.close(b, "cp-gated", { force: true }); // boshqa klient — shu ofis
    assert.deepStrictEqual(results(a).map(strip), [{ ok: false, office: "cp-ok", err: "busy-request" }]);
    assert.deepStrictEqual(results(b).map(strip), [{ ok: false, office: "cp-gated", err: "busy-request" }]);
    // b boshqa ofisni yopa oladi (ofis qulfi faqat shu ofisga)
    await s.close(b, "cp-ok");
    assert.deepStrictEqual(results(b).pop(), { t: "close-result", ok: true, office: "cp-ok" });
    s.fake.open();
    await first;
    assert.deepStrictEqual(results(a).pop(), { t: "close-result", ok: true, office: "cp-gated" });
    assert.deepStrictEqual(s.fake.calls(), ["ui\tclose\tcp-gated", "ui\tclose\tcp-ok"]);
    await s.close(a, "cp-ok");
    assert.deepStrictEqual(results(a).pop(), { t: "close-result", ok: true, office: "cp-ok" }, "qulf bo'shadi");
  } finally {
    s.fake.rm();
  }
});

test("yopilish davomida: shu ofis pane'lariga amallar rad etiladi, ko'zgular to'xtaydi; boshqa ofis ishlaydi", async () => {
  const s = setup();
  try {
    const req = s.client("cp-ok");
    const on = s.client("cp-gated", { watched: A7 });
    const other = s.client("cp-ok", { watched: A1 });
    const pending = s.close(req, "cp-gated");
    await until(() => on.mirror.watched === null, "cp-gated ko'zgusi to'xtashi");
    assert.deepStrictEqual(on.mirror.watched, null, "cp-gated ko'zgusi to'xtadi");
    assert.strictEqual(other.mirror.watched, A1, "boshqa ofis ko'zgusi tegilmadi");
    assert.deepStrictEqual(s.calls, [["watch", null]]);
    s.calls.length = 0;
    for (const m of [
      { t: "task", pane: "%7", text: "x" }, { t: "input", pane: "%7", data: "ls\r" }, { t: "watch", pane: "%8" },
      { t: "fit", pane: "%7", cols: 80, rows: 24 }, { t: "scroll", pane: "%7", up: true }, { t: "model", pane: "%7", model: "opus" },
    ]) await s.send(on, m);
    await s.send(on, { t: "answer_permission", pane: "%7", id: "0123456789ab", choice: "1" });
    assert.deepStrictEqual(s.calls, [], "hech bir amal o'tmadi");
    assert.deepStrictEqual(on.msgs("permission-result").map((r) => r.err), ["pane"]);
    assert.strictEqual(s.warns.filter((w) => w.includes("ofis yopilmoqda")).length, 1, "log yopilish boshiga bir marta");
    await s.send(other, { t: "input", pane: "%1", data: "x" });
    assert.deepStrictEqual(s.calls, [["input", A1]]);
    s.fake.open();
    await pending;
    assert.strictEqual(results(req).pop().ok, true);
    // qulf bo'shadi — (poller ofisni hali ro'yxatda ko'rsatsa ham) pane qayta ruxsat etiladi
    s.calls.length = 0;
    await s.send(on, { t: "task", pane: "%7", text: "x" });
    assert.deepStrictEqual(s.calls, [["task", A7]]);
  } finally {
    s.fake.open();
    s.fake.rm();
  }
});
