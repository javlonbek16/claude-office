"use strict";
// --apply preflight/staging xatolari: jonli papka, server va stub'ga tegilmasdan to'xtaydi; dry-run — faqat ogohlantirish
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

async function liveSandbox(t) {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.resetCalls(sb);
  const pid = h.readPid(h.livePidFile(sb));
  let before = h.snapshot(sb.root, [sb.qaRoot]);
  const rebase = () => { before = h.snapshot(sb.root, [sb.qaRoot]); };
  const unchanged = (what) => {
    assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before, `${what}: sandbox fs changed`);
    assert.deepEqual(h.calls(sb), [], `${what}: cpanel-office called`);
    assert.deepEqual(h.listenPids(sb.port), [pid], `${what}: live pid`);
    assert.deepEqual(h.leftoverTmp(sb), [], `${what}: /tmp dirs left`);
  };
  return { sb, unchanged, rebase };
}

test("preflight: --apply stops on high load / pid file mismatch / missing live dir; dry-run only warns", async (t) => {
  const { sb, unchanged, rebase } = await liveSandbox(t);

  let r = await h.runDeploy(sb, ["--apply", "--yes"], { env: { DEPLOY_MAX_LOAD: "0" } });
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /load average yuqori: [\d.]+ \(>= 0\)/);
  assert.doesNotMatch(r.stdout, /Testlar:/);
  unchanged("load --apply");

  r = await h.runDeploy(sb, [], { env: { DEPLOY_MAX_LOAD: "0" } });
  assert.equal(r.code, 0, r.all);
  assert.match(r.stderr, /load average yuqori.*\(--apply rejimida shu yerda to'xtardi\)/);
  assert.match(r.stderr, /preflight xatolari bor — --apply rejimida yangilash boshlanmasdi/);
  unchanged("load dry-run");

  // pid fayli boshqa jarayonni ko'rsatadi: cpanel-office restart 7811 dagisini to'xtata olmaydi
  const pf = h.livePidFile(sb);
  const saved = fs.readFileSync(pf);
  fs.writeFileSync(pf, "1\n");
  rebase();
  r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, new RegExp(`${sb.port} dagi jarayon \\(\\d+\\) pid fayldagi \\(1\\) emas`));
  unchanged("pid mismatch");
  fs.writeFileSync(pf, saved);
  rebase();

  r = await h.runDeploy(sb, ["--apply", "--yes"], { env: { DEPLOY_LIVE_DIR: path.join(sb.root, "live", "missing") } });
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /jonli nusxa topilmadi: /);
  unchanged("missing live dir");

  r = await h.runDeploy(sb, ["--apply", "--yes"], { env: { DEPLOY_CPANEL_OFFICE: path.join(sb.root, "bin", "missing") } });
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /cpanel-office topilmadi: /);
  unchanged("missing cpanel-office");
});

test("preflight: working tree must be main, clean, without untracked build inputs (without --ref)", async (t) => {
  const { sb, unchanged } = await liveSandbox(t);
  const repo = sb.repo;
  const restore = () => {
    h.git(repo, "checkout", "-q", "-f", "main");
    h.git(repo, "clean", "-q", "-fd", "--", "public");
    try { h.git(repo, "branch", "-q", "-D", "dt-other"); } catch { /* yo'q */ }
  };
  t.after(restore);

  h.git(repo, "checkout", "-q", "-b", "dt-other");
  let r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /branch main emas: dt-other/);
  restore();

  fs.appendFileSync(path.join(repo, "server.js"), "// dirty\n");
  r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /git toza emas/);
  restore();

  fs.writeFileSync(path.join(repo, "public/deploy-test-untracked.js"), "x\n");
  r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /build kirishlarida kuzatilmagan fayllar: \?\? public\/deploy-test-untracked\.js/);
  restore();
  unchanged("git checks");
});

test("--ref errors and staging failures stop before the swap (unknown ref, package.json, tests, junk, smoke)", async (t) => {
  const { sb, unchanged } = await liveSandbox(t);
  const cases = [
    ["dt-nope", /ref topilmadi: dt-nope/],
    ["dt-pkgdiff", /package\.json dt-pkgdiff da va \S+ da farq qiladi/],
    ["dt-failtest", /testlar o'tmadi/],
    ["dt-junk", /build'da keraksiz fayllar: \.\/public\/deploy-test\.js\.map/],
    ["dt-smokefail", /smoke serveri ishga tushmadi/],
  ];
  for (const [ref, re] of cases) {
    const r = await h.runDeploy(sb, ["--ref", ref, "--apply", "--yes"]);
    assert.equal(r.code, 1, `${ref}\n${r.all}`);
    assert.match(r.stderr, re, ref);
    assert.doesNotMatch(r.stdout, /== 3\. Zaxira/, ref);
    unchanged(ref);
  }
  assert.ok(!fs.existsSync(path.join(sb.qaRoot, "home")), "QA sandbox is down after a smoke failure");
});

test("preflight: stale node_modules (installed ws differs from package-lock.json) — --apply stops, dry-run warns", async (t) => {
  const { sb, unchanged } = await liveSandbox(t);
  // Fixture repo'ning node_modules (symlink) vaqtincha haqiqiy papka bilan almashtiriladi: three/@xterm — symlink,
  // ws — nusxa, package.json versiyasi boshqa. Repo'da node_modules .git/info/exclude da — git tekshiruvlari toza qoladi.
  const nmLink = path.join(sb.repo, "node_modules");
  const realNm = fs.realpathSync(nmLink);
  const restore = () => { fs.rmSync(nmLink, { recursive: true, force: true }); fs.symlinkSync(realNm, nmLink); };
  t.after(restore);
  fs.rmSync(nmLink);
  fs.mkdirSync(nmLink);
  for (const e of fs.readdirSync(realNm)) if (e !== "ws") fs.symlinkSync(path.join(realNm, e), path.join(nmLink, e));
  fs.cpSync(path.join(realNm, "ws"), path.join(nmLink, "ws"), { recursive: true });
  const wsPkg = path.join(nmLink, "ws/package.json");
  const lockVer = JSON.parse(fs.readFileSync(wsPkg, "utf8")).version;
  fs.writeFileSync(wsPkg, fs.readFileSync(wsPkg, "utf8").replace(`"version": "${lockVer}"`, '"version": "0.0.0-dt"'));

  let r = await h.runDeploy(sb, ["--apply", "--yes"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.stdout, new RegExp(`MOS EMAS: ws o'rnatilgan 0\\.0\\.0-dt, package-lock\\.json ${lockVer.replace(/\./g, "\\.")}`));
  assert.match(r.stderr, /node_modules package-lock\.json bilan mos emas/);
  assert.doesNotMatch(r.stdout, /Testlar:/);
  unchanged("stale node_modules --apply");

  r = await h.runDeploy(sb, []);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stderr, /node_modules package-lock\.json bilan mos emas.*\(--apply rejimida shu yerda to'xtardi\)/);
  unchanged("stale node_modules dry-run");
});
