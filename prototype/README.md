# Sahna dev harness (Phase 1)

Ishga tushirish (repo ildizidan, internet kerak emas):

    python3 -m http.server 7790 --bind 127.0.0.1
    # → http://127.0.0.1:7790/prototype/scene-dev.html?n=12

- `scene-dev.html` / `scene-dev.js` — yangi sahna (`public/src/scene/new.js`) UI'siz: soxta xodimlar, yorliqlar, HUD. Parametrlar `scene-dev.js` boshida (`n`, `q`, `tod`, `cycle`, `mail`, `helpers`, `services`, `focus`, `zoom`, `az`, `spin`, `rm`, `insets`).
- `tools/shot.cjs` — headless skrinshot + draw call/uchburchak hisobi; `tools/fps.cjs` — haqiqiy GPU'da FPS; `tools/obj2glb.mjs` — OBJ/MTL → GLB (tarixiy, hozirgi pipeline: `tools/assets/`).
- `shots/` — Phase 0 skrinshotlari (00 — eski sahna, 04–07 — prototip).
- Phase 0 prototipi (`scene.js`, `index.html`, `models/`) olib tashlandi: uning o'rnini yangi sahna moduli va `public/models/furniture/` egalladi. Reja va raqamlar: `docs/scene-plan.md`.
