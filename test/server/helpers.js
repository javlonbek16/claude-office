"use strict";
// Testlar uchun soxta klient va kutish yordamchilari
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeClient({ guest = false, v = 1 } = {}) {
  const sent = [];
  return {
    ws: { readyState: 1, send: (s) => sent.push(s) },
    office: null, v, visible: true, guest, mirror: null, sent,
    msgs: (t) => sent.map((s) => JSON.parse(s)).filter((m) => !t || m.t === t),
    send(obj) { sent.push(JSON.stringify(obj)); },
  };
}

module.exports = { sleep, fakeClient };
