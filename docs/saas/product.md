# Claude Office SaaS — mahsulot talablari (MVP)

> Muallif: business-analyst · 2026-12-05 · holat: **qoralama, foydalanuvchi qarorlarini kutadi** (§9).
> Bog'liq hujjatlar: docs/saas/architecture.md (SA), docs/saas/security.md (security), docs/saas/roadmap.md (PM), ROADMAP.md.
> Raqobatchilar narxi va faktlari ochiq manbalardan (2026-09…12), sotuvchilarning o'z sahifalarida qayta tekshirilmagan.

## 0. Asosiy faraz (SA va security bilan kelishiladi)

- AI xodimlar (Claude Code sessiyalari) **mijozning o'z mashinasida** ishlaydi, mijozning o'z Claude obunasi/API kaliti bilan. Biz Claude tokenini sotmaymiz va mijoz kodini o'z serverimizda ishga tushirmaymiz.
- SaaS = **hosted panel** (brauzerdagi 3D ofis, akkaunt, jamoa, to'lov) + mijoz mashinasidagi **connector** (bugungi cpanel + ofis serverining "agent" qismi). Connector bulutga o'zi chiquvchi shifrlangan ulanish ochadi — mashinada tashqariga port ochilmaydi.
- Bulutda **holat va metadata** saqlanadi (ofis, xodim, status, token soni, bildirishnomalar). Terminal matni, task matni va ruxsat dialoglari bulut orqali faqat tranzitda o'tadi, saqlanmaydi (bugungi "loglarda terminal matni yo'q" qoidasining davomi). Lekin tranzitda ham bulut matnni ko'radi — shuning uchun MVP'da terminal ko'zgusi o'chiq (faqat holat), end-to-end shifrlash (E2E) bilan ko'zgu — beta'da (security.md §0–2; qaror §9 Q4).
- **Masofadan yozish** (ruxsat javobi, task, terminalga kiritish) connector'da **sukut bo'yicha o'chiq**; mijoz uni o'z mashinasida lokal yoqadi. Bulut buzilsa ham barcha mijozlarda shell olinmasligi uchun.
- Tenant = **workspace** (bitta odam yoki jamoa). Workspace ichida N ta **mashina**, har mashinada N ta **ofis** (loyiha papkasi).

## 1. Maqsadli mijozlar va og'riqlari

| Segment | Kim | Og'riqlari | Biz nima beramiz |
|---|---|---|---|
| **A. Yakka dasturchi (power user)** | Claude Code'da bir vaqtda 3–15 sessiya yurgizadigan freelancer/indie | Qaysi sessiya ruxsat kutayotgani ko'rinmaydi, agent soatlab bo'sh turadi; noutbukdan uzoqlashsa ish to'xtaydi; RAM va token isrofi; tmux oynalari orasida adashish | Bitta ekranda "kim kutyapti / kim ishlayapti"; telefondan ruxsatga javob; uyqu/uyg'otish; kunlik token |
| **B. AI agent jamoalari (multi-agent)** | Rol bo'yicha agent jamoasi (lead, dev, QA…) quradigan dasturchi yoki kichik studiya | Agentlar orasidagi topshiriq va xabarlarni kuzatish qiyin; rol/promptlarni har safar qo'lda yig'ish; kim nima qilgani, qayerda tiqilgani noma'lum | Tayyor rollar va jamoa (team-lead → xodimlar), ofis rejimlari, xabarlar oqimi ko'rinishi, ishga yollash/bo'shatish |
| **C. Kompaniyalar (5–50 dasturchi)** | AI agentlarni ishga tushirgan engineering jamoa va menejer | Menejer agentlar nima qilayotganini ko'rmaydi; xavfsizlik/audit (kim qaysi ruxsatni berdi); xarajat nazorati; mijozga/rahbarga natijani ko'rsatish | Jamoa workspace, rollar va huquqlar, audit log, faqat-o'qish mehmon havolasi, xarajat hisobotlari |

Birinchi navbatdagi segment taklifi: **A → B** (tez sotiladi, qisqa savdo sikli), C — 1.0 da (SSO, audit, hisob-faktura kerak). Qaror §9 da.

## 2. Raqobatchilar

| Raqobatchi | Nima | Narx (ochiq manbalar) | Bizdan farqi |
|---|---|---|---|
| **Anthropic Agent View** (`claude agents`, Claude Code ichida, 2026-05 dan research preview) | Barcha Claude Code sessiyalari bitta CLI jadvalda: ishlayapti / javob kutyapti / tayyor | Bepul (Claude obunasi ichida) | **Eng katta xavf.** Lekin: faqat terminal, faqat shu mashina, jamoa/ulashish/masofadan kirish yo'q, rollar yo'q |
| **Ochiq kodli lokal panellar** — claude-view (Rust), agent-viewer (tmux kanban), agent-dashboard (tmux), Claude Squad (TUI, AGPL) | tmux'dagi agentlarni lokal veb/TUI'da kuzatish | Bepul | Faqat lokal, bitta foydalanuvchi, jamoa/to'lov/mehmon yo'q; 3D/rolli jamoa yo'q |
| **Parallel agent ilovalari** — Conductor (macOS), Crystal, Vibe Kanban (jamiyat qo'llab-quvvatlaydi) | Har task uchun worktree'da agent, natijalarni solishtirish | Lokal bepul; Conductor bulut narxi e'lon qilinmagan | Task-markazli, rol/jamoa emas; masofadan kuzatish va ulashish zaif |
| **LLM observability** — Langfuse, LangSmith, AgentOps | LLM ilovalari uchun trace, eval, xarajat | Langfuse $0 / $29 / $199 oyiga (cheksiz o'rin); LangSmith $39/o'rin; AgentOps Pro $40 dan | Boshqa segment (o'z AI ilovasini qurganlar), lekin narx orientiri sifatida foydali |

**Bizning pozitsiyamiz:** "AI jamoangiz uchun ofis" — rolli agent jamoasini real vaqtda ko'rish, **istalgan joydan** ruxsatga javob berish va natijani boshqalarga xavfsiz ko'rsatish. Lokal bepul vositalardan farq: masofadan kirish + jamoa + ulashish + xavfsizlik. Agent View'dan farq: ko'p mashina, jamoa, brauzer/telefon, rollar.

## 3. MVP funksiyalari

### Must (MVPsiz sotib bo'lmaydi)
1. Ro'yxatdan o'tish va kirish (email magic-link yoki GitHub OAuth), workspace yaratish.
2. Mashinani ulash: connector o'rnatish + bir martalik juftlash kodi; mashinani o'chirish/qayta ulash, qurilma tokenini bekor qilish.
3. Ofislar ro'yxati va 3D ofis jonli holati (bugungi UI: roster, statuslar, xodim kartasi, kontekst o'lchagichi, bugungi tokenlar).
4. Bildirishnomalar (ruxsat kutyapti, ish tugadi) — panelda; bulutga matnsiz boradi (faqat turi, rol, vaqt).
11. 2FA (TOTP) — masofadan yozish yoqilgan workspace'larning Owner/Admin'lari uchun majburiy (architecture.md §5.3).
5. Masofadan ruxsatga javob (Yes / Yes always / No) — bugungi stale-guard qoidalari bilan; faqat Owner/Admin va faqat connector'da yozish lokal yoqilgan bo'lsa. *(§9 Q4 qaroriga bog'liq.)*
6. Xodimga task yuborish (shu shartlar bilan). Jonli terminal ko'zgusi MVP'da yo'q (faqat holat) — E2E bilan beta'da.
10. Minimal audit barcha tariflarda: kirish, qurilma ulash/o'chirish, mehmon havolasi, har yozish buyrug'i (matnsiz).
7. Jamoa a'zolari: taklif qilish, rol berish (Owner / Admin / Viewer), chiqarish.
8. Mehmon havolasi: faqat o'qish, tanlangan ofislar, muddatli, bekor qilinadigan.
9. To'lov: tarif tanlash, obuna, bekor qilish, limitlarni majburiy qo'llash.

### Should (beta)
- Brauzer push-bildirishnomalari (telefon PWA), email/Telegram xabarnoma.
- 2FA (TOTP) — barcha foydalanuvchilar uchun ixtiyoriy; Team'da hammaga majburiy qilish mumkin.
- To'liq audit log va eksport (Team): kim, qachon, qaysi ruxsatga qanday javob berdi; matnsiz.
- Jonli terminal ko'zgusi end-to-end shifrlash bilan (bulut matnni ko'rmaydi).
- Token/xarajat hisobotlari (kun, ofis, xodim bo'yicha).
- Ofis rejimlari (full / backend / frontend / devops) — ROADMAP §2.
- Ish tarixi: kim qaysi taskni qachon boshlab tugatdi (matnsiz timeline).

### Could (1.0 va keyin)
- SSO (Google Workspace / SAML), hisob-faktura bilan to'lov.
- Biznes ofisi (marketing/SMM) — ROADMAP §3.
- Rollar/skill'lar marketpleysi.
- Self-host Enterprise.
- macOS connector (bugun faqat Linux).

## 4. Tariflar (taklif — qaror foydalanuvchida)

Claude xarajati mijozda qoladi, shuning uchun narx — **panel uchun**, token uchun emas.

| | **Free** | **Pro** | **Team** |
|---|---|---|---|
| Narx (taklif) | $0 | $12/oy ($120/yil) | $20/o'rin/oy, min 3 o'rin ($200/o'rin/yil) |
| Foydalanuvchi | 1 | 1 | 3+ |
| Mashina | 1 | 3 | cheksiz (adolatli limit) |
| Bir vaqtda ofis | 1 | cheksiz | cheksiz |
| Xodimlar ofisda | ≤ 5 | cheksiz | cheksiz |
| Jonli 3D ofis, statuslar, bildirishnoma (panelda) | ✓ | ✓ | ✓ |
| Masofadan ruxsat javobi / task (connector'da lokal yoqilsa) | ✓ (faqat panel ochiq bo'lganda) | ✓ | ✓ |
| Jonli terminal ko'zgusi (E2E, beta) | — | ✓ | ✓ |
| Push / Telegram bildirishnoma | — | ✓ | ✓ |
| Mehmon havolasi | — | 3 faol | cheksiz |
| Tarix / token hisoboti | 24 soat | 30 kun | 90 kun |
| Minimal audit (kirish, qurilma, mehmon, yozish; matnsiz) | ✓ | ✓ | ✓ |
| Rollar (Admin/Viewer), to'liq audit log + eksport | — | — | ✓ |
| 2FA | yozish yoqilgan bo'lsa Owner/Admin uchun majburiy (MVP); hammaga — beta | ← | ← + Team'da hammaga majburiy qilish (beta) |

Narx mantig'i: Pro — AgentOps/Langfuse Core ($29–40) dan pastda, chunki yakka dasturchi uchun "qulaylik" mahsuloti va Agent View bepul; Team — o'rin bo'yicha, LangSmith ($39/o'rin) dan arzon. 14 kunlik Pro/Team sinov, kartasiz. Yillikda ~17% chegirma.

To'lov provayderi taklifi: **Merchant of Record** (Paddle yoki Lemon Squeezy) — QQS/soliqni o'zi hal qiladi, O'zbekistondagi sotuvchi uchun Stripe'dan osonroq *(yuridik tomoni tekshirilmagan)*. Mahalliy bozor uchun Payme/Click — keyinroq.

## 5. User story'lar va qabul mezonlari (MVP)

### US-1 Ro'yxatdan o'tish
Men, yangi foydalanuvchi sifatida, email yoki GitHub bilan ro'yxatdan o'tib, darhol o'z workspace'imga kirmoqchiman.
- QM-1.1: Email kiritilgach magic-link yuboriladi; havola 15 daqiqa va 1 marta amal qiladi; muddati o'tgan/ishlatilgan havola "havola eskirgan" xabarini beradi, sessiya ochilmaydi.
- QM-1.2: GitHub OAuth bilan kirish ishlaydi; bir xil tasdiqlangan email bilan ikkinchi akkaunt ochilmaydi (bitta akkauntga bog'lanadi).
- QM-1.3: Birinchi kirishda "Mening ofisim" workspace'i Free tarifda avtomatik yaratiladi, foydalanuvchi Owner.
- QM-1.4: Bir IP/email'dan 15 daqiqada 5 tadan ortiq magic-link so'rovi rad etiladi (rate limit).
- QM-1.5: Chiqish (logout) barcha shu brauzer sessiyasini yopadi; "Barcha qurilmalardan chiqish" boshqa sessiyalarni ham yopadi.

### US-2 Mashina va ofisni ulash
Men, Owner/Admin sifatida, o'z mashinamni workspace'ga ulab, undagi ofislarni panelda ko'rmoqchiman.
- QM-2.1: Panelda "Mashina qo'shish" o'rnatish ko'rsatmasini va kod kiritish maydonini beradi. Connector (o'rnatish skripti) ishga tushganda mashinada bir martalik juftlash kodi chiqadi (10 daqiqa amal qiladi, RFC 8628 device-code). Owner/Admin shu kodni panelda kiritadi va mashina nomi/OS/IP'ni ko'rib tasdiqlaydi (SA, 05.12).
- QM-2.2: Panelda kod tasdiqlangach mashina 30 soniya ichida panelda "online" bo'ladi; kod ikkinchi marta ishlatilmaydi.
- QM-2.3: Mashinadagi faol ofislar (tmux sessiyalari) 5 soniya ichida ro'yxatda chiqadi; yangi ofis ochilsa/yopilsa ro'yxat o'zi yangilanadi.
- QM-2.4: Connector uzilsa mashina 60 soniyada "offline" deb belgilanadi, ofislar oxirgi holat + "oxirgi aloqa: HH:MM" bilan kulrang ko'rinadi; ruxsat/task tugmalari o'chadi.
- QM-2.5: Mashinani panelda o'chirish qurilma tokenini darhol bekor qiladi; connector qayta ulana olmaydi (yangi juftlash kerak).
- QM-2.6: Tarif limitidan ortiq mashina ulashga urinishda panel kodni tasdiqlamaydi (limit tasdiqlash paytida tekshiriladi) va "Tarifni oshiring" xabari chiqadi; connector'dagi kod muddati tugaguncha kutadi.
- QM-2.7: Mashinada tashqaridan kiruvchi port ochilmaydi (faqat chiquvchi ulanish) — security tekshiradi.
- QM-2.8: Yangi o'rnatilgan connector'da masofadan yozish o'chiq: paneldan ruxsat javobi/task yuborilsa connector rad etadi va panel "yozish bu mashinada o'chiq" deb ko'rsatadi. Yoqish faqat mashinaning o'zida (lokal buyruq) mumkin; paneldan yoqib bo'lmaydi.
- QM-2.9: Juftlash kodi tasdiq oynasida workspace nomi, mashina nomi (hostname), OS va taxminiy joy/IP ko'rinadi, mashina faqat "Ulash" tugmasi bosilgach ulanadi. Kodni faqat shu workspace'ning Owner/Admin'i o'z akkauntidan kiritadi, sotuv operatori kiritmaydi. Hostname va OS'ni connector o'zi yuboradi, ularni soxtalashtirish mumkin. Shuning uchun UI'da ular "qurilma bildirgan" deb belgilanadi. IP va taxminiy joyni hub ulanishning o'zidan aniqlaydi. Hostname 64 belgigacha qisqartiriladi va UI'da escape qilinadi (XSS va adashtirishga qarshi). Bu RFC 8628 phishing himoyasi (M-3 backend, M-6 frontend; BA + be-2 + backend, 05.12).
- QM-2.10 (security, 05.12): Juftlash kodi kamida 8 belgidan iborat, o'xshash belgilarsiz (0/O, 1/l kabi), 10–15 daqiqa amal qiladi va bir marta ishlatiladi. Muddati o'tsa connector 4-kod bilan chiqadi va kodni `co-connector pair` bilan qayta olish kerak. Tasdiq oynasida "Bu so'rovni siz boshlamagan bo'lsangiz — Rad eting" ogohlantirishi bor. Kodni faqat shu workspace'ning Owner/Admin'i tasdiqlaydi. Tasdiq ham, rad ham audit'ga yoziladi. Ulangan qurilmani panelda bekor qilish (revoke) mumkin (QM-2.5). Windows'da Task Scheduler vazifasi oddiy foydalanuvchi nomidan ishlaydi. Qurilma tokeni WSL ichida saqlanadi, Windows diskida (/mnt/c) emas.

### US-3 Jonli ofisni ko'rish va boshqarish
Men, workspace a'zosi sifatida, istalgan brauzerdan ofisdagi xodimlar holatini real vaqtda ko'rmoqchiman.
- QM-3.1: Xodim holati o'zgargach (ishlayapti / kutyapti / bo'sh / uxlayapti) panelda ≤ 3 soniyada aks etadi.
- QM-3.2: Ruxsat dialogi chiqqanda bildirishnoma ≤ 3 soniyada keladi; Owner/Admin javob bersa javob bugungi stale-guard bilan tekshiriladi, eskirgan dialogga tugma bosilmaydi va "dialog o'zgargan" xabari chiqadi.
- QM-3.3: Viewer rolida terminal, task yuborish, model almashtirish va ruxsat tugmalari ko'rinmaydi va server tomonda ham rad etiladi.
- QM-3.4: Terminal matni, task matni va ruxsat matni bulut bazasida/loglarida saqlanmaydi (security tekshiruvi). MVP'da terminal ko'zgusi bulut orqali umuman yuborilmaydi. Ruxsat dialogining buyruq matni faqat shu mashinada yozish yoqilgan bo'lsa tranzitda o'tadi (javob beruvchi nimaga ruxsat berayotganini ko'radi); yozish o'chiq bo'lsa yuborilmaydi. Bildirishnomalar bulutga matnsiz boradi (turi, rol, vaqt).
- QM-3.7: Masofadan yozish yoqilgan workspace'da 2FA'ni yoqmagan Owner/Admin ruxsat javobi/task yubora olmaydi — panel 2FA sozlashga yo'naltiradi; server ham rad etadi.
- QM-3.5: Bitta foydalanuvchi faqat o'z workspace'i ofislarini ko'radi; boshqa workspace ofis id'si bilan so'rov 404 qaytaradi (tenant izolyatsiyasi).
- QM-3.6: Har kirish, qurilma ulash/o'chirish, mehmon havolasi yaratish/bekor qilish va har yozish buyrug'i (ruxsat javobi, task) audit'ga matnsiz yoziladi (vaqt, aktor, amal, obyekt id); Owner o'z workspace audit'ini panelda ko'radi — barcha tariflarda.

### US-4 Jamoa a'zolari
Men, Owner sifatida, hamkasblarimni workspace'ga taklif qilib, huquqlarini boshqarmoqchiman.
- QM-4.1: Owner/Admin email bo'yicha taklif yuboradi; taklif 7 kun amal qiladi, bekor qilish mumkin.
- QM-4.2: Rollar: Owner (to'lov, o'chirish, hamma narsa), Admin (mashina, a'zo, ruxsat/terminal), Viewer (faqat ko'rish). Workspace'da kamida 1 Owner qoladi — oxirgi Owner'ni chiqarib/pasaytirib bo'lmaydi.
- QM-4.3: A'zo chiqarilsa uning faol sessiyalari ≤ 60 soniyada uziladi.
- QM-4.4: Free/Pro'da 2-a'zoni taklif qilish "Team tarifi kerak" xabari bilan rad etiladi.
- QM-4.5: Team'da yangi a'zo qabul qilinganda o'rinlar soni va hisob proporsional yangilanadi; buni Owner taklifdan oldin ko'radi.

### US-5 Mehmon havolasi
Men, Owner/Admin sifatida, tanlangan ofisni mijozimga yoki rahbarimga akkauntsiz faqat ko'rish uchun ko'rsatmoqchiman.
- QM-5.1: Havola yaratishda ofis(lar), muddat (1 soat / 1 kun / 7 kun / 30 kun) va ixtiyoriy parol tanlanadi; standart — 7 kun.
- QM-5.2: Mehmon faqat 3D ofis va statuslarni ko'radi: terminal, yo'llar (path), task matni, ruxsat dialoglari, boshqa ofislar nomi yuborilmaydi (bugungi B9 qoidalari).
- QM-5.3: Havola bekor qilinsa yoki muddati tugasa ochiq mehmon sahifalari ≤ 60 soniyada uziladi va "havola amal qilmaydi" ko'rinadi.
- QM-5.4: Har kirish/rad etish audit'ga yoziladi (vaqt, havola id, IP'ning qisqartirilgani).
- QM-5.5: Faol havolalar soni tarif limitidan oshmaydi (Free 0, Pro 3).

### US-6 To'lov va tarif
Men, Owner sifatida, tarifni tanlab to'lamoqchiman va istalgan vaqtda o'zgartirmoqchiman.
- QM-6.1: "Tarifni oshirish" provayder checkout'iga olib boradi; muvaffaqiyatli to'lovdan keyin ≤ 1 daqiqada tarif va limitlar yangilanadi (webhook asosida, sahifani yangilamasdan).
- QM-6.2: 14 kunlik sinov kartasiz; tugashiga 3 kun va 1 kun qolganda email; tugagach Free'ga tushadi.
- QM-6.3: To'lov o'tmasa 7 kun "grace" — banner ko'rinadi, funksiyalar ishlaydi; 7 kundan keyin Free'ga tushadi.
- QM-6.4: Free'ga tushganda limitdan ortiqcha narsalar **o'chirilmaydi**, faqat "muzlatiladi": Owner qaysi mashina/ofis faol qolishini tanlaydi; mehmon havolalari to'xtatiladi.
- QM-6.5: Bekor qilish joriy davr oxirigacha amal qiladi; hisob-fakturalar panelda yuklab olinadi.
- QM-6.6: Narx va soliq checkout'da aniq ko'rinadi; ikki marta kelgan webhook ikki marta hisoblanmaydi.

### US-7 Akkauntni o'chirish
Men, Owner sifatida, workspace va ma'lumotlarimni butunlay o'chirmoqchiman.
- QM-7.1: O'chirish tasdiq (workspace nomini yozish) bilan; faol obuna avval bekor qilinadi.
- QM-7.2: Barcha qurilma tokenlari va mehmon havolalari darhol bekor bo'ladi; ma'lumotlar 30 kun ichida to'liq o'chiriladi.

## 6. Chegaraviy holatlar

- Mashina uxlab qolsa / internet uzilsa: ofis "offline", oxirgi holat ko'rinadi; ulanganda holat tiklanadi, eskirgan ruxsat dialogi javobsiz qoladi.
- Bitta ruxsatga ikki Admin bir vaqtda javob bersa: birinchisi qabul qilinadi, ikkinchisi "allaqachon javob berilgan" oladi.
- Bitta mashina ikki workspace'ga ulanmoqchi bo'lsa — MVP'da ruxsat yo'q (bitta mashina = bitta workspace).
- Connector eski versiyada: panel "yangilang" deydi; protokol mos kelmasa faqat ko'rish rejimi.
- Qurilma tokeni o'g'irlansa: Owner mashinani o'chiradi → token bekor; audit'da ko'rinadi.
- Tarif pasayganda ochiq sessiyalar uzilmaydi, yangi limitdan ortiq amallar rad etiladi.
- Mijozning Claude limiti tugasa — bu bizning xato emas: xodim holati "kutyapti" bo'lib ko'rinadi, bildirishnoma matni Claude'dan kelgan sababni ko'rsatmaydi (matn saqlanmaydi), faqat "xodim to'xtadi".

## 7. Ma'lumot maydonlari (yuqori daraja, sxema — database-architect/SA)

- Foydalanuvchi: id, email, ism, kirish usuli, 2FA holati, yaratilgan sana.
- Workspace: id, nom, tarif, obuna holati (trial / active / grace / free), sinov tugash sanasi, o'rinlar soni.
- A'zolik: foydalanuvchi, workspace, rol, taklif holati.
- Mashina: id, nom, OS, connector versiyasi, oxirgi aloqa, holat, qurilma tokeni xeshi.
- Ofis: id, mashina, ko'rinadigan nom (yo'l emas), holat, xodimlar soni.
- Xodim holati (vaqtinchalik): rol, status, model, kontekst %, bugungi tokenlar — matnsiz.
- Mehmon havolasi: id, ofislar, muddat, parol xeshi, yaratgan, bekor qilingan sana.
- Audit yozuvi: vaqt, aktor, amal turi, obyekt id — matnsiz.
- To'lov: provayder mijoz/obuna id'si, hisob-fakturalar havolasi (karta ma'lumoti bizda saqlanmaydi).

## 8. PM uchun jadval

| Bosqich | Imkoniyat / talab | Qabul mezoni (1 qator) | Ustuvorlik | Bog'liqlik |
|---|---|---|---|---|
| MVP | Akkaunt + workspace | Magic-link/GitHub bilan kirib Free workspace oladi (US-1) | Must | SA: auth xizmati; security |
| MVP | Connector + juftlash | Kod bilan mashina 30 s ichida online, tokenni bekor qilish ishlaydi (US-2) | Must | Panel CLI repoga olib kirilishi (ROADMAP §4.1); SA: relay |
| MVP | Hosted jonli ofis | Holat ≤3 s, tenant izolyatsiyasi, Viewer cheklovi (US-3) | Must | Bugungi UI/protokol v2 multi-tenant'ga moslanishi |
| MVP | Masofadan ruxsat/task | Stale-guard saqlangan, matn saqlanmaydi, connector'da yozish sukut bo'yicha o'chiq (QM-3.2, 3.4, 2.8) | Must | Security; §9 Q4 |
| MVP | Minimal audit (barcha tariflar) | Kirish/qurilma/mehmon/yozish matnsiz yoziladi (QM-3.6) | Must | Security |
| MVP | Jamoa a'zolari va rollar | Taklif, 3 rol, oxirgi Owner himoyasi (US-4) | Must | Akkaunt |
| MVP | Mehmon havolasi | Muddatli, bekor qilinadi, faqat o'qish (US-5) | Must | Bugungi B9 mehmon filtri |
| MVP | To'lov va limitlar | Checkout → ≤1 daq tarif, grace 7 kun, muzlatish (US-6) | Must | §9 Q3 provayder, yuridik shaxs |
| MVP | Akkauntni o'chirish | 30 kunda to'liq o'chirish (US-7) | Must | Maxfiylik siyosati |
| Beta | Push/Telegram bildirishnoma | Ruxsat kutganda telefon ≤10 s da xabar oladi | Should | PWA |
| MVP | 2FA (yozish uchun) | Yozish yoqilgan workspace'da 2FA'siz Owner/Admin yoza olmaydi (QM-3.7) | Must | Akkaunt; SA §5.3 |
| Beta | 2FA hammaga | Ixtiyoriy TOTP; Team'da majburiy qilish | Should | Akkaunt |
| Beta | To'liq audit log + eksport | Team'da filtr va eksport | Should | Minimal audit |
| Beta | E2E terminal ko'zgusi | Bulut terminal matnini o'qiy olmaydi (security tekshiradi) | Should | SA: kalit almashish |
| Beta | Token/xarajat hisoboti | Kun/ofis/xodim kesimida, tarif bo'yicha tarix | Should | Connector metrikalari |
| Beta | Ofis rejimlari | Ofis ochishda rejim tanlanadi (ROADMAP §2) | Should | Rollar konfiguratsiyasi |
| 1.0 | SSO, hisob-faktura | Google/SAML bilan kirish; yillik invoice | Could | Team mijozlari talabi |
| 1.0 | macOS connector | Toza macOS'da o'rnatish 10 daqiqada | Could | Panel CLI portlash |
| 1.0 | Biznes ofisi | 3 biznes roli bilan ofis (ROADMAP §3) | Could | Ofis rejimlari |

## 9. Foydalanuvchi qarori kerak (≤ 5)

1. **Biznes modeli:** yopiq SaaS yoki open-core (lokal versiya ochiq va bepul, bulut/jamoa pullik)? README va ROADMAP §4 hozir "open source" deydi.
2. **Mahsulot chegarasi:** biz o'z rollar/jamoa freymvorkimizni (cpanel + rollar) sotamizmi yoki **istalgan** Claude Code sessiyasini kuzatadigan panelni? Ikkinchisi bozorni kengaytiradi, lekin Agent View bilan to'g'ridan-to'g'ri raqobat.
3. **Narx va to'lov:** Free / Pro $12 / Team $20·o'rin ma'qulmi? Provayder: Paddle/Lemon Squeezy (global, soliqni o'zi hal qiladi) yoki Payme/Click (UZ)? Qaysi yuridik shaxs nomidan sotiladi? (Q6 hal qilindi; yuridik shaxs va Lemon Squeezy yopilishi — §11.)
4. **Masofadan boshqarish MVP'dami:** BA+security tavsiyasi — MVP'da ruxsat javobi/task bor, lekin connector'da sukut bo'yicha o'chiq (mijoz lokal yoqadi), terminal ko'zgusi yo'q, E2E ko'zgu beta'da. Muqobil: MVP butunlay faqat-ko'rish (xavfsizroq, qiymati past) yoki ko'zgu MVP'dayoq E2E'siz (tezroq, xavfliroq). Kengaytirilgan vizyon bilan tavsiya o'zgarmaydi — §10.4.
5. **Birinchi segment:** yakka dasturchi (Pro) yoki jamoa/kompaniya (Team)? Ustuvorlik va marketing shunga qarab.

## 10. Kengaytirilgan vizyon — dasturchilardan tashqari (2026-12-05)

> Manba: foydalanuvchi yo'nalishi (team-lead orqali, 2026-12-05): "mahsulot kichik bo'lmaydi, ancha keng bo'ladi — faqat dasturchilar uchun emas, hamma uchun foydali". ROADMAP §3 (Business office) shu yo'nalishning birinchi qadami. Holat: qoralama, SA bilan kelishilgan (2026-12-05).

**G'oya:** "AI jamoangiz uchun ofis" — kod yozish shart emas. Har qanday onlayn ish (matn, jadval, hujjat, tadqiqot) rolli agentlar jamoasiga bo'linadi; foydalanuvchi maqsad beradi, natijani ko'radi va tashqi harakatni (yuborish, e'lon qilish) o'zi tasdiqlaydi.

### 10.1 Dasturchi bo'lmagan segmentlar

| Segment | Ofis (agentlar) | Qiymat |
|---|---|---|
| **Marketing / kontent** | operatsiya rahbari, marketolog, kontent menejer, SMM, muharrir (ko'rik) | Oylik kontent rejasi, postlar va maqolalar qoralamasi bir kunda; brend ohangi va faktlarni ko'rik roli tekshiradi; hech narsa tasdiqsiz e'lon qilinmaydi |
| **Tahlil / moliya** | rahbar, ma'lumot tahlilchisi, moliya yordamchisi, hisobot yozuvchi | Eksport qilingan jadvaldan xulosa, grafik, unit-ekonomika va prognoz; "jadval → qaror uchun 1 sahifa" |
| **Yuridik / hujjat** | rahbar, hujjat tayyorlovchi, tekshiruvchi (risk/muvofiqlik), tarjimon | Shartnoma va ariza qoralamasi, shablon bo'yicha to'ldirish, xavfli bandlarni belgilash; yakuniy qaror — inson (yuridik maslahat emas) |
| **Kichik biznes (savdo, support, HR)** | operatsiya rahbari, savdo menejeri, support, HR/rekruter | Lid ro'yxati va xat ketma-ketligi, FAQ va javob shablonlari, vakansiya matni, CV saralash sabablari bilan — xodim yollamasdan |
| **Ta'lim** | metodist, kontent muallifi, test tuzuvchi, tekshiruvchi | Kurs dasturi, dars materiali, test va baholash mezonlari; o'qituvchi uchun "bir mavzu → to'liq dars to'plami" |
| **Tadqiqot / shaxsiy** | rahbar, tadqiqotchi, xulosa yozuvchi | Ochiq manbalardan taqqoslash va hisobot (bozor, mahsulot, sayohat, o'qish) |

Hamma segment uchun umumiy: bitta ekranda "kim nima qilyapti / kim tasdiq kutyapti", natija (hujjat) bo'yicha ko'rinish, xarajat pulda.

### 10.2 MVP'ga ta'siri

- **MVP o'zgarmaydi:** birinchi segment — dasturchilar (A → B, §1), funksiyalar §3 Must ro'yxati bilan.
- Dasturchi bo'lmagan segmentlar — **1.0 va keyin**, chunki ularga kerak: terminalsiz o'rnatish (macOS/Windows, desktop ilova yoki bulut runner), natija ko'rinishi, integratsiyalar. Bularning hech biri MVP'da yo'q.
- Lekin MVP arxitekturasi keyin qayta yozilmasligi uchun **quyidagilar hozirdan "dasturchi" ga bog'lanmasligi kerak** (kod emas — loyiha qoidasi; Faza 0 / MVP ishlarida hisobga olinadi):

| # | Nima tayyorlanadi | Qoida | Qaerga ta'sir qiladi |
|---|---|---|---|
| V1 | **Ofis paketi** (office pack) | Ofis turi = manifest: rollar, promptlar, skill'lar, standart modellar, uyqu vaqtlari, vazifa shablonlari, 3D jihozlar, kerakli integratsiyalar. Bugungi dasturchi ofisi = birinchi paket. ROADMAP §2 (ofis rejimlari) bilan bitta mexanizm | cpanel, connector, UI |
| V2 | **Rollar ma'lumot sifatida** | Rol ro'yxati UI, server yoki cpanel kodida qattiq yozilmaydi; rol nomi, ikonka, stol/jihoz paketdan o'qiladi. Yangi rol = kod o'zgarishisiz | UI roster, 3D sahna, cpanel-hire |
| V3 | **Kod emas vazifa** | Vazifa branch/commit'ga bog'lanmaydi. Vazifada tur (kod / hujjat / tahlil / boshqa) va natija (artefakt: fayl nomi, turi, holati) metadata'si bo'ladi; bulutga matnsiz | protokol, ma'lumot modeli (§7), timeline |
| V4 | **Vazifa shablonlari** | Bosqichlar paketdan: masalan brief → reja → qoralama → ko'rik → yakuniy; dasturchi paketida spec → kod → QA → merge | V1 ichida, UI holat ko'rinishi |
| V5 | **Umumiy tasdiq (approval)** | Bugungi ruxsat dialogi mexanizmi "tasdiq turi" bilan kengaytiriladigan qilib qoldiriladi: shell ruxsati, tashqi harakat (yuborish/e'lon qilish), xarajat chegarasi. Tur ro'yxati yopiq emas | permission oqimi, audit (§3 p.10), bildirishnoma turi |
| V6 | **Runtime terminalga bog'lanmaydi** | AgentRuntime porti va capabilities'da "terminal" ixtiyoriy imkoniyat; kelajakda desktop ilova yoki bulut runner xuddi shu portga ulanadi (architecture.md §2 variant (b)) | AgentRuntime (R2), protokol capabilities |
| V7 | **Matn va terminologiya** | UI matnlari i18n kalitlarida; "terminal / tmux / sessiya" so'zlari paket bo'yicha almashtiriladi (masalan "xodim ishlayapti", "natija tayyor") | UI |
| V8 | **Xarajat pulda** | Token hisobi bor (§7); ko'rinishda "vazifa ≈ N so'm/$" — keyin, lekin metadata hozirdan vazifaga bog'lanadi | ma'lumot modeli |
| V9 | **Maxfiylik — sotuv argumenti** | "Matn bulutda saqlanmaydi" qoidasi (§0) o'zgarmaydi: CV, shartnoma, mijoz bazasi kabi shaxsiy ma'lumotlar uchun bu asosiy afzallik | security.md |

**SA bahosi (2026-12-05, ADR-0029):** V1, V2, V3, V5, V6 Faza 0 kartalariga qo'shimcha, jami ≈ 2.5 kishi-kun: V2 — ADR-0024/R3 da bor (0); V3 — Task/Artifact turlari F-1 (domain urug'i) ichida (+0.5); V6 — capabilities'da terminal ixtiyoriy, F-2 (AgentRuntime) ichida (+0.5); V5 — ruxsat dialogida "tasdiq turi" maydoni F-5 (protokol v3) ichida (+0.5); V1 — paket manifesti sxemasi va validatori F-6 bilan, yuklovchi UI'siz (+1). V4, V7, V8 va V5 ning yangi turlari — beta/1.0. Paket tarkibi va ish oqimlari — docs/saas/packages.md.

### 10.3 Ochiq savollar (1.0 dan oldin)

1. **Dasturchi bo'lmagan foydalanuvchi qanday o'rnatadi:** desktop ilova (macOS/Windows, ichida connector) yoki bulut runner (biz agentni serverda ishga tushiramiz — §0 farazini o'zgartiradi: mijoz ma'lumoti va Claude hisobi bizda)? Arxitektura qarori — foydalanuvchi. **SA va BA tavsiyasi:** desktop ilova (connector va Claude Code'ni o'rab oladi), beta/1.0 da — ADR-0028 maxfiylik modeli saqlanadi, connector qayta ishlatiladi, bizda hisoblash xarajati yo'q. Bulut runner MVP/beta'da yo'q; keyin pullik qo'shimcha bo'lishi mumkin (shu AgentRuntime portiga ulanadi), alohida qaror bilan: kalitlar, xarajat, huquqiy tomon.
2. Mijozning Claude obunasi bo'lmasa: o'z API kaliti, yoki biz token sotamizmi (§0 ga zid)?
3. Birinchi integratsiyalar (Google Docs/Sheets, Telegram, email, ijtimoiy tarmoqlar) — MCP orqali; kalitlar faqat mijoz mashinasida.
4. Yuridik/ta'lim kabi segmentlarda javobgarlik ogohlantirishi va shaxsiy ma'lumot (CV, lidlar) qoidalari.
5. Paketlar marketpleysi (§3 Could) — uchinchi tomon paketlari va daromad ulushi.

### 10.4 Q4 (§9) bo'yicha tavsiya — kengaytirilgan vizyon hisobga olingan

**Tavsiya: amaldagi variant qoladi** — MVP'da ruxsat javobi va task yuborish bor, connector'da sukut bo'yicha o'chiq, 2FA majburiy, terminal ko'zgusi yo'q. Sabablar:
- Dasturchi bo'lmagan foydalanuvchining asosiy ishi aynan **task berish + tasdiqlash + natijani ko'rish**; faqat-ko'rish MVP keng vizyon uchun qiymatsiz bo'ladi.
- E2E'siz ko'zgu — yo'q: shartnoma, CV, moliya ma'lumoti bulutda ochiq o'tishi keng segment uchun qabul qilib bo'lmaydi.
- Ikki aniqlik: (a) "lokal yoqish" CLI bayrog'i emas, connector o'rnatuvchisida bitta tushunarli belgi (galochka) va izoh bo'lsin; (b) beta'dagi E2E ishning ustuvorligi "terminal ko'zgusi" emas, **natija (artefakt) ko'rinishi** bo'lsin — u dasturchiga ham, boshqalarga ham kerak, terminal esa faqat dasturchiga.

## 11. To'lov oluvchi va yuridik shaxs (Q11, BA, 2026-12-05)

> Holat: veb-manbalar bo'yicha dastlabki tahlil, **yuridik maslahat emas**. Soliq stavkalari va valyuta tartibi buxgalter/huquqshunos (Q5) tomonidan tasdiqlanishi kerak. Payme/Click API maydonlari kodda tekshirilmagan.

**Asosiy xulosa:** Lemon Squeezy endi variant emas — 16.11.2026 dan yangi do'kon ro'yxatdan o'tkazilmaydi, 31.03.2027 da to'lov qabul qilish to'xtaydi; vorisi Stripe Managed Payments O'zbekistonni qo'llamaydi. Q6 dagi "hamma provayder" amalda **Paddle (chet el mijozlari, USD) + Payme/Click (O'zbekiston mijozlari, so'm)** bo'ladi.

| Savol | Javob | Ishonch |
|---|---|---|
| Payme merchant uchun kim bo'lishi mumkin | Yuridik shaxs (MChJ va h.k.) yoki **YaTT**. Hujjatlar: guvohnoma, pasport nusxasi, bank rekvizitlari, sayt/ilovalar ro'yxati; tushum faqat hisob-raqamga. O'zini o'zi band qilgan shaxs shartlarda tilga olinmagan | yuqori (Payme umumiy shartlari) |
| Click merchant | Yuridik shaxs, YaTT, **o'zini o'zi band qilgan shaxs** ham (shartnomasiz). Hisob-raqam + MFO, IKPU, QQS holati kerak | o'rta (Click Business sayti) |
| YaTT yetadimi | **Ha** — ikkala provayder uchun MChJ shart emas. MChJ faqat keyin kerak: hammuassis/investor, IT Park imtiyozlari (YaTT rezident bo'la oladimi — manbalar bir-biriga zid) | o'rta |
| Soliq rejimi | YaTT: aylanmadan olinadigan soliq (2026 yil manbalarida yillik 1 mlrd so'mgacha 1% deyiladi — **buxgalter tasdiqlasin**). IT Park rezidenti: 2028 gacha soliqlardan ozod, ajratma 1–3% (eksport ulushiga bog'liq). Xizmat eksporti: aylanma soliqdan ozod/0% QQS, bir tomonlama eksport ESF | past–o'rta |
| Fiskal chek | **Majburiy** — Payme/Click orqali har bir to'lovga chek (OFD orqali Soliq qo'mitasiga). API orqali beriladi: Payme — to'lov tafsiloti (`detail`: IKPU kodi, qadoq kodi, QQS foizi) CheckPerformTransaction yoki receipts.create'da, chekni Payme virtual kassasi chiqaradi (kassa/ePOS ulanishi kerak); Click — OFD ma'lumotini to'lovdan keyin yuborish (ofd_data, kodda tekshirilmagan). Chet el kompaniyasi IKPU noto'g'ri bo'lsa Payme shartnomani bekor qilishi mumkin | yuqori (chek majburiyati), o'rta (Click API) |
| Chet el mijozidan USD | **Payme/Click — yo'q**: hisob-kitob faqat so'mda, asosan UZCARD/HUMO; chet el kartasi bilan to'lash amalda ishlamaydi. Chet el mijozlari → Paddle (USD). Payme/Click uchun narx so'mda belgilanadi | yuqori |
| Paddle to'lov oluvchisi | **Jismoniy shaxs (Individual / sole trader) ham mumkin** — biznes tekshiruvisiz; shaxs (pasport, manzil) va domen tekshiruvi; saytda sotuvchi nomi bilan shartlar, maxfiylik, qaytarish sahifalari. O'zbekiston sotuvchi mamlakatlari ro'yxatida bor. To'lov USD bank o'tkazmasi | o'rta–yuqori (Paddle Help Center) |
| Paddle tushumini O'zbekistonda olish | YaTT sifatida — xizmat eksporti (shartnoma tashqi savdo tizimida ro'yxatdan o'tishi, 180 kun ichida valyuta tushumi talab qilinishi mumkin). Jismoniy shaxs sifatida — xorijiy daromad, deklaratsiya. **Huquqshunos (Q5) hal qilsin** | past |

**Tavsiya (BA):**
1. **Bitta YaTT** (Javlonbek nomidan) ochish — Payme va Click uchun yetadi, Paddle'ga ham "Individual" sifatida shu nom bilan ulanish (nom saytdagi bilan bir xil bo'lsin). MChJ — investor yoki IT Park kerak bo'lganda.
2. MVP: Paddle (M-9b — faqat Paddle, Lemon Squeezy adapteri chiqariladi; ~1 kun tejaladi). M-9c (Payme/Click) — YaTT + merchant shartnomasi + IKPU kodi tayyor bo'lgach.
3. M-9c bahosiga fiskal chek qo'shilsin: Payme tafsiloti va Click OFD yuborish (+≈1 kishi-kun, PM/SA baholasin). Kerakli ma'lumot: "dasturiy ta'minot/SaaS obunasi" uchun IKPU va qadoq kodi (tasnif.soliq.uz), QQS foizi.
4. Huquqshunos/buxgalterga 3 savol: YaTT soliq stavkasi va eksport tartibi; Paddle tushumi YaTT yoki jismoniy shaxsga; YaTT IT Park rezidenti bo'la oladimi.

Manbalar: Payme umumiy shartlari https://cdn.payme.uz/terms/ru/general_conditions_new.html · Payme Business https://business.payme.uz/ru · Payme API (detail, IKPU) https://developer.help.paycom.uz/metody-merchant-api/checktransaction/ , https://developer.help.paycom.uz/metody-subscribe-api/receipts.create/ · Click Business https://business.click.uz/ru · Lemon Squeezy yopilishi https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy · Paddle tekshiruv https://www.paddle.com/help/start/account-verification/what-is-account-verification , mamlakatlar https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle · O'zini o'zi band qilganlar (UP-50) https://www.gazeta.uz/ru/2025/03/27/self-employed/ · IT Park 2026 https://azma.uz/tpost/lgoty-it-kompaniyam-uzbekistan-it-park-2026 · YaTT soliqlari 2026 https://habr.com/ru/articles/816019/ · Fiskallashtirish https://www.gazeta.uz/ru/2022/11/01/fiscalization-of-payments/ · Eksport ESF https://leaderaudit.uz/vat-exported-services

## Manbalar (raqobatchilar, 2026)

- Anthropic Agent View: https://developertoolkit.ai/en/claude-code/automate/agent-view/ , https://www.buildfastwithai.com/blogs/claude-code-agent-view-guide
- Lokal panellar: https://github.com/tombelieber/claude-view , https://github.com/hallucinogen/agent-viewer , https://github.com/bjornjee/agent-dashboard , https://runpane.com/agent-dashboards
- Parallel agent ilovalari: https://abralo.com/alternatives , https://nimbalyst.com/blog/best-multi-agent-coding-tools-2026/
- Observability narxlari: https://dev.to/shubhampalriwala/agent-observability-pricing-compared-which-tool-is-the-best-value-for-a-growing-team-2026-2fg0 , https://aimultiple.com/agentic-monitoring
