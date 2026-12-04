"use strict";
// Global test qo'riqchisi (R0). npm skriptlari `node --require ./test/setup.js --test ...` bilan yuklaydi.
// node --test har test faylini alohida jarayonda ochadi: --require va process.env bolalarga o'tadi, shuning uchun
// sozlash faqat birinchi (ota) jarayonda qilinadi, bolalarda — CO_TEST_GUARD bo'yicha o'tkazib yuboriladi.
//
// 1) PATH boshiga shim papkasi: tmux va cpanel-* chaqirilsa stderr'ga "tashqi buyruq chaqirildi: <nom>" yozib,
//    nol bo'lmagan kod bilan chiqadi — soxta buyruq unutilsa test haqiqiy ofisga tegmaydi. O'z soxtasini PATH
//    boshiga qo'ygan test baribir o'z soxtasini oladi (u shim'dan oldin turadi). Haqiqiy ~/.local/bin PATH'dan olinadi.
// 2) HOME — vaqtinchalik papka: server/config.js PATH boshiga $HOME/.local/bin qo'yadi, haqiqiy HOME'da u yerda
//    haqiqiy cpanel-* turadi va shim'ni yopib qo'yardi.
// 3) OFFICE_* jonli papkaga (~/.local/share/claude-office) yoki 7788/7799 portga qarasa — ishga tushmaydi.
// Shim chaqiruvlari ro'yxati ota jarayon tugaganda stderr'ga chiqadi va natija yiqiladi.
const fs = require("fs");
const os = require("os");
const path = require("path");

const SHIMS = [
  "tmux", "cpanel", "cpanel-state", "cpanel-wake", "cpanel-sessions", "cpanel-view", "cpanel-office",
  "cpanel-hook", "cpanel-hire", "cpanel-team",
];
const SHIM_EXIT = 97;

function checkEnv(env, realHome) {
  const live = path.join(realHome, ".local", "share", "claude-office");
  const bad = [];
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith("OFFICE_") || !v) continue;
    if (v.includes(live)) bad.push(`${k}=${v} (jonli papka)`);
    if (k === "OFFICE_PORT" && (v === "7788" || v === "7799")) bad.push(`${k}=${v} (jonli port)`);
  }
  return bad;
}

if (!process.env.CO_TEST_GUARD) {
  const realHome = os.homedir();
  const bad = checkEnv(process.env, realHome);
  if (bad.length) {
    process.stderr.write(`test qo'riqchisi: OFFICE_* jonli ofisga qarayapti, testlar ishga tushmaydi:\n  ${bad.join("\n  ")}\n`);
    process.exit(2);
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "co-test-guard-"));
  const bin = path.join(root, "bin");
  const home = path.join(root, "home");
  const calls = path.join(root, "calls.log");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  for (const name of SHIMS) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh
echo "tashqi buyruq chaqirildi: ${name} $*" >&2
echo "${name} $*" >> '${calls}'
exit ${SHIM_EXIT}
`, { mode: 0o755 });
  }
  process.env.CO_TEST_GUARD = root;
  process.env.CO_TEST_REAL_HOME = realHome;
  process.env.HOME = home;
  for (const k of ["XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME"]) delete process.env[k];
  // haqiqiy ~/.local/bin (cpanel-* shu yerda) PATH'dan olib tashlanadi — ro'yxatda yo'q cpanel-* ham topilmasin
  const realBin = path.join(realHome, ".local", "bin");
  const rest = (process.env.PATH || "/usr/bin:/bin").split(":").filter((p) => p && path.resolve(p) !== realBin);
  process.env.PATH = [bin, ...rest].join(":");
  process.on("exit", (code) => {
    let log = "";
    try { log = fs.readFileSync(calls, "utf8").trim(); } catch {}
    fs.rmSync(root, { recursive: true, force: true });
    if (!log) return;
    process.stderr.write(`\ntest qo'riqchisi: tashqi buyruq chaqirildi (soxtasi unutilgan):\n  ${log.split("\n").join("\n  ")}\n`);
    if (!code) process.exitCode = 1;
  });
}

module.exports = { SHIMS, SHIM_EXIT, checkEnv };
