# UX — Tyutor ERP (D2)

> Muallif: **D2 (UX dizayner)** · Sana: 2026-12-10 · Holat: **v1.1 (Sprint 0)** — Q moslashtirishi (D-43…D-47): holat ranglari DESIGN §2 dan, komponent nomlari DESIGN §7 dan, drawer/qator o'lchamlari, ochiq masalalar yopildi.
> Asos: `docs/ARCHITECTURE.md` (yagona haqiqat: yo'llar §3/D-33, rollar §5, KPI §7, dalil §8, API §9), `docs/reference/BRIEF.md`
> ("Namuna 1" — tyutor.hemis.uz, "Namuna 2" — kpi-nsuni.uz), uslub — `~/Desktop/karvon-admin/docs/UX.md`.
> Vizual qiymatlar (rang, shrift, radius, chart palitrasi) — **D1** `docs/DESIGN.md`. Bu hujjat faqat semantik nomlar ishlatadi
> (`success`, `warning`, `danger`, `info`, `violet`, `neutral`, `accent`; KPI toifa — `kpi-top`, `kpi-good`, `kpi-mid`, `kpi-low`, `kpi-none`, DESIGN §5).
> Ziddiyat bo'lsa — ARCHITECTURE ustun; UX taklifi kerak bo'lsa `docs/board/QUESTIONS.md` ga yoziladi.

**Uslub:** ERP zichligi (karvon-admin) + tyutor.hemis.uz vizual tili: to'q qobiq, yumaloq panellar, panel sarlavha chizig'i
(chapda nom, o'ngda kichik konturli pill-amal), yorug'/qorong'i rejim, tepada bildirishnoma banneri. Bitta ekran = bitta vazifa;
ro'yxat → o'ng drawer (tafsilot/forma); klaviatura birinchi; raqamlar tabular-nums, o'ngga tekislangan.
**Til:** interfeys o'zbekcha (lotin), `O'zb / Ўзб` almashtirgich (kirill — Sprint 3, matnlar i18n kalitlarida). Ko'p tilli nomlar `{uz, ru?}`.

Belgilar (ekran inventarida): **URL** · **Maqsad** · **Kim** · **K** — kartalar · **G** — grafiklar · **U** — jadval ustunlari ·
**F** — filtrlar · **A** — amallar · **H** — holatlar (bo'sh / yuklanmoqda / xato / maxsus) · **E** — eksport · **M** — mobil (390 px).

---

## 0. HEMIS ulanishi foydalanuvchi ko'zi bilan (callback va ikki kalit)

UI'da ikki ulanish **hech qachon bitta formada aralashmaydi** (ARCHITECTURE §0, D-02, D-03):

| | 1) Kirish (OAuth) | 2) Ma'lumot yuklash (Backend API) |
|---|---|---|
| Foydalanuvchi qayerda ko'radi | `/login` — "HEMIS orqali kirish (xodim)" tugmasi | ko'rmaydi (fon sinxronlash); holati `/settings/sync` va topbar "ma'lumot yangilangan: …" |
| Admin qayerda sozlaydi | `/settings/integrations` → **"1. Kirish (HEMIS OAuth)"** kartasi | `/settings/integrations` → **"2. Ma'lumot yuklash (HEMIS Backend API)"** kartasi |
| Kalit | client_id (ko'rinadi) + client_secret (faqat yoziladi) | "API User" Bearer token (faqat yoziladi) — **boshqa kalit** |
| Callback | **ha** — "faqat o'qish + Nusxalash" maydoni | **yo'q** (kartada "Callback kerak emas" yozuvi) |

Integratsiyalar kartasida ko'rsatiladigan callback qiymatlari (APP_ORIGIN'dan yasaladi, tahrirlanmaydi):
- Xodim portali (`hemis.nspi.uz`): `https://<ERP_DOMEN>/api/auth/hemis/employee/callback`; dev: `http://127.0.0.1:3200/api/auth/hemis/employee/callback`
- Talaba portali (`student.nspi.uz`, ixtiyoriy — so'rovnoma): `…/api/auth/hemis/student/callback`
- Yordamchi matn: "HEMIS'dagi OAuth client sozlamasiga aynan shu qatorni kiriting: oxirida `/` yo'q, query yo'q. `localhost` emas — `127.0.0.1`."

---

## 1. Axborot arxitekturasi

### 1.1 Qobiq (F1)

```
┌───────────────┬──────────────────────────────────────────────────────────────────────────┐
│ ◆ Tyutor ERP  │ [Banner: "KPI 1-chorak: dalil topshirish 25-dekabrgacha"            ✕]  │
│   NDPI        ├──────────────────────────────────────────────────────────────────────────┤
│               │ Dashboard / Tyutor KPI      [⌘K Qidiruv…]  Davr:[2026 1-chorak ▾]  🔔3  ◐  O'zb▾  [AB ▾] │
│ ▣ Dashboard   ├──────────────────────────────────────────────────────────────────────────┤
│ ☰ Tyutorlar   │                                                                          │
│ ◔ Monitoring  │                         SAHIFA MAZMUNI                                   │
│ ⌂ Tashriflar  │                                                                          │
│ ✉ Arizalar    │                                                                          │
│ ─ KPI ─────── │                                                                          │
│ ✓ Navbat  (7) │                                                                          │
│ ★ Natijalar   │                                                                          │
│ ⇅ Reyting     │                                                                          │
│ …             │                                                                          │
│ ─ Tizim ───── │                                                                          │
│ ⚙ Sozlamalar  │                                                                          │
│ ? Yordam      │                                                                          │
│ ⎋ Chiqish     │  pastki chiziq: "Ma'lumot yangilangan: bugun 09:10 (HEMIS)" · v1.0        │
└───────────────┴──────────────────────────────────────────────────────────────────────────┘
```
- **Sidebar**: guruhlar (Umumiy / KPI / Hisobotlar / Tizim), ruxsati yo'q band **ko'rsatilmaydi** (himoya serverda). Yig'iladi
  (faqat ikonka, `[` tugmasi), holat cookie'da. Hisoblagich nishoni: Navbat (menga tegishli `submitted`+`in_review`), Dalillarim (`returned`).
- **Topbar**: breadcrumb · global qidiruv `⌘K` (tyutor, talaba, guruh, sahifa) · **davr tanlagich** (KPI va dashboard "Tyutor KPI"
  sahifalarida; tanlov `?periodId=` va sessiya darajasida eslanadi) · qo'ng'iroq (bildirishnomalar) · mavzu ◐ · til · foydalanuvchi menyusi.
- **Foydalanuvchi menyusi**: ism, rollar ro'yxati scope bilan ("Komissiya a'zosi · Fizika-matematika fak."), "Profil", "Chiqish".
  Bir nechta rol — ruxsatlar union (ARCHITECTURE §5.1), rol almashtirgich **yo'q**.
- **Banner** (`announcements`): info/warning/danger; yopilsa shu xabar uchun eslanadi. Maxsus bannerlar: `stale_sync` (>48 soat,
  "HEMIS ma'lumoti 2 kundan beri yangilanmagan"), maintenance ogohlantirishi, davr muddati yaqinlashgani (tyutorga).
- **Pastki chiziq**: oxirgi muvaffaqiyatli sinxron vaqti — sahifalar HEMIS'ni chaqirmaydi (BRIEF qoida 2), foydalanuvchi ma'lumot yoshini doim ko'radi.
- Kirishdan keyin: tyutor (faqat `tutor` roli) → `/me`; qolganlar → `/dashboard/overview`; `?next=` ichki yo'l bo'lsa — o'sha yerga.

### 1.2 Sidebar menyusi — rollar bo'yicha

Belgilar: ✓ — ko'radi (global), **S** — o'z scope'i (fakultet), **O** — faqat o'ziniki, **⚑** — feature flag bilan, — yo'q.

| Guruh | Band | URL | superadmin | admin | leadership | commission | chair | prevention | dean | tutor |
|---|---|---|---|---|---|---|---|---|---|---|
| — | Mening kabinetim | `/me` | — | — | — | — | — | — | — | O |
| Umumiy | Universitet dashboard | `/dashboard/overview` | ✓ | ✓ | ✓ | S | ✓ | S | S | — |
| | Tyutorlar | `/tutors` | ✓ | ✓ | ✓ | S | ✓ | S | S | — |
| | Tyutor monitoringi | `/monitoring/students` | ✓ | ✓ | ✓ | S | ✓ | S | S | — |
| | Tashriflar | `/visits` | ✓ | ✓ | ✓ | S | ✓ | S | S | O ("Tashriflarim") |
| | Arizalar monitoringi | `/applications` | ✓ | ✓ | ✓ | — | ✓ | — | S | O |
| KPI | Dalillarim | `/kpi/my` | — | — | — | — | — | — | — | O |
| | Tasdiqlash navbati | `/kpi/review` | — | — | S (656 3-blok) | S | ✓ | S | S ⚑`kpi.dean_precheck` | — |
| | Natijalar | `/kpi/results` | ✓ | ✓ | ✓ | S | ✓ | S | S | — (o'zi `/kpi/my` "Natijam") |
| | Reyting | `/kpi/rating` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | S | O ⚑`rating.visible_to_tutors` |
| | Rag'batlantirish | `/kpi/incentives` | ✓ | ✓ | ✓ (o'qish) | — | ✓ | — | S (o'qish) | — (o'z ustamasi `/kpi/my?tab=result` da) |
| | "Eng yaxshi tyutor" tanlovi | `/kpi/contest` | ✓ | ✓ | ✓ (o'qish) | — | ✓ | — | — | O ⚑`contest.enabled` (ariza) |
| | So'rovnomalar | `/kpi/surveys` | ✓ | ✓ | — | — | — | — | S | — |
| | Modellar va mezonlar | `/kpi/models` | ✓ | ✓ | — | — | — | — | — | — |
| | Davrlar | `/kpi/periods` | ✓ | ✓ | — | — | ✓ (yopish) | — | — | — |
| Hisobotlar | Hisobotlar | `/reports` | ✓ | ✓ | ✓ | S | ✓ | S | S | O |
| Tizim | Sozlamalar | `/settings/features` | ✓ | ✓ | — | — | — | — | S (`/settings/users` o'qish) | — |
| | Yordam va yo'riqnoma | `/help` (F1, statik, D-43) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| | Chiqish | `POST /api/auth/logout` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Rollar bo'yicha yakuniy sidebar (tartib bilan):
- **Tyutor:** Mening kabinetim · Tashriflarim · Arizalarim · ─KPI─ Dalillarim (N qaytarilgan) · Reyting⚑ · Tanlov⚑ · ─ Hisobotlarim · Yordam · Chiqish.
- **Komissiya a'zosi:** Dashboard · Tyutorlar · Monitoring · Tashriflar · ─KPI─ **Navbat (N)** · Natijalar · Reyting · ─ Hisobotlar · Yordam.
- **Komissiya raisi:** komissiya + Arizalar · Rag'batlantirish · Tanlov · **Davrlar** (yopish) · Navbat ichida "Flaglar" tabi.
- **Profilaktika inspektori:** Dashboard · Tyutorlar · Monitoring · Tashriflar · ─KPI─ Navbat (IV / 4-blok) · Natijalar · Reyting · Hisobotlar.
- **Rahbariyat:** Dashboard · Tyutorlar · Monitoring · Tashriflar · Arizalar · ─KPI─ Navbat (faqat 656 3-blok baholovchi bo'lsa) · Natijalar · Reyting · Rag'batlantirish · Tanlov · ─ Hisobotlar.
- **Dekan:** yuqoridagilar fakultet scope'ida + So'rovnomalar (o'z guruhlari havolalari).
- **Admin:** hammasi (Dalillarim'dan tashqari) + Modellar · Davrlar · Sozlamalar.
- **Superadmin:** admin + Sozlamalar ichida Integratsiya kalitlari (yozish), Texnik xizmat, Xavfsizlik.

### 1.3 Sozlamalar ichki navigatsiyasi (`/settings/*`, chap ustun)

| Band | URL | Kim |
|---|---|---|
| Funksiya kalitlari | `/settings/features` | admin, superadmin |
| Integratsiyalar | `/settings/integrations` | admin (o'qish), superadmin (kalit yozish) |
| Sinxronlash va ma'lumot sifati | `/settings/sync` | admin, superadmin |
| KPI qatnashuvchilari | `/settings/participants` | admin |
| Foydalanuvchilar va rollar | `/settings/users` | admin (dean — o'qish, scope) |
| Ish kalendari | `/settings/calendar` | admin |
| Risk va anomaliya qoidalari | `/settings/risk-rules` | admin |
| Audit jurnali | `/settings/audit` | admin, superadmin |
| Texnik xizmat | `/settings/features#maintenance` | superadmin |
| Xavfsizlik (IP bloklar, hodisalar) | `/settings/security` (Sprint 4) | superadmin |

### 1.4 URL holati va navigatsiya qoidalari
- Tablar — yo'l segmenti (`/dashboard/risk`, `/monitoring/attendance`), filtrlar — query (`?periodId=&faculty=…&q=&sort=-total&page=2`).
  Havolani ulashish mumkin, "orqaga" ishlaydi. Noma'lum tab → birinchi tabga redirect.
- Drawer ochiq holati ham URL'da (`?tutor=<id>`, `?submission=<id>`) — panelga to'g'ridan-to'g'ri havola beriladi (bildirishnomadan).
- Scope tashqarisidagi obyekt → **404 sahifasi** ("Topilmadi yoki sizda ko'rish huquqi yo'q") — mavjudligini oshkor qilmaydi.
- Breadcrumb: `Guruh / Band / Yozuv` (masalan `KPI / Natijalar / Karimova D.`).

---

## 2. Rollar va asosiy yo'llar (journeys)

### 2.1 Tyutor
**J-T1. Chorak dalillarini yuklash** (davr `open`):
1. Kirish (HEMIS OAuth yoki tyutor login) → `/me`: "KPI 1-chorak: 9/13 mezon to'ldirilgan · topshirishga 6 kun" kartasi → [Dalillarni to'ldirish].
2. `/kpi/my` — bloklar akkordeoni, har mezon qatori: holat nishoni, ball (taxminiy), "Avtomatik" yoki "Dalil kerak".
3. Mezonni bosish → o'ng drawer: mezon kartasi (nima, qanday baholanadi, max) + **dinamik forma** (`fields_schema`) + fayl zonasi.
4. "Qoralama saqlash" (avto, 10 s) → "Topshirish" (tasdiq modali: "Topshirgandan keyin baholovchi olmaguncha qaytarib olishingiz mumkin").
5. Holat `Yuborildi` → SLA: "Baholash muddati: 18-dekabr 18:00 gacha". Baholovchi olganda — bildirishnoma "Ko'rib chiqilmoqda".
6. **Qaytarildi** → bildirishnoma + sidebar nishoni → drawer tepasida izoh (sariq panel) → tuzatish → "Qayta topshirish" (urinish 2).
7. Tasdiqlandi → ball yashil, natija `provisional` qayta hisoblanadi (hodisa bo'yicha).
- Avtomatik mezonga e'tiroz: mezon qatorida "Ma'lumot noto'g'rimi? E'tiroz bildirish" → `type=dispute` forma (izoh + dalil).

**J-T2. Talabaga tashrif yozish** (mobil birinchi):
1. `/me/students` (yoki `/visits` "Tashriflarim") → talaba qatori → [+ Tashrif] (yoki talaba kartasida).
2. Forma: sana/vaqt (standart hozir), turi (uy / TTJ / ijara / onlayn / boshqa), natija (select), izoh, **joylashuv** — [Joylashuvni olish]
   (brauzer ruxsati; aniqlik "±25 m"; rad etilsa — "Joylashuvsiz saqlash" mumkin, belgisi bilan).
3. Saqlash → toast "Tashrif saqlandi" (+ `visits.push_to_hemis` yoqilgan bo'lsa "HEMIS'ga yuborish navbatda" kichik nishon: kutilmoqda → yuborildi/xato).
4. Ro'yxatda "Tashrif etilmaganlar" filtri birinchi; qamrov progress-bari yangilanadi ("111/132 · 84%").

**J-T3. KPI natijasini ko'rish:** `/me` KPI kartasi (aylana, toifa) → [Batafsil] → `/kpi/my?tab=result` → "Tyutor KPI tahlili" paneli
(o'zi uchun, xuddi rahbariyat ko'rganidek): bloklar, mezonlar, "Hisob:" izohlari, chegaraviy talablar, modifikatorlar zanjiri.
Davr `closed` bo'lsa nishon "Yakuniy", aks holda "Oraliq (provisional)". Reyting (flag yoqilgan bo'lsa) — o'z o'rni ajratilgan.

### 2.2 Komissiya a'zosi (va profilaktika inspektori, rahbariyat — o'z bloki uchun)
**J-C1. Navbat va 3 ish kuni SLA ichida baholash:**
1. Bildirishnoma "3 ta yangi dalil" yoki sidebar "Navbat (7)" → `/kpi/review` (standart: **Doska**, saralash `due_at ASC`).
2. Yuqorida SLA chiziq: "Muddati o'tgan 1 · Bugun tugaydi 2 · Normal 4". Filtr "Faqat menga tegishli" standart yoqilgan.
3. "Yangi" ustunidagi karta → [Olish] (`take`, karta "Ko'rib chiqilmoqda · Siz" ustuniga o'tadi; boshqa a'zo bir vaqtda olsa — 409 toast
   "Bu dalilni Rahimov A. allaqachon oldi").
4. Karta → o'ng drawer (keng, 720 px): chap — dalil (maydonlar, fayllar ko'rinishi, PDF/rasm preview), o'ng — baholash paneli:
   mezon qoidasi, tyutor taklif qilgan qiymat, ball/miqdor inputi (kind'ga qarab), izoh.
5. Qaror: **Tasdiqlash** (`A`) · **Qaytarish** (`R`, izoh majburiy) · **Rad etish** (`Shift+R`, izoh majburiy) · Qo'yib yuborish (`release`).
6. Keyingi karta avtomatik ochiladi (`J`); navbat tugasa — matn "Navbatda dalil qolmadi".
- SLA eslatmalari: 2-ish kuni oxirida "Ertaga muddat tugaydi"; o'tganda qizil + rais va adminga ham. Avtomatik tasdiqlash yo'q — UI buni yozadi.
- O'z dalili (agar baholovchi ham tyutor bo'lsa) navbatda **ko'rinmaydi**.

**J-C2. Flag taklifi** (soxta ma'lumot / og'ir huquqbuzarlik / talaba g'olib): drawer yoki tahlil panelidan "Flag taklif qilish" → turi,
asos (dalil havolasi), izoh → holat "Taklif" → rais `/kpi/review/flags` da tasdiqlaydi/bekor qiladi.

### 2.3 Komissiya raisi
- Ertalab: `/kpi/review` → "Muddati o'tganlar" chip → reviewer'ni ko'rish, kerak bo'lsa qayta taqsimlash (o'zi oladi).
- `/kpi/review/flags` → takliflarni tasdiqlash (modal: oqibati ko'rsatiladi: "A: 87.00 → 78.30 (×0.90)").
- Davr yakuni: `/kpi/periods/[id]` → "Yopish" sehrgari (§4.9.9) → bayonnoma PDF → `/kpi/incentives` ustama foizlari.

### 2.4 Admin (Yoshlar bilan ishlash bo'limi / 1-prorektor)
**J-A1. Mezon konstruktori:** `/kpi/models` → model (masalan "Ichki B-blok") → [Yangi versiya (qoralama)] → `/kpi/models/[id]/versions/[v]`
→ chap daraxtda blok/mezon qo'shish → mezon kartasi (kpi-nsuni maydonlari) → o'ng panel "Tekshiruv" (Σ=100, oraliqlar) yashil →
[Sinov hisobi] (namuna tyutor/qo'lda kiritish → ball + "Hisob:") → [Nashr qilish] (hujjat №, sana, kuchga kirish) → versiya o'zgarmas.
**J-A2. Davr ochish/yopish:** `/kpi/periods` → [Yangi davr] (drawer: nomi, turi, sanalar, topshirish muddati, A/B versiya, og'irliklar to'plami)
→ "Qoralama" → tekshiruv ro'yxati (qatnashuvchilar soni, versiyalar nashr qilingan, sanalar kesishmaydi) → [Ochish] → tyutorlarga bildirishnoma.
`submit_deadline` o'tganda avtomatik "Ko'rib chiqish" → yopish — rais (admin faqat ko'radi).
**J-A3. Og'irliklar versiyasi:** `/kpi/models/weights` → [Yangi to'plam] → wA/wB (slayder, yig'indi 1), **ichki hujjat raqami va sanasi** (majburiy),
fayl (ixtiyoriy) → saqlash → "Keyingi davrdan kuchga kiradi" → davr formasida tanlanadi. Joriy `open` davrga qo'yish tugmasi bloklangan (tooltip sababi bilan).
- Qo'shimcha: `/settings/participants` (davr ochilishidan oldin qatnashuvchilar), `/settings/users` (rol berish, komissiya buyrug'i №), `/settings/sync`.

### 2.5 Rahbariyat
**J-L1. Dashboard:** `/dashboard/overview` (fakultet/kurs filtrlari) → qizil ko'rsatkich (masalan "uyga tashrif 412/2 100 bajarilmagan")
→ kartani bosish → `/visits?coverage=red` → tyutor qatori → tashrif etilmaganlar drawer.
**J-L2. Monitoring:** `/monitoring/students` → AI xulosa kartasi (flag) → tab (Davomat) → saralash "past davomat ↓" → tyutor → `/tutors/[id]`.
**J-L3. KPI:** `/dashboard/tutor-kpi` → shkala va reyting jadvali → qator → "Tyutor KPI tahlili" drawer → PDF.
- 656 modelida 3-blok baholovchisi sifatida — `/kpi/review` (faqat 3-blok kartalari).

### 2.6 Dekan
Rahbariyat yo'llari o'z fakulteti scope'ida (fakultet filtri qulflangan, chip "Fakultet: Tarix" o'chirilmaydi). `kpi.dean_precheck` yoqilsa —
navbatda 0-bosqich: faqat "Izoh qoldirish" va "Qaytarish". So'rovnoma havolalarini o'z guruhlariga tarqatish (`/kpi/surveys` → QR chop etish).

### 2.7 Superadmin
`/settings/integrations` — OAuth secret va Backend token yozish, "Ulanishni tekshirish", callback'ni nusxalash; `/settings/features#maintenance`;
yopilgan davrni qayta ochish (sabab majburiy); favqulodda kirish faqat env bilan (UI'da havolasi yo'q).

### 2.8 Talaba (login'siz)
Guruhda QR/havola → `/s/[token]` (mobil) → kirish ekrani "So'rovnoma anonim" → 5–10 savol (Likert 1–5) → "Yuborish" → "Rahmat" ekrani.
Student OAuth (flag) yoqilgan bo'lsa — avval "HEMIS talaba orqali tasdiqlash" (faqat bir marta ovoz berish uchun; sessiya ochilmaydi).

---

## 3. Umumiy qoliplar va holatlar

### 3.1 ListPage (karvon `ResourceListPage` asosida)
`PageHeader (sarlavha, soni, asosiy amal)` → `StatCards` (ixtiyoriy) → `Toolbar (qidiruv /, filtr chiplari, selectlar, ustunlar, eksport)` →
`DataTable` → `Pagination (50, 100, 200)` → `BulkBar`.
- Saralash: ustun sarlavhasi (asc → desc → standart). KPI reytingida **standart saralash qulflangan**: `total DESC` (kpi-nsuni xatosi takrorlanmaydi),
  boshqa saralash tanlansa — sariq chip "Reyting tartibi emas · [Reyting tartibiga qaytarish]".
- Qidiruv 300 ms debounce; F.I.O, HEMIS ID, guruh.
- Qator bosish → drawer; `⋯` menyu; o'ng chetda anomaliya belgisi ⚠ (tooltip: "Yuklama 260 / me'yor 150").
- Zichlik (DESIGN §1.7): qator 40 px (standart), ixcham 32 px — foydalanuvchi menyusidan; sensorli ekranda 48/44 px. Raqamlar: `1 234`, foiz `84%` yoki `84.2%`, ball `79.72` (2 xona, nuqta).
- Qamrov/risk ranglari: yashil ≥ 80%, sariq 50–79%, qizil < 50% (qiymatlar `app_settings.risk.rules` dan, D1 `success/warning/danger`).

### 3.2 Holatlar (har ekranda majburiy — DoD 6)

| Holat | Ko'rinish | Matn (standart) |
|---|---|---|
| Yuklanmoqda | kartalar — skelet plitka; jadval — 8 skelet qator; drawer — skelet bloklar. 300 ms dan oldin skelet ko'rsatilmaydi (miltillamasin) | — |
| Bo'sh (ma'lumot yo'q) | matn + izoh + (bo'lsa) asosiy amal | "Hozircha ma'lumot yo'q. HEMIS sinxronlashidan keyin paydo bo'ladi." |
| Filtr natijasiz | | "Hech narsa topilmadi · [Filtrlarni tozalash]" |
| Xato (server) | panel ichida danger chegara, `requestId` kichik matnda | "Ma'lumotni yuklab bo'lmadi. [Qayta urinish] · ID: a1b2c3" |
| Ruxsat yo'q (403) | to'liq sahifa | "Bu bo'limga kirish huquqingiz yo'q. Kerak bo'lsa administratorga murojaat qiling." |
| Topilmadi (404, scope) | to'liq sahifa | "Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." |
| Funksiya o'chirilgan (`FORBIDDEN reason=feature_disabled`) | tugma ko'rinmaydi; to'g'ridan-to'g'ri URL — info panel | "Bu funksiya hozircha o'chirilgan." |
| Davr yopilgan (`period_closed`) | formalar faqat o'qish, tepada neutral banner | "Davr yopilgan — o'zgartirish mumkin emas." |
| Eskirgan ma'lumot | sarlavha yonida warning nishon | "Ma'lumot 52 soat oldin yangilangan" |
| Tyutor tokeni yo'q (tutor API manbali ustunlar) | katakda `—` + tooltip | "Tyutor HEMIS'ga login/parol bilan kirmagan — ma'lumot yo'q" |
| Provisional | KPI qiymatlari yonida | nishon "Oraliq" (neutral), yopilgandan keyin "Yakuniy" (success) |
| Konflikt (409) | forma tepasida sariq banner | "Bu yozuvni boshqa foydalanuvchi o'zgartirdi (14:05, Rahimov A.). [Yangisini yuklash]" |
| Maintenance (503) | `/maintenance` sahifasi | "Tizimda texnik ishlar olib borilmoqda. Taxminan 15:00 gacha." |
| Offline | toast | "Internet aloqasi yo'q. Saqlanmagan o'zgarishlar qoralamada." |

### 3.3 Drawer va forma
- O'ng drawer (DESIGN §7.7): oddiy 560 px, tahlil/baholash 720 px; `Esc` yopadi; URL'da holat; yopishda saqlanmagan o'zgarish tasdig'i.
- Forma: zod + maydon konfiguratsiyasi (karvon `ResourceForm`); xato maydon ostida; birinchi xatoga fokus; server `fields` xatolari shu joyga;
  pastki yopishqoq panel: "Bekor qilish" · "Saqlash ⌘S". Optimistik qulf `version` → 409 banner.
- Xavfli amal (rad etish, davr yopish, model nashri, flag tasdig'i, qayta ochish) — modal, oqibat matni, izoh/sabab majburiy, asosiy tugma danger.

### 3.4 Eksport
- `export.excel` / `export.pdf` flaglari o'chiq bo'lsa tugma ko'rinmaydi. Kichik ro'yxat (≤ 2 000 qator) — darhol CSV (`?format=csv`),
  katta va PDF — asinxron: toast "Hisobot tayyorlanmoqda… · [Hisobotlar]" → tayyor bo'lganda bildirishnoma (30 kun saqlanadi).
- Eksport joriy filtr va saralashni oladi; fayl nomi `tyutorlar_2026-12-10.csv`. Sezgir ustunlar (telefon) faqat `students.read_sensitive` bilan va audit qilinadi.

### 3.5 Mobil (390 px)
- Sidebar → hamburger (chap sheet); topbar: sarlavha + qo'ng'iroq + menyu; davr tanlagich sahifa ichida.
- Kartalar 2 ustun (kichik) yoki 1 ustun; grafiklar to'liq kenglik, gorizontal bar afzal.
- Jadvallar: **asosiy ekranlar** (navbat, Dalillarim, talabalarim, tashriflar, reyting) — kartalar ro'yxatiga aylanadi (2–3 asosiy maydon + nishon);
  qolganlari — gorizontal scroll, birinchi ustun (F.I.O) qotirilgan.
- Drawer → to'liq ekran sahifa (pastdan sheet), pastki yopishqoq amal paneli. Fayl yuklash — kamera/galereya.
- Teginish nishoni ≥ 44 px. Tyutor oqimlari (J-T1, J-T2) mobilda to'liq ishlashi majburiy; konstruktor va davr boshqaruvi — faqat "kengroq ekranda oching" ogohlantirishi bilan o'qish.

### 3.6 Klaviatura

| Tugma | Amal |
|---|---|
| `⌘K` | Global qidiruv / buyruq palitrasi |
| `/` | Ro'yxat qidiruviga fokus |
| `J` / `K` | Keyingi / oldingi qator (karta) |
| `Enter` | Ochish |
| `Esc` | Drawer/modalni yopish |
| `[` | Sidebar yig'ish |
| `⌘S` | Saqlash (qoralama) |
| `A` / `R` / `Shift+R` | (navbat drawerida) Tasdiqlash / Qaytarish / Rad etish |
| `T` | (navbat) Olish |
| `G` keyin `D` / `M` / `R` / `K` | Dashboard / Monitoring / Navbat (Review) / KPI natijalar |
| `?` | Tugmalar ro'yxati |

### 3.7 Holat nishonlari (matn → semantik rang; aniq rang D1)

| Obyekt | Holat (kod) | Matn | Rang |
|---|---|---|---|
| Dalil | `draft` | Qoralama | neutral |
| | `submitted` | Yuborildi | info |
| | `in_review` | Ko'rib chiqilmoqda | violet |
| | `returned` | Qaytarildi | warning |
| | `approved` | Tasdiqlandi | success |
| | `rejected` | Rad etildi | danger |
| Davr | `draft` / `open` / `review` / `closed` / `archived` | Qoralama / Ochiq / Ko'rib chiqish / Yopilgan / Arxiv | neutral / success / warning / info / neutral |
| Model versiyasi | `draft` / `published` / `archived` | Qoralama / Nashr qilingan / Arxiv | neutral / success / neutral |
| SLA | > 1 ish kuni / ≤ 1 ish kuni / o'tgan | "2 kun qoldi" / "Bugun 18:00 gacha" / "1 kun kechikdi" | neutral / warning / danger |
| Flag | `proposed` / `confirmed` / `revoked` | Taklif / Tasdiqlangan / Bekor qilingan | warning / danger / neutral |
| Natija | `provisional` / `final` | Oraliq / Yakuniy | warning / success |
| Risk | `high` / `medium` / `stable` (+`critical`) | Yuqori / O'rta / Barqaror (+ "Kritik") | danger / warning / success |
| Toifa 501 | excellent / good / satisfactory / unsatisfactory / not_evaluated | A'lo / Yaxshi / Qoniqarli / Qoniqarsiz / Baholanmagan | `kpi-top` / `kpi-good` / `kpi-mid` / `kpi-low` / `kpi-none` |
| Toifa 656 | high / effective / satisfactory / unsatisfactory / not_evaluated | Yuqori / Samarali / Qoniqarli / Qoniqarsiz / Baholanmagan | `kpi-top` / `kpi-good` / `kpi-mid` / `kpi-low` / `kpi-none` |
| Toifa majburiy | `category_forced` | "Qoniqarsiz (chegaraviy talab)" | `kpi-low` + shtrix + 🔒 (DESIGN §5) |
| Fayl skani | pending / clean / infected / skipped | Tekshirilmoqda / Toza / "Xavfli fayl — bloklandi" / — | neutral / success / danger / neutral |
| Sinxron | success / partial / failed / running | Muvaffaqiyatli / Qisman / Xato / Bajarilmoqda | success / warning / danger / info |
| Integratsiya | ok / invalid / rate_limited / unknown | Ulangan / Kalit noto'g'ri / Limitga tushdi / Tekshirilmagan | success / danger / warning / neutral |

Rang hech qachon yagona belgi emas: har nishonda matn (va kerak bo'lsa ikonka) bor (a11y).
**Yagona manba:** ton — DESIGN §2/§5 (`StatusPill`, `KpiCategoryBadge`), matn — shu jadval. Farq topilsa — QUESTIONS'ga, ikkala hujjat birga yangilanadi.

---

## 4. Ekranlar inventari

### 4.1 Kirish va tizim ekranlari (F1)

#### 4.1.1 Kirish `/login`
- **Maqsad:** xodimni HEMIS OAuth orqali (asosiy) yoki tyutorni HEMIS tyutor login/paroli orqali (zaxira) kiritish. **Kim:** hamma (ochiq).
- **A:** "HEMIS orqali kirish (xodim)" — `GET /api/auth/hemis/employee/start?next=…` (to'liq sahifa o'tishi, fetch emas);
  "Tyutor login/parol" — yig'ilgan bo'lim (disclosure), ochilganda forma → `POST /api/auth/tutor/login`.
- **M:** login (majburiy, trim), parol (majburiy, ko'rsatish 👁 tugmasi), [Kirish]. Parol hech qachon saqlanmaydi; brauzer autocomplete `username`/`current-password`.
- Kichik matn: "Xodimlar (rahbariyat, komissiya, dekanat) — HEMIS orqali. Tyutorlar ham HEMIS orqali kirishi tavsiya etiladi."

```
┌──────────────────────────────────────────────┐
│                ◆ Tyutor ERP                  │
│        Navoiy davlat universiteti            │
│                                              │
│   Tizimga kirish                             │
│  ┌────────────────────────────────────────┐  │
│  │  ⇥  HEMIS orqali kirish (xodim)        │  │  ← primary, to'liq kenglik
│  └────────────────────────────────────────┘  │
│   hemis.nspi.uz sahifasiga o'tasiz           │
│                                              │
│  ──────────────── yoki ────────────────      │
│                                              │
│  ▸ Tyutor login/parol bilan kirish           │  ← secondary (disclosure)
│  ┌────────────────────────────────────────┐  │
│  │ Login   [_____________________]        │  │
│  │ Parol   [_____________________] 👁     │  │
│  │                       [ Kirish ]       │  │  ← secondary tugma
│  └────────────────────────────────────────┘  │
│                                              │
│  Yordam · O'zb▾ · ◐                          │
└──────────────────────────────────────────────┘
```

**Xato holatlari** (`?error=` enum, ARCHITECTURE §4.6) — forma ustida alert (HEMIS xom xabari hech qachon ko'rsatilmaydi):

| Kod | Matn | Amal |
|---|---|---|
| `state` | "Kirish seansi eskirdi yoki buzildi. Qaytadan urinib ko'ring." | [HEMIS orqali kirish] |
| `denied` | "Siz HEMIS'da ruxsat bermadingiz. Kirish uchun ruxsat kerak." | [Qayta urinish] |
| `oauth` | "HEMIS bilan bog'lanishda xatolik. Birozdan so'ng urinib ko'ring." | [Qayta urinish] |
| `hemis_down` | "HEMIS hozir javob bermayapti. 5–10 daqiqadan so'ng urinib ko'ring." | — |
| `foreign` | "Bu akkaunt boshqa OTMga tegishli. Navoiy davlat universiteti akkaunti bilan kiring." | — |
| `not_participant` | → `/pending?reason=not_participant` (§4.1.2) | — |
| `blocked` | "Akkauntingiz bloklangan. Administrator bilan bog'laning." | — |
| `rate` | "Juda ko'p urinish. {N} daqiqadan so'ng qayta urining." | — |
| `INVALID_CREDENTIALS` | "Login yoki parol noto'g'ri." (qaysi biri — aytilmaydi) | parol maydoni tozalanadi, fokus |
| `RATE_LIMIT` / `LOCKED` (bizning limit) | "Urinishlar soni oshdi. {mm:ss} dan keyin qayta urining yoki HEMIS orqali kiring." | parol formasi bloklanadi (taymer), HEMIS tugmasi ajratiladi |
| `HEMIS_CAPTCHA` (429) | **OAuth'ga yo'naltirish xabari** (pastda) | |
| `HEMIS_UNAVAILABLE` | "HEMIS tyutor xizmati javob bermayapti. HEMIS orqali kirishni sinab ko'ring." | |

**429 / CAPTCHA holati** (BRIEF qoida 5; avtomatik qayta yuborish YO'Q):
```
┌──────────────────────────────────────────────┐
│ ⚠  HEMIS qo'shimcha tekshiruv so'ramoqda     │  ← warning alert
│    Parol bilan kirish vaqtincha cheklangan   │
│    (HEMIS xavfsizlik limiti). Iltimos,       │
│    HEMIS orqali kiring — bu usul limitga     │
│    tushmaydi.                                │
│  ┌────────────────────────────────────────┐  │
│  │  ⇥  HEMIS orqali kirish (xodim)        │  │  ← fokus shu tugmada
│  └────────────────────────────────────────┘  │
│  Parol bilan qayta urinish: 09:41 dan keyin  │  ← Retry-After bo'lsa taymer
│  ▸ Tyutor login/parol (o'chirilgan)          │
└──────────────────────────────────────────────┘
```
- Forma `disabled` (taymer tugaguncha); sahifani yangilash formani qayta yoqmaydi (`Retry-After` sessionStorage'da emas — server javobiga tayanadi: qayta submit ham 429 qaytaradi, UI shu xabarni ko'rsatadi).
- **H:** yuklanmoqda — tugma ichida spinner, "HEMIS'ga ulanmoqda…" (OAuth'da sahifa o'tadi); ikki marta bosish bloklangan.
- **M:** bitta ustun, tugmalar to'liq kenglik; klaviatura ochilganda forma ko'rinib turadi.

#### 4.1.2 Kutish va rad `/pending`
- **Maqsad:** OAuth orqali kirgan, lekin hali rol berilmagan xodim (`status=pending`) yoki tizimda yo'q xodim (`not_participant`). **Kim:** shu foydalanuvchi.

| Holat | Sarlavha | Matn | Amal |
|---|---|---|---|
| `pending` (sessiya bor, rol yo'q) | "So'rovingiz administratorga yuborildi" | "Siz HEMIS orqali muvaffaqiyatli kirdingiz: **{F.I.O}**, {bo'lim}. Tyutor ERP'dan foydalanish uchun administrator sizga rol berishi kerak. Rol berilgach, bildirishnoma olasiz va shu sahifani yangilash kifoya. Shoshilinch bo'lsa: Yoshlar bilan ishlash bo'limiga murojaat qiling." | [Sahifani yangilash] · [Chiqish] |
| `not_participant` (sessiya yo'q) | "Siz tizim ishtirokchilari ro'yxatida topilmadingiz" | "HEMIS akkauntingiz universitet xodimlari ro'yxatiga mos kelmadi yoki hali sinxronlanmagan. Administrator bilan bog'laning va HEMIS ID'ingizni ayting: **{hemis_id}**." | [Kirish sahifasiga qaytish] |
| `blocked` | "Akkaunt bloklangan" | "Administrator bilan bog'laning." | [Chiqish] |

- Pending sahifasi 60 s da bir marta `/api/auth/me` ni tekshiradi; rol berilsa — avtomatik `/dashboard` yoki `/me`.

#### 4.1.3 Texnik xizmat `/maintenance`
Sarlavha "Texnik ishlar", taxminiy tugash vaqti (bo'lsa), "Sahifa avtomatik yangilanadi" (60 s). Superadmin uchun tepada havola "Boshqaruvga o'tish".

#### 4.1.4 Bildirishnomalar `/notifications` (+ qo'ng'iroq popover)
- **U:** belgi (o'qilmagan nuqta) · turi ikonka · sarlavha · matn · vaqt (nisbiy) · havola. **F:** turi (SLA, qaytarilgan dalil, natija, sinxron xatosi, anomaliya, tizim), o'qilmagan.
- **A:** "Hammasini o'qilgan qilish"; qatorni bosish → havola (drawer bilan) + o'qilgan. Popover — oxirgi 10 ta.
- **H:** bo'sh — "Yangi bildirishnoma yo'q". **M:** to'liq ekran ro'yxat.

---

### 4.2 Universitet dashboard `/dashboard/[tab]` (F2)
**Kim:** admin, superadmin, leadership, chair — global; commission/prevention/dean — scope. Tyutor → `/me`.
Umumiy filtr paneli (barcha tablar): o'quv yili · fakultet (dekan uchun qulflangan) · kurs · ta'lim shakli · [Tozalash]. Sarlavha yonida "Ma'lumot: bugun 09:10".
Tablar: **Umumiy** `overview` · **Risk** `risk` · **Ijtimoiy faollik** `social` · **Reyting** `rating` · **Tyutor KPI** `tutor-kpi`.

```
Dashboard                                    O'quv yili [2026–2027▾] Fakultet [Hammasi▾] Kurs [▾] Shakl [▾]
[Umumiy] [Risk] [Ijtimoiy faollik] [Reyting] [Tyutor KPI]
┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐
│Jami talabalar││O'rtacha GPA  ││Chetlatilgan  ││Past davomat  ││Uyga tashrif  ││Tyutor yuklama│
│ 12 480       ││ 3.41         ││ 37           ││ 612 (<75%)   ││ 9 870/12 480 ││ 91 / me'yor  │
│ ♀7 210 ♂5 270││              ││              ││              ││ 2 610 bajar- ││ 150          │
└──────────────┘└──────────────┘└──────────────┘└──────────────┘│ ilmagan ▸    │└──────────────┘
┌─ Yashash joyi ────────┐┌─ Ijtimoiy toifa ─────┐┌─ GPA oraliqlari ─────┐┌─ Jins ──────────┐
│   (donut + legend %)  ││   (donut)            ││   (donut)            ││   (donut)       │
└───────────────────────┘└──────────────────────┘└──────────────────────┘└─────────────────┘
┌─ Kontrakt to'lov darajasi (bar) ─────────┐┌─ Yashash holati: yashil/sariq/qizil hudud (bar) ─┐
└──────────────────────────────────────────┘└──────────────────────────────────────────────────┘
┌─ Grant ↔ kontrakt dinamikasi (line) ─────┐┌─ Kurslar kesimida o'tishlar (jadval) ────────────┐
...  Davomat · Hududlar/tumanlar · Shartnoma turi · Ijtimoiy faollik 11 yo'nalish · Fakultetlar · Eng faol talabalar · Xarita
```

#### 4.2.1 Umumiy `/dashboard/overview`
- **K:** Jami talabalar (♀/♂) · O'rtacha GPA · Chetlatilgan · Past davomat (<75%) · Uyga tashrif X/Y + "N bajarilmagan" (havola → `/visits?coverage=red`) ·
  Tyutor o'rtacha yuklamasi vs me'yor 150 (oshgan tyutorlar soni ⚠ → `/tutors?overload=1`).
- **G:** donut — yashash joyi, ijtimoiy toifa, GPA oraliqlari, jins; bar — kontrakt to'lov darajasi (<25/25/50/75/100%), hududlar, davomat,
  yashash holati (yashil/sariq/qizil hudud), shartnoma turi; line — grant↔kontrakt dinamikasi; jadval — kurslar kesimida o'tishlar
  (Kurs · Grantdan kontraktga · Kontraktdan grantga · Saldo); ijtimoiy faollik qamrovi (progress) va 11 yo'nalish (max / to'plangan — bullet bar);
  tumanlar kesimi (bar, top 15 + "Barchasi"); fakultetlar bo'yicha talabalar (gorizontal bar); eng faol talabalar (top 10 ro'yxat); xarita (viloyat/tuman choropleth, ixtiyoriy — Sprint 3).
- Har grafik: panel sarlavhasi + "ⓘ manba: HEMIS student-list, 09:10" + kichik `⋯` (CSV yuklab olish, jadval ko'rinishi — a11y muqobili).
- Grafik segmentini bosish → tegishli ro'yxatga filtr bilan o'tish (masalan donut "Ijara" → `/monitoring/students?living=rent`).
- **Ma'lumot sifati:** yig'indi mos kelmasa (masalan kontrakt bo'linmalari > jami) — grafik ostida warning "Yig'indi umumiy sondan 214 ga ko'p (anomaliya `sum_mismatch`)".
- **H:** sinxron bo'lmagan — barcha kartalar o'rnida bitta bo'sh holat "HEMIS ma'lumoti hali yuklanmagan · [Sinxronlash sozlamalari]" (admin uchun havola).
- **E:** har grafik CSV; butun tab — PDF (flag). **M:** kartalar 2×3, grafiklar 1 ustun, xarita yashirin.

#### 4.2.2 Risk `/dashboard/risk`
- **K:** Yuqori xavfli · O'rta xavfli · Huquqbuzarlik (intizomiy) · Ijtimoiy faol bo'lmagan.
- **F:** chiplar — Yuqori xavf · O'rta · Barqaror · Davomat <75 · GPA <2.4 · Kontrakt qarzi; selectlar — kurs, yashash toifasi, fakultet, tyutor, ta'lim shakli, grant/kontrakt.
- **U:** # · Talaba (F.I.O, guruh) · Fakultet · Kurs · Tyutor · Risk bali (0–100, mini-bar) · Daraja nishoni (+ "Kritik") · Sabablar (chiplar: "Davomat 61%", "GPA 2.1", "Kontrakt 30%") · Yangilangan.
  Saralash standart `-score`.
- Ball formulasi shaffof: sarlavhada "ⓘ Risk qanday hisoblanadi" popover (ARCHITECTURE §11.1 vaznlari). "AI" yorlig'i bu yerda **yo'q** (qoidaga asoslangan).
- **A:** qator → talaba drawer (qisqa pasport) → "To'liq pasport" `/students/[id]`; "Tyutorga eslatma yuborish" (Sprint 3).
- **H:** bo'sh — "Xavf guruhida talaba yo'q". **E:** CSV/Excel. **M:** karta ro'yxati (ism, ball doirasi, 2 sabab chipi).

#### 4.2.3 Ijtimoiy faollik `/dashboard/social`
- **K:** Qamrov (faol talabalar %) · O'rtacha indeks · Arizalar soni · 11 yo'nalish bo'yicha eng zaif yo'nalish.
- **F:** fakultet, kurs, yo'nalish. **U (reyting ro'yxati):** # · Talaba · Guruh · Tyutor · Indeks (0–100) · Yo'nalishlar soni · Oxirgi faollik.
- Qatorni tanlash → o'ng panel **talaba profili kartasi**: avatar, F.I.O, guruh, indeks doirasi 0–100, yo'nalishlar bo'yicha bar, [Talaba pasporti] → `/students/[id]`.
- **H/E/M:** standart; mobil — panel pastdan sheet.

#### 4.2.4 Reyting (talabalar) `/dashboard/rating`
- **K:** O'rtacha ball · A'lo · Yaxshi · Qoniqarli · Past (sonlar + %).
- **F:** o'quv yili, daraja, kurs, ta'lim shakli, til sertifikati (bor/yo'q/turi), sport razryadi.
- **U:** # · Talaba · Guruh · Fakultet · GPA/ball · Toifa · Til sertifikati · Sport.
- Talaba kartasi (drawer): telefon, ota-ona raqami, turar joy toifasi, yashash joyi turi, manzil — **faqat `students.read_sensitive`** bo'lsa;
  boshqalarga "•••• (ruxsat yo'q)". Ko'rsatish tugmasi "Kontaktni ko'rsatish" — bosilganda audit (`student.contact.view`), matn: "Ko'rish jurnalga yoziladi".
- **E:** Excel (sezgir ustunlarsiz, ruxsat bo'lsa — alohida checkbox "kontaktlarni qo'shish" + audit).

#### 4.2.5 Tyutor KPI `/dashboard/tutor-kpi` (F2 sahifa, F3 drawer komponenti — D-35)
- **F:** davr (topbar), model (faol A-model; 501/656 boshqa bo'lsa tanlash), fakultet, toifa, "faqat chegaraviy buzilishlar".
- **K:** O'rtacha KPI · Eng yuqori (ism) · Biriktirilgan talabalar / me'yor (o'rtacha 124 / 120–150) · Chegaraviy buzilishlar (soni, danger) · Baholanmagan.
- **Shkala chizig'i:** gorizontal segmentli chiziq (656: 0–50–70–85–100 yoki 501: 0–56–71–86–100) toifa ranglari bilan, ustida tyutorlar
  taqsimoti nuqtalari/histogramma, o'rtacha belgisi.
- **U (reyting jadvali, qulflangan tartib `total DESC`):** # · Tyutor (avatar, F.I.O, fakultet) · Talabalar (`132` yoki `110 ×0.95`) · 1-blok … N-blok
  (ball/max, mini-bar; ustunlar model bloklaridan dinamik) · A · (B va Jami — B-model bo'lsa) · Toifa nishoni (+⚠ forced) · Holat (Oraliq/Yakuniy).
- Qator → **"Tyutor KPI tahlili" drawer** (§5.4). **H:** natija yo'q — "Bu davr uchun KPI hisoblanmagan. Davr: Qoralama." ;
  demo ma'lumot anomaliyasi (`demo_data`) — banner "Natijalar faqat 3 ta tyutorda bor — ma'lumot to'liq emas".
- **E:** Excel (tyutor × blok × mezon + "Hisob:"), PDF (bayonnoma — faqat yopilgan davr). **M:** karta: #, ism, aylana KPI, toifa; bloklar yashirin.

---

### 4.3 Tyutorlar `/tutors` va tyutor profili `/tutors/[id]` (F2)
**Kim:** admin/leadership/chair global, commission/prevention/dean scope.
- **K:** Jami tyutorlar / fakultetlar · Biriktirilgan talabalar · Qizil guruh (risk yuqori talabalari ko'p guruhlar) · O'rtacha yuklama (me'yordan oshganlar ⚠).
- **F:** qidiruv (F.I.O, HEMIS ID), fakultet, risk (qizil/sariq/yashil), yuklama (me'yordan kam/me'yor/ortiq), KPI qatnashuvchisi, HEMIS tokeni bor/yo'q.
- **U:** Tyutor (avatar, F.I.O, lavozim) · Fakultet · Guruhlar (soni, hover — ro'yxat) · Talabalar (⚠ > 150) · Risk Q/S/Y (uchta rangli son) · Tashrif qamrovi % · KPI (joriy davr, nishon) · Oxirgi kirish.
  Saralash har ustun; sahifalash 50.
- **A:** qator → `/tutors/[id]`; admin uchun `⋯` → "Me'yorni o'zgartirish", "KPI'dan chiqarish (sabab)", "Qo'lda biriktirish".
- **H:** bo'sh — "Tyutorlar hali sinxronlanmagan"; ⚠ belgisi tooltip "Yuklama 260 / me'yor 150 — ma'lumotni tekshiring".
- **E:** CSV/Excel. **M:** karta: avatar, ism, fakultet, talabalar, risk uchligi.

```
Tyutorlar  (214)                                                        [⇩ Excel]
┌ Jami 214 / 9 fak. ┐┌ Talabalar 12 480 ┐┌ Qizil guruh 17 ┐┌ Yuklama o'rt. 91 (⚠ 6) ┐
[🔍 Qidiruv…] [Fakultet ▾] [Risk ▾] [Yuklama ▾] [KPI ▾]
┌───────────────────────┬──────────┬───────┬─────────┬──────────┬──────┬──────────┐
│ Tyutor                │ Fakultet │ Guruh │ Talaba  │ Risk Q·S·Y│Qamrov│ KPI      │
├───────────────────────┼──────────┼───────┼─────────┼──────────┼──────┼──────────┤
│ (DK) Karimova Dilnoza │ Tarix    │ 4     │ 132     │ 3·11·118 │ 84%  │ 79.72 Sam│
│ (AR) Rahimov Aziz     │ Fizika   │ 57    │ 260 ⚠   │ 21·40·199│ 31%  │ 42.10 Qon│
└───────────────────────┴──────────┴───────┴─────────┴──────────┴──────┴──────────┘
                                                        ‹ 1 2 3 5 ›   50 ▾
```

**`/tutors/[id]`** — sarlavha: avatar, F.I.O, lavozim, fakultet, staj, nishonlar (talabalar 132, koef, KPI #3), [KPI tahlili] (drawer).
Tablar (`?tab=`): **Umumiy** (kartalar: talabalar, guruhlar, tashrif qamrovi, davomat, GPA, vazifalar; mini-grafiklar) ·
**Talabalar** (U: Talaba · Guruh · Kurs · Yashash · Ijtimoiy toifa · Davomat · GPA · Risk · Oxirgi tashrif; F: guruh, yashash, risk, tashrif etilmagan) ·
**Guruhlar** (Guruh · Yo'nalish · Kurs · Talabalar · Manba (HEMIS/qo'lda) · Amal qilish) · **Tashriflar** (§4.6 jadvali, shu tyutor) ·
**KPI** (davrlar bo'yicha natijalar tarixi: Davr · A · B · Jami · Toifa · Holat; qator → tahlil drawer) · **Monitoring** (9 tab ko'rsatkichlari shu tyutor bo'yicha, oxirgi 30 kun trend).
**M:** tablar gorizontal scroll chiplari.

### 4.4 Talaba pasporti `/students/[id]` (F2)
- **Kim:** `students.read` (scope); kontaktlar `students.read_sensitive`. Tyutor — faqat o'z talabasi.
- Sarlavha: rasm (HEMIS URL), F.I.O, guruh, kurs, fakultet, ta'lim shakli, to'lov turi, holat nishoni, risk doirasi + sabablar.
- Bo'limlar (kartalar): **Shaxsiy** (jins, tug'ilgan yil — faqat yil) · **Kontakt** (telefon, ota-ona tel., manzil — maskalangan, "Ko'rsatish" + audit) ·
  **Yashash** (yashash holati, turar joy, xonadoshlar soni, xarita nuqtasi) · **Ijtimoiy** (toifa, yetimlik, nogironlik, ishlash) ·
  **O'qish** (GPA, akademik qarz, davomat kunlik/oylik) · **Kontrakt** (to'lov %) · **Faollik** (to'garak, til sertifikati, iqtidor, ijtimoiy faollik indeksi) ·
  **Tashriflar tarixi** (sana, turi, natija, tyutor) · **Qo'shimcha belgilar (Excel)** — `student_profile_ext` (tyutor/admin tahrirlaydi: smena, ijara turi, …).
- **A:** tyutor — [+ Tashrif], [Belgilarni tahrirlash] (drawer forma, BRIEF Excel maydonlari).
- **H:** HEMIS'da faol emas — banner "Talaba HEMIS'da faol emas (chetlatilgan/ko'chirilgan)". **M:** bo'limlar akkordeon.

---

### 4.5 Tyutor monitoringi `/monitoring/[tab]` (F2)
**Kim:** admin/leadership/chair global, commission/prevention/dean scope.
Tepada **AI xulosa kartasi** (`ai.summary` flag): matnli tahlil (3–6 band), "Yaratilgan: bugun 07:00 · faqat agregat ma'lumot", [Yangilash] (soatiga 1 marta;
bosilgach "Navbatda…" → 202 job). Flag o'chiq — karta o'rnida qoidaga asoslangan "Asosiy signallar" (top 3 anomaliya) ko'rsatiladi.
Har tab: kartalar (jami) + tyutor kesimidagi jadval; umumiy ustunlar: **F.I.O · Bo'lim (fakultet) · Sana (snapshot)** + tab ko'rsatkichlari. Qidiruv, saralash, fakultet filtri, CSV.

```
Tyutor monitoringi
┌─ ✦ AI xulosa ──────────────────────────────────────────────── [↻ Yangilash] ┐
│ • Tarix fakultetida past davomat 3 haftadir o'smoqda (12% → 17%).           │
│ • 6 tyutorda yuklama me'yordan yuqori; eng katta: 260/150.                  │
│ • Uyga tashrif qamrovi 79%, ijaradagi talabalarda 54%.                      │
│ Yaratildi 07:00 · faqat agregat ma'lumot · KPI'ga ta'sir qilmaydi           │
└─────────────────────────────────────────────────────────────────────────────┘
[Talabalar][Tizimga kirish][System Task][O'zlashtirish][Davomat][Talaba holati][Ijtimoiy himoya][Kontrakt][Home Visit]
[🔍 Tyutor…] [Fakultet ▾]                                    Sana: 10.12.2026   [⇩ CSV]
┌──────────────────────┬──────────┬──────┬───────┬──────┬──────┬─────────┬────────┐
│ F.I.O                │ Bo'lim   │ Jami │ O'g'il│ Qiz  │ Uyda │ TTJ     │ Ijarada│
└──────────────────────┴──────────┴──────┴───────┴──────┴──────┴─────────┴────────┘
```

| # | Tab (yo'l) | Kartalar | Jadval ustunlari (F.I.O, Bo'lim, Sana dan keyin) | Qo'shimcha |
|---|---|---|---|---|
| 1 | Talabalar `/monitoring/students` | jami, o'g'il, qiz, uyda, TTJ, ijarada | Jami · O'g'il · Qiz · Uyda · Yotoqxonada · Ijarada (+ ⚠ yuklama) | ustun soni → talabalar ro'yxati drawer (filtr bilan) |
| 2 | Tizimga kirish `/monitoring/logins` | bugun kirganlar, 7 kunda kirmaganlar | Oxirgi kirish (nisbiy, >7 kun — warning) · Oylik kirishlar · Semestr kirishlari | manba: HEMIS tyutor stat (token bo'lsa) + ERP login jurnali — ustun ostida manba belgisi |
| 3 | System Task `/monitoring/tasks` | jami, bajarilgan, bajarilmagan | Jami vazifalar · Bajarilgan · Bajarilmagan · Bajarilish % (bar) | tutor JWT yo'q → `—` + tooltip |
| 4 | O'zlashtirish `/monitoring/academic` | o'rtacha GPA, akademik qarzdorlar | O'zlashtirganlar · Akademik qarzdorlar · O'rtacha GPA | qarzdorlar soni → ro'yxat |
| 5 | Davomat `/monitoring/attendance` | kunlik %, oylik %, past davomatli | Kunlik % · Oylik % · Past davomatli talabalar (<75%) | |kunlik−oylik| > 25 p.p. → ⚠ `attendance_gap` "88.5% vs 40.4% — ma'lumotni tekshiring" |
| 6 | Talaba holati `/monitoring/status` | intizomiy, chetlatilgan, ta'til | Intizomiy chora · Chetlatilgan/qoldirilgan · Akademik ta'til · Akademik mobillik | |
| 7 | Ijtimoiy himoya `/monitoring/social` | yetim, nogiron, reyestr | Yetim · Nogironligi bor · Ota-ona qaramog'isiz · Harbiy xizmatchi farzandi · Ijtimoiy himoya reyestri | sezgir: ro'yxat drawer faqat `read_sensitive` |
| 8 | Kontrakt to'lovi `/monitoring/contract` | kontraktda, to'lamagan | Kontraktdagilar · To'lamagan · <25% · 25% · 50% · 75% · 100% | yig'indi ≠ jami → ⚠ `sum_mismatch` |
| 9 | Home Visit `/monitoring/visits` | oylik tashriflar, qamrov | Oylik tashrif · Talabaga o'rtacha · Qamrov % (rang) · Tashrif etilmagan | "Tashrif etilmagan" → `/visits` drawer |

- **H:** tab ma'lumoti yo'q — "Bu ko'rsatkich uchun HEMIS ma'lumoti hali yo'q (manba: …)". Snapshot eski — sarlavhada warning sana.
- **E:** har tab CSV/Excel (joriy filtr). **M:** tablar gorizontal chip; jadval — birinchi ustun qotirilgan, scroll.

---

### 4.6 Tashriflar `/visits` (F2)
**Kim:** admin/leadership/chair global; commission/prevention/dean scope; tyutor — "Tashriflarim" (faqat o'ziniki, ikkinchi tab yo'q, [+ Tashrif] bor).
Tablar: **Tyutorlar kesimida** `?view=by-tutor` · **Barcha tashriflar** `?view=all`. Filtrlar: davr (oy/semestr/sana oralig'i), fakultet, qamrov rangi, turi.

- **Tyutorlar kesimida — U:** Tyutor ID · F.I.O · Talabalar · Tashriflar · Tashrif etilgan · Etilmagan · Qamrov % (yashil/sariq/qizil nishon + bar).
  Qator → drawer **"Tashrif etilmaganlar"** (Talaba · Guruh · Yashash · Manzil hududi · Oxirgi tashrif · Risk) + CSV.
- **Barcha tashriflar — U:** Sana/vaqt · Tyutor · Talaba · Guruh · Turi · Natija · Joylashuv (✓ / "joylashuvsiz" / ⚠ uzoq) · Manba (ERP/HEMIS) · HEMIS'ga yuborish holati.
  Qator → drawer (izoh, xarita nuqtasi, aniqlik). Anomaliya `visit_burst` (bir daqiqada 10+ tashrif) — ⚠.
- **K (tepada):** Jami tashriflar · Qamrov % · Tashrif etilmagan talabalar · Qizil zonadagi tyutorlar.
- **E:** Excel/CSV (ikkala ko'rinish). **M:** karta: tyutor ismi, qamrov doirasi, "etilmagan N ▸".

**Tashrif formasi** (tyutor; drawer / mobilda to'liq ekran):
```
┌ Yangi tashrif ──────────────────────────── ✕ ┐
│ Talaba*      [Aliyev Sardor — TR-21 ▾]       │
│ Sana, vaqt*  [10.12.2026 14:20]              │
│ Turi*        (•) Uy ( ) TTJ ( ) Ijara        │
│              ( ) Onlayn ( ) Boshqa           │
│ Natija*      [Talaba uyda, sharoit yaxshi ▾] │
│ Izoh         [______________________]  0/500 │
│ Joylashuv    [📍 Joylashuvni olish]           │
│              ✓ 40.103, 65.374 · ±18 m        │
│ ─────────────────────────────────────────── │
│ [Bekor qilish]                  [Saqlash]    │
└──────────────────────────────────────────────┘
```
- Validatsiya: sana kelajakda emas, davr ichida; joylashuv rad etilsa — "Joylashuvsiz saqlanadi (hisobotda belgilanadi)". Onlayn turida joylashuv so'ralmaydi.
- Saqlangan tashrif 24 soat ichida tahrirlanadi (`editable`), keyin faqat o'qish.

### 4.7 Arizalar monitoringi `/applications` (F2)
- **Kim:** admin/leadership/chair global; dean scope; tyutor — "Arizalarim" (o'z talabalari arizalari).
- **K:** Biriktirilgan talabalar · Yuborilgan arizalar · Baholangan · Tasdiqlangan (+ baholash %).
- **F:** fakultet, o'quv yili, yo'nalish (11 ijtimoiy faollik yo'nalishi), holat.
- **U (tyutor bo'yicha):** Tyutor · Fakultet · Talabalar · Yuborilgan · Baholangan · Tasdiqlangan · Baholash % (bar).
  Qator → drawer: arizalar ro'yxati (Talaba · Yo'nalish · Yuborilgan · Holat · Ball). Tyutor ko'rinishida — to'g'ridan-to'g'ri arizalar jadvali.
- Izoh: tasdiqlash/rad HEMIS'da (tyutor tokeni) — ERP faqat monitoring; tugma "HEMIS'da ochish" (tashqi havola) ixtiyoriy.
- **E:** CSV. **H:** tutor tokeni yo'q tyutorlar — "Ma'lumot yo'q (HEMIS tyutor tokeni yo'q)". **M:** karta ro'yxati.

### 4.8 Mening kabinetim (tyutor) `/me/*` (F2)
Tablar (yo'l): **Bosh sahifa** `/me` · **Talabalarim** `/me/students` · **Tashriflarim** → `/visits` · **Vazifalar** `/me/tasks`.

```
Assalomu alaykum, Dilnoza Karimova                         Tarix fakulteti · 4 guruh · 132 talaba
┌─ KPI · 2026 1-chorak (Ochiq) ─────────────────┐┌─ Tashrif qamrovi ─────────────┐
│   ◯ 79.72   Samarali (oraliq)                  ││ 111 / 132  ████████░░ 84%     │
│   Dalillar: 9/13 · Qaytarilgan: 1 ⚠            ││ Tashrif etilmagan: 21 ▸       │
│   Topshirish muddati: 25.12 (6 kun)            ││ [+ Tashrif]                   │
│   [Dalillarni to'ldirish]  [Batafsil]          │└───────────────────────────────┘
└────────────────────────────────────────────────┘
┌─ E'tibor talab qiladi ─────────────────────────────────────────────────────────┐
│ ⚠ 1 dalil qaytarildi: "3.2 Tadbirlar" — izoh: "Fotosuratlar sanasi yo'q"  [Ochish]│
│ ● 7 talaba past davomatda (<75%)                                       [Ro'yxat]│
│ ● 3 talaba yuqori xavf guruhida                                        [Ro'yxat]│
└─────────────────────────────────────────────────────────────────────────────────┘
┌ Davomat 91% ┐┌ O'rt. GPA 3.52 ┐┌ Vazifalar 4/6 ┐┌ HEMIS ulanishi: ✓ (token 1 kun) ┐
```
- **Bosh sahifa K:** KPI kartasi (aylana, toifa, dalillar progress, muddat) · Tashrif qamrovi · "E'tibor talab qiladi" ro'yxati · Davomat · GPA ·
  Vazifalar · HEMIS ulanishi holati (tyutor tokeni: bor/yo'q/eskirgan — "Login/parol bilan kirsangiz, vazifa va tashrif statistikasi ham yangilanadi").
- **Talabalarim U:** Talaba · Guruh · Yashash · Ijtimoiy toifa · Davomat · GPA · Risk · Oxirgi tashrif · [+ Tashrif]. **F:** guruh, yashash turi,
  "tashrif etilmagan", risk. Qator → `/students/[id]`. **A:** "Belgilarni tahrirlash" (Excel maydonlari; bulk: tanlanganlarga smena/turar joy belgilash).
- **Vazifalar U:** Vazifa · Muddat · Holat · Manba (HEMIS System Task). Faqat o'qish (HEMIS'da bajariladi).
- **H:** guruh biriktirilmagan — "Sizga hali guruh biriktirilmagan. Bu HEMIS'dagi tyutor biriktirishidan olinadi." **M:** kartalar 1 ustun, talabalar — karta ro'yxati.

---

### 4.9 KPI moduli `/kpi/*` (F3)

#### 4.9.1 Dalillarim `/kpi/my` (tyutor)
- **Maqsad:** joriy davr bo'yicha barcha mezonlarni ko'rish, dalil to'ldirish/topshirish, qaytarilganni tuzatish, natijani ko'rish.
- Tablar: **Dalillar** (standart) · **Natijam** `?tab=result` (tahlil paneli to'liq sahifada, §5.4) · **Tarix** `?tab=history` (oldingi davrlar: Davr · A · Toifa · Holat).
- Sarlavha: davr tanlagich, holat nishoni, "Topshirish muddati: 25.12.2026 (6 kun)", progress "9/13 mezon", [Hammasini ko'rish / Faqat harakat kerak].
- Bloklar akkordeoni (model bloklaridan); har mezon qatori: kod · nomi · max · turi belgisi (🔄 avtomatik / 📎 dalil / ✎ qo'lda baholanadi) ·
  holat nishoni · ball (tasdiqlangan — qora, taxminiy — kulrang kursiv) · SLA (yuborilgan bo'lsa) · amal tugmasi ("To'ldirish" / "Tuzatish" / "Ko'rish").
- Avtomatik mezon qatori: qiymat + "Hisob:" qisqa (masalan "Qamrov 84% — 111/132") + "E'tiroz" havolasi.
- **H:** davr yo'q — "Hozir ochiq KPI davri yo'q. Keyingi davr ochilganda bildirishnoma olasiz."; davr `review` — "Topshirish muddati tugadi; faqat qaytarilgan dalillarni tuzatish mumkin";
  `kpi.tutor_upload` o'chiq — "Dalil yuklash vaqtincha o'chirilgan"; KPI qatnashuvchisi emas — "Siz bu davr KPI qatnashuvchilari ro'yxatida emassiz (sabab: …)".
- **E:** "Mening KPI hisobotim" PDF (flag). **M:** bloklar akkordeon, mezon — karta; drawer → to'liq ekran.

```
KPI · Dalillarim        Davr [2026 1-chorak ▾] (Ochiq)   Muddat: 25.12 (6 kun)   9/13 ███████░░░
[Dalillar] [Natijam] [Tarix]                                    (•) Hammasi ( ) Harakat kerak (2)
▾ 3. Ijtimoiy-psixologik muhit                         Baholovchi: Rahbariyat      12.50 / 20
  3.1  Muhit holati              8   ✎ qo'lda   [Yuborildi]   SLA: 2 kun     —       [Ko'rish]
  3.2  Tadbir va tashriflar      7   📎 dalil   [Qaytarildi⚠]                 —       [Tuzatish]
  3.3  Yillik hisobot            5   📎 dalil   [Qoralama]                    —       [To'ldirish]
▾ 1. Qamrov, ma'naviyat, talabalar bahosi                         Avtomatik        21.40 / 25
  1.1  Tashrif qamrovi          12   🔄 avto    Qamrov 84% — 111/132          12.00   [E'tiroz]
  1.3  Talabalar so'rovi         6   🔄 avto    Respondentlar 3/5 — yetarli emas   —
```

#### 4.9.2 Dalil formasi (drawer, `?submission=<id>` yoki `?criterion=<id>`)
Yuqoridan pastga: **mezon kartasi** (faqat o'qish) → **qaytarish izohi** (bo'lsa) → **dinamik forma** → **fayllar** → **taxminiy ball** → amallar → **tarix**.

```
┌ 3.2 Tadbir va tashriflar · max 7 ball ─────────────────────────── ✕ ┐
│ ⓘ Qanday baholanadi                                                 │
│   Mexanizm: chorak davomida o'tkazilgan tarbiyaviy tadbirlar va      │
│   TTJ/ijaraga tashriflar. Ball qoidasi: har tadbir 1 ball, max 7.    │
│   Muddat: chorak · Baholovchi: Rahbariyat · Dalil majburiy           │
│ ┌ ⚠ Qaytarildi (Rahimov A., 12.12 10:14) ───────────────────────────┐│
│ │ "Fotosuratlar sanasi ko'rinmaydi, tadbir bayonnomasini qo'shing" ││
│ └───────────────────────────────────────────────────────────────────┘│
│ Tadbirlar soni*      [ 5 ]                                           │  ← fields_schema: number
│ Tadbir nomlari*      [ + qator ] 1. Kitobxonlik kechasi  12.10  ✕   │  ← repeater(text,date)
│                                  2. ...                             │
│ Hamkor tashkilot     [ Mahalla ▾ ]                                   │  ← select
│ Havola (post)        [ https://t.me/... ]                            │  ← url
│ Fayllar* (PDF, JPG, PNG, DOCX · ≤10 MB · ≤10 ta)                     │
│ ┌ ⇪ Fayllarni shu yerga tashlang yoki tanlang ───────────────────┐  │
│ └────────────────────────────────────────────────────────────────┘  │
│  📄 bayonnoma.pdf   1.2 MB  ✓                              ✕        │
│  🖼 foto1.jpg       3.4 MB  Tekshirilmoqda…                 ✕        │
│ Izoh                 [______________________________]  0/1000       │
│ Taxminiy ball: 5 / 7  (yakuniy ballni baholovchi qo'yadi)            │
│ ───────────────────────────────────────────────────────────────────│
│ Saqlandi 14:32 · [Qoralama]          [Bekor qilish] [Qayta topshirish]│
│ ▸ Tarix (3)                                                          │
└──────────────────────────────────────────────────────────────────────┘
```
- **Dinamik maydonlar** (`kpi_criteria.fields_schema` → F1 forma generatori): `text`, `textarea`, `number` (min/max/step, birlik),
  `date` (davr ichida tekshiruv), `date_range`, `select` / `multiselect` (variantlar), `checkbox`, `url` (faqat http/https),
  `file` (accept, maxCount), `repeater` (ichki maydonlar, min/max qator), `student_picker` (o'z talabalari — masalan g'olib talaba),
  `group_picker`. Har maydon: label, yordamchi matn, majburiylik, `visible_if` (oddiy shart). `quantity_capped` mezonida
  "miqdor" maydoni avtomatik (birlik bilan) va taxminiy ball `min(cap, n·perUnit)` jonli ko'rsatiladi.
- Fayl: sudrab tashlash, mobil — kamera; progress; magic-bytes rad → "Fayl turi qo'llab-quvvatlanmaydi"; hajm → "10 MB dan katta";
  sha256 dublikat → warning "Bu fayl allaqachon '2.3' dalilida ishlatilgan" (bloklamaydi); `infected` → danger, topshirish bloklanadi.
- Avto-saqlash qoralama (10 s, o'zgarish bo'lsa), offline — mahalliy navbat yo'q (faqat ogohlantirish).
- **Amallar holat bo'yicha:** `draft` — [Topshirish] (tasdiq modali), [O'chirish] (`kpi.tutor_delete`); `submitted` — [Qaytarib olish] (`withdraw`);
  `in_review` — faqat o'qish ("Ko'rib chiqilmoqda: Rahimov A."); `returned` — [Qayta topshirish]; `approved` / `rejected` — o'qish + ball/izoh.
  Topshirish modali: "Topshirgandan so'ng baholovchi 3 ish kuni ichida ko'rib chiqadi. Ma'lumot haqqoniyligi uchun javobgarsiz (soxta ma'lumot — umumiy baldan −10%)."
- **Tarix:** vaqt chizig'i (`kpi_submission_events`): kim, qachon, holat, izoh.
- **E'tiroz formasi** (`type=dispute`, avtomatik mezon): "Tizimdagi qiymat" (o'qish) · "Sizningcha to'g'ri qiymat" · izoh* · dalil fayli.

#### 4.9.3 Tasdiqlash doskasi `/kpi/review`
- **Kim:** `kpi.evidence.review` (o'z bloki/scope); rais — hammasi. Tablar: **Navbat** (standart) · **Flaglar** `/kpi/review/flags` (rais tasdiqlaydi, boshqalar o'z takliflarini ko'radi) · **Men baholaganlar** `?tab=done`.
- Ko'rinish: **Doska** | **Jadval** (`V`). SLA chizig'i tepada. **F:** davr, blok, mezon, fakultet, tyutor, SLA (o'tgan/bugun/normal), "Faqat menga" (standart yoqilgan), urinish ≥2.
- **Doska ustunlari:** Yangi (`submitted`, umumiy navbat) · Ko'rib chiqilmoqda (`in_review`; "Men" / "Boshqalar" belgisi) · Qaytarilgan (`returned`, tyutor kutilmoqda) ·
  Tasdiqlangan (davrda) · Rad etilgan. Saralash har ustunda `due_at ASC`. Sudrab o'tkazish **yo'q** (qaror izoh/ball talab qiladi) — faqat tugmalar.
- **Karta:** tyutor (avatar, ism, fakultet) · mezon kodi va nomi · taklif qilingan qiymat ("5 tadbir") · fayllar soni 📎3 · urinish "2-urinish" ·
  SLA nishoni (neutral/warning/danger) · baholovchi avatar (olingan bo'lsa).
- **Jadval U:** SLA · Tyutor · Fakultet · Mezon · Blok · Taklif · Fayllar · Urinish · Yuborilgan · Holat · Baholovchi.
- **H:** bo'sh — "Navbatda dalil qolmadi"; boshqa a'zo oldi (409) — toast + karta yangilanadi; davr `closed` — faqat o'qish banner.
- **E:** Excel (navbat holati, SLA hisobot — rais/admin). **M:** ustunlar → segment tablar (Yangi | Menda | …), kartalar ro'yxati; drawer to'liq ekran, dalil va baholash paneli vertikal.

```
KPI · Tasdiqlash navbati      Davr [2026 1-chorak ▾]   [Doska|Jadval]   ☑ Faqat menga
SLA:  ● Muddati o'tgan 1   ● Bugun tugaydi 2   ● Normal 4                [Blok▾][Fakultet▾][Mezon▾]
┌ Yangi (4) ──────────┐┌ Ko'rib chiqilmoqda (2)┐┌ Qaytarilgan (1) ─┐┌ Tasdiqlangan (23)┐┌ Rad (2) ┐
│┌───────────────────┐││┌────────────────────┐││┌────────────────┐││ ...               ││         │
││ 🔴 1 kun kechikdi  ││││ 🟡 Bugun 18:00     ││││ Tyutor kutilmoqda│││                   ││         │
││ Karimova D. · Tarix││││ Rahimov A. · Fizika││││ Aliyeva N.       │││                   ││         │
││ 3.2 Tadbirlar      ││││ 4.2 Hamkorlik      ││││ 3.3 Yillik hisob.│││                   ││         │
││ "5 tadbir" 📎3 2-ur.││││ "3 tadbir" 📎2  (Siz)│││                  │││                   ││         │
││          [Olish T] ││││          [Ochish ↵]││││                  │││                   ││         │
│└───────────────────┘││└────────────────────┘││└────────────────┘││                   ││         │
```

**Baholash drawer (720 px):**
```
┌ 3.2 Tadbir va tashriflar · Karimova Dilnoza (Tarix) · 2-urinish ──────────── 🟡 Bugun 18:00 ─ ✕ ┐
│ DALIL                                          │ BAHOLASH                                        │
│ Tadbirlar soni: 5                              │ Qoida: har tadbir 1 ball, max 7 (quantity)       │
│ 1. Kitobxonlik kechasi · 12.10                 │ Tyutor taklifi: 5                                │
│ 2. Mahalla bilan uchrashuv · 03.11             │ Tasdiqlangan miqdor*  [ 4 ]  → 4.00 / 7 ball     │
│ Havola: t.me/...  ↗                            │ Izoh (qaytarish/rad uchun majburiy)              │
│ 📄 bayonnoma.pdf  [Ko'rish]                    │ [__________________________________]             │
│ ┌──────── PDF/rasm ko'rinishi ───────────┐     │                                                  │
│ │                                        │     │ Oldingi urinish: qaytarilgan 12.12 (izoh…)       │
│ └────────────────────────────────────────┘     │ ⚑ Flag taklif qilish ▾                           │
│ Tyutor izohi: "..."                            │                                                  │
│ ▸ Tarix                                        │ [Qo'yib yuborish] [Rad etish ⇧R] [Qaytarish R]   │
│                                                │                              [Tasdiqlash A]      │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- Ball inputi kind bo'yicha: `manual_scale` — 0…max qadam bilan (yoki `levels` radio: "a'lo 8 / yaxshi 6 / …"); `quantity_capped` — miqdor → jonli ball;
  `boolean` — tasdiqlash = max (izoh "Tasdiqlansa 5 ball"); `dispute` — "To'g'rilangan qiymat" + natijada "qo'lda tuzatilgan" belgisi ogohlantirishi.
- Tasdiqlashda modal yo'q (tez ish), lekin qaror o'zgarmas (`kpi_reviews`) va "Bekor qilish" toasti yo'q — shuning uchun [Tasdiqlash] tugmasi ball/miqdor kiritilmaguncha o'chiq, ball tugma matnida takrorlanadi ("Tasdiqlash · 4.00").
  Rad etish — tasdiq modali (izoh majburiy, "Tyutor qayta topshira olmaydi").
- Keyingi kartaga o'tish: qaror saqlangach avtomatik keyingi `due_at` eng yaqin kartani ochadi ("Keyingi: …" toast). `J/K` — navbat bo'ylab.
- Dekan precheck (flag): faqat [Izoh] va [Qaytarish]; kartada "Dekan ko'rigi" bosqich nishoni.

**Flaglar tabi U:** Tyutor · Flag turi (Soxta ma'lumot / Og'ir huquqbuzarlik / Talaba g'olib) · Asos (dalil havolasi) · Taklif qilgan · Sana · Holat · Oqibat ("A 87.00 → 78.30").
Rais **A:** [Tasdiqlash] (modal: oqibat + izoh), [Bekor qilish]. Boshqalar faqat ko'radi.

#### 4.9.4 Natijalar `/kpi/results`
- **Kim:** admin, leadership, chair global; commission/prevention/dean scope. **Maqsad:** tyutor × mezon matritsasi, holatlar, qayta hisob.
- Tablar: **Jadval** (tyutor qatori, blok ballari — §4.2.5 bilan bir xil) · **Matritsa** `?tab=matrix` (tyutor × mezon; katak: ball, rang = ball/max, belgi: `missing` ∅, `pending` ⏳, `override` ✎).
- **K:** Hisoblangan / jami qatnashuvchi · Provisional/final · Oxirgi qayta hisob vaqti · Ochiq dalillar.
- **F:** fakultet, toifa, holat (missing bor), chegaraviy buzilish. **A:** admin — [Qayta hisoblash] (202 → toast "Navbatga qo'yildi", job holati);
  qator → tahlil drawer. Natija versiyalari: "Dvigatel versiyasi 1.2 · model hash a1b2…" (kichik matn); farq bo'lsa (`kpi_result_diffs`) — "Oldingi hisobdan +1.20".
- **E:** Excel (matritsa + "Hisob:"), PDF (yopilgan davr bayonnomasi). **M:** faqat Jadval ko'rinishi.

#### 4.9.5 Reyting `/kpi/rating`
- **Kim:** `kpi.rating.read`; tyutor — flag bilan (boshqa tyutorlar ismlari ko'rinadi; o'z qatori ajratilgan va "Mening o'rnim" tugmasi).
- Almashtirgich: **Jami** | **A-blok** | **B-blok** (B-model bo'lsa). Holat: "Oraliq reyting (har kecha yangilanadi)" yoki "Yakuniy — 30.12.2026".
- **U:** O'rin (teng ballarda tie-break tooltip: "Jami → A → xom A → F.I.O") · Tyutor · Fakultet · Talabalar · A · B · Jami · Toifa · O'zgarish (oldingi davrga ▲▼).
  **Saralash qulflangan** `total DESC` (yoki tanlangan blok bo'yicha DESC); boshqa ustun bo'yicha saralash yo'q — kpi-nsuni xatosi takrorlanmaydi.
- **F:** fakultet, toifa, model. **K:** o'rtacha, median, toifalar taqsimoti (stacked bar). **E:** Excel/PDF.
- **M:** o'rin + ism + jami + toifa kartalari; "Mening o'rnim" sticky tugma (tyutor).

#### 4.9.6 Rag'batlantirish `/kpi/incentives`
- **Kim:** admin/chair — tahrir; leadership/dean — o'qish. **Maqsad:** toifa → ustama foizi (≤ cap), rag'bat guruhlari, buyruq ro'yxati.
- **K:** ball oraliqlari statistikasi (histogramma 10 ballik oraliqlar) · toifalar soni (A'lo / Yaxshi / Qoniqarli / Qoniqarsiz) · tasdiqlangan / taklif.
- **U:** O'rin · Tyutor · Fakultet · A · Toifa · Ustama chegarasi (≤100/50/25/0%) · **Ustama %** (inline input; > cap → qizil chegara "Chegara 50%") · Guruh · Buyruq № · Holat (Taklif/Tasdiqlangan).
- **A:** [Toifa bo'yicha to'ldirish] (barcha qatorlarga cap qiymatini taklif sifatida qo'yish, oldindan ko'rish bilan) · [Guruh yaratish] (drawer: nomi, asos — o'rin yoki ball,
  oraliq "1–10" / "≥ 90", hujjat № va sana) · bulk "Tasdiqlash". Qoniqarsiz toifa — input o'chiq, "Intizomiy taklif" nishoni.
- Davr yopilmagan bo'lsa — banner "Natijalar oraliq; ustama faqat davr yopilgandan keyin tasdiqlanadi" (tasdiqlash tugmasi o'chiq).
- **E:** Excel "Rag'batlantirish ro'yxati" (toifa, foiz, buyruq №). **M:** o'qish rejimi kartalar.

#### 4.9.7 Modellar `/kpi/models` va mezon konstruktori `/kpi/models/[id]/versions/[v]`
**Modellar ro'yxati** (admin): kartalar — "VM 656 (A-blok) · Faol · v3 nashr", "OTFIV 501 (A-blok) · v1", "Ichki B-blok · v2 qoralama".
**U (versiyalar):** Versiya · Holat · Kuchga kirish · Hujjat № / sana · Nashr qilgan · Ishlatilgan davrlar. **A:** [Faol qilish] (A uchun bittasi; modal:
"Keyingi ochiladigan davrdan qo'llanadi"), [Yangi versiya (nusxa)], [Ochish]. Tab **Og'irliklar** `/kpi/models/weights` (§4.9.8).

**Konstruktor ekrani** (uch ustun; faqat `draft` tahrirlanadi, `published` — o'qish + [Yangi versiya]):
```
KPI · Modellar / Ichki B-blok / v2 (Qoralama)          [Sinov hisobi] [Tekshirish] [Nashr qilish]
┌ Tuzilma ───────────────┐┌ Mezon kartasi ──────────────────────────────────┐┌ Tekshiruv ───────────┐
│ Jami: 100 / 100 ✓      ││ Kod* [B2.1]   Nomi* [TTJ talabalariga tashrif ] ││ ✓ Bloklar Σ = 100     │
│ ▾ B1 Tashriflar   40 ✓ ││ Amal qilish mexanizmi*                          ││ ✓ B1 mezonlar Σ = 40  │
│    B1.1 TTJ    20  🔄  ││ [TTJda yashovchi talabalarning necha foiziga   ]││ ⚠ B2 mezonlar Σ = 25  │
│    B1.2 Ijara  20  🔄  ││ [chorak davomida tashrif qilingani...          ]││   (blok max 30)        │
│ ▾ B2 Ota-ona aloqa 30 ⚠││ Amal qilish muddati* (•) Chorak ( ) Yil          ││ ✓ Oraliqlar to'liq    │
│    B2.1 Majlis 15  📎  ││ Hisoblash usuli*  [Oraliq ▾]                     ││ ✓ Kodlar unikal       │
│    B2.2 Qo'ng. 10  ✎   ││   Oraliq · Chegaragacha chiziqli · Qo'lda shkala ││                       │
│ ▾ B3 To'garaklar  30 ✓ ││   · Bor/yo'q · Miqdor (cheklangan) · So'rovnoma  ││ Oxirgi tekshiruv 14:02│
│ [+ Blok] [+ Mezon]     ││   · Raqobatlashish (faqat B)                     ││                       │
│                        ││ Max ball* [20]                                   ││ Sinov natijasi:       │
│ ⋮⋮ sudrab tartiblash   ││ Ball qoidasi*                                    ││ Karimova D. → 15.00   │
│                        ││ ┌ dan ──┬ gacha ─┬ chegaralar ┬ ball ─────┐      ││ "Qamrov 72% — 18/25;  │
│                        ││ │ 0     │ 50     │ [  )       │ 5         │      ││  50–80% oralig'i → 15"│
│                        ││ │ 50    │ 80     │ [  )       │ 15        │      ││                       │
│                        ││ │ 80    │ 100    │ [  ]       │ 20        │      ││                       │
│                        ││ └ [+ oraliq] ─────────────────────────────┘      ││                       │
│                        ││ Ma'lumot manbai*  [visits.dorm_coverage_pct ▾]   ││                       │
│                        ││   yoki (•) Dalil (tyutor yuklaydi)               ││                       │
│                        ││ Tasdiqlovchi rol  [Komissiya ▾] (dalil bo'lsa)   ││                       │
│                        ││ Dalil majburiy    [✓]                            ││                       │
│                        ││ Qo'shimcha maydonlar  [+ maydon]  (§ forma quruvchi)││                    │
│                        ││ Ko'rinish  [✓] Tyutorga ko'rinadi                ││                       │
│                        ││ "Hisob:" shabloni                                ││                       │
│                        ││ [Qamrov {pct}% — {num}/{den}; {range} → {points}]││                       │
│                        ││ Ko'rinishi: "Qamrov 72% — 18/25; 50–80% → 15"    ││                       │
│                        ││                         [Bekor] [Saqlash ⌘S]     ││                       │
└────────────────────────┘└──────────────────────────────────────────────────┘└───────────────────────┘
```
**Mezon kartasi maydonlari** (kpi-nsuni.uz asosida → `kpi_criteria` ustunlari):

| Maydon (UI) | Ustun | Kiritish | Validatsiya |
|---|---|---|---|
| Kod | `code` | text | versiya ichida unikal, `^[A-Z0-9.]+$` |
| Nomi | `name` | i18n text (uz majburiy) | 3–200 |
| Amal qilish mexanizmi | `description` | textarea | majburiy |
| Amal qilish muddati | `validity` / `frequency` | radio chorak/yil + matn | |
| Hisoblash usuli | `kind` | select (§7.2: `range` Oraliq, `auto_metric` Chegaragacha chiziqli/oraliq, `manual_scale` Qo'lda shkala, `boolean` Bor/yo'q, `quantity_capped` Miqdor, `survey` So'rovnoma, `competitive` Raqobatlashish) | `competitive` A-blokda o'chiq |
| Max ball | `max_score` | number 0.5 qadam | Σ blok = blok max |
| Ball qoidasi | `config` | kind'ga qarab muharrir: oraliqlar jadvali (dan/gacha/chegaralar `[ )`/ball yoki chiziqli), threshold, perUnit + cap + birlik, levels ro'yxati, survey min respondent/ulush | oraliqlar kesishmaydi va bo'shliqsiz (jadvalda qizil qator + "50 da bo'shliq") |
| Ma'lumot manbai | `data_source` | `metric_defs` select (nom + birlik + oxirgi qiymat namunasi) yoki "Dalil" | auto kind'da majburiy |
| Tasdiqlovchi rol | `evaluator_role` | select (blokdan meros, o'zgartirish mumkin) | dalil bo'lsa majburiy |
| Dalil majburiy | `evidence_required` | switch | |
| Qo'shimcha maydonlar | `fields_schema` | forma quruvchi: maydon qo'shish (turi §4.9.2, label, majburiy, yordam, variantlar, min/max), sudrab tartiblash, [Ko'rinishni sinash] (tyutor formasini modal'da) | kalitlar unikal |
| Ko'rinish | `visible_to_tutor` | switch | |
| "Hisob:" shabloni | `explain` | text + o'rinbosar chiplari `{value} {num} {den} {pct} {points} {max} {threshold} {range}` (bosib qo'yish) + jonli ko'rinish | noma'lum o'rinbosar — xato |
| Og'irlik (faqat B) | `weight` | number | > 0 |

- **Blok formasi:** kod, nomi, max ball, baholovchi rol (`evaluator_role`), tartib.
- **Siyosat (versiya darajasida, "Sozlamalar" ikonkasi):** cap (`clamp 100` / `allow_over` / `clamp_custom N`), missing (`zero`/`pending`/`renormalize`—faqat B), zero (`not_evaluated`/`unsatisfactory`),
  shkalalar (toifa: nomi, pastki chegara `≥`, ustama cap %, rang tokeni), chegaraviy talablar, modifikatorlar (tartiblangan ro'yxat, sudrab), tasdiqlash bosqichlari (SLA kunlari).
- **Sinov hisobi** (`…/simulate`): modal — "Haqiqiy tyutor (joriy snapshot)" select yoki "Qo'lda kiritish" (har mezon uchun qiymat) → natija: A, toifa, modifikatorlar zanjiri, har mezon "Hisob:".
  Ikki versiyani solishtirish: "Faol v3 bilan solishtirish" — 10 ta tasodifiy tyutor bo'yicha farq jadvali.
- **Nashr qilish** (modal): tekshiruv yashil bo'lishi shart; maydonlar — tasdiqlovchi hujjat №*, sana*, kuchga kirish sanasi*; o'zgarishlar ro'yxati (oldingi versiyaga diff:
  qo'shilgan/o'chirilgan/o'zgargan mezonlar); ogohlantirish "Nashrdan keyin versiya o'zgarmaydi; tuzatish faqat yangi versiya orqali". Danger tugma "Nashr qilish".
- **H:** `published` — barcha maydonlar o'qish, tepada "Nashr qilingan 01.12.2026 (№ 45-b) — tahrirlash uchun yangi versiya yarating"; tekshiruv xatolari — daraxtda ⚠ belgisi va panelda havola.
- **M:** "Konstruktor katta ekran uchun mo'ljallangan" — mobilda faqat o'qish (akkordeon).

#### 4.9.8 Og'irliklar (B-blok vaznlari) `/kpi/models/weights`
- **U:** Nomi · wA · wB · Hujjat № · Hujjat sanasi · Fayl · Tasdiqlagan · Ishlatilgan davrlar · Yaratilgan.
- **Yangi to'plam (drawer):** nomi*, wA/wB (bog'langan slayder + inputlar, yig'indi doim 1.00), ichki tartib-qoida hujjati raqami* va sanasi*, fayl (PDF), izoh.
  Yordamchi: "Umumiy reyting = A × wA + B × wB. Toifa va ustama faqat A-blokdan." Jonli misol: "A 79.72, B 68.00 → 76.20".
- Versiya mantig'i: to'plam yaratilgach **tahrirlanmaydi** (faqat yangi to'plam); ishlatilgan to'plam o'chirilmaydi. Davrga ulash — davr formasida;
  `open`/`review` davrni o'zgartirishga urinish → "O'zgarish faqat keyingi davrdan kuchga kiradi".
- B-blok mezonlari og'irliklari — konstruktorda (`weight`), shu sahifada faqat o'qish jadvali "B mezon vaznlari (v2)".

#### 4.9.9 Davrlar `/kpi/periods` va `/kpi/periods/[id]`
- **U:** Nomi · Turi (chorak/yil, ota davr) · Boshlanish · Tugash · Topshirish muddati · A versiya · B versiya · Og'irliklar · Qatnashuvchilar · Holat · Progress (dalillar ko'rib chiqilgan %).
- **Yangi davr (drawer):** nomi*, turi*, ota davr (chorak uchun yil), boshlanish*, tugash* (≥ boshlanish), topshirish muddati* (tugash va undan keyingi ≤ N kun),
  A versiya* (faqat `published`), B versiya, og'irliklar to'plami*. Xatolar maydon ostida: "Tugash sanasi boshlanishdan oldin", "1-chorak bilan kesishadi (01.10–31.12)" (kpi-nsuni xatosi oldi olinadi).
- **Davr sahifasi:** holat stepperi `Qoralama → Ochiq → Ko'rib chiqish → Yopilgan → Arxiv`; joriy bosqich uchun tekshiruv ro'yxati va o'tish tugmasi:

```
2026 1-chorak                                        [Qoralama]─[Ochiq]─[Ko'rib chiqish]─(Yopilgan)─[Arxiv]
┌ Yopishdan oldin tekshiruv (komissiya raisi) ──────────────────────────────────────────────┐
│ ✓ Topshirish muddati o'tgan (25.12)                                                       │
│ ⚠ Ko'rib chiqilmagan dalillar: 3  [Navbatga o'tish]                                        │
│ ✓ Taklif qilingan flaglar hal qilingan (0)                                                │
│ ✓ Oxirgi qayta hisob: bugun 04:00 (barcha 214 tyutor)                                     │
│ ☐ Ko'rib chiqilmaganlarni "baholanmagan" deb yopishni tasdiqlayman                         │
│ Ilmiy kengash qarori № (yillik davr uchun)  [________]  sana [__.__.____]                  │
│                                           [Bayonnoma ko'rinishi (PDF)]  [Davrni yopish]   │
└────────────────────────────────────────────────────────────────────────────────────────────┘
Tablar: [Umumiy] [Qatnashuvchilar (214)] [Dalillar holati] [Natijalar] [Jurnal]
```
- O'tishlar: **Ochish** (admin; tekshiruv: versiyalar nashr qilingan, qatnashuvchilar ≥ 1, sanalar to'g'ri; modal "Qatnashuvchilar ro'yxati qotiriladi (214), tyutorlarga bildirishnoma yuboriladi");
  **Ko'rib chiqishga** (avtomatik `submit_deadline` da yoki admin qo'lda); **Yopish** (chair; yuqoridagi tekshiruv, danger modal; natijalar `final`, reyting snapshot, bayonnoma PDF);
  **Arxivlash** (admin); **Qayta ochish** (faqat superadmin; sabab majburiy; "Natija farqlari saqlanadi").
- **Tablar:** Qatnashuvchilar (Tyutor · Talabalar · Koef · Kiritilgan · Sabab — `open` dan keyin o'qish) · Dalillar holati (mezon × holat soni heatmap) · Natijalar (§4.9.4 havola) · Jurnal (audit).
- **M:** o'qish rejimi; o'tish tugmalari yashirin ("Kompyuterda bajaring").

#### 4.9.10 So'rovnomalar `/kpi/surveys`
- **Kim:** admin (hammasi), dean (o'z guruhlari havolalari). **U:** Nomi · Davr · Holat · Ochilish–yopilish · Guruhlar · Javoblar (respondentlar / talabalar, %) · Natija holati.
- **Yangi so'rovnoma:** nomi, davr, sanalar, min javob (5), min ulush (30%), savollar muharriri (Likert 5 / bitta / ko'p / matn; vazn; tartib; standart shablon "VII mezon / 1.3").
- **Havolalar tabi:** guruh qatorlari — tyutor, talabalar, havola (nusxalash), [QR chop etish] (A4: guruh nomi, QR, qisqa yo'riqnoma), muddat, ishlatilgan.
- **Natijalar tabi:** tyutor bo'yicha — respondentlar, o'rtacha (1–5), ball; `< min` — "Kam javob (3/5) — natija ko'rsatilmaydi" (anonimlik). Alohida javoblar **hech qachon** ko'rsatilmaydi; matnli javoblar — faqat agregat (5+).
- **M:** havolalar — karta + QR.

#### 4.9.11 "Eng yaxshi tyutor" tanlovi `/kpi/contest` (`contest.enabled`, Sprint 4)
- **Kim:** admin/chair — boshqaruv (`kpi.contest.manage`); Tashkiliy ishchi guruh/hakamlar — baholash: alohida rol emas, `contest_members` a'zoligi (`organizer|jury`, D-45); tyutor — ariza (`kpi.contest.apply`).
- Sarlavha: yil, bosqichlar chizig'i: **Fakultet bosqichi** (oktabr 2-o'n kunligi) → **OTM (yakuniy) bosqichi** (noyabr 3-o'n kunligi), holat `draft/nomination/judging/finished`.
- Tablar: **Nominatsiyalar** (3 karta: "Eng faol targ'ibotchi tyutor", "Eng faol kitobxon tyutor", "Eng faol tashabbuskor tyutor"; har birida baholash varaqasi:
  mezonlar, max ball — admin sozlaydi, konstruktor soddalashtirilgan ko'rinishi) · **Nomzodlar** (U: Tyutor · Fakultet · Nominatsiya · Bosqich · Hujjatlar (portfolio,
  nominatsiya hujjatlari, foto/video — PDF/ZIP) · KPI (ma'lumot uchun) · Holat; A: qo'shish (fakultet tavsiyasi yoki KPI top-N), keyingi bosqichga yo'llash 1–3-o'rin) ·
  **Baholash** (hakam uchun: nomzod kartasi + varaqa inputlari + izoh; boshqa hakamlar ballari baholash yakunlanguncha yashirin) ·
  **Natijalar** (nominatsiya bo'yicha ballar kamayish tartibida, o'rin, mukofot: diplom turi, sovg'a, pul mukofoti summasi — sozlanadi; qolganlarga sertifikat) ·
  **Bayonnoma** (PDF).
- Tyutor ko'rinishi: "Ariza topshirish" formasi (nominatsiya, portfolio fayllari ≤ 10 MB har biri, ZIP ruxsat, "Ma'lumotlar haqqoniyligi uchun javobgarman" checkbox*).
- **H:** tanlov yo'q — "Bu yil tanlov hali e'lon qilinmagan". **M:** hakam varaqasi mobilda ishlaydi (karta).

---

### 4.10 Hisobotlar `/reports` (F3)
- **Kim:** `reports.export` (scope). **A:** [Yangi hisobot] → drawer: turi (Ishchi komissiya bayonnomasi PDF · KPI reytingi Excel · Rag'batlantirish ro'yxati Excel ·
  Monitoring tabi Excel/CSV · Tashriflar Excel · Anomaliyalar Excel · Mening KPI hisobotim (tyutor)), parametrlar (davr, fakultet, tab), format → 202 → ro'yxatda "Tayyorlanmoqda".
- **U:** Hisobot · Parametrlar · Format · So'ragan · Yaratilgan · Holat (navbatda/tayyor/xato) · Muddati (30 kun) · [Yuklab olish].
- **H:** bo'sh — "Hali hisobot yaratilmagan"; xato — "Yaratib bo'lmadi · [Qayta urinish]". **M:** karta ro'yxati.

### 4.11 Sozlamalar `/settings/*` (F3)

#### 4.11.1 Funksiya kalitlari `/settings/features`
- Guruhlangan switchlar (ARCHITECTURE §14): **Eksport** (`export.excel`, `export.pdf`) · **KPI** (`kpi.dean_precheck`, `kpi.allow_return`, `kpi.tutor_upload`, `kpi.tutor_edit`,
  `kpi.tutor_delete`, `rating.visible_to_tutors`, `jobs.nightly_recalc`) · **Integratsiya** (`integration.hemis`, `visits.push_to_hemis`) · **Tahlil** (`ai.summary`, `anomaly.check`) ·
  **So'rovnoma** (`surveys.enabled`, `surveys.student_oauth`) · **Bildirishnoma** (`notify.email`, `notify.telegram`) · **Tanlov** (`contest.enabled`).
- Har qator: nomi (o'zbekcha), tavsif (nimaga ta'sir qiladi), kalit kodi (kichik, mono), switch, oxirgi o'zgartirgan/vaqt. O'zgarish — darhol, toast + audit;
  ta'sirli kalitlar (`integration.hemis` o'chirish) — tasdiq modali.
- **Texnik xizmat** (superadmin, alohida danger panel): yoqish, xabar matni, taxminiy tugash vaqti.

#### 4.11.2 Integratsiyalar `/settings/integrations`
- **Kim:** admin — o'qish + tekshirish; superadmin — kalit yozish. Sir qiymati **hech qachon ko'rsatilmaydi** (faqat `hint` oxirgi 4 belgi, manba env/db).

```
Sozlamalar · Integratsiyalar
┌ 1. Kirish — HEMIS OAuth (xodim portali: hemis.nspi.uz) ─────────────────── ● Ulangan ┐
│ Client ID         12                                               [Tahrirlash]     │
│ Client secret     •••••••• ab12  (manba: DB · 10.12.2026 superadmin) [Yangilash]    │
│ Callback (redirect_uri) — HEMIS client sozlamasiga aynan shunday kiriting:          │
│  Production  https://<ERP_DOMEN>/api/auth/hemis/employee/callback      [⧉ Nusxalash]│
│  Dev         http://127.0.0.1:3200/api/auth/hemis/employee/callback    [⧉ Nusxalash]│
│  ⓘ Oxirida "/" yo'q, query yo'q. localhost emas — 127.0.0.1.                         │
│ Oxirgi muvaffaqiyatli kirish: bugun 09:12                                            │
├ 1b. Kirish — HEMIS OAuth (talaba portali, ixtiyoriy — so'rovnoma) ────────── ○ Sozlanmagan ┤
│ Client ID [ ]   Client secret [ ]   Callback …/api/auth/hemis/student/callback [⧉]  │
└──────────────────────────────────────────────────────────────────────────────────────┘
┌ 2. Ma'lumot yuklash — HEMIS Backend API ("API User" token) ─────────────── ● Ulangan ┐
│ Base URL          https://student.nspi.uz/rest                                       │
│ Token             •••••••• 9f3c  (manba: env)                        [Yangilash]     │
│ Callback          kerak emas (server → HEMIS)                                        │
│ ⚠ Bu token kirish (OAuth) kalitidan butunlay alohida. Bir-birining o'rnini bosmaydi.│
│ [Ulanishni tekshirish]  Oxirgi tekshiruv: 09:00 · version-info OK · 340 ms           │
│ HEMIS so'rovlari: 1.4/s (limit 2/s) · Oxirgi 429: 3 kun oldin · Circuit: yopiq      │
└──────────────────────────────────────────────────────────────────────────────────────┘
┌ 3. Bildirishnomalar — Telegram bot · SMTP ┐ ┌ 4. AI xulosa provayderi (ixtiyoriy) ┐
```
- **Kalit yangilash** (modal, superadmin): bitta password input ("Yangi qiymat"), "Saqlangandan keyin qiymat qayta ko'rsatilmaydi", [Saqlash va tekshirish].
  Muvaffaqiyat → status `ok`; xato → `invalid` "Kalit noto'g'ri (401)". Qiymat input'i saqlashdan keyin darhol tozalanadi; nusxalash/ko'rsatish yo'q.
- Status nishonlari §3.7. `rate_limited` — warning "HEMIS limitiga tushildi, 60 s pauza". Manba `env` bo'lsa yozuv: "DB'ga yozilsa env ustidan ustun bo'ladi".
- **M:** kartalar bir ustun; callback satri o'raladi, nusxalash tugmasi katta.

#### 4.11.3 Sinxronlash va ma'lumot sifati `/settings/sync`
- Tablar: **Resurslar** (U: Resurs · Rejim · Jadval (cron, o'zbekcha matnda "har 2 soat 07–21") · Oxirgi run · Holat · Ko'rilgan/yangilangan/o'chirilgan · Xatolar · [Hozir ishga tushirish] (full faqat tunda tavsiya — ogohlantirish));
  **Tarix** (`sync_runs`: boshlanish, davomiylik, trigger, kim, holat; qator → drawer: sahifalar, xatolar `sync_errors` (PII'siz)) ;
  **Konfliktlar** (`sync_conflicts`: 0/>1 moslik, [Hal qilish] — qo'lda bog'lash); **Anomaliyalar** (`anomalies`: Qoida · Jiddiylik · Obyekt · Tafsilot · Aniqlangan · Holat; A: Ko'rildi / Hal qilindi);
  **HEMIS so'rovlari** (daqiqa bo'yicha grafik, 429 belgilari, endpoint top-10).
- **H:** run davom etmoqda — progress (sahifa 12/40), "Bitta resursga bitta run" — tugma o'chiq. **E:** anomaliyalar Excel.

#### 4.11.4 KPI qatnashuvchilari `/settings/participants`
- Qoidalar: xodim turi / lavozim bo'yicha yoqish (checkbox ro'yxat), yuklama me'yori (120–150), me'yordan ortiq chegarasi (501).
- **U:** Tyutor · Fakultet · Lavozim · Talabalar · Qatnashadi (switch) · Sabab (o'chirilganda majburiy) · Oxirgi o'zgarish.
- Ogohlantirish: "Davr ochilgandan keyin ro'yxat shu davr uchun qotiriladi".

#### 4.11.5 Foydalanuvchilar va rollar `/settings/users`
- **U:** F.I.O · Login · Bo'lim · Rollar (chiplar, scope bilan) · Holat (Kutilmoqda/Faol/Bloklangan) · Kirish usuli · Oxirgi kirish. **F:** rol, holat (standart: "Kutilmoqda" birinchi — nishonli son), fakultet.
- Drawer: rol qo'shish — rol*, scope (global/fakultet(lar)), asos hujjati (komissiya uchun buyruq № va sana — majburiy), amal qilish muddati; rol olib tashlash (sabab);
  holat (faollashtirish / bloklash) — sessiyalar avtomatik tugatiladi (matn shu haqda). Identities (OAuth xodim / tyutor API) ro'yxati, ikkinchi identity'ni tasdiqlash.
- [Yangi foydalanuvchi] — HEMIS xodimlar ro'yxatidan tanlash (qidiruv) → rol → birinchi kirishda bog'lanadi. Superadmin qatorlari admin uchun o'qish.

#### 4.11.6 Ish kalendari `/settings/calendar`
Oy ko'rinishidagi kalendar; ish haftasi 5/6 kun (radio, standart 6); dam olish/bayram kunlarini bosib belgilash (nomi bilan); "SLA hisoblanishi: 3 ish kuni, kun oxiri 18:00, Asia/Tashkent" ma'lumot paneli; misol: "Bugun yuborilgan dalil muddati: 15.12 18:00".

#### 4.11.7 Risk va anomaliya qoidalari `/settings/risk-rules`
Ikki jadval: **Risk signallari** (signal · chegara · vazn; jami 100 tekshiruvi; daraja chegaralari ≥60/35) va **Anomaliya qoidalari** (qoida · parametr · jiddiylik · yoqilgan).
"Oldindan ko'rish": o'zgartirilgan qoidalar bilan yuqori xavfli talabalar soni qanday o'zgaradi (taxminiy).

#### 4.11.8 Audit jurnali `/settings/audit`
Faqat o'qish. **U:** Vaqt · Foydalanuvchi (rollar) · Amal · Obyekt · ID · Fakultet · IP. **F:** foydalanuvchi, amal (guruhlangan: auth, rol, KPI, baholash, flag, integratsiya, sync, eksport, kontakt ko'rish), sana, obyekt.
Qator → drawer: oldin/keyin diff (redakt qilingan maydonlar "[yashirin]"). **E:** CSV (admin).

### 4.12 Anonim so'rovnoma `/s/[token]` (F3, login'siz, mobil birinchi)
```
┌──────────────────────────────┐
│ ◆ Tyutor ERP · So'rovnoma    │
│ Tyutoringiz faoliyatini      │
│ baholang                      │
│ 🔒 So'rovnoma anonim: javob   │
│ kim tomonidan berilgani       │
│ saqlanmaydi.                  │
│ Guruh: TR-21 · 8 savol · 2 daq│
│ ───────────────────────────  │
│ 3/8  ███░░░░░                 │
│ Tyutor muammolaringizga      │
│ o'z vaqtida yordam beradimi? │
│ ( ) 1 Umuman yo'q            │
│ ( ) 2                        │
│ ( ) 3                        │
│ (•) 4                        │
│ ( ) 5 To'liq                 │
│ [‹ Oldingi]      [Keyingi ›] │
└──────────────────────────────┘
```
- Holatlar: havola muddati o'tgan / limit tugagan — "Bu havola endi faol emas"; allaqachon ovoz bergan — "Siz bu so'rovnomada qatnashgansiz. Rahmat!";
  so'rovnoma yopiq; student OAuth talab qilinsa — "HEMIS talaba akkaunti bilan tasdiqlash" tugmasi (faqat bir martalik ovozni tekshirish uchun).
- Yakun: "Rahmat! Javobingiz qabul qilindi." (tyutor ismi ko'rsatilmaydi, natija ko'rsatilmaydi). Hech qanday analytics/uchinchi tomon skripti yo'q.

---

## 5. Asosiy oqimlar va murakkab komponentlar

### 5.1 Dalil hayot sikli — UI xaritasi (ARCHITECTURE §8.1)

| Holat | Tyutor ko'radi | Tyutor amali | Baholovchi ko'radi | Baholovchi amali | Bildirishnoma |
|---|---|---|---|---|---|
| `draft` | Qoralama | Tahrirlash, Topshirish, O'chirish⚑ | — | — | — |
| `submitted` | Yuborildi · "Muddat 18.12 18:00" | Qaytarib olish | Navbat "Yangi" | Olish | baholovchilarga: "Yangi dalil: …" (yig'ma, soatiga 1) |
| `in_review` | Ko'rib chiqilmoqda · {ism} | — | "Menda" | Tasdiqlash / Qaytarish / Rad / Qo'yib yuborish | — |
| `returned` | Qaytarildi ⚠ + izoh | Tuzatish → Qayta topshirish (urinish+1, yangi SLA) | "Qaytarilgan" (o'qish) | — | tyutorga: "Dalil qaytarildi: {mezon}" |
| `approved` | Tasdiqlandi · {ball} | — | "Tasdiqlangan" | Qayta ochish (faqat rais, sabab) | tyutorga: "Tasdiqlandi: {mezon} — {ball}" |
| `rejected` | Rad etildi + izoh | — (e'tiroz — rais orqali) | "Rad" | Qayta ochish (rais) | tyutorga: "Rad etildi: {mezon}" |

SLA eslatmalari: 2-ish kuni oxiri — baholovchiga "Ertaga muddat tugaydi: N dalil"; o'tganda — baholovchi + rais + admin "Muddati o'tgan: N dalil". Matnlarda doim
"avtomatik tasdiqlanmaydi" ma'nosi saqlanadi.

### 5.2 Mezon turiga qarab UI (tyutor / baholovchi)

| kind | Tyutor qatorida | Dalil formasi | Baholovchi inputi | "Hisob:" misoli |
|---|---|---|---|---|
| `auto_metric` | 🔄 qiymat + izoh, "E'tiroz" | yo'q (faqat dispute) | dispute: to'g'rilangan qiymat | "Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball → 12/12" |
| `range` | 🔄 yoki 📎 | manbaga qarab | — / qiymat | "Davomat 92% — [90, 95) oralig'i → 7/9" |
| `manual_scale` | ✎ "Baholovchi qo'yadi" | dinamik maydonlar | ball 0…max (qadam) yoki daraja radio | "Komissiya bahosi: 6/8 (izoh: …)" |
| `boolean` | 📎 bor/yo'q | fayl + maydonlar | Tasdiqlash = max | "Hisobot topshirildi → 5/5" |
| `quantity_capped` | 📎 miqdor | miqdor + ro'yxat + fayllar | tasdiqlangan miqdor | "4 tadbir × 1 = 4; chegara 7 → 4/7" |
| `survey` | 🔄 respondentlar | yo'q | yo'q | "O'rtacha 4.2/5, 18 respondent (36%) → 4.80/6" yoki "Kam javob 3/5 — ma'lumot yo'q" |
| `competitive` (B) | 🔄 o'rin | yo'q | yo'q | "O'rin 3/42 → 9.51/10" |

### 5.3 Davr va model holatining UI'ga ta'siri

| Davr | Tyutor | Baholovchi | Admin |
|---|---|---|---|
| `draft` | ko'rinmaydi | ko'rinmaydi | tahrirlash, qatnashuvchilar, Ochish |
| `open` | dalil to'ldirish/topshirish; banner muddat bilan | navbat ishlaydi | versiya/og'irlik o'zgartirish **bloklangan** |
| `review` | faqat `returned` tuzatish; banner "muddat tugadi" | navbat ishlaydi | ko'rish |
| `closed` | faqat o'qish; natija "Yakuniy" | faqat o'qish | rag'bat tasdiqlash, hisobotlar |
| `archived` | Tarix tabida | — | o'qish |

### 5.4 "Tyutor KPI tahlili" drawer (F3 `components/kpi/KpiAnalysisPanel`, D-35)
Kirish: `/dashboard/tutor-kpi`, `/kpi/results`, `/kpi/rating`, `/tutors/[id]?tab=kpi` qatori (720 px drawer, URL `?tutor=<id>&periodId=`); tyutorning o'zi — `/kpi/my?tab=result` (to'liq sahifa, bir xil komponent).
Manba: `GET /api/v1/kpi/results/:tutorId?periodId` (to'liq `KpiResult`). Model-agnostik: bloklar/mezonlar/shkala natijadan chiziladi (656 ham, 501 ham).

```
┌ Tyutor KPI tahlili ───────────────────────────────────── 2026 1-chorak · VM 656 v3 · Oraliq ─ ✕ ┐
│ (DK)  Karimova Dilnoza Karimovna                                         ╭──────╮               │
│       Tarix fakulteti                                                    │ 79.72│  Samarali     │
│  [Katta o'qituvchi] [Staj 6 yil] [132 talaba] [koef 1.00] [Reyting #3]   │ /100 │               │
│                                                                          ╰──────╯               │
│  Shkala: ▕ qoniqarsiz <50 ▏ qoniqarli 50–69 ▏ samarali 70–84 ◆ ▏ yuqori 85–100 ▏                 │
│  Hisob zanjiri:  xom A 79.72 → yuklama koef ×1.00 → cap 100 → A 79.72   (B yo'q → Jami 79.72)   │
├ Chegaraviy talablar ─────────────────────────────────────────────────────────────────────────────┤
│  ✓ Og'ir huquqbuzarlik yo'q                                                                     │
│  ✓ Tashrif qamrovi > 10% (84%)                                                                  │
├ 1. Qamrov, ma'naviyat darslari, talabalar bahosi ─── Avtomatik ─────────────────── 21.40 / 25 ─┤
│  1.1 Tashrif qamrovi          ████████████ 12.00/12                                             │
│      Hisob: Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball                           │
│  1.2 Ma'naviyat darslari      ████████░░░░  5.60/7                                              │
│      Hisob: 8/10 dars o'tkazilgan (80%)                                                         │
│  1.3 Talabalar so'rovi        ███████░░░░░  3.80/6                                              │
│      Hisob: O'rtacha 3.5/5, 41 respondent (31%)                                                 │
├ 3. Ijtimoiy-psixologik muhit ─── Baholovchi: Rahbariyat ──────────────────────── 12.50 / 20 ────┤
│  3.2 Tadbir va tashriflar     ████░░░  4.00/7   ✓ tasdiqlangan (Rahimov A., 14.12)  [Dalil ↗]   │
│  3.3 Yillik hisobot           ░░░░░░░  —/5      ⏳ kutilmoqda (yillik)                          │
│  …                                                                                              │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ [Dalillar ro'yxati]  [⇩ PDF]  [⚑ Flag taklif qilish]                     Dvigatel 1.2 · hash a1b2 │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **Sarlavha:** avatar (HEMIS rasm yoki bosh harflar), F.I.O, fakultet; nishonlar: lavozim, staj, talabalar soni, koef (≠1 bo'lsa warning rangida "×0.95"), reyting o'rni.
- **Aylana KPI:** A (yoki Jami, B bo'lsa ikkala qiymat yonma-yon: "A 79.72 · B 68.00 · Jami 76.20"), toifa nishoni; `category_forced` — aylana atrofi danger, matn
  "Qoniqarsiz — chegaraviy talab buzildi: tashrif qamrovi 8% (≤10%)" va ball baribir ko'rsatiladi. `overflow` — "+10.70 chegaradan ortiq" kichik matn. `not_evaluated` — aylana bo'sh, "Baholanmagan".
- **Hisob zanjiri:** har modifikator `before → after` (masalan 501: "87.00 → ×1.10 me'yordan ortiq → 95.70 → +15 g'olib → 110.70 → cap 100 → 100.00 → ×0.90 soxta ma'lumot → 90.00").
- **Blok kartalari:** nomi, baholovchi (rol yoki "Avtomatik"), ball/max, progress; mezonlar: kod, nomi, progress bar (ball/max), ball, manba nishoni
  (🔄 avto / ✓ tasdiqlangan {kim, qachon} / ✎ qo'lda tuzatilgan / ⏳ kutilmoqda / ∅ ma'lumot yo'q) + **"Hisob:"** izohi (doim ko'rinadi, 2 qatordan oshsa "ko'proq").
  Mezon bosilsa — dalil drawer'i (ruxsat bo'lsa) yoki mezon tavsifi popover.
- **Flaglar:** tasdiqlangan flaglar alohida qatorda (danger/success), taklif qilinganlar — warning "Rais tasdig'ini kutmoqda (natijaga hali ta'sir qilmaydi)".
- **Holatlar:** yuklanmoqda — skelet (aylana + 5 blok); natija yo'q — "Bu davr uchun natija hisoblanmagan"; scope tashqarisi — 404 drawer ichida; provisional — sarlavhada "Oraliq".
- **Tyutor uchun farq:** flag tugmasi yo'q; boshqa tyutorlar reytingi ko'rsatilmaydi (faqat o'z o'rni, flag bo'lsa); "Dalillar ro'yxati" → `/kpi/my`.
- **A11y:** progress barlarda `aria-valuenow`, aylana yonida matnli qiymat; rang — yagona belgi emas.
- **M:** to'liq ekran; bloklar akkordeon (ochiq — eng past foizli blok).

### 5.5 Bildirishnomalar katalogi (matnlar)

| Hodisa | Kimga | Matn | Havola |
|---|---|---|---|
| Davr ochildi | tyutorlar | "KPI {davr} ochildi. Dalillarni {sana} gacha topshiring." | `/kpi/my` |
| Muddat yaqin (3 kun / 1 kun) | to'ldirmagan tyutorlar | "Topshirishga {N} kun qoldi: {k} mezon to'ldirilmagan." | `/kpi/my?filter=action` |
| Dalil qaytarildi / tasdiqlandi / rad | tyutor | §5.1 | `/kpi/my?submission=` |
| Yangi dalillar | baholovchilar | "Navbatda {N} ta yangi dalil" | `/kpi/review` |
| SLA ertaga / o'tdi | baholovchi (+rais, admin) | "Ertaga muddat tugaydi: {N}" / "Muddati o'tgan: {N} dalil" | `/kpi/review?sla=overdue` |
| Flag taklifi | rais | "{ism} uchun flag taklif qilindi: {tur}" | `/kpi/review/flags` |
| Yangi pending foydalanuvchi | admin | "{F.I.O} tizimga kirdi va rol kutmoqda" | `/settings/users?status=pending` |
| Rol berildi | foydalanuvchi | "Sizga '{rol}' roli berildi" | `/` |
| Sinxron xatosi / kalit noto'g'ri / 429 | admin | "HEMIS sinxronlash xatosi: {resurs}" / "HEMIS API kaliti noto'g'ri" / "HEMIS limiti: 60 s pauza" | `/settings/sync`, `/settings/integrations` |
| Hisobot tayyor | so'ragan | "Hisobot tayyor: {nomi}" | `/reports` |
| Natija yakunlandi | tyutor | "{davr} natijangiz: {A} — {toifa}" | `/kpi/my?tab=result` |

---

## 6. Komponentlar (F1 — `components/ui`, `components/shell`; F2/F3 — domen kompozitlari)

Nomlar va props — **DESIGN.md §7** (yagona manba, D-47). Bu yerda faqat UX vazifasi va egasi.

| Komponent (DESIGN nomi) | Egasi | Vazifa |
|---|---|---|
| `AppShell`, `Sidebar` (`nav.ts`, `perm` bo'yicha), `Topbar`, `PeriodPicker`, `Banner`, `NotificationBell`, `UserMenu`, `DataFreshness`, `CommandPalette` | F1 | qobiq §1.1 |
| `PageHeader`, `Toolbar`, `FilterBar`, `FilterChips`, `SearchInput`, `DataTable` (sort, `bulkActions`, `Pagination` 50/100/200, sticky birinchi ustun, mobil karta rejimi, eksport) | F1 | §3.1 ("ListPage" — alohida komponent emas, shu bloklar tartibi) |
| `StatCard`, `StatGrid`, `ChartCard` + `Donut`, `BarChart` (histogramma ham), `LineChart`/`AreaChart`, `Heatmap`, `Legend`, `KpiScaleBar` (toifa shkalasi), `KpiRing`, `Progress`, `ZoneValue` (qamrov/risk katagi), `StatusPill` (barcha holat nishonlari, `risk` domeni ham), `KpiCategoryBadge`, `SlaIndicator` | F1 (D1 spes.) | vizual birliklar |
| `Drawer` (560/720/full, URL holati — sahifa darajasida), `Modal`, `ConfirmDialog` (danger, izoh majburiy), `Toast`, `Alert`, `EmptyState` (`variant: empty\|no-results\|forbidden\|error\|disabled` — 403/404/xato sahifalari ham shu), `Skeleton*` | F1 | §3.2–3.3 |
| `FileUpload` (drag&drop, kamera, progress, scan holati, dublikat ogohlantirishi), `FilePreview` | F1 | §4.9.2, §4.9.3 |
| `FieldRow`/`FormSection`/`FormActions` + `FormRenderer` (`fields_schema` → forma, `visible_if`, repeater, picker'lar — Sprint 2) | F1 | §4.9.2 |
| `FieldBuilder` (konstruktor uchun forma quruvchi) | F3 | §4.9.7 |
| `Stepper` (dalil marshruti, davr bosqichlari), `Timeline` (dalil tarixi, audit) | F1 | §4.9.2, §4.9.9, §4.11.8 |
| `CriterionRow` ("Hisob:" bilan), `BlockScoreCard`, `ThresholdList` | F1 (DESIGN §7.2–7.3) | §5.4 bloklari |
| `KpiAnalysisPanel`, `ModifierChain` | F3 (`components/kpi`) | §5.4 (F2 dashboardda qayta ishlatadi, D-35) |
| `ReviewBoard`, `ReviewCard`, `ReviewDrawer` (dalil `FilePreview` + baholash paneli) | F3 | §4.9.3 |
| `CriterionEditor` (`RangeTableEditor`, `ThresholdEditor`, `QuantityEditor`, `LevelsEditor`, `SurveyEditor`), `ModelTree`, `ValidationPanel`, `SimulateModal`, `PublishModal` | F3 | §4.9.7 |
| `PeriodStepper` (`Stepper` asosida), `PeriodCloseChecklist`, `WeightSetForm` (`Slider`) | F3 | §4.9.8–4.9.9 |
| `SecretField` (faqat yoziladi, hint), `CopyField` (callback) | F1 (ui), F3 ishlatadi | §4.11.2 |
| `VisitForm` (geolokatsiya), `StudentPassport` | F2 | §4.4, §4.6 |

## 7. Ochiq UX masalalari — Q qarorlari (2026-12-10)
1. `/help` — tasdiqlandi: statik sahifa, F1, `src/app/(app)/help` (D-43).
2. `/kpi/models/weights` (F3), `/me`, `/me/students`, `/me/tasks` (F2), anomaliyalar — `/settings/sync` "Anomaliyalar" tabi — tasdiqlandi (D-43).
3. Tanlov hakamlari — alohida rol emas: `contest_members` (`organizer|jury`) + `kpi.contest.read`; tyutor arizasi — `kpi.contest.apply` (D-45).
4. Domen/dev ziddiyati — yopildi: prod taklifi `tyutor.nsuni.uz` (BRIEF), dev faqat `http://127.0.0.1:3200` (ARCHITECTURE §0 v1.1, D-48).
5. Kirill (Ўзб) — Sprint 3; matnlar Sprint 0 dan `ui/strings.ts` kalitlarida (o'zgarishsiz).
6. Ochiq: choropleth xarita spetsifikatsiyasi (D1, Sprint 3 oldidan — ISSUES I-22); e'lonlar (announcements) boshqaruv ekrani (D2, Sprint 3 — ISSUES I-23).
