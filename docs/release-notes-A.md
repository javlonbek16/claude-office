# Claude Office — Reliz A: nima o'zgardi

> 2026-12-03 · Javlonbek uchun qisqa sharh · Skrinshotlar: `docs/production/screenshots/release-a/`

## Qisqacha

- Ofis endi **yangi 3D sahna** ustida ochiladi. Interfeys sahna ustida suzuvchi qorong'i "shisha" panellardan iborat.
- Xodimlar ro'yxati doim chapda turadi. Ruxsat kutayotganlar har doim ro'yxat tepasida.
- Server ancha kam CPU ishlatadi: 5 ta brauzer ochiq bo'lsa **84% → 15%**.
- Mehmonlar uchun yangi kirish sahifasi qo'shildi.

## Ekranda nima qayerda

![Ofis](production/screenshots/release-a/01-ofis.png)

| Joy | Nima bor |
|---|---|
| **Tepa panel** | Ofis tablari. Amber nuqta shu ofisda ruxsat kutayotgan xodim borligini bildiradi. Branch, bugungi tokenlar (ustiga borsangiz batafsil ko'rinadi), qo'ng'iroqcha (o'qilmaganlar soni) va **Ofis ochish** tugmasi. Aloqa uzilsa "Qayta ulanmoqda…" yozuvi chiqadi |
| **Chapda — Xodimlar** | Guruhlar tartibi: Sizni kutyapti → To'xtagan → Ishlayapti → Bo'sh → Servislar. Har qatorda xodimning joriy ishi, vaqti va modeli. Sichqonchani qator ustiga olib borsangiz, xodim sahnada ajralib ko'rinadi |
| **Sahna** | Xodimlar stollarda o'tiradi. Poldagi halqa rangi holatni bildiradi: yashil — ishlayapti, amber — sizni kutyapti, ko'k — tayyor, halqasiz — uxlayapti. Yorliqni bossangiz, o'sha xodim ochiladi |
| **O'ng past** | Kamera tugmalari: burish, yaqinlashtirish/uzoqlashtirish, boshiga qaytish |

### Xodimni ochish (pastki panel)

![Xodim paneli](production/screenshots/release-a/02-xodim-paneli.png)

Xodimni bossangiz, pastdan panel chiqadi. Unda xodimning holati, joriy ishi, kontekst to'lganligi, bugungi tokenlar, model tanlash va terminal bor. Eng pastda topshiriq yoziladigan maydon. Panelni tepasidagi tutqichdan sudrab balandligini o'zgartirish mumkin: 40%, 64% yoki 92%.

- Kontekst o'lchagichi 70% dan oshsa amber, 90% dan oshsa qizil bo'ladi. Bu `/compact` qilish vaqti kelganini bildiradi.
- Xodim ishlab turganda modelni almashtirib bo'lmaydi.

### Bildirishnomalar va "Ofis ochish"

![Bildirishnomalar](production/screenshots/release-a/03-bildirishnomalar.png)

Bildirishnomalarni filtrlash mumkin: Hammasi / Ruxsat / Tugatdi. "Hammasi o'qildi" tugmasi bor. Bildirishnomani bossangiz, kerakli ofis va xodim ochiladi.

![Ofis ochish](production/screenshots/release-a/04-ofis-ochish.png)

"Ofis ochish" oynasida loyiha papkasini kiritasiz. Keyin yangi suhbat boshlaysiz yoki oldingi suhbatlardan birini davom ettirasiz.

### Mehmon kirishi

![Login](production/screenshots/release-a/05-login.png)

Mehmon parol bilan kiradi va ofisni faqat kuzatadi: terminal ham, boshqaruv ham unga yopiq.

## Klaviatura

| Tugma | Nima qiladi |
|---|---|
| `1`–`9` | Shu raqamli xodimni ochadi. Raqam yorliqda va ro'yxatda ko'rinadi |
| `[` | Xodimlar panelini yig'adi yoki ochadi |
| `Esc` | Pastki panelni, oynani yoki bildirishnomalarni yopadi |
| `Enter` / `⇧ Enter` | Topshiriqni yuboradi / yangi qator ochadi |
| `↑` `↓` (panel tutqichida) | Panel balandligini o'zgartiradi |
| `Q` / `E` | Kamerani buradi |
| `+` / `−` | Yaqinlashtiradi / uzoqlashtiradi |
| strelkalar, `WASD` | Kamerani suradi |
| `Home` | Kamerani boshlang'ich ko'rinishga qaytaradi |

Bu tugmalar matn maydonida yoki terminalda yozayotganingizda ishlamaydi, ya'ni ular yozuvingizga xalaqit bermaydi.

## Tezlik (server, `docs/qa/perf-report.md`)

| Holat | Oldin | Hozir |
|---|---|---|
| 1 ta brauzer ochiq | 21% CPU | 12.6% |
| 5 ta brauzer, bitta ofis | 83.6% | 14.5% |
| Brauzer orqa fonda (tab yashirin) | — | 0.3% |
| Hech kim ulanmagan | 0% | 0.2% |

Endi server xabarni faqat holat o'zgarganda yuboradi. Klient (brauzer FPS) o'lchovlarini QA keyinroq qo'shadi.

## Ma'lum kamchiliklar (Reliz B da tuzatiladi)

- Ba'zi yorliqlar ustma-ust tushadi. Pastda eski uzun "boshqaruv" matni qolgan.
- Telefonda (<720px) tepa panel sig'maydi.
- Pastki panel ochilganda chapdagi yig'ilgan ro'yxat faqat 2–3 avatarni ko'rsatadi.
- Aloqa uzilganda topshiriq maydoni o'chiq bo'ladi, lekin buni ko'rinishidan bilib bo'lmaydi.

## Reliz B da nima keladi

![Sahna, kech](production/screenshots/release-a/06-sahna-kech.png)

1. **Ruxsatga UI'dan javob berish.** Xodim ruxsat so'raganda panelda **Ha / Ha, doim / Yo'q** tugmalari chiqadi (klaviaturada `1` / `2` / `3`, `Y` / `N`). "Ha, doim" xavfsizlik uchun ikki bosqichda tasdiqlanadi: avval tugma bosiladi, keyin alohida tasdiq tugmasi faqat sichqoncha bilan bosiladi.
2. **Kun / kech rejimi** tugmasi va "Boshqaruv ?" yordamchi oynasi (eski uzun matn o'rniga).
3. **Yangi sahna yorliqlari.** Zoom bo'yicha 3 daraja; ustma-ust tushganda ahamiyatsizrog'i nuqtaga qisqaradi; ruxsat kutayotgan xodimning yorlig'i hech qachon yopilmaydi. Sahnadagi amber "!" rombi yorqinroq bo'ladi.
4. **Telefon ko'rinishi** (asosan mehmonlar uchun) va xodimlar panelidagi kichik tuzatishlar.
5. Ofis egasi uchun token asosidagi kirish va xavfsiz yangilash skripti (`tools/deploy.sh`).
