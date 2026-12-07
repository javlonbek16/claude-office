# Ayol xodimlar stolga yaqinroq (fix-female-seat-closer)

Harness: `prototype/scene-dev.html?n=12&hud=0&labels=0&chars=ow` (UBC — `ow=0`), qa-engineer fokusida zoom 3.2, 1280×800 kesimi. "Oldin" — main e833fa7.
- `ow-busy-back.png`, `ubc-busy-back.png`: busy, orqa-yondan. Oldin — stul joyida, ayol o'rindiq old chetida, orqa suyanchiqdan uzilgan, tizzalar keng (chap tizza stol tortmasiga kirardi). Keyin (OW) — stul ~13 sm stolga surilgan, chanoq o'rindiqda chuqur (suyanchiqqa tegadi), tizzalar stol ostida va birlashgan. UBC'da stul va tana joyida (klip allaqachon chuqur va stolga engashgan) — faqat tizzalar ichkariga, tortmaga kirmaydi.
- `ow-off-idle.png`, `ubc-off-idle.png`: uxlash (off) va idle (qo'llar ensada) pozalari.
- `ow-side.png`, `ubc-side.png`: yon tomondan (az 135), uxlayotgan xodim — tizzalar stol ostida, stul stolga tegmaydi.
- `home-ow-compare.png`: sukut kamera, OW (farq kichik: piksel farqi 0.6 %; yaqin kadrlarda aniq).
- Raqamlar (OW, 4 ayol): chanoq z 0.10–0.12 → 0.13–0.15 m, stul +0.13 m, tizza |x| 0.15–0.18 → 0.113 m (tortma ichki devori 0.177). scene-probe tirsak min 72–74° → 64–67° (VIS-05 ≥ 60°, OK); UBC 66–72°, OK. pose-probe (poza 0/1) OW 24/24, UBC 24/24 ok.
