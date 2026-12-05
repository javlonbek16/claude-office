// Brauzer testlari uchun WS himoyasi (security Q1–Q3).
// Klient → server xabarlari allowlist bo'yicha o'tadi: hello, visibility, office, watch, convos.
// Boshqa har qanday tur (input, task, model, fit, scroll, open, answer…) va JSON bo'lmagan xabar faqat
// TASDIQLANGAN sandbox serverida o'tadi:
//   - test `sandbox: true` deb aytgan bo'lishi kerak (server `tools/qa/sandbox.sh env` bilan ishga tushirilgan), VA
//   - serverdan kelgan `state` xabarlaridagi `offices` ro'yxatida faqat cp-qa-* ofislar bo'lishi kerak.
//   Birinchi `state` kelguncha xavfli xabarlar bloklanadi. Ro'yxatda jonli ofis ko'rinsa guard butun kontekst uchun
//   `live` rejimiga o'tadi (hammasi bloklanadi) va ogohlantirish yozadi.
//   - qo'shimcha: pane qa-co tmux socket'idagi pane bo'lishi shart (pane id'lari serverlar orasida to'qnashadi).
//   - v3 kadrlari (pane o'rniga agentId/serviceId): id shu kontekstda sandbox tasdiqlangandan keyin kelgan `state`
//     xabarlarida ko'ringan bo'lishi shart (id'lar serverning runtime'idan; jonli server id'si o'tmaydi).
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
  if (m.pane === undefined && (typeof m.agentId === "string" || typeof m.serviceId === "string")) {
    const id = typeof m.agentId === "string" ? m.agentId : m.serviceId;
    if (!st.ids || !st.ids.has(id)) return { ok: false, why: "v3 id sandbox state'ida ko'rinmagan" };
    return { ok: true };
  }
  if (typeof m.pane !== "string" || !sandboxPanes().has(m.pane)) return { ok: false, why: "pane qa-co socket'ida emas" };
  return { ok: true };
}

// Serverdan kelgan xabar: `offices` ro'yxatini olib yuradigan har qanday xabar bo'yicha rejimni yangilaydi
function observe(raw, st, log) {
  const s = String(raw);
  const hasOffices = s.includes('"offices"');
  const hasIds = s.includes('"agentId"') || s.includes('"serviceId"');
  if (!hasOffices && !hasIds) return;
  let m; try { m = JSON.parse(s); } catch { return; }
  if (!m || typeof m !== "object") return;
  if (Array.isArray(m.offices)) {
    const offices = m.offices;
    const live = offices.filter((o) => !isSandboxOffice(o));
    if (live.length) {
      st.ids = new Set();
      if (st.mode !== "live") console.warn(`ws-guard: serverda jonli ofislar ko'rindi (${live.slice(0, 3).join(", ")}…) — live rejim, xavfli xabarlar bloklanadi`);
      st.mode = "live";
    } else if (st.mode === "pending" && offices.length) {
      st.mode = "sandbox";
      if (log) console.log("ws-guard: sandbox server tasdiqlandi");
    }
  }
  if (hasIds) collectIds(m, st);
}

// v3 state: agents[].agentId, services[].serviceId (ildizda yoki office ichida) — faqat sandbox rejimida yig'iladi
function collectIds(m, st) {
  if (st.mode !== "sandbox" || !m || m.t !== "state") return;
  const o = m.office && typeof m.office === "object" ? m.office : m;
  if (!st.ids) st.ids = new Set();
  for (const a of Array.isArray(o.agents) ? o.agents : []) if (a && typeof a.agentId === "string") st.ids.add(a.agentId);
  for (const x of Array.isArray(o.services) ? o.services : []) if (x && typeof x.serviceId === "string") st.ids.add(x.serviceId);
}

async function guardWs(context, { sandbox = false, log = false } = {}) {
  const st = { claimSandbox: !!sandbox, mode: "pending", blocked: [], ids: new Set() };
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

module.exports = { guardWs, sandboxPanes, decide, observe, collectIds, isSandboxOffice, SAFE };
