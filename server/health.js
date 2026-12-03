// /health holati: poller va state-serve getter'laridan "ok" | "degraded" | "fail".
// Obunachi yo'q — poller atayin to'xtagan: "ok". Sikl ishlayapti va oxirgi muvaffaqiyatli poll (yoki sikl boshi)
// degradedMs dan eski — "degraded", failMs dan eski — "fail". state-serve bolasi o'lgan bo'lsa ham bir martalik
// yo'l ishlayotgan bo'lsa poll muvaffaqiyatli — holatga ta'sir qilmaydi.
"use strict";

const DEGRADED_MS = 30000;
const FAIL_MS = 120000;
const NO_SERVE = { enabled: false, alive: false, unsupported: false, restarts: 0 };

// poller — createPoller(); serve — createStateServe() yoki null (OFFICE_STATE_SERVE=0)
function createHealth({ poller, serve = null, now = Date.now, startedAt = now(), degradedMs = DEGRADED_MS, failMs = FAIL_MS }) {
  return () => {
    const p = poller.health();
    const status = !p.running ? "ok" : p.staleMs > failMs ? "fail" : p.staleMs > degradedMs ? "degraded" : "ok";
    const s = serve ? serve.health() : NO_SERVE;
    return {
      status,
      uptimeS: Math.floor((now() - startedAt) / 1000),
      poller: {
        running: p.running, subscribers: p.subscribers, lastOkAgoMs: p.lastOkAgoMs,
        consecutiveFails: p.consecutiveFails, intervalMs: p.intervalMs,
      },
      serve: { enabled: !!s.enabled, alive: !!s.alive, unsupported: !!s.unsupported, restarts: s.restarts },
    };
  };
}

module.exports = { createHealth, DEGRADED_MS, FAIL_MS };
