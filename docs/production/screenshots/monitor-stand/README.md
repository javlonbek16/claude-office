# Monitor sharniri: tirqish tuzatildi + Kenney monitori olib tashlandi (fix-monitor-stand)

- `hinge-section-compare.png` — Blender Workbench, sharnir yaqin kadr (blok to'q sariq). Oldin: sharnir bloki orqa qopqoq ichiga
  kirib turardi, ichidagi uchlari soddalashtirilgan qopqoq sirtidan 6.3 mm uzoqda — QA kontakt tekshiruvi (scene-contact D, ≤ 2 mm)
  monitor bosh qismini tirgakdan "ajralgan" deb ko'rardi. Keyin: 4 ta uch qopqoq sirtiga surildi (monitor_dell.py SNAP), blok zich tegadi.
  GLB bo'laklari bitta bog'langan guruh (oldin 2), 1159 tri, 13 KB — o'zgarmagan.
- Sukut kamera kadrida farq yo'q (o'zgarish qopqoq ichida) — shuning uchun sahna skrinshoti olinmadi.
- Kenney `computerScreen.glb` (models/furniture, kenney-furniture paketi) va manbasi olib tashlandi: monitor barcha build'larda
  Dell (models/devices, desk-devices; layout.js MONITOR), Kenney fayli reliz-g.5 dan beri ishlatilmasdi.
