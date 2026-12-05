# Ofis stuli (SHC uslubida, o'zimiz yasagan) — namuna (feat-office-chair-shc, TA-2)

Barcha xodimlar stuli (erkak, ayol, team-lead) Kenney chairDesk o'rniga — commercial va OW build'da bir xil.

- `home-ow-compare.png` — sukut kamera kadri, oldin (Kenney) | keyin, 960×540, OW personajlar, 15 xodim.
- `closeup-ow-compare.png` — yaqin kadr (zoom 4.5): ayol (yozmoqda), erkak, uxlayotgan ayol (pastda).
- `model-blender.png` — model alohida (old 3/4, orqa 3/4, yon).

| | Kenney chairDesk | chairOffice |
|---|---|---|
| Tri | 588 | 1456 (≤ 1.5k) |
| Slotlar | fabric, graphite | fabric, aluminium, graphite — hammasi mavjud slot, sahnada yangi draw call yo'q |
| O'rindiq tepasi / pivot | 0.458 / bbox markazi | 0.458 / o'sha nuqta (o'tirish kalibrlashi o'zgarmadi) |
| Qo'ltiq ichki yuzasi | |x| 0.264 | |x| 0.29 |

- Qo'ltiq ↔ oyoq/qo'l (suyak kapsulalari, CPU): minimal bo'shliq OW 25 mm (team-lead tirsagi), UBC 53 mm — kesishish yo'q.
  Ayol stuli o'sha model, chairScaleOf masshtabi (0.83–0.91).
- LOD1 yo'q: mebel bitta statik merge mesh (slot boshiga 1 call), LOD tizimi yo'q; 15 stul × 1456 = ~22k tri.
- Litsenziya: CC0 (tools/assets/src/claude-chairs/LICENSE.txt); referens rasm repoga kiritilmagan.
