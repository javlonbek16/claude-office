# K2: mikro-harakatlar (feat-micro-moves)

Kadrlar harness'dan olingan: `prototype/scene-dev.html?n=12&hud=0&labels=0&chars=ow&tod=day`, 1280×720. "Oldin" — main 0174bf3.
- `nape-compare.png`: "qo'llar ensada" pozasi (1), OW ayollari yaqin kadrda. Oldin barmoqlar dumchaga 37–40 mm kirardi, keyin kaftlar ensaning ikki yonida turadi.
- `micro.gif`, `micro-strip.png`: sukut kamera kesimi, 12 idle xodim, haqiqiy amplituda. Juft xodimlar yelkasini rostlaydi, toqlari stulda siljiydi; 0.7 s davom etadi. Kadrlar qo'lda qadamlangan, haqiqiy jadvalda bu slot chegarasida ba'zan bo'ladi.
- `home-compare.png`: sukut kamera, aralash holatlar, oldin | keyin. Still kadrda farq faqat busy'da klaviaturaga qarash paytida ko'rinadi.
- pose-probe (OW, poza 0/1/3/4): 12/12 ok. Ayollarda poza 1 ichkarilik −37…−40 → +7…+11 mm.
- scene-contact T,I (UBC, 20 xodim): T va poza 0/1 FLAG yo'q. Poza 2 ("iyak kaftda") FLAG'lari avvaldan bor, bu poza aylanishga kirmaydi (CHIN_IN_CYCLE).
- Idle fps (SwiftShader, 12 idle, 125 s): oldin 0.24, keyin 0.33 fps. Nazariy hisob (test/client/micro-moves.test.js): 1/3/12 xodimda ≤ 5 % vaqt, ≤ 1 fps.
- `perf-fix-compare.png` (BUG-K2-1/K2-2 fix): poza 1, OW, sukut kamera, fd4d983 | fix — kadr bir xil (pose-probe raqamlari ham bir xil). Ensa IK har kadr noldan (keshsiz), arzonlashtirilgan: bosh sirti fazoviy to'rda, barmoq bukilishi iteratsiyalar orasida qayta ishlatiladi, qo'l zanjiri matritsalari bir marta yangilanadi. agents.step 12 xodim poza 1 (perf.js median): OW ~5–7 ms (main ~7), UBC ~6.7 ms (main ~8).
- `nape-jitter-fix.png` (BUG-K2-3 fix): poza 1, OW, sukut kamera kesimi, fd4d983 | fix — kaftlar ensada, dumchaga kirmaydi. Bosh sirti — silliq (og'irlikli) tekislik, surish yo'nalishi — barcha kirishlar o'rtachasi; sirt faqat OW'da (UBC — main'dagi ellipsoid). Kadrlararo qo'l sakrashi (jitter.js, 900 kadr): OW max 60 → 9.9 mm (main 33), >20 mm 189 → 0 (main 26); UBC max 0.8 mm (main 2.1).
