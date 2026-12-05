# Claude Office'ni ulash — uchrashuvga tayyorgarlik

> Mijozga yuboriladigan 1 sahifa (M-17). Muallif: business-analyst, 2026-12-05. Qoralama: sotuv operatori qo'llanmasi — `onboarding-operator.md`.

**Nima bo'ladi:** operatorimiz bilan 30 daqiqalik onlayn uchrashuvda kompyuteringizga kichik dastur — connector o'rnatiladi. Shundan keyin AI jamoangiz ishini istalgan joydan, brauzerda 3D ofis ko'rinishida kuzatasiz.

**Maxfiylik.** Fayllaringiz, kodingiz va matnlaringiz kompyuteringizda qoladi. Bulutga faqat holat ketadi (kim ishlayapti, kim tasdiq kutyapti). Operator kompyuteringizni boshqarmaydi: siz ekraningizni ulashasiz, buyruqlarni o'zingiz bajarasiz. Operator hech qachon parol, login ma'lumoti, kalit yoki kod so'ramaydi.

## Uchrashuvdan oldin tayyorlang

1. **Kompyuter:** Windows 10/11, macOS 13+ yoki Linux (64-bit). Administrator huquqi bo'lishi kerak.
2. **Claude obunasi** (Pro, Max yoki Team) va Claude Code'ga kira olish.
3. **Panelda akkaunt:** saytda ro'yxatdan o'ting va workspace oching.
4. **Faqat Windows:** iloji bo'lsa, oldindan WSL2 o'rnating. "PowerShell"ni administrator sifatida oching, `wsl --install` yozing, kompyuterni qayta yuklang va Ubuntu uchun foydalanuvchi nomi va parol tanlang. Parolni hech kimga aytmang. Qiyin bo'lsa, buni uchrashuvda birga qilamiz.
5. Uchrashuv vaqtida barqaror internet va 30 daqiqa bo'sh vaqt.

## Uchrashuvda

Ekraningizni ulashasiz → panelda "Mashina qo'shish"ni bosasiz → ko'rsatilgan buyruqni terminalga joylashtirasiz → terminal chiqargan bir martalik kodni **o'z** panelingizdagi "Mashinalar → Ulash" bo'limiga kiritasiz → kompyuteringiz "online" bo'ladi va birinchi ofisingizni 3D'da ko'rasiz.

## Bilib qo'ying

- Kompyuter o'chsa yoki uxlasa, ofis panelda "offline" ko'rinadi. Yoqilganda o'zi qayta ulanadi.
- **Windows'da:** kompyuter yoqilgandan keyin Windows'ga kirmaguningizcha ofis offline bo'ladi. Kirganingizdan keyin u o'zi ishga tushadi.
- Paneldan agentlarga buyruq yuborish sukut bo'yicha **o'chiq**. Uni faqat o'z kompyuteringizda yoqasiz.
- Yangi ofis kompyuteringizning o'zida, bitta buyruq bilan qo'shiladi (operator ko'rsatadi).
- macOS uchun hozircha dastlabki qo'llab-quvvatlash.

## O'chirish

Terminalda o'chirish buyrug'ini bajaring (operator ko'rsatadi), keyin panelda mashinani o'chiring. Fayllaringiz o'chmaydi.

**Yordam:** ‹yordam kanali — Telegram/email, sotuv bo'limi belgilaydi›
