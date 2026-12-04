#!/usr/bin/env node
// Reliz C xavfsizlik testlari SEC-17..24 (docs/qa/test-plan.md). FAQAT sandbox: o'z serverlarini 7783 (mehmon) va
// 7784 (egasi) da ishga tushiradi, ofislar — sandbox tmux socket'idagi cp-qa-* (va soxta cp-javlonbek).
// close_office uchun OFFICE_CLOSE_CMD — sandbox ichidagi soxta skript (haqiqiy cpanel-office chaqirilmaydi).
//
//   QA_SANDBOX_ROOT=/tmp/qa-relc-sec QA_TMUX_SOCK=qarelcsec tools/qa/sandbox.sh up 3
//   QA_SANDBOX_ROOT=/tmp/qa-relc-sec QA_TMUX_SOCK=qarelcsec node tools/qa/sec-relc.cjs --src /tmp/qa-relc-src [SEC-17 ...]
//
// Turli IP: 127.0.x.y manbalaridan ulanish (localAddress) — proxy sozlanmaydi. Parol faqat $ROOT/pass faylida.
"use strict";
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");
const crypto = require("crypto");

const args = process.argv.slice(2);
const SRC = args[args.indexOf("--src") + 1] || "/tmp/qa-relc-src";
const ONLY = args.filter((a) => /^SEC-\d+$/.test(a));
const ROOT = process.env.QA_SANDBOX_ROOT;
const SOCK = process.env.QA_TMUX_SOCK;
if (!ROOT || !SOCK || !ROOT.startsWith("/tmp/") || SOCK === "default") throw new Error("QA_SANDBOX_ROOT (/tmp/...) va QA_TMUX_SOCK kerak");
const SANDBOX = path.join(__dirname, "sandbox.sh");
const WebSocket = require(path.join(SRC, "node_modules/ws"));
const GPORT = 7783, OPORT = 7784;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = [];
const ok = (id, pass, d = "") => { R.push({ id, pass, d }); console.log(`${pass ? "PASS" : "FAIL"} ${id} ${d}`); };
const na = (id, d) => { R.push({ id, pass: null, d }); console.log(`N/A  ${id} ${d}`); };

const PASS = crypto.randomBytes(9).toString("hex");
fs.writeFileSync(path.join(ROOT, "pass"), PASS, { mode: 0o600 });
const sbEnv = () => {
  const out = execFileSync("bash", ["-c", `eval "$("${SANDBOX}" env)"; env -0`], { env: process.env }).toString();
  const env = {};
  for (const kv of out.split("\0")) { const i = kv.indexOf("="); if (i > 0) env[kv.slice(0, i)] = kv.slice(i + 1); }
  for (const k of Object.keys(env)) if (k.startsWith("OFFICE_")) delete env[k];
  return env;
};
const BASE_ENV = sbEnv();
const tmux = (...a) => execFileSync("tmux", a, { env: BASE_ENV, stdio: ["ignore", "pipe", "ignore"] }).toString();

// ---------- serverlar ----------
const servers = new Set();
async function start(name, port, extra = {}, { expectExit = false } = {}) {
  const log = path.join(ROOT, `srv-${name}.log`);
  const fd = fs.openSync(log, "w");
  const p = spawn(process.execPath, ["server.js"], { cwd: SRC, env: { ...BASE_ENV, OFFICE_PORT: String(port), ...extra }, stdio: ["ignore", fd, fd] });
  const srv = { name, port, p, log, exited: null };
  p.on("exit", (code) => { srv.exited = code; servers.delete(srv); });
  servers.add(srv);
  for (let i = 0; i < 60; i++) {
    if (srv.exited !== null) break;
    if (!expectExit && (await health(port))) break;
    await sleep(expectExit ? 100 : 150);
  }
  return srv;
}
async function stop(srv) { if (srv && srv.exited === null) { srv.p.kill("SIGTERM"); for (let i = 0; i < 40 && srv.exited === null; i++) await sleep(100); } }
const logOf = (srv) => fs.readFileSync(srv.log, "utf8");
function req(port, { method = "GET", p = "/", headers = {}, body = null, localAddress } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const r = http.request({ host: "127.0.0.1", port, method, path: p, headers, localAddress, agent: false }, (res) => {
      let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: b, ms: Date.now() - t0 }));
    });
    r.on("error", (e) => resolve({ status: 0, err: e.message, ms: Date.now() - t0 }));
    r.setTimeout(15000, () => r.destroy(new Error("timeout")));
    if (body) r.write(body);
    r.end();
  });
}
const health = async (port) => (await req(port, { p: "/health" })).status === 200;
const ip = (a, b) => `127.0.${a}.${b}`;
async function login(port, la, pass = PASS) {
  const r = await req(port, { method: "POST", p: "/login", localAddress: la, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `p=${encodeURIComponent(pass)}` });
  const sc = [].concat(r.headers?.["set-cookie"] || []);
  const m = sc.map((c) => /co_guest=([a-f0-9]{64})/.exec(c)).find(Boolean);
  return { ...r, cookie: m ? `co_guest=${m[1]}` : null, tok: m && m[1] };
}
// WS: { ws, status (OPEN=101 yoki rad kodi), msgs, closeCode }
function wsOpen(port, { cookie, origin, localAddress, headers = {} } = {}) {
  return new Promise((resolve) => {
    const h = { ...headers }; if (cookie) h.Cookie = cookie;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/`, { headers: h, origin, localAddress });
    const c = { ws, status: 0, msgs: [], raw: [], closeCode: null };
    ws.on("message", (d) => { const s = String(d); c.raw.push(s); try { c.msgs.push(JSON.parse(s)); } catch {} });
    ws.on("close", (code) => { c.closeCode = code; });
    ws.on("open", () => { c.status = 101; resolve(c); });
    ws.on("unexpected-response", (_q, res) => { c.status = res.statusCode; res.resume(); resolve(c); });
    ws.on("error", (e) => { if (!c.status) { c.status = -1; c.err = e.message; resolve(c); } });
  });
}
const closeAll = (list) => list.forEach((c) => { try { c.ws.terminate(); } catch {} });
const auditLines = (f) => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const mode = (f) => { try { return (fs.statSync(f).mode & 0o777).toString(8); } catch { return "yo'q"; } };
// sandbox serverligini tekshirish: ofislar faqat cp-qa-* (va sandbox'dagi soxta cp-javlonbek)
const sandboxOnly = (offices) => Array.isArray(offices) && offices.length > 0 && offices.every((o) => /^cp-qa-/.test(o) || o === "cp-javlonbek");

const run = (id) => !ONLY.length || ONLY.includes(id);
const GAUDIT_DIR = path.join(ROOT, "gaudit");
const GAUDIT = path.join(GAUDIT_DIR, "guest-audit.jsonl");
const guestEnv = (x = {}) => ({ OFFICE_GUEST: "1", OFFICE_PASSWORD: PASS, OFFICE_GUEST_OFFICES: "cp-qa-sandbox", OFFICE_GUEST_AUDIT: GAUDIT, ...x });
const ORIGIN = `http://127.0.0.1:${GPORT}`;

(async () => {
  let g;
  // ---------------- SEC-17 global login limiti ----------------
  if (run("SEC-17")) {
    g = await start("g17", GPORT, guestEnv());
    const rs = await Promise.all(Array.from({ length: 45 }, (_, i) => login(GPORT, ip(1, i + 1), "noto'g'ri-" + i)));
    const st = {}; rs.forEach((r) => (st[r.status] = (st[r.status] || 0) + 1));
    const slow = rs.filter((r) => r.ms >= 3000).length;
    const good = await login(GPORT, ip(2, 1));
    const cookieAttrs = [].concat(good.headers?.["set-cookie"] || []).join(";");
    ok("SEC-17 45 noto'g'ri (45 IP) — 429 yo'q, ortig'i ~3 s kechikadi", !st[429] && st[401] === 45 && slow >= 10, `statuslar=${JSON.stringify(st)} ≥3s=${slow}`);
    ok("SEC-17 yangi IP to'g'ri parol → 303 ./ + HttpOnly cookie", good.status === 303 && good.headers.location === "./" && !!good.cookie && /HttpOnly/.test(cookieAttrs) && /SameSite=Strict/.test(cookieAttrs), `${good.status} loc=${good.headers?.location} ${good.ms}ms`);
    const alive17 = await health(GPORT); await stop(g);   // audit stop'da flush bo'ladi
    const a = auditLines(GAUDIT);
    ok("SEC-17 audit login_fail reason global_limit", a.some((e) => e.ev === "login_fail" && e.reason === "global_limit"), `reasons=${[...new Set(a.filter((e) => e.ev === "login_fail").map((e) => e.reason))]}`);
    ok("SEC-17 server tirik", alive17);
  }

  // ---------------- SEC-18 WS ulanish limitlari ----------------
  if (run("SEC-18")) {
    g = await start("g18", GPORT, guestEnv());
    const A = ip(3, 1); const L = await login(GPORT, A);
    const same = []; for (let i = 0; i < 4; i++) same.push(await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: A }));
    ok("SEC-18 bitta IP: 3 OPEN, 4-chi → 429", same.slice(0, 3).every((c) => c.status === 101) && same[3].status === 429, same.map((c) => c.status).join(","));
    const others = []; for (let i = 0; i < 17; i++) others.push(await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(4, i + 1) }));
    const extra = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(5, 1) });
    ok("SEC-18 20 ta ochiq, 21-chi (yangi IP) → 503", others.every((c) => c.status === 101) && extra.status === 503, `others=${others.filter((c) => c.status === 101).length}/17 21=${extra.status}`);
    others[0].ws.close(); await sleep(400);
    const again = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(5, 2) });
    ok("SEC-18 yopilgach slot bo'shaydi → OPEN", again.status === 101, `${again.status}`);
    const noCookie = await wsOpen(GPORT, { origin: ORIGIN, localAddress: ip(5, 3) });
    const badOrigin = await wsOpen(GPORT, { cookie: L.cookie, origin: "http://evil.test", localAddress: ip(5, 4) });
    ok("SEC-18 cookie'siz 401, begona Origin 403", noCookie.status === 401 && badOrigin.status === 403, `${noCookie.status}/${badOrigin.status}`);
    closeAll([...same, ...others, again, extra]);
    ok("SEC-18 mehmon server tirik", await health(GPORT));
    await stop(g);
    const o = await start("o18", OPORT, {});
    const owners = []; for (let i = 0; i < 25; i++) owners.push(await wsOpen(OPORT, {}));
    ok("SEC-18 egasi rejimi cheklanmaydi (25 ta OPEN)", owners.every((c) => c.status === 101), `${owners.filter((c) => c.status === 101).length}/25`);
    closeAll(owners); await stop(o);
  }

  // ---------------- SEC-19 xabar tezligi va hajmi ----------------
  if (run("SEC-19")) {
    g = await start("g19", GPORT, guestEnv());
    const L = await login(GPORT, ip(6, 1));
    const bystander = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(6, 2) });
    const b = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(6, 3) });
    for (let i = 0; i < 400; i++) b.ws.send(JSON.stringify({ t: "visibility", hidden: false }));
    await sleep(1500);
    const big = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(6, 4) });
    big.ws.send(JSON.stringify({ t: "hello", x: "a".repeat(70 * 1024) }));
    await sleep(1500);
    ok("SEC-19 burst 400 → close 1008", b.closeCode === 1008, `code=${b.closeCode}`);
    ok("SEC-19 70 KB → close 1009", big.closeCode === 1009, `code=${big.closeCode}`);
    ok("SEC-19 boshqa mehmon ulanishi uzilmadi, server tirik", bystander.ws.readyState === 1 && (await health(GPORT)), `ready=${bystander.ws.readyState}`);
    closeAll([bystander]); await stop(g);
    const a = auditLines(GAUDIT).filter((e) => e.ev === "ws_close");
    ok("SEC-19 audit ws_close 1008 rate va 1009 size", a.some((e) => e.code === 1008 && e.reason === "rate") && a.some((e) => e.code === 1009 && e.reason === "size"), JSON.stringify(a.map((e) => [e.code, e.reason])));
    const o = await start("o19", OPORT, {});
    const ob = await wsOpen(OPORT, {});
    for (let i = 0; i < 400; i++) ob.ws.send(JSON.stringify({ t: "visibility", hidden: false }));
    await sleep(1500);
    ok("SEC-19 egasi WS'da shu burst ulanishni yopmaydi", ob.ws.readyState === 1 && ob.closeCode === null, `ready=${ob.ws.readyState}`);
    closeAll([ob]); await stop(o);
  }

  // ---------------- SEC-20 mehmon faqat ruxsat etilgan ofislarni ko'radi ----------------
  if (run("SEC-20")) {
    g = await start("g20", GPORT, guestEnv());
    const L = await login(GPORT, ip(7, 1));
    const c = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(7, 2) });
    c.ws.send(JSON.stringify({ t: "hello", v: 2 })); await sleep(2500);
    c.ws.send(JSON.stringify({ t: "office", sess: "cp-qa-hidden" })); await sleep(2000);
    const n0 = c.raw.length;
    tmux("kill-session", "-t", "=cp-qa-hidden"); await sleep(3000);
    tmux("new-session", "-d", "-s", "cp-qa-hidden", "-c", "/tmp", "bash --norc"); await sleep(3000);
    const during = c.raw.slice(n0).filter((s) => s.includes('"state"') || s.includes('"t":"state"'));
    const leak = c.raw.filter((s) => s.includes("cp-qa-hidden")).length;
    const offs = c.msgs.filter((m) => Array.isArray(m.offices)).map((m) => m.offices.join(","));
    const branchSeen = c.msgs.some((m) => JSON.stringify(m).includes('"branch":"qa'));
    ok("SEC-20 yashirin ofis nomi mehmon xabarlarida yo'q", leak === 0 && offs.length > 0 && offs.every((x) => x === "cp-qa-sandbox"), `leak=${leak} offices=${[...new Set(offs)]}`);
    closeAll([c]); await stop(g);
    const a = auditLines(GAUDIT);
    ok("SEC-20 cp-qa-hidden subscribe rad (audit office_denied)", a.some((e) => e.ev === "office_denied"), `evs=${[...new Set(a.map((e) => e.ev))]}`);
    ok("SEC-20 yashirin ofis ochilib-yopilganda mehmonga state ketmaydi", during.length === 0, `state=${during.length}`);
    ok("SEC-20 branch standart holatda mehmonga ko'rinmaydi", !branchSeen, `${branchSeen}`);
    g = await start("g20b", GPORT, guestEnv({ OFFICE_GUEST_SHOW_BRANCH: "1" }));
    const L2 = await login(GPORT, ip(7, 3)); const c2 = await wsOpen(GPORT, { cookie: L2.cookie, origin: ORIGIN, localAddress: ip(7, 4) });
    c2.ws.send(JSON.stringify({ t: "hello", v: 2 })); await sleep(2500);
    const br = c2.raw.find((s) => /"branch":"[^"]+"/.test(s));
    ok("SEC-20 OFFICE_GUEST_SHOW_BRANCH=1 bilan branch bor", !!br, br ? /"branch":"[^"]+"/.exec(br)[0] : "branch yo'q (sandbox repo'da branch bo'lmasa — tekshirib bo'lmadi)");
    closeAll([c2]); await stop(g);
    g = await start("g20c", GPORT, guestEnv({ OFFICE_GUEST_OFFICES: "" }));
    const L3 = await login(GPORT, ip(7, 5)); const c3 = await wsOpen(GPORT, { cookie: L3.cookie, origin: ORIGIN, localAddress: ip(7, 6) });
    c3.ws.send(JSON.stringify({ t: "hello", v: 2 })); c3.ws.send(JSON.stringify({ t: "office", sess: "cp-qa-sandbox" })); await sleep(2500);
    const any = c3.raw.filter((s) => /cp-qa-/.test(s)).length;
    ok("SEC-20 bo'sh OFFICE_GUEST_OFFICES → hech qanday ofis (fail closed)", any === 0, `cp-qa- uchragan=${any} offices=${JSON.stringify(c3.msgs.filter((m) => m.offices).map((m) => m.offices))}`);
    closeAll([c3]); ok("SEC-20 server tirik", await health(GPORT)); await stop(g);
  }

  // ---------------- SEC-21 egasi tokeni (standart OFF; on oqimi) ----------------
  if (run("SEC-21")) {
    const tokFile = path.join(BASE_ENV.HOME, ".config/cpanel/office-owner.token");
    try { fs.unlinkSync(tokFile); } catch {}
    let o = await start("o21off", OPORT, {});
    const r0 = await req(OPORT, { p: "/" });
    const w0 = await wsOpen(OPORT, {});
    ok("SEC-21 flag'siz (nomzodda standart OFF): / → ilova, token fayli yaratilmaydi, WS OPEN", r0.status === 200 && !/owner/i.test(r0.body.slice(0, 2000).match(/<title>[^<]*/)?.[0] || "") && !fs.existsSync(tokFile) && w0.status === 101, `title=${(r0.body.match(/<title>[^<]*/) || [""])[0]} fayl=${fs.existsSync(tokFile)} ws=${w0.status}`);
    closeAll([w0]); await stop(o);
    na("SEC-21 standart ON / off+warn / noma'lum → yoqilgan", "relb1-owner-default-on nomzodga kirmagan");
    o = await start("o21on", OPORT, { OFFICE_OWNER_TOKEN: "on" });
    const tok = fs.readFileSync(tokFile, "utf8").trim();
    const OO = `http://127.0.0.1:${OPORT}`;
    const r1 = await req(OPORT, { p: "/" });
    const r1b = await req(OPORT, { p: "/", headers: { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" } });
    ok("SEC-21 cookie'siz / (soxta Sec-Fetch bilan ham) → owner sahifa no-store, cookie yo'q", [r1, r1b].every((r) => r.status === 200 && /no-store/.test(r.headers["cache-control"] || "") && !r.headers["set-cookie"] && r.body.length < 20000), `${r1.status}/${r1b.status} len=${r1.body.length} cc=${r1.headers["cache-control"]}`);
    const c1 = await req(OPORT, { method: "POST", p: "/owner/code", headers: { "Content-Type": "application/json", Origin: OO } });
    const c2 = await req(OPORT, { method: "POST", p: "/owner/code", headers: { "Content-Type": "application/json", Origin: "http://evil.test", "X-Office-Token": tok } });
    ok("SEC-21 /owner/code tokensiz 403, begona Origin 403", c1.status === 403 && c2.status === 403, `${c1.status}/${c2.status}`);
    const code = JSON.parse((await req(OPORT, { method: "POST", p: "/owner/code", headers: { "Content-Type": "application/json", Origin: OO, "X-Office-Token": tok } })).body).code;
    const f = await req(OPORT, { method: "POST", p: "/owner", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: OO }, body: `code=${code}` });
    const j = await req(OPORT, { method: "POST", p: "/owner", headers: { "Content-Type": "application/json", Origin: OO }, body: JSON.stringify({ code }) });
    const jsc = [].concat(j.headers["set-cookie"] || []).join(";");
    const j2 = await req(OPORT, { method: "POST", p: "/owner", headers: { "Content-Type": "application/json", Origin: OO }, body: JSON.stringify({ code }) });
    ok("SEC-21 POST /owner form 415, JSON 204 + HttpOnly SameSite=Strict co_owner, qayta 401", f.status === 415 && j.status === 204 && /co_owner=/.test(jsc) && /HttpOnly/.test(jsc) && /SameSite=Strict/.test(jsc) && j2.status === 401, `${f.status}/${j.status}/${j2.status}`);
    const ck = /co_owner=[^;]+/.exec(jsc)?.[0];
    const wa = await wsOpen(OPORT, {}), wb = await wsOpen(OPORT, { cookie: "co_owner=" + "0".repeat(64) }), wc = await wsOpen(OPORT, { headers: { "X-Office-Token": tok } }), wd = await wsOpen(OPORT, { cookie: ck });
    ok("SEC-21 WS cookie'siz 403 / soxta cookie 403 / X-Office-Token OPEN / cookie OPEN", wa.status === 403 && wb.status === 403 && wc.status === 101 && wd.status === 101, [wa, wb, wc, wd].map((c) => c.status).join(","));
    closeAll([wa, wb, wc, wd]);
    const bad = []; for (let i = 0; i < 11; i++) bad.push((await req(OPORT, { method: "POST", p: "/owner/code", headers: { "Content-Type": "application/json", Origin: OO, "X-Office-Token": "f".repeat(64) } })).status);
    const after = await req(OPORT, { method: "POST", p: "/owner/code", headers: { "Content-Type": "application/json", Origin: OO, "X-Office-Token": tok } });
    ok("SEC-21 10+ noto'g'ri token → 429, to'g'ri token limiter'dan o'tadi (O1)", bad.includes(429) && after.status === 200, `bad=${[...new Set(bad)]} to'g'ri=${after.status}`);
    ok("SEC-21 token fayli 0600", mode(tokFile) === "600", mode(tokFile));
    await stop(o);
    // symlink token fayli
    const real = tokFile + ".real"; fs.renameSync(tokFile, real); fs.symlinkSync(real, tokFile);
    o = await start("o21sym", OPORT, { OFFICE_OWNER_TOKEN: "on" }, { expectExit: true }); await sleep(1500);
    const symOk = o.exited !== null && o.exited !== 0;
    ok("SEC-21 token fayli symlink → server ishga tushmaydi", symOk, `exit=${o.exited} ${logOf(o).split("\n").filter((l) => /token|symlink|ELOOP/i.test(l)).slice(0, 1).join("").slice(0, 140)}`);
    await stop(o); fs.unlinkSync(tokFile); fs.renameSync(real, tokFile);
    const gx = await start("g21on", GPORT, guestEnv({ OFFICE_OWNER_TOKEN: "on" }), { expectExit: true }); await sleep(1500);
    ok("SEC-21 mehmon + on → exit 1", gx.exited === 1, `exit=${gx.exited}`);
    await stop(gx);
    g = await start("g21", GPORT, guestEnv());
    const go = await req(GPORT, { method: "POST", p: "/owner/code", headers: { "Content-Type": "application/json", Origin: ORIGIN } });
    const go2 = await req(GPORT, { method: "POST", p: "/owner", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: "{}" });
    ok("SEC-21 mehmon rejimida /owner* → 404", go.status === 404 && go2.status === 404, `${go.status}/${go2.status}`);
    await stop(g);
    const ownerHtml = fs.readFileSync(path.join(SRC, "server/owner.html"), "utf8");
    ok("SEC-21 #c= URL'dan tozalanadi (R3, owner.html kodida replaceState)", /replaceState/.test(ownerHtml), "statik tekshiruv (brauzer emas)");
  }

  // ---------------- SEC-22 mehmon audit izida sir yo'q ----------------
  if (run("SEC-22")) {
    fs.rmSync(GAUDIT_DIR, { recursive: true, force: true });
    g = await start("g22", GPORT, guestEnv());
    const Lok = await login(GPORT, ip(8, 1));
    await login(GPORT, ip(8, 2), "noto'g'ri");
    await wsOpen(GPORT, { cookie: Lok.cookie, origin: "http://evil.test", localAddress: ip(8, 3) });
    const c = await wsOpen(GPORT, { cookie: Lok.cookie, origin: ORIGIN, localAddress: ip(8, 4) });
    c.ws.send(JSON.stringify({ t: "office", sess: "cp-qa-hidden" }));
    const big = await wsOpen(GPORT, { cookie: Lok.cookie, origin: ORIGIN, localAddress: ip(8, 5) }); big.ws.send("x".repeat(70 * 1024));
    // flood: 5000 IP'dan begona Origin
    const t0 = Date.now(); let done = 0;
    for (let k = 0; k < 50; k++) {
      await Promise.all(Array.from({ length: 100 }, (_, i) => wsOpen(GPORT, { cookie: Lok.cookie, origin: "http://evil.test", localAddress: ip(20 + Math.floor((k * 100 + i) / 250), ((k * 100 + i) % 250) + 1) }).then((x) => { done++; try { x.ws.terminate(); } catch {} })));
    }
    const floodMs = Date.now() - t0;
    const alive = await health(GPORT);
    closeAll([c, big]); await stop(g);
    const raw = fs.existsSync(GAUDIT) ? fs.readFileSync(GAUDIT, "utf8") : "";
    const a = auditLines(GAUDIT); const evs = [...new Set(a.map((e) => e.ev))];
    ok("SEC-22 hodisalar yozilgan (login ok/fail, origin rad, ws_close 1009, office_denied)", ["login_ok", "login_fail", "office_denied", "ws_close"].every((e) => evs.includes(e)) && a.some((e) => e.reason === "origin"), `evs=${evs} reasons=${[...new Set(a.map((e) => e.reason).filter(Boolean))]}`);
    ok("SEC-22 parol/token/cookie qiymati yo'q", !raw.includes(PASS) && !raw.includes(Lok.tok) && !/co_guest=/.test(raw), `bytes=${raw.length}`);
    const sids = a.map((e) => e.sid).filter(Boolean);
    ok("SEC-22 sid — 8 hex", sids.length > 0 && sids.every((s) => /^[0-9a-f]{8}$/.test(s)), `${[...new Set(sids)].slice(0, 3)}`);
    ok("SEC-22 fayl 0600, papka 0700", mode(GAUDIT) === "600" && mode(GAUDIT_DIR) === "700", `${mode(GAUDIT)}/${mode(GAUDIT_DIR)}`);
    ok("SEC-22 flood (5000 IP) — server tirik, ortig'i dropped", alive && done === 5000 && a.some((e) => e.ev === "dropped" || e.n > 1), `done=${done} ${floodMs}ms dropped=${a.filter((e) => e.ev === "dropped").map((e) => e.n)} lines=${a.length}`);
    // rotatsiya: 1 MB dan katta fayl → .1 (0600)
    fs.writeFileSync(GAUDIT, "x".repeat(1100 * 1024) + "\n", { mode: 0o644 });
    g = await start("g22r", GPORT, guestEnv()); await login(GPORT, ip(9, 1), "noto'g'ri"); await stop(g);
    ok("SEC-22 rotatsiya: .1 0600, yangi fayl 0600", fs.existsSync(GAUDIT + ".1") && mode(GAUDIT + ".1") === "600" && mode(GAUDIT) === "600", `.1=${mode(GAUDIT + ".1")} fayl=${mode(GAUDIT)}`);
    // symlink
    const target = path.join(ROOT, "symlink-target.txt"); fs.writeFileSync(target, "");
    fs.rmSync(GAUDIT, { force: true }); fs.symlinkSync(target, GAUDIT);
    g = await start("g22s", GPORT, guestEnv()); await login(GPORT, ip(9, 2), "noto'g'ri"); const alive22 = await health(GPORT); await stop(g);
    ok("SEC-22 fayl symlink → yozilmaydi, server tirik", fs.readFileSync(target, "utf8") === "" && alive22, `target bytes=${fs.readFileSync(target, "utf8").length}`);
    fs.rmSync(GAUDIT, { force: true });
  }

  // ---------------- SEC-23 close_office (faqat sandbox) ----------------
  if (run("SEC-23")) {
    const FAKE = path.join(ROOT, "fake-close.sh"), FLOG = path.join(ROOT, "fake-close.log");
    fs.writeFileSync(FAKE, `#!/bin/bash
# QA soxta cpanel-office: hech narsani yopmaydi, faqat log va kelishilgan javob
echo "$(date +%s) $*" >> ${FLOG}
echo "SIR-STDERR-QA" >&2
sess="$2"; force="$3"
case "$sess" in
  cp-qa-sandbox) if [ "$force" != "--force" ]; then echo '{"err":"busy","busy":["team-lead","system-architect"]}'; exit 3; fi; sleep 2; echo '{"ok":true,"secret":"SIR-STDOUT-QA"}'; exit 0 ;;
  cp-qa-hidden) sleep 2; echo '{"ok":true}'; exit 0 ;;
  *) echo '{"err":"failed"}'; exit 1 ;;
esac
`, { mode: 0o755 });
    fs.writeFileSync(FLOG, "");
    try { tmux("new-session", "-d", "-s", "cp-javlonbek", "-c", "/tmp", "bash --norc"); } catch {}
    const o = await start("o23", OPORT, { OFFICE_CLOSE_CMD: FAKE });
    const c = await wsOpen(OPORT, {}); c.ws.send(JSON.stringify({ t: "hello", v: 2 })); await sleep(2500);
    const offices = (c.msgs.find((m) => Array.isArray(m.offices)) || {}).offices;
    if (!sandboxOnly(offices)) { ok("SEC-23 sandbox tasdig'i", false, `offices=${offices} — to'xtatildi`); }
    else {
      const res = (n) => c.msgs.filter((m) => m.t === "close-result").slice(n);
      const send = (m) => c.ws.send(JSON.stringify({ t: "close_office", ...m }));
      let n = res(0).length;
      send({ office: "cp-qa-hidden" }); send({ office: "cp-qa-hidden", confirm: "x" }); send({ office: "cp-;rm", confirm: "close" }); send({ office: "qa-foreign", confirm: "close" });
      await sleep(1500);
      ok("SEC-23 confirm'siz / confirm:'x' / noto'g'ri nom (cp-;rm, qa-foreign) → kadr tashlanadi", res(n).length === 0 && fs.readFileSync(FLOG, "utf8") === "", `javoblar=${res(n).length} fake=${fs.readFileSync(FLOG, "utf8").trim()}`);
      n = res(0).length; send({ office: "cp-qa-none", confirm: "close" }); await sleep(800);
      ok("SEC-23 ro'yxatda yo'q cp-qa-none → unknown", res(n)[0]?.err === "unknown", JSON.stringify(res(n)));
      n = res(0).length; send({ office: "cp-javlonbek", confirm: "close", force: true }); await sleep(800);
      ok("SEC-23 cp-javlonbek → personal, buyruq chaqirilmaydi", res(n)[0]?.err === "personal" && !/cp-javlonbek/.test(fs.readFileSync(FLOG, "utf8")), JSON.stringify(res(n)));
      n = res(0).length; send({ office: "cp-qa-sandbox", confirm: "close" }); await sleep(1500);
      ok("SEC-23 busy (force'siz) → err busy + rollar", res(n)[0]?.err === "busy" && Array.isArray(res(n)[0].busy) && res(n)[0].busy.length === 2, JSON.stringify(res(n)));
      // parallel: ikkita klient, bir ofis
      const c2 = await wsOpen(OPORT, {}); c2.ws.send(JSON.stringify({ t: "hello", v: 2 })); await sleep(1500);
      n = res(0).length; const n2 = c2.msgs.length;
      send({ office: "cp-qa-hidden", confirm: "close" }); c2.ws.send(JSON.stringify({ t: "close_office", office: "cp-qa-hidden", confirm: "close" }));
      await sleep(500);
      const r2 = c2.msgs.slice(n2).find((m) => m.t === "close-result");
      ok("SEC-23 bir vaqtda 2-so'rov → busy-request", r2?.err === "busy-request", JSON.stringify(r2));
      await sleep(2500);
      // yopilayotgan ofis pane'iga input (force bilan 2 s davom etadi)
      const pane = execFileSync("bash", ["-c", `"${SANDBOX}" pane team-lead`], { env: process.env }).toString().trim();
      n = res(0).length; send({ office: "cp-qa-sandbox", confirm: "close", force: true }); await sleep(400);
      const before = tmux("capture-pane", "-p", "-t", pane);
      c.ws.send(JSON.stringify({ t: "input", pane, data: "echo QA-CLOSING-INPUT\r" })); await sleep(1000);
      const after = tmux("capture-pane", "-p", "-t", pane);
      await sleep(2500);
      ok("SEC-23 yopilayotgan ofis pane'iga input rad", !after.includes("QA-CLOSING-INPUT") || before.includes("QA-CLOSING-INPUT"), `pane=${pane}`);
      const all = [...c.raw, ...c2.raw].join("\n");
      ok("SEC-23 buyruq chiqishi (stdout/stderr) klientga kelmaydi", !/SIR-STDOUT-QA|SIR-STDERR-QA/.test(all), `force ok natija=${JSON.stringify(res(n))}`);
      closeAll([c2]);
    }
    closeAll([c]);
    ok("SEC-23 egasi server tirik", await health(OPORT)); await stop(o);
    g = await start("g23", GPORT, guestEnv({ OFFICE_CLOSE_CMD: FAKE }));
    const L = await login(GPORT, ip(10, 1)); const gc = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(10, 2) });
    gc.ws.send(JSON.stringify({ t: "close_office", office: "cp-qa-sandbox", confirm: "close" })); await sleep(1500);
    const gr = gc.msgs.find((m) => m.t === "close-result"); closeAll([gc]); await stop(g);
    ok("SEC-23 mehmon close_office → err guest + audit close_denied, buyruq yo'q", gr?.err === "guest" && auditLines(GAUDIT).some((e) => e.ev === "close_denied") && !/qa-sandbox$/m.test(fs.readFileSync(FLOG, "utf8").split("\n").filter((l) => !l.includes("--force") && l.includes("cp-qa-sandbox")).slice(1).join("\n")), JSON.stringify(gr));
    na("SEC-23 office-audit.jsonl 0600", "cpanel-office'ning fayli — soxta buyruq bilan tekshirilmaydi");
    try { tmux("kill-session", "-t", "=cp-javlonbek"); } catch {}
  }

  // ---------------- SEC-24 kiruvchi kadr tekshiruvi ----------------
  if (run("SEC-24")) {
    const o = await start("o24", OPORT, {});
    g = await start("g24", GPORT, guestEnv());
    const L = await login(GPORT, ip(11, 1));
    const oc = await wsOpen(OPORT, {}); const gc = await wsOpen(GPORT, { cookie: L.cookie, origin: ORIGIN, localAddress: ip(11, 2) });
    oc.ws.send(JSON.stringify({ t: "hello", v: 2 })); await sleep(2000);
    const offices = (oc.msgs.find((m) => Array.isArray(m.offices)) || {}).offices;
    const deep = { t: "hello", a: { b: { c: { d: { e: 1 } } } } };
    const many = { t: "hello" }; for (let i = 0; i < 65; i++) many["k" + i] = i;
    const frames = [JSON.stringify(deep), JSON.stringify(many), '{"t":"hello","__proto__":{"polluted":"QA"}}', '{"t":"hello","constructor":{"prototype":{"polluted":"QA"}}}',
      '{"t":"nope-QA"}', '{"t":"hello","extra":"QA-SIR-QIYMAT"}', '{"t":"input","pane":123,"data":"x"}', `{"t":"input","pane":"${"%".repeat(300)}","data":"x"}`, "[1,2]", "null", "42", "not json"];
    // 1) har xato kadr alohida egasi ulanishida (warn klient boshiga 10 s da 1 marta — sabablarni ko'rish uchun)
    const per = [];
    for (const f of frames) { const x = await wsOpen(OPORT, {}); x.ws.send(f); await sleep(250); per.push(x); }
    const perOpen = per.every((x) => x.ws.readyState === 1); closeAll(per);
    // 2) bitta egasi ulanishida 11 s xato kadr oqimi; mehmonda — tezlik limiti ostida (~8 kadr/s)
    const t0 = Date.now(); let gi = 0;
    while (Date.now() - t0 < 11000) { for (const f of frames) oc.ws.send(f); gc.ws.send(frames[gi++ % frames.length]); await sleep(130); }
    await sleep(500);
    ok("SEC-24 xato kadrlardan keyin ulanishlar ochiq (har tur alohida + 11 s oqim), serverlar tirik", perOpen && oc.ws.readyState === 1 && gc.ws.readyState === 1 && (await health(OPORT)) && (await health(GPORT)), `per=${perOpen} owner=${oc.ws.readyState} guest=${gc.ws.readyState}/${gc.closeCode}`);
    const ol = logOf(o);
    const rej = ol.split("\n").filter((l) => /kadr rad etildi/.test(l));
    const reasons = rej.map((l) => /rad etildi: ([^"]+)/.exec(l)?.[1]);
    ok("SEC-24 sabablar: too_deep, too_many_keys, unknown_t, unknown_field; qiymat yo'q", ["too_deep", "too_many_keys", "unknown_t"].every((x) => reasons.includes(x)) && reasons.some((x) => /^unknown_field/.test(x)) && !/QA-SIR-QIYMAT|nope-QA|polluted":"QA/.test(rej.join("\n")), `reasons=${[...new Set(reasons)]}`);
    const streamWarns = rej.length - frames.length;
    ok("SEC-24 warn cheklangan: 11 s oqimda bitta ulanishdan ≤2 warn", streamWarns <= 2, `alohida=${frames.length} oqim=${streamWarns}`);
    // Object.prototype buzilmadimi: keyingi haqiqiy kadr normal ishlaydi va javoblarda "polluted" yo'q
    const nb = oc.msgs.length; oc.ws.send(JSON.stringify({ t: "office", sess: "cp-qa-sandbox" })); await sleep(2500);
    const after = oc.raw.slice(0).join("\n");
    ok("SEC-24 __proto__/constructor — prototip buzilmagan (javoblarda polluted yo'q, office ishlaydi)", !/polluted/.test(after) && oc.msgs.length > nb, `yangi xabarlar=${oc.msgs.length - nb}`);
    // regress: haqiqiy kadrlar o'tadi (faqat sandbox)
    if (sandboxOnly(offices)) {
      const pane = execFileSync("bash", ["-c", `"${SANDBOX}" pane team-lead`], { env: process.env }).toString().trim();
      oc.ws.send(JSON.stringify({ t: "input", pane, data: "echo QA-REAL-FRAME\r" }));
      oc.ws.send(JSON.stringify({ t: "answer_permission", pane, id: "qa-x", choice: "1", confirm: "always" }));
      await sleep(1500);
      const cap = tmux("capture-pane", "-p", "-t", pane);
      const l2 = logOf(o).split("\n").filter((l) => /kadr rad etildi/.test(l)).length;
      ok("SEC-24 regress: input o'tadi, answer_permission confirm:'always' validatsiyadan o'tadi", cap.includes("QA-REAL-FRAME") && l2 === rej.length, `input=${cap.includes("QA-REAL-FRAME")} yangi rad=${l2 - rej.length} perm=${JSON.stringify(oc.msgs.filter((m) => m.t === "permission-result").slice(-1))}`);
    } else ok("SEC-24 regress (sandbox tasdig'i)", false, `offices=${offices}`);
    closeAll([oc, gc]); await stop(o); await stop(g);
  }

  for (const s of [...servers]) await stop(s);
  const fails = R.filter((r) => r.pass === false);
  console.log(`\nJAMI ${R.length}, PASS ${R.filter((r) => r.pass).length}, FAIL ${fails.length}, N/A ${R.filter((r) => r.pass === null).length}`);
  fails.forEach((r) => console.log(" - " + r.id + " " + r.d));
  process.exit(fails.length ? 1 : 0);
})().catch(async (e) => { console.error("FATAL", e); for (const s of [...servers]) await stop(s); process.exit(2); });
