# K1: idle poza almashinuvi (feat-idle-pose-cycle)

Harness `prototype/scene-dev.html?n=12&hud=0&labels=0&tod=day&chars=ow&states=idle×12`, 1280×720, oldin — main bdee451.
- `home-compare.png` — sukut kamera: oldin (pozalar doimiy) | keyin, 3 ta ketma-ket almashinuv (vaqt tezlatilgan: next = 0).
  Haqiqiy jadvalda har xodim 40–90 s da almashadi (umumiy 30 s slot), cho'zilish qisqa (6–40 s).
- `new-poses.png` — yangi pozalar yaqin kadrda: cho'zilish | ekrandan o'qish (o'ng qo'l sichqonchada, chap qo'l son ustida).
- `home-before.png`, `home-after.png` — to'liq o'lchamli juftlik.
- O'lchov (SwiftShader, haqiqiy jadval, 12 idle, 125 s): 28 kadr = 0.22 fps; kadr bo'yicha ambient ~1 s (≈ 99 % idle).
  1 s'lik so'rov bo'yicha mode: idle 118 / ambient 7 (yuklanishdan keyingi birinchi soniyalar ham kiradi).
- pose-probe (qo'l ↔ bosh/bo'yin, VIS-08): 0, 1, 3, 4 pozalar 12/12 ok. "Iyak kaftda" (2) 1/12 FLAG — aylanishga kirmadi.
