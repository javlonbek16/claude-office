# WS protokoli v3 — v2 ga nisbatan farqlar (qoralama, F-5)

Holat: **qoralama**. Mualliflar: frontend-developer (klient), backend-developer (server). Ko'rib chiqadi: system-architect.
Kim uchun: frontend, backend, QA. Roadmap: F-5 (`docs/saas/roadmap.md`), qaror manbai: ADR-0006, `docs/saas/architecture.md` (G3).

Bu hujjat faqat **farqlarni** yozadi. Qolgan hamma narsa (kadr hajmi, tekshiruv, poll tezligi, xato kodlari) `docs/protocol-v2.md` dagi kabi.
v3 v2 bilan **parallel** ishlaydi: lokal UI v2 da qolishi mumkin, hub faqat v3 da gaplashadi. Klient ikkalasini ham qo'llaydi.

## 1. Versiyani kelishish

- Server ulanganda birinchi bo'lib `hello {v: <server max>, guest, caps, catalogVersion}` yuboradi.
- Klient `hello {v: min(klient max, server v)}` bilan javob beradi. Server shu ulanish oxirigacha o'sha versiyada gaplashadi.
- Eski server `hello {v: 2}` yuborsa (unda `caps` yo'q), klient v2 da qoladi (§5).
- Klient javob bermasa — v2 qoidasi: v1 hisoblanadi.
- `catalogVersion` — server to'ldiradi (§6).

## 2. `agentId`

- Shaffof va barqaror satr. Server uni `(office, role)` dan yasaydi, hub esa `(device, office, role)` dan.
- Xodim qayta ishga tushsa yoki pane o'zgarsa ham `agentId` o'zgarmaydi.
- Klient uni **parse qilmaydi**: faqat kalit sifatida saqlaydi, solishtiradi va qaytarib yuboradi.
- v3 kadrlarida `pane` **umuman yo'q**. Pane lokal tafsilot, brauzerga ham, bulutga ham chiqmaydi (security T3).
- Chegarasi va belgilar to'plami — server belgilaydi (§6). Klient uni 1–64 belgili satr deb hisoblaydi.

## 3. Kadr o'zgarishlari

Klient → server. Quyidagi xabarlarda `pane` o'rniga `agentId` keladi, qolgan maydonlar v2 dagi kabi:
`watch`, `fit`, `scroll`, `input`, `task`, `model`, `answer_permission`.
`watch` da `agentId: null` yoki `""` — drawer yopildi (v2 dagi bo'sh pane kabi).

Server → klient:

| Kadr / obyekt | v2 | v3 |
|---|---|---|
| `hello` | `{guest, v: 2}` | `{guest, v: 3, caps, catalogVersion}` |
| `state.office.agents[]` | `pane` | `agentId`, `pane` yo'q |
| `state.office.services[]` | `pane` | ochiq savol (§7, 1-savol) |
| `screen` | `pane` | `agentId` |
| `permission-result` | `pane` | `agentId` |
| Notif (`notifs`, `notif-add`) | `pane` | `agentId`; `key` o'zgarmaydi |

Server tekshiruvi v2 dagi `authorizePane` o'rniga `agentId` → shu ofisdagi agent bo'yicha bo'ladi. Qoidalar o'sha: begona id bo'lsa — javob yo'q, `answer_permission` ga esa `err: "pane"`. Xato kodining nomi ochiq savol (§7, 3-savol).

## 4. Capabilities (`caps`)

- `caps` = runtime imkoniyatlari ∩ AccessPolicy ruxsati. Terminal ixtiyoriy (V6), shuning uchun `watch`/`input` bo'lmasligi mumkin.
- Mehmonga faqat `["view"]` beriladi.
- Klient faqat `can(x)` ni tekshiradi. Server baribir har xabarni o'zi qayta tekshiradi: `caps` — UI uchun ishora, himoya emas.

| cap | Ruxsat beradigan klient xabarlari | `can()` false bo'lsa UI'da yashiriladi |
|---|---|---|
| `view` | `hello`, `visibility`, `office` | — (har doim bor) |
| `watch` | `watch`, `fit`, `scroll` | terminal ko'zgusi (drawer terminali) |
| `input` | `input` | terminalga yozish |
| `task` | `task` | topshiriq maydoni (composer) |
| `model` | `model` | model tanlagich |
| `permit` | `answer_permission` | ruxsat paneli tugmalari |
| `open` | `open` | "Ofis ochish" tugmasi va modal |
| `close` | `close_office` | ofisni yopish menyusi |
| `convos` | `convos` | suhbatlar ro'yxati (ofis ochish modalida) |

## 5. Klient adapteri (`public/src/net/protocol.js`)

- Versiya faqat ikki joyda tekshiriladi:
  - `normalize(frame)` — kelgan kadrni ichki shaklga keltiradi. v2 kadrida `agentId := pane`, v3 kadri o'zgarishsiz o'tadi.
  - `wire(msg)` — yuboriladigan xabarni tayyorlaydi: v3 da `{agentId}`, v2 da `{pane: agentId}`.
- Klient ichida (store, UI, sahna) kalit faqat `agentId`. `pane` faqat adapter ichida qoladi.
- `store.caps`:
  - v3 da — `hello.caps` dan olinadi;
  - v2 da — `guest ? ["view"] : barcha cap'lar`.
- Hozirgi `.guest` tekshiruvlari (17 fayl) `can(x)` ga o'tadi. `guest` faqat matn va ko'rinish uchun qoladi (masalan mehmon kartasi).
- Eski sahna (`scene/legacy/office3d.js`) F-5 da o'chirilmaydi: u ham adapter orqali `agentId` oladi. Uni o'chirish alohida ish (ADR-0016, `docs/tasks/legacy-removal.md`).

## 6. Server tomoni (backend-developer to'ldiradi)

- `agentId` qanday yasaladi, uzunligi va belgilar to'plami, lokal `pane` ga qayta tarjima qilinishi.
- `catalogVersion` nima va qachon o'zgaradi.
- `server/ws-validate.js` dagi v3 RULES.
- Versiyaga qarab kadr yuborish: v2 va v3 klientlar bir serverda.
- `caps` hisobi: runtime ∩ AccessPolicy.

## 7. Ochiq savollar

1. Servislar: `services[]` ham `agentId` oladimi? Yoki alohida `serviceId`, va `watch`/`fit`/`scroll`/`input` ikkalasidan aynan bittasini qabul qiladimi? Klient uchun ikkalasi ham bir xil oson.
2. `cap` yo'q xabar uchun javob: v2 dagi kabi jim tashlanadimi, yoki `permission-result`/`close-result` ga yangi `err: "cap"` qaytadimi?
3. v3 da `err: "pane"` nomi qoladimi yoki `"agent"` bo'ladimi?

## 8. Testlar

- `test/protocol`: v3 sxemalari va v2|v3 jadval testi (bitta server, ikki klient). Har bir kadrda `pane` yo'qligi tekshiriladi.
- `test/client`: `normalize`/`wire` unit testi (v2 ↔ v3) va `can()` (mehmon, v2 dagi fallback).
- ADR-0006 qoidasi: yangi maydon qo'shilsa, RULES, shu hujjat va `test/protocol` bitta commit'da yangilanadi.
