// /health holati: poller va state-serve getter'laridan "ok" | "degraded" | "fail".
// Obunachi yo'q — poller atayin to'xtagan: "ok". Sikl ishlayapti va oxirgi muvaffaqiyatli poll (yoki sikl boshi)
// degradedMs dan eski — "degraded", failMs dan eski — "fail". state-serve bolasi o'lgan bo'lsa ham bir martalik
// yo'l ishlayotgan bo'lsa poll muvaffaqiyatli — holatga ta'sir qilmaydi.
// ?full=1 qo'shimchalari: poll davomiyligi (oxirgi va p95), WS klientlari, xotira, event loop kechikishi (p99).
"use strict";

const { monitorEventLoopDelay } = require("perf_hooks");

const DEGRADED_MS = 30000;
const FAIL_MS = 120000;
const NO_SERVE = { enabled: false, alive: false, unsupported: false, restarts: 0 };
const NO_WS = { clients: 0, guests: 0, v2: 0 };
const LAG_WINDOW_MS = 60000;

const mb = (bytes) => Math.round((bytes / (1 << 20)) * 10) / 10;
function memUsage() {
  const m = process.memoryUsage();
  return { rssMB: mb(m.rss), heapUsedMB: mb(m.heapUsed) };
}

// Event loop kechikishi: p99, ms (butun), o'lchash oralig'i (resolution) ayirilgan — bo'sh server ~0.
// Gistogramma o'qilganda windowMs dan eski bo'lsa (o'qilgandan keyin) tozalanadi — qiymat taxminan oxirgi daqiqa
// uchun. Namuna hali yo'q — 0. Gistogramma event loop'ni ushlab turmaydi
function createLagMonitor({ windowMs = LAG_WINDOW_MS, now = Date.now, resolution = 20 } = {}) {
  const h = monitorEventLoopDelay({ resolution });
  h.enable();
  let since = now();
  return () => {
    const ms = h.count ? Math.max(0, Math.round(h.percentile(99) / 1e6 - resolution)) : 0;
    if (now() - since >= windowMs) {
      h.reset();
      since = now();
    }
    return ms;
  };
}
// Jarayonga bitta; createHealth chaqirilganda (server ishga tushishida) yaratiladi — birinchi /health'dan emas
let defaultLag = null;
const processLag = () => (defaultLag ||= createLagMonitor());

// poller — createPoller(); serve — {health()} (runtime holat bolasi) yoki null (OFFICE_STATE_SERVE=0); ws — () => attachWs().stats()
function createHealth({
  poller, serve = null, ws = null, mem = memUsage, lag = processLag(),
  now = Date.now, startedAt = now(), degradedMs = DEGRADED_MS, failMs = FAIL_MS,
}) {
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
        lastPollMs: p.lastPollMs == null ? null : p.lastPollMs, pollMsP95: p.pollMsP95 == null ? null : p.pollMsP95,
      },
      serve: { enabled: !!s.enabled, alive: !!s.alive, unsupported: !!s.unsupported, restarts: s.restarts },
      ws: { ...NO_WS, ...(ws ? ws() : {}) },
      mem: mem(),
      eventLoopLagMs: lag(),
    };
  };
}

module.exports = { createHealth, createLagMonitor, memUsage, DEGRADED_MS, FAIL_MS };
