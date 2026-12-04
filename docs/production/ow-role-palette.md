# Office Worker (Fab) — rol ranglari

**2026-12-04 (foydalanuvchi qarori (a)):** asosiy kiyim (ko'ylak/sviter) rangi — UI rol rangi: `core/roles.js` `colorOf()` yorliq chipidagi `--co-person-*` tokenini qaytaradi (tmux @color → `PERSON_TOKEN`, ui3 `personVar` bilan bitta jadval). Teri tuslariga ΔE < 25 yoki shimga < 21 bo'lsa `humans-ow.js` `shirtTone()` ton (h) saqlab to'yinganlik/yorqinlikni suradi (amalda faqat sariq: #e5c07b → #ecbf5f). Ko'rinish: `screenshots/ow/relf-shirt-ui-color-zoom.png`, `relf-shirt-ui-color-home.png`. Bir xil tmux rangli xodimlar bir xil tonda (masalan 4 ta ko'k).

Jadval (shim, galstuk, poyabzal — TA-2): `public/src/scene/characters/ow-roles.js` (`OW_ROLE_LOOKS[role] = { pants, tie, shoes }`, `owRoleLook(role, hash)` — jadvalda yo'q rol uchun xesh fallback).

- Atlasda ko'ylak/kurtka (qism id 1) va shim (id 2) **neytral kulrang** (`ow_build.py --neutral`): yorqinlik, burma, tikuvlar saqlanadi, rang tint'dan keladi — uchala asosda (OW1/OW2/OW3) bir xil.
- Galstuk (id 8, OW2) — o'z naqshi (yo'l-yo'l) ustidan `tie` rangi. Poyabzal teksturasi o'z rangida (`shoes` — kelajak uchun).
- Tekshiruv (`tools/assets/ow_palette_check.py`, CIELAB ΔE): 15 asosiy rol ko'ylaklari orasida ΔE ≥ 21, barcha 20 rol orasida ≥ 18; teri tuslaridan (looks.js SKINS + OW_SKIN) ≥ 23; ko'ylak↔shim ≥ 21.
- Ko'rinish: `docs/production/screenshots/fab-ow/ow-role-palette.png` (20 rol, 3 asos navbat bilan, izometrik kadr).
