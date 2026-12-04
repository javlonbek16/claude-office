"use strict";
// tools/deploy.sh testlari uchun qum quti (sandbox): soxta HOME, soxta jonli papka (oldingi build), soxta cache va
// soxta cpanel-office (bash stub). Haqiqiy ~/.local/share/claude-office, 7788/7799, ~/.cache/claude-office*,
// ~/.config/cpanel/office-owner.token, haqiqiy cpanel-office va tailscale'ga hech qachon tegilmaydi: har deploy.sh chaqiruvidan oldin --print-config
// natijasi tekshiriladi (barcha yo'llar sandbox ichida, portlar 7811..7830).
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");

const REPO = path.resolve(__dirname, "../..");
const REAL_HOME = os.homedir();
const DEPLOY = path.join(REPO, "tools/deploy.sh");
const PORT_MIN = 7811;
const PORT_MAX = 7830;
const FORBIDDEN_PORTS = new Set([7788, 7799]);
const MAX_LOAD = 14;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// PATH: haqiqiy HOME ostidagi kataloglar (~/.local/bin: haqiqiy cpanel-office, cpanel-state, ...) olib tashlanadi
const SAFE_PATH = (process.env.PATH || "/usr/bin:/bin").split(":")
  .filter((p) => p && !(p === REAL_HOME || p.startsWith(REAL_HOME + "/"))).join(":");

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });

// --- yuk (shared-laptop qoidasi) -------------------------------------------------------------------------------

async function waitLoad(log = console.log) {
  const maxWaitS = Number(process.env.DEPLOY_TEST_LOAD_WAIT || 600);
  const t0 = Date.now();
  for (;;) {
    const load = Number(fs.readFileSync("/proc/loadavg", "utf8").split(" ")[0]);
    if (load < MAX_LOAD) return load;
    if (Date.now() - t0 > maxWaitS * 1000) throw new Error(`load average ${load} >= ${MAX_LOAD} for ${maxWaitS}s — run later`);
    log(`# load average ${load} >= ${MAX_LOAD}, waiting...`);
    await sleep(15000);
  }
}

// --- portlar ---------------------------------------------------------------------------------------------------

const usedPorts = new Set();
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}
async function freePort() {
  for (let p = PORT_MIN; p <= PORT_MAX; p++) {
    if (usedPorts.has(p) || FORBIDDEN_PORTS.has(p)) continue;
    if (await portFree(p)) { usedPorts.add(p); return p; }
  }
  throw new Error(`no free port in ${PORT_MIN}..${PORT_MAX}`);
}

// --- fixture repo (bir marta) ------------------------------------------------------------------------------------
// Joriy HEAD'ning vaqtinchalik klonu: main branch, ishchi daraxtdagi tools/ (sinalayotgan deploy.sh) commit qilingan,
// test/server — bitta tez test (deploy preflight'i yo'li o'zgarmaydi, faqat tezroq). Teg dt-broken — server.js jonli
// (stub ishga tushirgan, DEPLOY_STUB_LIVE=1) serverda yiqiladi, staging smoke'da emas: avtomatik rollback yo'li.
// base — fixture'dan ./build.sh bilan yig'ilgan "oldingi" jonli nusxa (+ belgi fayli).

const OLD_MARKER = "public/deploy-test-old.txt";
let fixtureP = null;
let fixtureDir = null;

const LOG_HOOK = `if (process.env.DEPLOY_STUB_LIVE === "1" && process.env.DEPLOY_TEST_LOG_MODE) {
  const http = require("http");
  const emit = http.Server.prototype.emit;
  let done = false;
  // SIGTERM'ga javob bermaydigan server (server/index.js handler'i require'dan keyin olib tashlanadi)
  if (process.env.DEPLOY_TEST_IGNORE_TERM === "1") setImmediate(() => { process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => {}); });
  // Ishga tushishdagi xato (restartdan keyin, jonli tekshiruvdan oldin)
  if (process.env.DEPLOY_TEST_LOG_MODE === "startup") console.error("Error: deploy-test startup error");
  http.Server.prototype.emit = function (ev, req, ...rest) {
    if (ev === "request" && !done && req.headers["x-forwarded-for"]) {
      done = true;
      const mode = process.env.DEPLOY_TEST_LOG_MODE;
      if (mode === "text") console.error("TypeError: deploy-test log error");
      if (mode === "noisy") {
        console.error("Error: deploy-test noisy error");
        for (let i = 0; i < 300; i++) console.log("deploy-test filler " + "x".repeat(1000));
      }
      const slog = process.env.DEPLOY_TEST_SERVER_LOG;
      if (mode === "json-error") {
        // Server JSON logini aylantiradi: eski fayl .1 ga, yangisi kichikroq — boshidan o'qilishi kerak
        try { require("fs").renameSync(slog, slog + ".1"); } catch {}
        require("fs").appendFileSync(slog, '{"level":"error","msg":"deploy-test json error"}\\n');
      }
      if (mode === "json-info") require("fs").appendFileSync(slog, '{"level":"info","msg":"Error: deploy-test mentioned at info level"}\\n');
    }
    return emit.call(this, ev, req, ...rest);
  };
}
`;

function git(cwd, ...args) {
  return sh("git", ["-C", cwd, "-c", "user.name=deploy-test", "-c", "user.email=deploy-test@local", ...args]).trim();
}

function fixture() {
  if (!fixtureP) fixtureP = Promise.resolve().then(makeFixture);
  return fixtureP;
}

function makeFixture() {
  fixtureDir = fs.mkdtempSync("/tmp/co-deploy-fixture-");
  const repo = path.join(fixtureDir, "repo");
  const head = git(REPO, "rev-parse", "HEAD");
  sh("git", ["clone", "-q", "--shared", "--no-checkout", REPO, repo]);
  git(repo, "checkout", "-q", "-B", "main", head);
  const nm = fs.realpathSync(path.join(REPO, "node_modules"));
  fs.symlinkSync(nm, path.join(repo, "node_modules"));
  fs.appendFileSync(path.join(repo, ".git/info/exclude"), "node_modules\n");
  // Sinalayotgan skriptlar — ishchi daraxtdan (commit qilinmagan bo'lsa ham)
  fs.rmSync(path.join(repo, "tools"), { recursive: true, force: true });
  fs.cpSync(path.join(REPO, "tools"), path.join(repo, "tools"), { recursive: true });
  fs.rmSync(path.join(repo, "test/server"), { recursive: true, force: true });
  fs.mkdirSync(path.join(repo, "test/server"), { recursive: true });
  fs.writeFileSync(path.join(repo, "test/server/index.js"),
    '"use strict";\nrequire("node:test")("deploy-test fixture: preflight tests run", () => {});\n');
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "deploy-test fixture");
  // Variantlar (teglar, main'dan bittadan commit): --ref bilan preflight/staging/jonli xato yo'llari uchun
  const variant = (tag, fn) => {
    git(repo, "checkout", "-q", "-B", "dt-variant", "main");
    fn(repo);
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", `deploy-test: ${tag}`);
    git(repo, "tag", tag);
    git(repo, "checkout", "-q", "main");
  };
  const prepend = (f, s) => fs.writeFileSync(path.join(repo, f), s + fs.readFileSync(path.join(repo, f), "utf8"));
  // Faqat stub ishga tushirgan jonli serverda yiqiladi (staging smoke'dan o'tadi) — avtomatik rollback
  variant("dt-broken", () => prepend("server.js", 'if (process.env.DEPLOY_STUB_LIVE === "1") throw new Error("deploy-test: broken build");\n'));
  // Har doim yiqiladi — staging smoke'da to'xtaydi
  variant("dt-smokefail", () => prepend("server.js", 'throw new Error("deploy-test: smoke must fail");\n'));
  // Build'da keraksiz fayl (*.map)
  variant("dt-junk", (r) => fs.writeFileSync(path.join(r, "public/deploy-test.js.map"), "{}\n"));
  // Preflight testlari yiqiladi
  variant("dt-failtest", (r) => fs.writeFileSync(path.join(r, "test/server/index.js"),
    '"use strict";\nrequire("node:test")("deploy-test: failing", () => { throw new Error("deploy-test: preflight test fails"); });\n'));
  // Teg lock'idagi ws versiyasi o'rnatilganidan farq qiladi — symlink qilingan node_modules mos kelmaydi (lockcheck)
  variant("dt-pkgdiff", (r) => {
    const p = path.join(r, "package-lock.json"), lock = JSON.parse(fs.readFileSync(p, "utf8"));
    lock.packages["node_modules/ws"].version = "0.0.0-dt";
    fs.writeFileSync(p, JSON.stringify(lock, null, 2) + "\n");
  });
  // Jonli serverda (DEPLOY_STUB_LIVE=1) birinchi X-Forwarded-For so'rovida (deploy.sh jonli tekshiruvi, restartdan
  // keyin) DEPLOY_TEST_LOG_MODE bo'yicha logga yozadi — jonli log tekshiruvi uchun
  variant("dt-logs", () => prepend("server.js", LOG_HOOK));
  // build.sh o'ziga kelgan CO_* muhitini DEPLOY_TEST_ENV_DUMP ga yozadi, haqiqiy build'ni bajaradi va 3 bilan chiqadi
  // (build profili --ref yo'lida build.sh gacha yetadimi — smoke'siz, tez)
  variant("dt-envdump", (r) => {
    fs.renameSync(path.join(r, "build.sh"), path.join(r, "build-real.sh"));
    fs.writeFileSync(path.join(r, "build.sh"), '#!/usr/bin/env bash\nenv | grep "^CO_" | sort >"${DEPLOY_TEST_ENV_DUMP:?}"\n' +
      '"$(dirname "$0")/build-real.sh" "$@" || exit\nexit 3\n', { mode: 0o755 });
  });
  git(repo, "branch", "-q", "-D", "dt-variant");
  const base = path.join(fixtureDir, "base");
  sh(path.join(repo, "build.sh"), [base]);
  fs.writeFileSync(path.join(base, OLD_MARKER), "old\n");
  return { dir: fixtureDir, repo, base, head: git(repo, "rev-parse", "HEAD") };
}

// Egasi tokenidan oldingi reliz (standart: reliz-a.1) — o'z build.sh i bilan yig'ilgan nusxa (bir marta, fixture ichida)
const OLD_RELEASE = process.env.DEPLOY_TEST_OLD_TAG || "reliz-a.1";
let oldReleaseP = null;
function oldRelease() {
  if (!oldReleaseP) oldReleaseP = fixture().then((fx) => {
    const src = path.join(fx.dir, "old-src");
    const out = path.join(fx.dir, "old-build");
    fs.mkdirSync(src);
    sh("bash", ["-c", 'git -C "$1" archive "$2" | tar -x -C "$3"', "-", REPO, OLD_RELEASE, src]);
    if (fs.existsSync(path.join(src, "server/owner.js"))) throw new Error(`${OLD_RELEASE} already has server/owner.js`);
    fs.symlinkSync(fs.realpathSync(path.join(REPO, "node_modules")), path.join(src, "node_modules"));
    sh(path.join(src, "build.sh"), [out]);
    return { tag: OLD_RELEASE, dir: out };
  });
  return oldReleaseP;
}

function removeFixture() {
  if (fixtureDir && fixtureDir.startsWith("/tmp/co-deploy-fixture-")) fs.rmSync(fixtureDir, { recursive: true, force: true });
  fixtureDir = null;
  fixtureP = null;
  oldReleaseP = null;
}

// --- stub'lar ----------------------------------------------------------------------------------------------------

// Soxta cpanel-office: haqiqiysining start/stop/restart/status/guest start|stop mantig'i, yo'llar va portlar
// sandbox'ga qotirilgan; tailscale yo'q — "funnel on/off" faqat logga. Har chaqiruv argumentlari calls.log ga.
// Serverlar sandbox HOME bilan ishga tushadi: egasi tokeni fayli o'sha HOME'da yaratiladi. DEPLOY_STUB_TOKEN_FILE —
// faqat jonli (egasi) serverga OFFICE_OWNER_TOKEN_FILE (deploy.sh o'qiydigan fayldan boshqa: eskirgan/yo'q token holatlari)
function cpanelStub({ live, home, port, gport, cache, calls }) {
  return `#!/usr/bin/env bash
# deploy-test stub (test/deploy/harness.js) — haqiqiy cpanel-office EMAS
set -eu
home=${q(live)}; shome=${q(home)}; port=${port}; gport=${gport}; cache=${q(cache)}; calls=${q(calls)}
url="http://127.0.0.1:$port/"
log="$cache/claude-office.log"; pidf="$cache/claude-office-$port.pid"
gpidf="$cache/claude-office-guest.pid"; glog="$cache/claude-office-guest.log"; gsharef="$cache/claude-office-guest.json"
printf '%s\\n' "$*" >>"$calls"
up() { curl -fs -m 2 "\${url}health" >/dev/null 2>&1; }
gup() { curl -s -o /dev/null -m 2 "http://127.0.0.1:$gport/health" 2>/dev/null; }
gours() {
  local pids p
  pids="$(ss -ltnpH "sport = :$gport" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u)"
  [ -n "$pids" ] || return 1
  for p in $pids; do
    tr '\\0' ' ' <"/proc/$p/cmdline" 2>/dev/null | grep -qF "$home/server.js" || return 1
    tr '\\0' '\\n' <"/proc/$p/environ" 2>/dev/null | grep -qx 'OFFICE_GUEST=1' || return 1
  done
}
funnel() { printf 'funnel %s\\n' "$1" >>"$calls"; }
gshare_write() {
  local arr=""
  [ -z "$2" ] || arr="\\"$(printf '%s' "$2" | sed 's/,/","/g')\\""
  printf '{"enabled":%s,"port":%s,"offices":[%s],"showBranch":%s,"since":%s}\\n' "$1" "$gport" "$arr" "$3" "$(date +%s)" >"$gsharef.tmp"
  mv -f "$gsharef.tmp" "$gsharef"
}
stop() {
  if [ -f "$pidf" ] && kill "$(cat "$pidf")" 2>/dev/null; then rm -f "$pidf"; echo "Claude Office to'xtatildi"
  else echo "Server ishlamayapti (yoki boshqa yo'l bilan ishga tushirilgan)"; fi
}
start() {
  up && { echo "Claude Office: $url"; return 0; }
  [ -f "$home/server.js" ] || { echo "Claude Office topilmadi: $home"; return 1; }
  [ -z "\${DEPLOY_STUB_TOKEN_FILE:-}" ] || export OFFICE_OWNER_TOKEN_FILE="$DEPLOY_STUB_TOKEN_FILE"
  HOME="$shome" DEPLOY_STUB_LIVE=1 OFFICE_PORT="$port" setsid nohup node "$home/server.js" >>"$log" 2>&1 </dev/null &
  local np=$!
  echo "$np" >"$pidf"
  for _ in $(seq 1 40); do up && break; kill -0 "$np" 2>/dev/null || break; sleep 0.25; done
  up || { echo "Server ishga tushmadi. Log: $log"; return 1; }
  echo "Claude Office: $url"
}
if [ "\${1:-}" = guest ]; then
  case "\${2:-start}" in
    stop)
      if [ -f "$gpidf" ] && kill "$(cat "$gpidf")" 2>/dev/null; then rm -f "$gpidf"; fi
      funnel off; [ ! -f "$gsharef" ] || gshare_write false "" false
      echo "Mehmon ofisi to'xtatildi"; exit 0 ;;
    start) ;;
    *) echo "stub: guest $2 qo'llab-quvvatlanmaydi"; exit 2 ;;
  esac
  shift 2 2>/dev/null || shift $#
  gshare=""; gbranch=false
  for a in "$@"; do
    case "$a" in
      --show-branch) gbranch=true ;;
      cp-shaxsiy) echo "cp-shaxsiy mehmonga ulashilmaydi"; exit 1 ;;
      cp-*) gshare="\${gshare:+$gshare,}$a" ;;
      *) echo "Noma'lum argument: $a"; exit 1 ;;
    esac
  done
  [ -f "$home/server.js" ] || { echo "Claude Office topilmadi: $home"; exit 1; }
  [ -f "$gpidf" ] && kill "$(cat "$gpidf")" 2>/dev/null || true
  for _ in $(seq 1 20); do gup || break; sleep 0.25; done
  gup && { funnel off; echo "$gport band"; exit 1; }
  rm -f "$gpidf"
  HOME="$shome" OFFICE_GUEST=1 OFFICE_HOST=127.0.0.1 OFFICE_TRUSTED_PROXY=127.0.0.1,::1 OFFICE_PORT="$gport" \\
    OFFICE_PASSWORD=deploy-test-secret-pw OFFICE_GUEST_OFFICES="$gshare" \\
    OFFICE_GUEST_SHOW_BRANCH="$([ "$gbranch" = true ] && echo 1 || echo 0)" \\
    setsid nohup node "$home/server.js" >>"$glog" 2>&1 </dev/null &
  echo "$!" >"$gpidf"
  for _ in $(seq 1 40); do gup && break; sleep 0.25; done
  if ! gup || ! gours; then echo "Mehmon serveri ishga tushmadi. Log: $glog"; exit 1; fi
  gshare_write true "$gshare" "$gbranch"
  funnel on
  echo "Mehmon ofisi (faqat ko'rish) ishlayapti. Ulashilgan: \${gshare:-hech biri}"
  echo "  Parol: deploy-test-secret-pw"
  exit 0
fi
case "\${1:-}" in
  stop) stop ;;
  status) if up; then echo "Ishlayapti: $url"; else echo "Ishlamayapti"; fi ;;
  restart) stop >/dev/null; for _ in $(seq 1 20); do up || break; sleep 0.25; done; start ;;
  start) start ;;
  *) echo "stub: $* qo'llab-quvvatlanmaydi"; exit 2 ;;
esac
`;
}

function q(s) { return `'${String(s).replace(/'/g, "'\\''")}'`; }

// Soxta HOME/.local/bin: server (config.js PATH boshiga $HOME/.local/bin qo'yadi) va QA sandbox shim'lari shularni
// chaqiradi — haqiqiy cpanel-state/tmux serveri ko'rinmaydi.
const HOME_STUBS = {
  "cpanel-state": `#!/usr/bin/env bash
# deploy-test stub: bo'sh holat
if [ "\${*: -1}" = --serve ]; then while IFS= read -r _; do echo '{"offices":{}}'; done; exit 0; fi
case " $* " in *" --json "*) echo '{"offices":{}}' ;; esac
exit 0
`,
  tmux: "#!/bin/sh\n# deploy-test stub: tmux serveri yo'q\nexit 1\n",
  cpanel: "#!/bin/sh\nexit 1\n",
  "cpanel-wake": "#!/bin/sh\nexit 0\n",
  "cpanel-sessions": "#!/bin/sh\nexit 0\n",
};

// --- sandbox -----------------------------------------------------------------------------------------------------

async function makeSandbox(t, { repo = null } = {}) {
  const fx = await fixture();
  const root = fs.mkdtempSync("/tmp/co-deploy-test-");
  const sb = {
    root,
    repo: repo || fx.repo,
    fx,
    home: path.join(root, "home"),
    // Jonli serverning egasi tokeni (server o'zi yaratadi; deploy.sh standart yo'li — HOME'dan)
    tokenFile: path.join(root, "home", ".config", "cpanel", "office-owner.token"),
    // Jonli build profili (deploy.sh standart yo'li — HOME'dan; testlar o'zi yozadi)
    buildEnv: path.join(root, "home", ".config", "claude-office", "build.env"),
    live: path.join(root, "live", "claude-office"),
    cache: path.join(root, "cache"),
    calls: path.join(root, "calls.log"),
    cpanel: path.join(root, "bin", "cpanel-office"),
    qaRoot: path.join(root, "qa"),
    port: await freePort(),
    gport: await freePort(),
    tmpSeen: new Set(),
    createdMs: Date.now(),
  };
  t.after(() => destroySandbox(sb));
  fs.mkdirSync(path.join(sb.home, ".local/bin"), { recursive: true });
  for (const [n, body] of Object.entries(HOME_STUBS)) fs.writeFileSync(path.join(sb.home, ".local/bin", n), body, { mode: 0o755 });
  fs.mkdirSync(sb.cache, { recursive: true });
  fs.mkdirSync(path.dirname(sb.live), { recursive: true });
  fs.mkdirSync(path.dirname(sb.cpanel), { recursive: true });
  fs.writeFileSync(sb.cpanel, cpanelStub(sb), { mode: 0o755 });
  fs.writeFileSync(sb.calls, "");
  sh("cp", ["-a", fx.base, sb.live]);
  sb.env = {
    PATH: SAFE_PATH,
    HOME: sb.home,
    USER: process.env.USER || "deploy-test",
    LANG: "C.UTF-8",
    TERM: "dumb",
    DEPLOY_LIVE_DIR: sb.live,
    DEPLOY_LIVE_PORT: String(sb.port),
    DEPLOY_GUEST_PORT: String(sb.gport),
    DEPLOY_CACHE_DIR: sb.cache,
    DEPLOY_CPANEL_OFFICE: sb.cpanel,
    // Testning o'z yuki preflight'ni yiqitmasin (suite boshida waitLoad tekshiradi)
    DEPLOY_MAX_LOAD: "1000",
    // Staging smoke uchun alohida QA sandbox (umumiy /tmp/qa-co va qa-co socket'iga tegilmaydi)
    QA_SANDBOX_ROOT: sb.qaRoot,
    QA_TMUX_SOCK: `co-dt-${path.basename(root).replace(/[^A-Za-z0-9]/g, "")}`,
  };
  return sb;
}

// Sandbox'ga tegishli har qanday jarayon (buyruq satri yoki muhitida sandbox yo'li) — o'ldiriladi
function sandboxPids(sb) {
  const out = [];
  for (const d of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(d) || Number(d) === process.pid) continue;
    let cmd = "", env = "";
    try { cmd = fs.readFileSync(`/proc/${d}/cmdline`, "utf8"); } catch { continue; }
    try { env = fs.readFileSync(`/proc/${d}/environ`, "utf8"); } catch { /* boshqa foydalanuvchi */ }
    if (cmd.includes(sb.root) || env.split("\0").some((e) => e.includes(sb.root))) out.push(Number(d));
  }
  return out;
}

async function destroySandbox(sb) {
  for (let i = 0; i < 3; i++) {
    const pids = sandboxPids(sb);
    if (!pids.length) break;
    for (const p of pids) { try { process.kill(p, "SIGKILL"); } catch { /* allaqachon yo'q */ } }
    await sleep(200);
  }
  // Faqat o'zimiz yaratganlar: sandbox (mktemp) va shu sandbox'dagi deploy.sh chiqishida ko'ringan staging/eksport
  // papkalari (deploy.sh o'zi o'chiradi; bu — u o'ldirilgan holat uchun). Begona /tmp, ~/.cache, ~/.local — hech qachon.
  for (const d of sb.tmpSeen) if (ownTmp(sb, d)) fs.rmSync(d, { recursive: true, force: true });
  if (sb.root.startsWith("/tmp/co-deploy-test-")) fs.rmSync(sb.root, { recursive: true, force: true });
  usedPorts.delete(sb.port);
  usedPorts.delete(sb.gport);
}

// deploy.sh mktemp papkasi: aniq naqsh, joriy foydalanuvchiniki, shu sandbox yaratilgandan keyin paydo bo'lgan
function ownTmp(sb, d) {
  if (!/^\/tmp\/co-(?:build|ref)-\d{8}-\d{6}\.[A-Za-z0-9]{6}$/.test(d)) return false;
  try {
    const st = fs.lstatSync(d);
    return st.isDirectory() && st.uid === process.getuid() && st.birthtimeMs >= sb.createdMs - 1000;
  } catch { return false; }
}

// --- deploy.sh ishga tushirish ---------------------------------------------------------------------------------------

function deployPath(sb) { return path.join(sb.repo, "tools/deploy.sh"); }

// Xavfsizlik: hisoblangan konfiguratsiya to'liq sandbox ichida bo'lmasa — test to'xtaydi
function assertSandboxed(sb, script = deployPath(sb), env = sb.env) {
  const out = sh(script, ["--print-config"], { env });
  const cfg = Object.fromEntries(out.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  for (const k of ["LIVE", "CACHE", "LOG", "SERVER_LOG", "PIDF", "GUEST_PIDF", "GUEST_SHAREF", "CPANEL", "LIVE_TOKEN_FILE", "BUILD_ENV"]) {
    if (!cfg[k] || !cfg[k].startsWith(sb.root + "/")) throw new Error(`SAFETY: ${k}=${cfg[k]} is outside the sandbox ${sb.root}`);
  }
  for (const k of ["LIVE_PORT", "GUEST_PORT"]) {
    const p = Number(cfg[k]);
    if (!(p >= PORT_MIN && p <= PORT_MAX) || FORBIDDEN_PORTS.has(p)) throw new Error(`SAFETY: ${k}=${cfg[k]} outside ${PORT_MIN}..${PORT_MAX}`);
  }
  return cfg;
}

function runDeploy(sb, args, { script = deployPath(sb), env = {}, timeoutMs = 150000 } = {}) {
  const fullEnv = { ...sb.env, ...env };
  assertSandboxed(sb, script, fullEnv);
  return new Promise((resolve) => {
    const child = spawn(script, args, { env: fullEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "", stderr = "", all = "", timedOut = false;
    child.stdout.on("data", (d) => { stdout += d; all += d; });
    child.stderr.on("data", (d) => { stderr += d; all += d; });
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, "SIGKILL"); } catch { /* */ } }, timeoutMs);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      // deploy.sh o'zi o'chiradi; yiqilsa — sandbox tozalashda
      for (const m of all.matchAll(/\/tmp\/co-(?:build|ref)-\d{8}-\d{6}\.[A-Za-z0-9]{6}/g)) sb.tmpSeen.add(m[0]);
      const res = { code, signal, stdout, stderr, all, timedOut };
      if (process.env.DEPLOY_TEST_VERBOSE) console.log(`--- deploy.sh ${args.join(" ")} → ${code}\n${all}`);
      resolve(res);
    });
  });
}

// --- tekshiruv yordamchilari ---------------------------------------------------------------------------------------

function stub(sb, ...args) {
  return sh(sb.cpanel, args, { env: sb.env }).trim();
}

function calls(sb) {
  return fs.readFileSync(sb.calls, "utf8").split("\n").filter(Boolean);
}
function resetCalls(sb) { fs.writeFileSync(sb.calls, ""); }

function listenPids(port) {
  let out = "";
  try { out = sh("ss", ["-ltnpH", `sport = :${port}`]); } catch { return []; }
  return [...new Set([...out.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1])))].sort();
}
function listenAddrs(port) {
  return [...new Set(sh("ss", ["-ltnH", `sport = :${port}`]).trim().split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/)[3]))];
}
function cmdline(pid) {
  try { return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" ").trim(); } catch { return ""; }
}
function environ(pid) {
  try { return Object.fromEntries(fs.readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").filter(Boolean).map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)])); } catch { return {}; }
}
function readPid(f) {
  try { return Number(fs.readFileSync(f, "utf8").trim()) || null; } catch { return null; }
}
const livePidFile = (sb) => path.join(sb.cache, `claude-office-${sb.port}.pid`);
const guestPidFile = (sb) => path.join(sb.cache, "claude-office-guest.pid");
const shareFile = (sb) => path.join(sb.cache, "claude-office-guest.json");

async function httpGet(port, p = "/", headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { headers, signal: AbortSignal.timeout(5000) });
  return { status: res.status, body: await res.text() };
}

// WS hello — jonli/mehmon serverga ulanish tekshiruvi (ws — repo node_modules'idan). tokenFile berilsa va bor bo'lsa —
// X-Office-Token bilan (egasi tokeni yoqilgan server)
function wsHello(port, tokenFile = null) {
  const WebSocket = require(path.join(REPO, "node_modules/ws"));
  const headers = tokenFile && fs.existsSync(tokenFile) ? { "X-Office-Token": fs.readFileSync(tokenFile, "utf8").trim() } : {};
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/`, { headers });
    const timer = setTimeout(() => { ws.terminate(); reject(new Error("no WS hello in 5s")); }, 5000);
    ws.on("message", (d) => {
      let m; try { m = JSON.parse(d); } catch { return; }
      if (m.t === "hello") { clearTimeout(timer); ws.terminate(); resolve(m); }
    });
    ws.on("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

// Fayl tizimi surati: yo'l → tur, hajm, mtime, huquq, symlink nishoni (QA sandbox katalogi chiqarib tashlanadi)
function snapshot(dir, skip = []) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (skip.includes(p)) continue;
      const st = fs.lstatSync(p);
      const rel = path.relative(dir, p);
      out[rel] = `${st.isDirectory() ? "d" : st.isSymbolicLink() ? "l" : "f"} ${st.size} ${st.mtimeMs} ${st.mode} ${st.isSymbolicLink() ? fs.readlinkSync(p) : ""}`;
      if (e.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out;
}

// Sandbox'dagi tmp papkalari (co-build/co-ref) deploy.sh chiqishida o'chirilgan bo'lishi kerak
function leftoverTmp(sb) { return [...sb.tmpSeen].filter((d) => fs.existsSync(d)); }

const backups = (sb) => fs.readdirSync(path.dirname(sb.live)).filter((n) => n.startsWith("claude-office.bak-")).sort();
const failed = (sb) => fs.readdirSync(path.dirname(sb.live)).filter((n) => n.startsWith("claude-office.failed-")).sort();

module.exports = {
  REPO, DEPLOY, OLD_MARKER, PORT_MIN, PORT_MAX, SAFE_PATH,
  waitLoad, fixture, removeFixture, oldRelease, makeSandbox, runDeploy, assertSandboxed, git, sh,
  stub, calls, resetCalls, listenPids, listenAddrs, cmdline, environ, readPid, livePidFile, guestPidFile, shareFile,
  httpGet, wsHello, snapshot, leftoverTmp, backups, failed, sleep,
};
