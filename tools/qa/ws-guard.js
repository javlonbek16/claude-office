// Brauzer testlari uchun WS himoyasi: klientdan serverga ketayotgan xavfli xabarlarni (pane'ga yozish, o'lcham,
// model, ofis ochish, ruxsatga javob) faqat ruxsat etilgan pane'lar uchun o'tkazadi. Qolganlari bloklanadi va yoziladi.
// Sabab: raqam tugmasi yoki terminal fokusi orqali tasodifiy kiritish jonli ofisdagi Claude sessiyasiga ketmasin.
//
//   const { guardWs } = require("./ws-guard");
//   const guard = await guardWs(context, { allowPanes: sandboxPanes() });   // newPage() dan OLDIN
//   ... guard.blocked — bloklangan xabarlar ro'yxati
const { execSync } = require("child_process");

const DANGER = new Set(["input", "task", "model", "fit", "scroll", "open", "answer", "answer_permission"]);

// cp-qa-sandbox (va cp-qa-opened) pane'lari; sandbox bo'lmasa — bo'sh to'plam (hamma xavfli xabar bloklanadi).
function sandboxPanes() {
  const out = new Set();
  for (const s of ["cp-qa-sandbox", "cp-qa-opened"]) {
    try { execSync(`tmux list-panes -s -t ${s} -F '#{pane_id}'`, { stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").filter(Boolean).forEach((p) => out.add(p)); } catch {}
  }
  return out;
}

async function guardWs(context, { allowPanes = sandboxPanes(), log = false } = {}) {
  const blocked = [];
  await context.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => {
      let m = null;
      try { m = JSON.parse(String(msg)); } catch {}
      if (m && DANGER.has(m.t) && !(m.t === "open" ? false : allowPanes.has(m.pane))) {
        blocked.push(String(msg).slice(0, 200));
        if (log) console.log("ws-guard: bloklandi", String(msg).slice(0, 120));
        return;
      }
      server.send(msg);
    });
    server.onMessage((msg) => ws.send(msg));
    ws.onClose((code, reason) => server.close({ code, reason }));
    server.onClose((code, reason) => ws.close({ code, reason }));
  });
  return { blocked, allowPanes };
}

module.exports = { guardWs, sandboxPanes, DANGER };
