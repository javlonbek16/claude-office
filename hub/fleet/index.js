"use strict";
// Fleet hub jarayoni: node hub/fleet/index.js (faqat 127.0.0.1; tailnet'ga — tailscale serve, Funnel emas).
const { createHub } = require("./server");
const { fromEnv } = require("./config");

let hub;
try {
  hub = createHub({ ...fromEnv(process.env), host: "127.0.0.1" });
} catch (e) {
  process.stderr.write(`fleet hub: ${e.message}\n`);
  process.exit(1);
}

hub.ready.then(
  (port) => process.stderr.write(`fleet hub: http://127.0.0.1:${port}/fleet/\n`),
  (e) => {
    process.stderr.write(`fleet hub: listen xato (${e.code || e.message})\n`);
    process.exit(1);
  },
);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.once(sig, () => hub.close().then(() => process.exit(0)));
}
