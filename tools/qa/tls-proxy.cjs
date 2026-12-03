#!/usr/bin/env node
// QA: Funnel'siz Funnel sharoiti — lokal TLS reverse proxy (https/wss → http/ws), faqat 127.0.0.1.
// Mehmon sahifasini https + wss orqali ochib, CSP ('self' → wss), cookie (Secure) va X-Forwarded-For'ni
// internetga ochmasdan tekshirish uchun (security-engineer, CSP enforce sharti).
//
//   node tools/qa/tls-proxy.cjs --target 7781 [--port 7843] [--xff 203.0.113.7]
//
// Sertifikat o'z-o'zidan imzolangan, /tmp/co-tls-proxy/ ga openssl bilan bir marta yaratiladi
// (brauzerda "Advanced → Proceed" kerak). Proxy Funnel kabi X-Forwarded-For / X-Forwarded-Proto qo'shadi,
// shuning uchun mehmon serverini OFFICE_TRUSTED_PROXY=127.0.0.1,::1 bilan ishga tushiring.
// Mehmon emas (egasi) rejimidagi server proxy sarlavhalarini 403 bilan rad etadi — bu to'g'ri xulq.
"use strict";

const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const { execFileSync } = require("child_process");

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const TARGET = Number(opt("--target", 0));
const PORT = Number(opt("--port", 7843));
const HOST = "127.0.0.1"; // faqat lokal — boshqa interfeys taqiqlangan
const XFF = opt("--xff", "203.0.113.7"); // TEST-NET-3: "internetdagi mehmon" manzili
if (!TARGET) {
  console.error("Foydalanish: node tools/qa/tls-proxy.cjs --target <mehmon server porti> [--port 7843] [--xff IP]");
  process.exit(2);
}
// architecture.md §6.1: jonli nusxa, Funnel va boshqa band portlar — na tinglash, na ulanish
const FORBIDDEN = [7788, 7799, 3200, 3410, 3500, 3600, 7890, 8443, 10000];
if (FORBIDDEN.includes(TARGET) || FORBIDDEN.includes(PORT)) {
  console.error(`Taqiqlangan port (${FORBIDDEN.join(", ")}) — §6.1`);
  process.exit(2);
}

const dir = "/tmp/co-tls-proxy";
const key = path.join(dir, "key.pem");
const crt = path.join(dir, "cert.pem");
if (!fs.existsSync(key) || !fs.existsSync(crt)) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "7",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "ignore" });
}

// Funnel kabi: asl Host saqlanadi, XFF va proto qo'shiladi
const fwdHeaders = (req) => ({ ...req.headers, "x-forwarded-for": XFF, "x-forwarded-proto": "https" });

const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(crt) }, (req, res) => {
  const up = http.request({ host: "127.0.0.1", port: TARGET, method: req.method, path: req.url, headers: fwdHeaders(req) }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
});

// WebSocket: upgrade so'rovini xom holda uzatamiz, keyin ikki tomonlama pipe
server.on("upgrade", (req, sock, head) => {
  const up = http.request({ host: "127.0.0.1", port: TARGET, method: req.method, path: req.url, headers: fwdHeaders(req) });
  up.on("upgrade", (r, upSock, upHead) => {
    const lines = [`HTTP/1.1 ${r.statusCode} ${r.statusMessage}`];
    for (let i = 0; i < r.rawHeaders.length; i += 2) lines.push(`${r.rawHeaders[i]}: ${r.rawHeaders[i + 1]}`);
    sock.write(lines.join("\r\n") + "\r\n\r\n");
    if (upHead && upHead.length) sock.write(upHead);
    if (head && head.length) upSock.write(head);
    upSock.pipe(sock).pipe(upSock);
    const close = () => { sock.destroy(); upSock.destroy(); };
    sock.on("error", close);
    upSock.on("error", close);
  });
  // Server upgrade'ni rad etsa (403/429) — javobni klientga uzatib yopamiz
  up.on("response", (r) => {
    sock.end(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  up.on("error", () => sock.destroy());
  up.end();
});

server.listen(PORT, HOST, () => {
  const a = server.address();
  if (!a || a.address !== "127.0.0.1") {
    console.error(`bind ${a && a.address} — faqat 127.0.0.1 ruxsat`);
    process.exit(1);
  }
  console.log(`TLS proxy: https://localhost:${PORT}/ → http://127.0.0.1:${TARGET} (XFF ${XFF}). To'xtatish: Ctrl+C`);
});
