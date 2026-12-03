# 3D sahna prototipi (Phase 0)

Ishga tushirish (repo ildizidan, internet kerak emas):

    python3 -m http.server 7790 --bind 127.0.0.1
    # → http://127.0.0.1:7790/prototype/index.html

URL parametrlari: `?q=high|med|low` · `?tod=day|evening` (yoki **T** tugmasi) · `?hud=0` · `?zoom=2.2&tx=-1&tz=0.4` (yaqin kadr) · `?gtao` (tajribaviy GTAO).

- `scene.js` — `createScene(canvas, opts)` → `{ setOffice, setTimeOfDay, projectToScreen, on, stats, invalidate, dispose }` (kontrakt: docs/architecture.md §3.4).
- `models/` — Kenney Furniture Pack (CC0), meshopt bilan siqilgan; `models/src/` — xom GLB; `models/LICENSE.txt`.
- `tools/obj2glb.mjs` — OBJ/MTL → GLB konvertori; `tools/shot.cjs` — headless skrinshot + draw call/triangle hisobi; `tools/fps.cjs` — haqiqiy GPU'da FPS (qisqa muddat ko'rinadigan Chrome oynasi ochiladi).
- `shots/` — skrinshotlar (00 — hozirgi sahna, 04/05/06 — prototip).
- Reja va raqamlar: `docs/scene-plan.md`.
