# Bildirishnoma UX — spec (Reliz B)

> 2026-12-03 · ui-ux-designer · Egasi: frontend-developer-2 (`ui3/notify.js`, `ui3/toast.js`, `ui3/topbar.js`), backend — o'zgarish shart emas.
> Bog'liq: DS §7.2 (banner), §7.7 (popover), §7.8 (toast), §6 (holat lug'ati).

## 1. Hozirgi holat (main, `ui3/notify.js`)

- Manba: `~/.cache/cpanel/notifications.jsonl` (Claude hook'lari: ruxsat so'rovi → `warn: true`, ish tugashi → `done`). Server faylni har 2 s da o'qiydi va yangilarini `notif-add` bilan yuboradi.
- Klient **har bir** yangi bildirishnoma uchun, qaysi ofisdan kelganidan qat'i nazar, toast chiqaradi va signal beradi: ruxsat — 880 Hz, tugatdi — 660 Hz. Mehmonda ham, sahifa ochilgandagi tarixda ham hech narsa chiqmaydi.
- Muammolar:
  1. 12 xodim ketma-ket ishini tugatsa, 12 ta toast va 12 ta signal keladi (toast'lar ko'pi bilan 3 ta, ortig'i eskisini siqib chiqaradi).
  2. Boshqa ofisdagi "tugatdi" ham joriy ishni to'xtatadi.
  3. Sukut rejimi yo'q.
  4. Ruxsat kutayotgan xodim haqida bir marta aytiladi, keyin unutiladi. Bu eng qimmat kechikish.
  5. Tab orqa fonda bo'lsa hech qanday belgi yo'q (sarlavha ham, favicon ham o'zgarmaydi).
  6. Bir nechta tab ochiq bo'lsa, har biri alohida signal beradi.

## 2. Hodisa matritsasi

| Hodisa | Popover (tarix) | Toast | Signal | Boshqa |
|---|---|---|---|---|
| **Ruxsat so'radi**, joriy ofis | ✅ | warn, 12 s, `role="alert"` | ✅ "ruxsat" | banner (§7.2), rail tepasi, sahnada romb, tab sarlavhasi |
| **Ruxsat so'radi**, boshqa ofis | ✅ | warn, 12 s, meta'da ofis chipi | ✅ "ruxsat" | ofis tabida amber nuqta |
| **Ishini tugatdi**, joriy ofis | ✅ | info, 6 s; 10 s ichida 2+ bo'lsa **bitta guruh toast**: "3 xodim ishini tugatdi" (bosilsa popover "Tugatdi" filtri ochiladi) | ❌ (sozlamada yoqiladi) | — |
| **Ishini tugatdi**, boshqa ofis | ✅ | ❌ | ❌ | faqat bell soni |
| **Servis to'xtadi** (`kind: error`), istalgan ofis | ✅ | error, 12 s | ✅ "xato" | rail'da qizil |
| Aloqa tiklandi | ❌ | info, 3 s | ❌ | — |
| O'z amalim (yuborildi, model, ofis ochildi) | ❌ | info, 3 s | ❌ | — |
| Mehmon | ✅ (server ruxsat bergan bo'lsa) | ❌ | ❌ | — |

Qoidalar:
- Bir xodim bo'yicha bitta toast: shu xodimdan yangi hodisa kelsa, eski toast **almashtiriladi** (yangisi qo'shilmaydi).
- Ruxsat toast'i, xodim javob olganda yoki uning sheet'i ochilganda darhol yopiladi.
- Toast stack: ko'pi bilan 3 ta. Ruxsat va xato toast'lari info toast'ini siqib chiqaradi, aksincha bo'lmaydi.

## 3. Signal

| Tur | Ovoz | Qachon |
|---|---|---|
| ruxsat | ikki qisqa ton 880 → 1175 Hz, 2×120 ms | ruxsat so'rovi va takroriy eslatma |
| xato | pasayuvchi 520 → 330 Hz, 250 ms | servis to'xtadi |
| tugatdi | 660 Hz, 150 ms, past ovoz | faqat sozlama yoqilgan bo'lsa |

- Ovoz balandligi 0.08 (hozirgidek). Foydalanuvchi sahifa bilan hali ishlamagan bo'lsa (`userActivation`) signal yo'q.
- **Bitta tab signal beradi:** ochiq tablar `BroadcastChannel("co-notify")` orqali kelishadi. Signalni eng oxirgi fokus olgan tab beradi, qolganlari faqat toast chiqaradi.

## 4. Sukut rejimi

- Joyi: bildirishnoma popover'i sarlavhasida, "Hammasi o'qildi" yonida ikonka-tugma (`i-bell-off`, title "Sukut"). Bosilganda kichik menyu: **1 soat** · **Bugun oxirigacha** · **O'chirish**.
- Sukut paytida signal ham, toast ham yo'q (ruxsat toast'i ham). Banner, rail, sahna, tab nuqtasi va bell soni ishlayveradi — ma'lumot yo'qolmaydi, faqat xalaqit bermaydi.
- Ko'rinishi: topbar'dagi bell ikonkasi `i-bell-off` bo'ladi, title va aria-label: "Sukut 15:40 gacha". Popover sarlavhasi ostida ingichka qator: "Sukut 15:40 gacha · O'chirish".
- Saqlanadi: `localStorage["co.quiet.until"]` (ms timestamp; "bugun oxirigacha" = 23:59:59). Vaqt o'tgach o'zi o'chadi va bir marta info toast chiqadi: "Sukut tugadi".
- Sozlama "Tugatganda ham signal" (default o'chiq) — shu menyuning pastida checkbox. `localStorage["co.notify.doneSound"]`.

## 5. Ruxsat kutayotgan xodim uchun takroriy eslatma

Maqsad — ruxsat so'rovi unutilib qolmasin, lekin bezovta ham qilmasin.

- Eslatma vaqtlari: ruxsat so'ralganidan **2 min**, **5 min**, keyin har **10 min**. Bitta so'rov uchun eng ko'pi 4 ta eslatma (2, 5, 15, 25 min).
- Eslatma = ruxsat signali + toast `{rol} hali ham ruxsat kutyapti · 5m` (shu xodimning eski toast'i almashtiriladi). Bir nechta xodim kutayotgan bo'lsa, ularning eslatmalari bitta toast'ga birlashadi: "3 xodim ruxsat kutyapti · eng uzog'i 7m", bosilganda banner ro'yxati ochiladi.
- Eslatma chiqmaydi, agar:
  - xodim javob oldi (`permission` yo'qoldi yoki holat o'zgardi);
  - shu xodimning sheet'i ochiq va tab ko'rinib turibdi;
  - sukut yoqilgan;
  - mehmon rejimi.
- Vaqt hisobi so'rovning birinchi ko'ringan vaqtidan boshlanadi (sahifa qayta yuklansa ham, `notif.ts` bo'yicha).

## 6. Tab orqa fonda bo'lganda

- Sarlavha: `(N) Claude Office` — N o'qilmaganlar soni. Kutayotgan ruxsat bo'lsa `⚠ (N) Claude Office`. Tab ko'rinsa sarlavha normal holiga qaytadi.
- Favicon: kutayotgan ruxsat bo'lsa clay logotip burchagida amber nuqta (canvas'da chiziladi). Bo'lmasa oddiy favicon.
- Brauzer bildirishnomalari (OS) — **ixtiyoriy**. Sukut menyusida "Brauzer bildirishnomalari" tugmasi bor, ruxsat faqat shu tugma bosilganda so'raladi. Yoqilgan bo'lsa, tab yashirin bo'lgandagina va faqat **ruxsat** va **xato** hodisalari uchun ishlaydi. Matni: `{rol} ruxsat kutyapti — {ofis}`; bosilsa tab fokuslanadi va xodim ochiladi. Mehmonda bu tugma yo'q.

## 7. Matnlar (`strings.js`)

`Sukut` · `1 soat` · `Bugun oxirigacha` · `O'chirish` · `Sukut {HH:MM} gacha` · `Sukut tugadi` · `Tugatganda ham signal` · `Brauzer bildirishnomalari` · `{N} xodim ishini tugatdi` · `{rol} hali ham ruxsat kutyapti · {vaqt}` · `{N} xodim ruxsat kutyapti · eng uzog'i {vaqt}`.

## 8. Qabul mezonlari (QA)

- N1. Joriy ofisda 5 xodim 10 s ichida ishini tugatsa — bitta guruh toast chiqadi, signal yo'q, popover'da 5 ta yozuv.
- N2. Boshqa ofisdagi "tugatdi" — toast yo'q, bell soni +1.
- N3. Ruxsat so'rovi (istalgan ofis) — warn toast + ikki tonli signal; joriy ofisda banner ham chiqadi.
- N4. Ruxsatga javob berilsa (UI'dan yoki terminaldan), uning toast'i darhol yopiladi va eslatma bo'lmaydi.
- N5. Javobsiz ruxsat — 2 va 5 daqiqada eslatma keladi (soatni DevTools'da tezlatib yoki fixture `ts` bilan tekshiriladi); xodimning sheet'i ochiq bo'lsa, eslatma yo'q.
- N6. Sukut "1 soat" — signal ham, toast ham yo'q; banner va bell soni ishlaydi; bell ikonkasi `bell-off`, title'da tugash vaqti; qayta yuklansa ham saqlanadi; vaqt tugagach "Sukut tugadi".
- N7. Ikki tab ochiq — signalni faqat oxirgi fokus olgan tab beradi.
- N8. Tab yashirin — sarlavha `⚠ (N) Claude Office`, favicon'da amber nuqta; tab ochilgach normal holiga qaytadi.
- N9. Mehmonda toast, signal va eslatma yo'q; sukut va OS tugmalari yo'q.
- N10. "Brauzer bildirishnomalari" tugmasi bosilmaguncha `Notification.requestPermission` chaqirilmaydi.
