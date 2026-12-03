"use strict";
// server/index.js: unhandledRejection — faqat log (server ishlayveradi), uncaughtException — log va exit(1).
// Bola jarayonda: port 0 (tasodifiy), HOME — bo'sh vaqtinchalik papka (haqiqiy fayllar o'qilmaydi)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const INDEX = path.join(__dirname, "../../server/index.js");

function runChild(code) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "co-proc-"));
  try {
    return spawnSync(process.execPath, ["-e", `require(${JSON.stringify(INDEX)}); ${code}`], {
      env: { PATH: process.env.PATH, HOME: home, OFFICE_PORT: "0" }, encoding: "utf8", timeout: 10000,
    });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

test("index: unhandledRejection log qilinadi, jarayon tushmaydi", () => {
  const r = runChild(`setTimeout(() => Promise.reject(new Error("boom-rej")), 50); setTimeout(() => { console.log("tirik"); process.exit(0); }, 300);`);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stderr, /unhandledRejection: Error: boom-rej/);
  assert.match(r.stdout, /tirik/);
});

test("index: uncaughtException log qilinadi va exit(1)", () => {
  const r = runChild(`setTimeout(() => { throw new Error("boom-exc"); }, 50); setTimeout(() => process.exit(0), 3000);`);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /uncaughtException: Error: boom-exc/);
});
