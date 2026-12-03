"use strict";
// Mehmon emas rejimi faqat lokal so'rovga ochiq: proxy sarlavhalari, begona Host/port va Origin rad etiladi
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { createHttpHandler } = require("../../server/http");
const { isLocalRequest, isLocalOrigin } = require("../../server/security");
const { attachWs } = require("../../server/ws");

async function start({ guest = false, guestAuthed = () => false, maxGuests } = {}) {
  const pub = fs.mkdtempSync(path.join(os.tmpdir(), "co-local-"));
  fs.writeFileSync(path.join(pub, "index.html"), "<h1>ofis</h1>");
  // egasi tokeni bu yerda o'chiq (owner: false) — u test/server/owner.test.js da
  const handler = createHttpHandler({ publicDir: pub, xtermDir: pub, threeDir: pub, threeFiles: {}, guest, owner: false });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const poller = { subscribe() {}, unsubscribe() {} };
  const ws = attachWs({
    server, guest, guestAuthed, owner: false, home: "/home/u", poller, actions: {}, notifs: { items: () => [] },
    makeMirror: () => ({ close: async () => {} }), warn: () => {}, port, maxGuests,
  });
  const close = () => {
    for (const c of ws.clients) c.ws.terminate();
    ws.wss.close();
    server.close();
    fs.rmSync(pub, { recursive: true, force: true });
  };
  return { port, close, clients: ws.clients };
}

// headers.Host berilmasa 127.0.0.1:<port>
function get(port, p, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    r.on("error", reject);
    r.end();
  });
}

// WS upgrade: 101 — qabul, aks holda status kodi
function upgrade(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({
      host: "127.0.0.1", port, path: "/",
      headers: {
        Host: `127.0.0.1:${port}`, Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"), ...headers,
      },
    });
    r.on("upgrade", (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    r.on("response", (res) => { res.resume(); resolve(res.statusCode); });
    r.on("error", reject);
    r.end();
  });
}

test("isLocalRequest: Host aynan lokal:<port>, proxy sarlavhalari yo'q", () => {
  const mk = (headers) => ({ headers, socket: { localPort: 7801 } });
  for (const h of ["127.0.0.1:7801", "localhost:7801", "[::1]:7801"]) assert.ok(isLocalRequest(mk({ host: h }), 7801), h);
  assert.ok(isLocalRequest(mk({ host: "localhost:7801" })), "port berilmasa lokal port");
  for (const h of [undefined, "", "127.0.0.1", "localhost", "[::1]", "127.0.0.1:7799", "localhost:", "matrix.example.ts.net",
    "matrix.example.ts.net:7801", "evil:7801", "127.0.0.1.evil.com:7801", "localhost.evil:7801", "::1:7801", "127.0.0.1:7801 ", "LOCALHOST:78010"]) {
    assert.ok(!isLocalRequest(mk(h === undefined ? {} : { host: h }), 7801), String(h));
  }
  for (const h of ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "x-forwarded-server", "forwarded", "x-real-ip", "via", "tailscale-user-login", "tailscale-funnel-request"]) {
    assert.ok(!isLocalRequest(mk({ host: "127.0.0.1:7801", [h]: "1" }), 7801), h);
  }
});

test("HTTP (mehmon emas): proxy/begona Host 403, lokal so'rov ochiq", async () => {
  const { port, close } = await start();
  try {
    assert.strictEqual((await get(port, "/health")).body, "ok");
    assert.strictEqual((await get(port, "/", { Host: `localhost:${port}` })).status, 200);
    for (const [name, h] of [
      ["ts.net Host", { Host: "matrix.example.ts.net" }],
      ["begona Host", { Host: "evil:7788" }],
      ["boshqa port", { Host: `127.0.0.1:${port + 1}` }],
      ["portsiz Host", { Host: "127.0.0.1" }],
      ["X-Forwarded-For", { "X-Forwarded-For": "1.2.3.4" }],
      ["X-Forwarded-Port", { "X-Forwarded-Port": "443" }],
      ["Forwarded", { Forwarded: "for=1.2.3.4" }],
      ["X-Real-IP", { "X-Real-IP": "1.2.3.4" }],
      ["Via", { Via: "1.1 proxy" }],
      ["Tailscale-User-Login", { "Tailscale-User-Login": "a@b.c" }],
      ["Tailscale-Funnel-Request", { "Tailscale-Funnel-Request": "?1" }],
    ]) {
      for (const p of ["/", "/health"]) {
        const r = await get(port, p, h);
        assert.strictEqual(r.status, 403, `${name} ${p}`);
        assert.strictEqual(r.body, "", `${name} ${p}`);
      }
    }
  } finally { close(); }
});

test("WS (mehmon emas): faqat lokal Host va lokal Origin (aynan shu port)", async () => {
  const { port, close } = await start();
  try {
    assert.strictEqual(await upgrade(port), 101, "Origin'siz lokal");
    assert.strictEqual(await upgrade(port, { Origin: `http://127.0.0.1:${port}` }), 101);
    assert.strictEqual(await upgrade(port, { Host: `localhost:${port}`, Origin: `http://localhost:${port}` }), 101);
    for (const [name, h] of [
      ["ts.net Host", { Host: "matrix.example.ts.net" }],
      ["ts.net Host + lokal Origin", { Host: "matrix.example.ts.net", Origin: `http://127.0.0.1:${port}` }],
      ["boshqa port Host", { Host: `127.0.0.1:${port + 1}` }],
      ["X-Forwarded-For", { "X-Forwarded-For": "1.2.3.4" }],
      ["Tailscale-User-Login", { "Tailscale-User-Login": "a@b.c" }],
      ["Tailscale-Funnel-Request", { "Tailscale-Funnel-Request": "?1" }],
      ["begona Origin", { Origin: "http://evil.com" }],
      ["boshqa port Origin", { Origin: "http://localhost:5173" }],
      ["https Origin", { Origin: `https://127.0.0.1:${port}` }],
      ["portsiz Origin", { Origin: "http://127.0.0.1" }],
    ]) {
      assert.notStrictEqual(await upgrade(port, h), 101, name);
    }
  } finally { close(); }
});

test("mehmon rejimi: lokal cheklov qo'llanmaydi, avvalgi Origin/Host tekshiruvi", async () => {
  const { port, close } = await start({ guest: true, guestAuthed: () => true });
  try {
    const host = "matrix.example.ts.net";
    assert.strictEqual(await upgrade(port, { Host: host, Origin: `https://${host}`, "X-Forwarded-For": "1.2.3.4" }), 101);
    assert.notStrictEqual(await upgrade(port, { Host: host }), 101, "Origin'siz rad");
    assert.notStrictEqual(await upgrade(port, { Host: host, Origin: "https://evil.com" }), 101);
  } finally { close(); }
});

test("isLocalOrigin: yo'q yoki aynan http://<lokal>:<port>", () => {
  assert.ok(isLocalOrigin(undefined, 7801));
  for (const h of ["127.0.0.1", "localhost", "[::1]"]) assert.ok(isLocalOrigin(`http://${h}:7801`, 7801), h);
  for (const o of ["http://127.0.0.1:7802", "https://localhost:7801", "http://evil.example:7801", "http://localhost:7801.evil.example", "null"])
    assert.ok(!isLocalOrigin(o, 7801), o);
});

test("mehmon WS: URL bo'lmagan Origin rad etiladi, server tirik qoladi (M2)", async () => {
  const { port, close } = await start({ guest: true, guestAuthed: () => true });
  try {
    for (const o of ["null", "%%%", "x"]) {
      assert.notStrictEqual(await upgrade(port, { Origin: o }), 101, o);
      assert.strictEqual((await get(port, "/health")).body, "ok", o);
    }
  } finally { close(); }
});

test("config: mehmon rejimi standart 127.0.0.1 da, OFFICE_HOST bilan almashtiriladi (M8)", () => {
  const { execFileSync } = require("child_process");
  const host = (extra) => {
    const env = { ...process.env, OFFICE_GUEST: "1", OFFICE_PASSWORD: "abcdefghijkl", ...extra };
    if (!("OFFICE_HOST" in extra)) delete env.OFFICE_HOST;
    return execFileSync(process.execPath, ["-p", `require(${JSON.stringify(path.join(__dirname, "../../server/config"))}).HOST`], { env }).toString().trim();
  };
  assert.strictEqual(host({}), "127.0.0.1");
  assert.strictEqual(host({ OFFICE_HOST: "0.0.0.0" }), "0.0.0.0");
});

// ws klient: ochilsa "open", rad etilsa HTTP status kodi
function wsOpen(port, origin) {
  const WebSocket = require("ws");
  const sock = new WebSocket(`ws://127.0.0.1:${port}/`, origin ? { origin } : {});
  sock.on("message", () => {});
  return new Promise((resolve) => {
    sock.on("open", () => resolve({ sock, res: "open" }));
    sock.on("unexpected-response", (req, res) => { res.resume(); resolve({ sock, res: res.statusCode }); });
    sock.on("error", () => {});
  });
}

test("WS: xabar hajmi 64 KiB bilan cheklangan (L2)", async () => {
  const { MAX_PAYLOAD } = require("../../server/ws");
  const { port, close } = await start();
  try {
    const { sock, res } = await wsOpen(port);
    assert.strictEqual(res, "open");
    const code = await new Promise((resolve) => { sock.on("close", resolve); sock.send("x".repeat(MAX_PAYLOAD + 1)); });
    assert.strictEqual(code, 1009);
    assert.strictEqual((await get(port, "/health")).body, "ok");
  } finally { close(); }
});

test("WS: katta xabar faqat o'sha klientni yopadi; boshqa klientlar va yangi ulanishlar ishlayveradi", async () => {
  const { MAX_PAYLOAD } = require("../../server/ws");
  const { port, close, clients } = await start();
  try {
    const a = await wsOpen(port), b = await wsOpen(port);
    assert.strictEqual(a.res, "open");
    assert.strictEqual(b.res, "open");
    assert.strictEqual(clients.size, 2);
    const code = await new Promise((resolve) => { a.sock.on("close", resolve); a.sock.send(Buffer.alloc(MAX_PAYLOAD + 1, 0xff)); });
    assert.strictEqual(code, 1009);
    // B: buzilgan xabar, keyin oddiy xabar — ulanish ochiq, xabar ishlanadi
    b.sock.send("{buzilgan");
    // katta, lekin to'g'ri kadr: JSON bo'shliqlari bilan to'ldirilgan (noma'lum maydon ws-validate'da rad etiladi)
    b.sock.send(JSON.stringify({ t: "hello", v: 2 }) + " ".repeat(MAX_PAYLOAD - 100));
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(b.sock.readyState, 1);
    assert.strictEqual(clients.size, 1);
    assert.strictEqual([...clients][0].v, 2, "B ning xabari ishlandi");
    const c = await wsOpen(port);
    assert.strictEqual(c.res, "open");
    assert.strictEqual((await get(port, "/health")).body, "ok");
  } finally { close(); }
});

test("mehmon WS: bir vaqtdagi ulanishlar soni cheklangan (L2)", async () => {
  const { port, close, clients } = await start({ guest: true, guestAuthed: () => true, maxGuests: 2 });
  const origin = `http://127.0.0.1:${port}`;
  const socks = [];
  try {
    for (let i = 0; i < 2; i++) {
      const r = await wsOpen(port, origin);
      socks.push(r.sock);
      assert.strictEqual(r.res, "open", String(i));
    }
    const extra = await wsOpen(port, origin);
    assert.notStrictEqual(extra.res, "open", "3-ulanish rad etiladi");
    socks[0].close();
    while (clients.size >= 2) await new Promise((r) => setTimeout(r, 10));
    const again = await wsOpen(port, origin);
    socks.push(again.sock);
    assert.strictEqual(again.res, "open", "joy bo'shagach yana ulanadi");
  } finally {
    for (const s of socks) s.terminate();
    close();
  }
});
