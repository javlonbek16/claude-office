# F-5: protokol v3 — vazifa kartalari

Kim uchun: backend-developer, frontend-developer, backend-developer-2, QA · Muallif: system-architect · Sana: 2026-12-05
Kontrakt: `docs/protocol-v3.md` (tasdiqlangan). Bu hujjat faqat ishni bo'ladi, kontraktni takrorlamaydi. Bog'liqlik: F-2 (R2a–R2c) main'da, 7b63705.

Merge tartibi: F-5c → F-5a → F-5b, har biri QA o'tishi bilan. F-5b ni F-5a'dan oldin ham merge qilish mumkin: v2 serverda klient v2 da qoladi (§5).
Kontrakt o'zgarsa (maydon, err kodi, cap): avval SA'ga yoziladi, keyin `protocol-v3.md`, RULES va `test/protocol` bitta commit'da yangilanadi (ADR-0006).

## F-5a — server v3 (backend-developer)

- Maqsad: server v2 va v3 klientlarga bir vaqtda xizmat qiladi; v3 kadrlarida `pane` yo'q.
- Ish: §6.1 `agentId`/`serviceId` runtime snapshot'ida, `resolve(id)`, id oluvchi op'lar; `legacyPaneMap` (`localRef`, `idOfPane`) port kontraktidan tashqarida; §6.3 `RULES_V3`; §6.4 `server/protocol/v2.js|v3.js` serializerlar, poller keshi `full2|full3|guest2|guest3`, notif; §6.5 `caps`, `CAP_OF`, `err: "cap"`; `authorizeAgent`; `permission.since` kaliti `${agentId}:${id}`. `catalogVersion: ""` (R3 gacha). F-5c ning `ws-validate.js` va `policy.js` ini ishlatadi; F-5c merge bo'lguncha uning branch'ini kutmasdan ws.js qismidan boshla.
- Security nitlari (R2c ko'rigi) shu kartada: (1) id oluvchi har op (`capture`/`sendInput`/`scroll`/`fit`/`sendTask`/`setModel`/`wake`/`answerPermission`) adapter ichida `resolve(id).office` ni chaqiruvchining ofisi bilan va `isOfficePane` bilan tekshiradi, server `authorizeAgent` ham qoladi; (2) adapterning offices keshi — 2fc4bed yopilgan ofisni unutishini hal qildi. Qolgan holat bo'lsa (masalan, ochilgan ofis keshga kech tushishi), shu kartada yopiladi, security'ga 1 qator.
- Qabul mezoni: §8 testlari yashil, ayniqsa: eski klient `hello {v: 2}` butun ulanish davomida `pane` bilan v2 shaklini oladi; v3 kadrlarida `pane` yo'q (rekursiv tekshiruv); begona/eskirgan id → javobsiz, `answer_permission` → `err: "agent"`; mehmon `caps: ["view"]`, cap yo'q `close_office` → `err: "guest"`; kontrakt testi adapter egalik tekshiruvini tasdiqlaydi. `npm test`, `test:deploy` yashil.
- Fayllar: `server/ws.js`, `server/ws-validate.js`, `server/state-poller.js`, `server/protocol/` (yangi), `server/runtime/`, `test/protocol`, `test/server`.
- Branch: `f0-f5a-server`. Baho: 2 kun. Security ko'rigi kerak (WS + mehmon).

## F-5b — klient adapteri (frontend-developer)

- Maqsad: klient ichida kalit faqat `agentId`/`serviceId`; versiya faqat `public/src/net/protocol.js` da (`normalize`, `wire`).
- Ish: §5 to'liq: `store.caps`, `can(x)`; 17 ta `.guest` tekshiruvi `can()` ga o'tadi (`guest` faqat matn uchun); klient `hello {v: min(...)}`; `err: "cap"` toast; legacy sahna ham adapter orqali `agentId` oladi (o'chirilmaydi).
- Qabul mezoni: `normalize`/`wire` v2↔v3 unit testlari, `can()` (mehmon, v2 fallback); main'dagi v2 server bilan jonli sandbox'da hamma oqim (watch/input/task/model/ruxsat/ofis ochish-yopish, mehmon) o'zgarishsiz ishlaydi; adapterdan tashqarida `pane` so'zi qolmaydi (grep testi, legacy sahna istisno emas).
- Fayllar: `public/src/net/`, `public/src/store*`, `.guest` ishlatadigan UI fayllari, `test/client`.
- Branch: `f0-f5b-client`. Baho: 1.5 kun. Security ko'rigi shart emas (faqat klient; himoya serverda).

## F-5c — validator v3 va caps siyosati (backend-developer-2, mustaqil)

- Maqsad: F-5a uchun tayyor, ws.js'ga tegmaydigan ikki toza modul.
- Ish: (1) §6.3 `ws-validate.js`: `validateClientFrame(raw, v)`, `RULES_V3`, `LIMITS.agentId`, `ID_RE`, `PERM_FIELD_ERR` da `agentId → "agent"`; v3 da `pane`, v2 da `agentId` → `unknown_field`. (2) §6.5 yangi `server/policy.js`: `CAPS`, `CAP_OF` (§4 jadvali), `capsFor({runtimeCaps, principal, office})` (egasi — hammasi, mehmon — `["view"]`, `view` doim), runtime xaritasi `mirror→watch`, `input→input`, `permissions→permit`. Port `capabilities` iga `task`, `model`, `open`, `close`, `convos` qo'shiladi (tmux-cpanel'da doim true) va kontrakt testi.
- Qabul mezoni: validator jadval testi (har kadr turi v2|v3, chegara uzunliklari, aralash kadr rad), `capsFor` unit testlari, mavjud v2 testlari o'zgarishsiz yashil; `npm test` yashil.
- Fayllar: `server/ws-validate.js`, `server/policy.js` (yangi), `server/runtime/port.js` + tmux-cpanel `capabilities`, `test/server`, `test/protocol` (faqat validator sxemalari). `ws.js`, poller, serializerlarga tegmaydi.
- Branch: `f0-f5c-validate-caps`. Baho: 0.5–1 kun. Security ko'rigi: F-5a bilan birga (validator WS chegarasida).
- `catalogVersion` (§6.2) F-5 dan chiqarildi: `/catalog.json` hali yo'q, u R3 bilan keladi; F-5 da `catalogVersion: ""`.
