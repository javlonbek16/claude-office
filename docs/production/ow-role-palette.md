# Office Worker (Fab) — rol ranglari

Jadval: `public/src/scene/characters/ow-roles.js` (`OW_ROLE_LOOKS[role] = { shirt, pants, tie, shoes }`, `owRoleLook(role, hash)` — jadvalda yo'q rol uchun xesh fallback).

- Atlasda ko'ylak/kurtka (qism id 1) va shim (id 2) **neytral kulrang** (`ow_build.py --neutral`): yorqinlik, burma, tikuvlar saqlanadi, rang tint'dan keladi — uchala asosda (OW1/OW2/OW3) bir xil.
- Galstuk (id 8, OW2) — o'z naqshi (yo'l-yo'l) ustidan `tie` rangi. Poyabzal teksturasi o'z rangida (`shoes` — kelajak uchun).
- Tekshiruv (`tools/assets/ow_palette_check.py`, CIELAB ΔE): 15 asosiy rol ko'ylaklari orasida ΔE ≥ 21, barcha 20 rol orasida ≥ 18; teri tuslaridan (looks.js SKINS + OW_SKIN) ≥ 23; ko'ylak↔shim ≥ 21.
- Ko'rinish: `docs/production/screenshots/fab-ow/ow-role-palette.png` (20 rol, 3 asos navbat bilan, izometrik kadr).
