# Perf o'lchov skriptlari (Phase 0, 2026-12-03)

Ishlab turgan nusxaga tegmaslik uchun repo nusxasini alohida portda ishga tushiring: `OFFICE_PORT=7799 node server.js` (2-bosqichda 7795). `measure.js`/`scene.js` porti `PORT` muhit o'zgaruvchisidan olinadi (standart 7799).

- `measure.js [office] [noao]` (yangi klient: `QUERY="?debug" PORT=7795`; `?debug&demo` — demo holatlar) — Chrome (headed, ekrandan tashqarida) orqali yuklanish, fps, draw call, main thread, jarayon CPU, heap. Playwright-core yo'li skript ichida (npx kesh) — kerak bo'lsa moslang.
  **Diqqat:** "drawer open" senariysi "1" tugmasini bosadi va pane'ga `fit` yuboradi — faqat sandbox ofisda (`tools/qa/sandbox.sh`) ishlating, haqiqiy ofisda emas. Stage2+ uchun `tools/qa/measure.js` (ws-guard bilan) afzal.
- `scene.js` — sahna tarkibi (mesh, material, geometriya, yorug'lik).
- `srvcpu.js <repo> <pid>` — 0/1/3/5 klientda server CPU (bola jarayonlar bilan). `srvcpu2.js` — drawer (ekran ko'zgusi) bilan.
- `wsstat.js <repo> [sek]`, `wsstat2.js` — WS xabar soni/hajmi (7788 ga ulanadi — kerak bo'lsa portni o'zgartiring).

Og'ir ish qoidasi: bir vaqtda bitta o'lchov, `uptime` load ≤ 16.
