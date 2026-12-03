// Brauzer testlari uchun WS himoyasi (security Q1–Q3).
// Klient → server xabarlari allowlist bo'yicha o'tadi: hello, visibility, office, watch, convos.
// Boshqa har qanday tur (input, task, model, fit, scroll, open, answer…) va JSON bo'lmagan xabar faqat
// TASDIQLANGAN sandbox serverida o'tadi:
//   - test `sandbox: true` deb aytgan bo'lishi kerak (server `tools/qa/sandbox.sh env` bilan ishga tushirilgan), VA
//   - serverdan kelgan `state` xabarlaridagi `offices` ro'yxatida faqat cp-qa-* ofislar bo'lishi kerak.
//   Birinchi `state` kelguncha xavfli xabarlar bloklanadi. Ro'yxatda jonli ofis ko'rinsa guard butun kontekst uchun
//   `live` rejimiga o'tadi (hammasi bloklanadi) va ogohlantirish yozadi.
//   - qo'shimcha: pane qa-co tmux socket'idagi pane bo'lishi shart (pane id'lari serverlar orasida to'qnashadi).
//
//   const { guardWs } = require("./ws-guard");
//   const guard = await guardWs(context, { sandbox: true });   // newPage() dan OLDIN
//   guard.blocked, guard.mode ('pending' | 'sandbox' | 'live')
const { execFileSync } = require("child_process");

const SAFE = new Set(["hello", "visibility", "office", "watch", "convos"]);
const SOCK = process.env.QA_TMUX_SOCK || "qa-co";
if (SOCK === "default" || !SOCK.trim()) throw new Error(`ws-guard: QA_TMUX_SOCK='${SOCK}' ruxsat etilmaydi (haqiqiy tmux serveri)`);
const isSandboxOffice = (s) => typeof s === "string" && /^cp-qa-(sandbox|opened)$/.test(s);

// qa-co socket'idagi barcha pane'lar (sandbox, qa-foreign, cp-qa-opened). Socket bo'lmasa — bo'sh.
function sandboxPanes() {
  const tmux = process.env.QA_REAL_TMUX || "/usr/bin/tmux";
  try {
    const env = { ...process.env, TMUX: "", TMUX_TMPDIR: process.env.QA_TMUXDIR || ((process.env.QA_SANDBOX_ROOT || "/tmp/qa-co") + "/tmux") };
    return new Set(execFileSync(tmux, ["-L", SOCK, "list-panes", "-a", "-F", "#{pane_id}"], { env, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").filter(Boolean));
  } catch { return new Set(); }
}

// Xabar o'tkazilsinmi: { ok, why }
function decide(raw, st) {
  let m = null;
  try { m = JSON.parse(String(raw)); } catch {}
  if (!m || typeof m !== "object" || typeof m.t !== "string") return { ok: false, why: "JSON emas" };
  if (SAFE.has(m.t)) return { ok: true };
  if (!st.claimSandbox) return { ok: false, why: "live rejim (sandbox: true berilmagan)" };
  if (st.mode !== "sandbox") return { ok: false, why: `server tasdiqlanmagan (${st.mode})` };
  if (m.t === "open") return { ok: true };   // sandbox serverda `cpanel` shim'i faqat log yozadi
  if (typeof m.pane !== "string" || !sandboxPanes().has(m.pane)) return { ok: false, why: "pane qa-co socket'ida emas" };
  return { ok: true };
}

// Serverdan kelgan xabar: `offices` ro'yxatini olib yuradigan har qanday xabar bo'yicha rejimni yangilaydi
function observe(raw, st, log) {
  const s = String(raw);
  if (!s.includes('"offices"')) return;
  let m; try { m = JSON.parse(s); } catch { return; }
  if (!m || !Array.isArray(m.offices)) return;
  const offices = m.offices;
  const live = offices.filter((o) => !isSandboxOffice(o));
  if (live.length) {
    if (st.mode !== "live") console.warn(`ws-guard: serverda jonli ofislar ko'rindi (${live.slice(0, 3).join(", ")}…) — live rejim, xavfli xabarlar bloklanadi`);
    st.mode = "live";
  } else if (st.mode === "pending" && offices.length) {
    st.mode = "sandbox";
    if (log) console.log("ws-guard: sandbox server tasdiqlandi");
  }
}

async function guardWs(context, { sandbox = false, log = false } = {}) {
  const st = { claimSandbox: !!sandbox, mode: "pending", blocked: [] };
  await context.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => {
      const d = decide(msg, st);
      if (!d.ok) {
        st.blocked.push(`${d.why}: ${String(msg).slice(0, 160)}`);
        if (log) console.log("ws-guard: bloklandi —", d.why, String(msg).slice(0, 100));
        return;
      }
      server.send(msg);
    });
    server.onMessage((msg) => { observe(msg, st, log); ws.send(msg); });
    ws.onClose((code, reason) => server.close({ code, reason }));
    server.onClose((code, reason) => ws.close({ code, reason }));
  });
  return { get blocked() { return st.blocked; }, get mode() { return st.mode; } };
}

module.exports = { guardWs, sandboxPanes, decide, observe, isSandboxOffice, SAFE };
