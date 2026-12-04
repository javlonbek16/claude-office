"use strict";
// build.sh chiqish papkasi himoyasi (T-11): rm -rf dan oldin xavfli yo'llar rad etiladi.
// Xavfsizlik: build.sh nusxasi soxta manba papkada ishga tushadi va PATH boshida soxta rm turadi — himoya
// ishlamasa ham haqiqiy hech narsa o'chirilmaydi, faqat belgi fayli paydo bo'ladi (test yiqiladi).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const REPO = path.resolve(__dirname, "../..");

function sandbox(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "co-build-guard-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const src = path.join(root, "work", "src");
  const home = path.join(root, "home");
  const bin = path.join(root, "bin");
  for (const d of [src, home, bin]) fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(path.join(REPO, "build.sh"), path.join(src, "build.sh"));
  fs.chmodSync(path.join(src, "build.sh"), 0o755);
  const marker = path.join(root, "rm-called");
  fs.writeFileSync(path.join(bin, "rm"), `#!/bin/sh\nprintf '%s\\n' "$*" >>"${marker}"\nexit 97\n`, { mode: 0o755 });
  const run = (args, { cwd = root, env = {} } = {}) => {
    try { fs.rmSync(marker, { force: true }); } catch {}
    const r = spawnSync("bash", [path.join(src, "build.sh"), ...args], {
      cwd, encoding: "utf8", env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, ...env },
    });
    return { code: r.status, stderr: r.stderr, rmCalled: fs.existsSync(marker) };
  };
  return { root, src, home, run };
}

test("build.sh: xavfli chiqish papkasi rad etiladi, rm chaqirilmaydi", (t) => {
  const sb = sandbox(t);
  fs.symlinkSync(sb.home, path.join(sb.root, "home-link"));
  fs.symlinkSync(sb.src, path.join(sb.root, "src-link"));
  const cases = [
    ["/"], ["//"], ["/."], ["/tmp/.."],
    [sb.home], [sb.home + "/"], [path.join(sb.home, "x", "..")], [path.join(sb.root, "home-link")],
    [sb.src], [path.join(sb.root, "src-link")], [path.join(sb.src, "..")], [path.join(sb.root, "work")], [sb.root],
    ["--commercial", sb.src],
    // repo ichidagi papkalar (dist/ dan tashqari)
    ...[".git", "server", "public", "tools", "test", "dist-x", path.join("x", "dist"), path.join("dist", "..", "server")].map((d) => [path.join(sb.src, d)]),
  ];
  for (const args of cases) {
    const r = sb.run(args);
    assert.equal(r.code, 2, `${args.join(" ")}: ${r.stderr}`);
    assert.match(r.stderr, /xavfli, rad etildi/, args.join(" "));
    assert.equal(r.rmCalled, false, `${args.join(" ")}: rm chaqirildi`);
  }
  // nisbiy yo'l: manba papkaning o'zidan "." va ".."
  for (const rel of [".", ".."]) {
    const r = sb.run([rel], { cwd: sb.src });
    assert.equal(r.code, 2, `${rel}: ${r.stderr}`);
    assert.equal(r.rmCalled, false, rel);
  }
  // $HOME ning ota papkasi (src $HOME tashqarisida bo'lsa ham)
  const home2 = path.join(sb.root, "h2", "home");
  fs.mkdirSync(home2, { recursive: true });
  for (const out of [path.join(sb.root, "h2"), home2]) {
    const r = sb.run([out], { env: { HOME: home2 } });
    assert.equal(r.code, 2, `${out}: ${r.stderr}`);
    assert.equal(r.rmCalled, false, out);
  }
  // HOME bo'sh/yo'q — uy papkasi os.userInfo() dan olinadi (o'zi va ota papkasi rad)
  const uh = os.userInfo().homedir;
  for (const out of [uh, path.dirname(uh)]) {
    const r = sb.run([out], { env: { HOME: "" } });
    assert.equal(r.code, 2, `${out}: ${r.stderr}`);
    assert.equal(r.rmCalled, false, out);
  }
  // bo'sh argument va argumentsiz — rm yo'q
  for (const args of [[""], []]) {
    const r = sb.run(args);
    assert.notEqual(r.code, 0);
    assert.equal(r.rmCalled, false, JSON.stringify(args));
  }
});

test("build.sh: oddiy chiqish papkasi himoyadan o'tadi (rm gacha yetadi)", (t) => {
  const sb = sandbox(t);
  for (const out of [path.join(sb.root, "dist"), path.join(sb.root, "new", "deep", "dist"), path.join(sb.src, "dist"), path.join(sb.src, "dist", "sub"), path.join(sb.home, "build")]) {
    const r = sb.run([out]);
    assert.equal(r.rmCalled, true, `${out}: ${r.stderr}`);
    assert.equal(r.code, 97, r.stderr);
  }
});
