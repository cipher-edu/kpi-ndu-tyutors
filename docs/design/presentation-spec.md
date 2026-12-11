# /presentation — dizayn spek (v3, "executive keynote")

> Holat: TAKLIF · muallif: dizayn sharhi (2026-12-11) · ijrochi: `src/components/presentation/**`
> Asos: joriy holat skrinshotlari (11 slayd, 1920×1080 va 1440×900). Bu hujjat kodni almashtirmaydi — vizual qatlam uchun yagona manba.

---

## 0. Joriy holat — qisqa tashxis

| # | Slayd | Asosiy muammo | 5 soniya testi |
|---|---|---|---|
| 1 | Titul | Sarlavha mavzu nomi, xulosa emas; 6 ta teng og'irlikdagi kartochka — ko'z qayerga qarashni bilmaydi; "KPI —" bo'sh kartochka birinchi slaydda | ✗ |
| 2 | Kontingent | 3 ustun × 5 grafik (bar + stacked + 3 donut) = dashboard, slayd emas; jins uchun pushti/ko'k stereotipi; 3 ta donut markazida bir xil "17 070" takrori | ✗ |
| 3 | Tyutorlar | Eng muhim fakt (55,5% talaba tyutorsiz) 4-kartochkada kichik; 3 panel teng og'irlikda; guruh nomlari ("SIRTQI 2022-2023-o`quv yili PEDAGOGIKA 3…") kesilgan | ✗ |
| 4 | Davomat | Barcha barlar 91–97% (0–100 o'qda) — farq ko'rinmaydi; "Top-10 guruh" hammasi 100% — ma'lumot bermaydi; prev-marker (ingichka chiziq) deyarli ko'rinmaydi | ✗ |
| 5 | Akademik | Uch xil rang semantikasi bitta slaydda (yashil/sariq/qizil + binafsha GPA); GPA barlari 4,01–4,29 (0–5 o'qda) — farq yo'q; "1-kurs kam ma'lumot (10)" shovqin | ✗ |
| 6 | Kontrakt | Asosiy xulosa (62,5% to'lanmagan) ko'rsatilmagan — faqat "37,5% to'langan" qizil chegara bilan; fakultet yorliqlari 3 qatorga o'ralgan; "mln" har qatorda takror | ✗ |
| 7 | Tashriflar | 1 ta tashrif uchun butun slayd (donut 100%, 1 bar) — bo'sh slayd; normaga oid ogohlantirish banner | ✗ |
| 8 | KPI | 4 ta "—" kartochka + 2 ta bo'sh panel; line chart KPI yo'q bo'lsa ham 3 seriyali legend ko'rsatadi | ✗ |
| 9 | Peshqadamlar | KATTA HARFLI F.I.Sh. o'qilmaydi; podium + ro'yxat aralash; pastki 30% bo'sh | ~ |
| 10 | E'tiborli jihatlar | Matn devori: 7 ta bir xil kartochka, ierarxiya yo'q; slayd 4 bilan ziddiyat ("eng past — San'at va sport 91,6%" vs "Iqtisod 91,6%") | ✗ |
| 11 | E'tibor talab | Eng kuchli slayd, lekin 5 qizil/sariq qator teng; "nima qilish kerak" (harakat) yo'q | ~ |

Umumiy (barcha slaydlarda):
- **Kanvas 1280×720** va brauzer "xromi" (filtr paneli + footer ≈ 130 px) — 1920 ekranda slayd 86% kenglikda, kulrang ramkada. Prezentatsiya emas, "sahifa ichidagi rasm".
- Yorliqlar 11–13 px (kanvasda) → proyektorda 3 m dan o'qilmaydi.
- Har slaydda 3 ustun + 4–5 KPI kartochka = bir xil "dashboard" shabloni; ritm yo'q, har slayd bir xil ko'rinadi.
- Sarlavhalar — bo'lim nomi ("Talabalar davomati"), xulosa emas.
- Rang ma'nosi slaydlararo o'zgaradi (to'q sariq = qarz, ko'k = yuklama, binafsha = GPA, yashil = davomat).
- Bo'sh ma'lumot holatlari ("—", "hisoblanmagan") bosh sahnada — rahbarga "tizim ishlamayapti" signalini beradi.
- Joriy rewrite (`theme.ts`) palitrasida `#818CF8` va `#A78BFA` protanopiyada ΔE ≈ 1,9 (farqlanmaydi); `subtle #64748B` matni fon ustida 3,98:1 (< 4,5).

---

## 1. Tamoyillar

1. **1 slayd = 1 xabar.** Har slayd bitta savolga javob beradi. Ikkinchi savol → keyingi slayd yoki ilova (hisobot rejimi).
2. **Headline = xulosa, bo'lim nomi emas.** Formula: `<Asosiy raqam> — <ma'nosi/taqqoslash>`.
   - ✗ "Kontrakt to'lovlari va qarzdorlik" → ✓ "Kontrakt qarzi 88,4 mlrd so'm — 62,5% hali to'lanmagan"
   - Bo'lim nomi faqat eyebrow (kichik, ustida).
3. **Bitta "qahramon" raqam yoki bitta "qahramon" grafik** — slayd maydonining ≥ 50%. Qolganlar — qo'llab-quvvatlovchi (≤ 3 ta).
4. **Rang = ma'no.** Neytral kulrang — standart. Rang faqat (a) fakultet identifikatori yoki (b) holat (yaxshi/ogoh/xavf) yoki (c) "fokus" elementi uchun. Bitta grafikda (a) va (b) aralashmaydi.
5. **To'g'ridan-to'g'ri yorliq (direct labeling).** Legend'siz o'qilishi kerak; legend faqat ≥ 3 seriyali chiziq grafikda va baribir seriya oxirida yorliq.
6. **Farqni ko'rsat, o'qni emas.** Agar qiymatlar tor diapazonda (davomat 91–97%) — o'qni kesish (dot plot / lollipop, aniq "o'q 85% dan" belgisi) yoki farqni (p.p.) chizish.
7. **Bo'sh ma'lumot — sahnada emas.** "Hisoblanmagan" ma'lumotli slayd yashiriladi va oxirgi "Ma'lumot holati" slaydiga 1 qator bo'lib tushadi.
8. **3 metr testi:** eng kichik matn 1920 kanvasda ≥ 20 px (yorliqlar), asosiy matn ≥ 28 px.
9. **Izchillik > xilma-xillik:** 5 ta layout arxetipi (§4) dan tashqari layout yo'q.

---

## 2. Tokenlar (doimiy qorong'i sahna)

Taqdimot — har doim qorong'i (proyektor, katta ekran); ilova mavzusidan mustaqil. Chop etish uchun alohida yorug' xarita (§8).

### 2.1 Yuzalar va matn

| Token | Hex | Izoh / kontrast (bg ustida) |
|---|---|---|
| `bg` | `#0A0F1C` | sahna foni |
| `bg-vignette` | `radial-gradient(1400px 800px at 15% -10%, #14203A 0%, transparent 60%)` | yagona ruxsat etilgan gradient, juda yumshoq |
| `surface` | `#111827` | panel (kerak bo'lsa; ko'p slaydlarda panelsiz) |
| `surface-2` | `#162033` | hover, tanlangan qator, tooltip |
| `border` | `#1F2A3D` | panel chegarasi 1 px |
| `border-strong` | `#2C3A52` | ajratgich, o'q chizig'i |
| `grid` | `rgba(255,255,255,0.06)` | gridline |
| `track` | `rgba(255,255,255,0.07)` | bar/gauge treki |
| `text-1` | `#F5F7FB` | 17,8:1 — headline, qahramon raqam |
| `text-2` | `#AEB8CC` | 9,6:1 — tana matni, yorliqlar |
| `text-3` | `#7D889F` | 5,4:1 — izoh, manba, o'q yorlig'i (eng past ruxsat etilgan matn rangi) |
| `text-off` | `#56607A` | 3,0:1 — FAQAT dekor (o'chirilgan nuqta, gridline yorlig'i emas) |

### 2.2 Aksent va semantika

| Token | Hex | Kontrast | Qo'llanish |
|---|---|---|---|
| `accent` | `#2DD4BF` (brend teal) | 10,3:1 | fokus element, progress, joriy slayd, "biz" |
| `accent-soft` | `rgba(45,212,191,0.14)` | — | fokus fon |
| `good` | `#34D399` | 9,9:1 | me'yorda |
| `warn` | `#FBBF24` | 11,5:1 | ogohlantirish |
| `bad` | `#FB7185` | 7,1:1 | xavf (qizil-pushti — qorong'i fonda `#EF4444` dan yumshoq va o'qiladi) |
| `info` | `#5EB1EF` | 8,2:1 | neytral izoh |
| `neutral-bar` | `#3B4A63` | — | kontekst barlari (fokusdan tashqari) |
| `prev` | `#7D889F` | — | oldingi davr markeri (chiziq 3 px yoki bo'sh doira) |

Semantik rang **hech qachon yolg'iz emas**: belgi (▲▼, ✓, !) yoki matn bilan birga.

### 2.3 Fakultetlar — kategorik palitra (7 + "boshqa")

Okabe-Ito asosida qorong'i fonga moslangan. Tekshiruv (CIELAB ΔE, eng yaqin juftlik): normal 35,1 · deuteranopiya 14,5 · protanopiya 16,5 · tritanopiya 11,7. Barchasi bg ustida ≥ 5,7:1.

| Slot | Hex | Nomi |
|---|---|---|
| F1 | `#5EB1EF` | osmon |
| F2 | `#E69F00` | qahrabo |
| F3 | `#2DBE8C` | zumrad |
| F4 | `#D98CC0` | orxideya |
| F5 | `#9F8CFF` | lavanda |
| F6 | `#F0E442` | limon |
| F7 | `#D0743F` | terrakota |
| Boshqa | `#7D889F` | kulrang |

Qoidalar:
- Slot fakultetga **barqaror** biriktiriladi (fakultet `id` bo'yicha alfavit/kod tartibi), filtr yoki saralash o'zgarsa ham rang o'zgarmaydi.
- Fakultet rangi — **identifikator** (nuqta 10 px, chip, chiziq), **holat emas**. Davomat/qarz kabi holat barlarida bar rangi = semantika yoki `neutral-bar`, fakultet rangi faqat yorliq oldidagi nuqtada.
- Fakultet palitrasi va semantika bitta grafikda aralashmaydi.

### 2.4 Jins

Pushti/ko'k stereotipidan voz kechamiz: `Ayol #F2B84B` (iliq), `Erkak #7AA2F7` (salqin). Faqat jins grafiklarida; fakultet palitrasi bilan bir slaydda birga ishlatilmaydi.

### 2.5 Ketma-ket va divergent shkalalar

- Ketma-ket (heatmap, teal, 5 qadam): `#0F2A2E` → `#12514F` → `#138A7E` → `#2DD4BF` → `#A7F3E4`. Katak ichidagi matn: 1–2 qadamda `text-1`, 4–5 qadamda `#0A0F1C`.
- Xavf ketma-ket (qarz ulushi): `#2A1A22` → `#5A2433` → `#9B3447` → `#E0566F` → `#FDA4AF`.
- Divergent (Δ p.p.): `#FB7185` ← `#2A3448` (0) → `#34D399`.

### 2.6 Tipografiya (1920×1080 kanvas, Inter, `font-feature-settings: "tnum" 1, "cv11" 1` barcha raqamlarda)

| Rol | px | weight | line-height | tracking | rang |
|---|---|---|---|---|---|
| Display (qahramon raqam) | 160 | 700 | 1.0 | −0.04em | text-1 yoki semantika |
| Hero raqam (titul KPI) | 96 | 700 | 1.0 | −0.03em | text-1 |
| H1 headline (xulosa) | 56 | 700 | 1.1 | −0.02em | text-1 (asosiy raqam `accent`/semantika bilan) |
| H2 panel sarlavhasi | 32 | 600 | 1.2 | −0.01em | text-1 |
| Stat raqam | 64 | 700 | 1.0 | −0.02em | text-1 |
| Body / yorliq | 28 | 500 | 1.35 | 0 | text-2 |
| Bar yorlig'i / qiymat | 24 | 500 / 600 | 1.3 | 0 | text-2 / text-1 |
| Eyebrow | 20 | 600 | 1 | +0.16em, UPPERCASE | accent |
| O'q / izoh / manba | 20 | 400 | 1.4 | 0 | text-3 |

- Minimal o'lcham: **20 px** (kanvasda; 1440 ekranda ≈ 15 px). 14 px dan kichik hech narsa hech qachon.
- Kanvas 1280×720 da qolinsa — barcha o'lchamlar × 0,667 (min 14 px).
- Raqam + birlik: birlik 50% o'lcham, weight 500, `text-2`, 0,15em oraliq ("88,4 mlrd so'm" → "88,4" katta, "mlrd so'm" kichik).
- F.I.Sh.: Title Case ("Farmonova Feruza"), KATTA HARF emas; slaydda familiya + ism (otasining ismi faqat tooltip/hisobotda).
- Raqam formati: minglik — ingichka bo'shliq (U+202F), kasr — vergul, minus — `−`.

### 2.7 Spacing, radius, soya

- Bazaviy qadam 8 px: `4, 8, 12, 16, 24, 32, 48, 64, 96, 128`.
- Panel ichki padding 32; panellar orasidagi gutter 32; headline → kontent 48.
- Radius: panel 20, chip 999, bar uchi 6 (faqat erkin uchida; bazada 0), tooltip 12.
- Soya: qorong'i sahnada soya ishlatilmaydi. Fokus glow: `0 0 0 1px rgba(45,212,191,.35), 0 0 32px rgba(45,212,191,.18)` — slaydda ko'pi bilan 1 ta element.
- Panellar: standartda **panelsiz** (to'g'ridan-to'g'ri sahnada). Panel faqat 2+ mustaqil blokni ajratish kerak bo'lganda; chegarali `surface`, glass/blur YO'Q.

---

## 3. Grid va safe-area

- Kanvas: **1920×1080** (mantiqiy), CSS `transform: scale()` bilan ekranga; to'liq ekranda letterbox foni = `bg` (kulrang emas).
- 12 ustun, ustun 112 px, gutter 32 px, chet maydon 120 px (1920 − 2×120 = 1680 = 12×112 + 11×32).
- Vertikal: yuqori 96, pastki 88 (footer chizig'i 1032 da), kontent zonasi 96–960.
- Safe-area (title-safe): 120/96 px — hech qanday matn chetga yaqinroq emas.
- Footer zonasi (y 992–1032): chapda manba (text-3, 20 px), o'ngda `07 / 12` (tnum).
- 1440×900 ekran: kanvas 1920×1080 × 0,75 = 1440×810, yuqori/pastda 45 px letterbox. Boshqaruv paneli kanvas USTIGA overlay (§7), joy egallamaydi.
- 1280×720: × 0,667; min matn 20 → 13,3 px — shuning uchun min 20 px qoidasi qat'iy.

```
x: 120                                                         1800
   ┌── c1 ─┬── c2 ─┬── … ──────────────────────────────┬── c12 ─┐   y 96
   │ EYEBROW (20)                                                │
   │ H1 Headline — xulosa (56, ≤ 2 qator, max 10 ustun)          │   y 96–230
   │                                                             │
   │ ┌──────────── kontent zonasi (y 278 – 960) ───────────────┐ │
   │ │                                                         │ │
   │ └─────────────────────────────────────────────────────────┘ │
   │ Manba · davr (20, text-3)                         07 / 12   │   y 1000
   └─────────────────────────────────────────────────────────────┘
```

---

## 4. Layout arxetiplari

| Kod | Nomi | Tuzilish |
|---|---|---|
| A | Hero raqam | chap 5 ustun: display raqam + 2 qatorli izoh; o'ng 7 ustun: 1 grafik |
| B | Hero grafik | headline + 12 ustunli bitta grafik + o'ng chetda ≤ 3 annotatsiya |
| C | Taqqoslash | 6 + 6 (butterfly yoki 2 ta bir xil o'qli grafik) |
| D | Ro'yxat/reyting | 7 ustun ro'yxat + 5 ustun fokus kartochka |
| E | Stat qatori | 3–4 stat (har biri 3–4 ustun) + ostida 1 grafik |

---

## 5. Slaydlar (12 ta)

Har slaydda: eyebrow (bo'lim) · H1 xulosa · kontent · footer. Raqamlar joriy ma'lumotdan misol.

### S1. Titul + "bir qarashda" (arxetip E)

Headline: `"<Davr>: <eng muhim ijobiy> va <eng muhim xavf>"` → *"2-chorak: davomat 93,8% (▲2,6 p.p.), lekin talabalarning 55,5% tyutorsiz"*

```
┌──────────────────────────────────────────────────────────────┐
│ RAHBARIYAT UCHUN · 2026/2027 · 2-CHORAK                       │
│ Tyutorlik faoliyati — 2-chorak                     (40, text-2)│
│ Davomat 93,8% ▲2,6 p.p., lekin talabalarning                  │
│ 55,5% tyutorsiz                                    (H1 56)     │
│                                                              │
│ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐          │
│ │ 17 070   │ │ 44,5%  ● │ │ 93,8%  ▲ │ │ 88,4 mlrd│          │
│ │ talaba   │ │ qamrov   │ │ davomat  │ │ qarz     │          │
│ │ 58 tyutor│ │ me'yor95%│ │ ~spark~  │ │ 62,5% ●  │          │
│ └──────────┘ └──────────┘ └──────────┘ └──────────┘          │
│ Universitet bo'yicha · 01.12.2026–28.02.2027       01 / 12    │
└──────────────────────────────────────────────────────────────┘
```
- 4 ta stat (6 emas), hero raqam 96 px. Ma'lumotsiz (KPI "—") stat titulda ko'rsatilmaydi.
- Holat nuqtasi 12 px (good/warn/bad) + matn.

### S2. Kontingent (arxetip A)

Headline: *"17 070 faol talaba — 78,7% qizlar, 61,6% kunduzgi"*
```
│ 17 070           │  Fakultetlar (gorizontal bar, saralangan)     │
│ (display 160)    │  ● Maktabgacha …   ███████████████ 3 476      │
│ faol talaba      │  ● Tillar          ██████████████  3 428      │
│                  │  …                                           │
│ Ayol 78,7% ▮▮▮▮▮▮▮▮▯▯ (100% stacked, 1 bar)                       │
│ Kunduzgi 61,6 · Sirtqi 18,9 · Kechki 12,4 · Boshqa 7,1 (1 bar)    │
│ Kontrakt 81,3% · Grant 18,7% (1 bar)                              │
```
- 3 ta donut → 3 ta **100% stacked bitta bar** (ingichka, 24 px, to'g'ridan-to'g'ri yorliq). Bir xil "17 070" takrorlanmaydi.
- Kurs × jins stacked ustunlar — hisobot rejimiga (ilova).

### S3. Tyutor qamrovi (arxetip A)

Headline: *"9 472 talaba (55,5%) tyutorsiz — 7 fakultetning hammasida qamrov 60% dan past"*
```
│ 55,5%  (bad, 160) │ Fakultetlar: qamrov % (bullet bar, me'yor 95%)   │
│ talaba tyutorsiz  │ ● Tillar        ██████████▏····|  56,9%  16 t.   │
│ 457 guruh         │ ● San'at        █████████▏·····|  53,0%  12 t.   │
│ 58 tyutor · o'rt. │ …                              ↑ me'yor 95%     │
│ 141 talaba/tyutor │ ● Tarix         ████▏··········|  22,5%   2 t.   │
```
- Bar = qamrov % (yaxshi yo'nalish o'ngga), vertikal me'yor chizig'i 95% (`text-3`, punktir), bar rangi semantik zona.
- Yuklama taqsimoti (histogram) — alohida S4 ga yoki ilova.

### S4. Tyutor yuklamasi (arxetip B)

Headline: *"O'rtacha yuklama 141 talaba — 6 tyutor me'yordan (180) oshgan"*
- Histogram 5 bin, me'yor zonasi (120–150) fonda `accent-soft` band, >180 bin `bad`, qolganlar `neutral-bar`. Bin ustida son (24 px).
- O'ng: "Eng ko'p tyutorsiz guruhlar" top-5 (D ro'yxat, nom kesilmasin — 2 qator ruxsat).

### S5. Davomat (arxetip B, dot plot)

Headline: *"Davomat 93,8% (▲2,6 p.p.) — fakultetlar orasidagi farq 5,5 p.p."*
```
          85%      90%       95%      100%
          ┊        ┊         ┊        ┊
Maktabg.  ┊        ┊     ○───────●    ┊  97,1  ▲1,8
Tarix     ┊        ┊     ○─────●      ┊  95,4  ▲3,0
…
Iqtisod   ┊      ○────●      ┊        ┊  91,6  ▲2,1
          └ o'q 85% dan boshlanadi (aniq belgi) ┘
```
- **Dumbbell / dot plot**: ○ oldingi chorak (`prev`), ● joriy (semantik zona), chiziq — o'zgarish yo'nalishi rangida. O'q 85–100% (kesilgan o'q yorlig'i bilan).
- Kurs/jins — o'ng chetda 2 ta mini-qator (sparkline yoki 6 nuqta), alohida panel emas.
- "Top-10 100%" ro'yxati olib tashlanadi; o'rniga "eng past 5 guruh" S11 ga.

### S6. Akademik (arxetip E)

Headline: *"1 865 akademik qarzdor (15,5%) — Tabiiy fanlarda har to'rtinchi talaba"*
- Chap: stat 1 865 (bad), 4,13 o'rtacha GPA, 226 talaba GPA < 3.
- O'ng: **heatmap fakultet × kurs** (qarz ulushi, xavf shkala §2.5). Katakda % (20 px). n < 30 katak — diagonal shtrix, raqamsiz.
- GPA bari olib tashlanadi (4,01–4,29 — farq yo'q); GPA = 1 raqam.

### S7. Kontrakt (arxetip A + B)

Headline: *"Kontrakt qarzi 88,4 mlrd so'm — 62,5% hali to'lanmagan"*
```
│  62,5%   (gauge 270°, bad, Ø 360) │ Fakultetlar: qarz, mlrd so'm         │
│  to'lanmagan                      │ ● Maktabgacha ██████████████ 18,2    │
│  88,4 mlrd · 12 271 qarzdor       │ ● San'at      █████████████  17,4    │
│  o'rtacha 7,2 mln / talaba        │ …   (yonida: to'lov % mini-bar)      │
```
- Birlik bir marta panel sarlavhasida ("mlrd so'm"); qatorlarda faqat raqam (18,2).
- Fakultet yorlig'i bir qatorda (qisqa nom, §6.7), "2 758 qarzdor · to'lov 41,3%" — o'ng ustun, alohida.
- Kurs bo'yicha qarz — ilova.

### S8. Tashriflar (shartli)

- Agar `visits.count < 10` yoki norma belgilanmagan → **slayd yashiriladi**; fakt S12 "Ma'lumot holati"ga 1 qator.
- Aks holda (arxetip E): headline *"Tashrif normasi 72% bajarildi — 9 tyutor 50% dan past"*; fakultetlar bo'yicha bullet bar (me'yor 100%).

### S9. KPI (shartli)

- `kpi.evaluated === 0` → slayd yashiriladi (4 ta "—" ko'rsatilmaydi).
- Aks holda: headline *"KPI o'rtacha 78,4 ball (▲3,1) — 5 fakultetdan 2 tasi 70 dan past"*; fakultetlar lollipop (0–100, me'yor chizig'i) + toifalar 100% stacked bar. Chorak dinamikasi — faqat ≥ 3 nuqta bo'lsa (2 nuqta = chiziq emas, delta raqam).

### S10. Peshqadamlar (arxetip D)

Headline: *"Yetakchi: Maktabgacha va boshlang'ich ta'lim (95,4) va tyutor F. Farmonova (73,2)"*
- Chap 6 ustun: fakultet reytingi — 7 qator lollipop (top-3 `accent`, qolgan `neutral-bar`), o'rin raqami 32 px.
- O'ng 6 ustun: top-5 tyutor (10 emas), Title Case, fakultet nuqtasi + qisqa fakultet nomi, ball tnum o'ngda. #1 — fokus glow.
- Podium (2-1-3 kartochkalar) — ishlatilmaydi.
- Izoh bir qatorda: "Kompozit indeks (KPI hisoblanmagan): tashrif, davomat, GPA, qarz".

### S11. E'tibor talab qiladi (arxetip D)

Headline: *"5 ta masala qaror talab qiladi"*
```
│ 1  9 472 talaba tyutorsiz            55,5%  ▸ 30 tyutor kerak  │
│ 2  Akademik qarz — Tabiiy fanlar     25,4%  ▸ …                │
│ 3  Kontrakt qarzi                88,4 mlrd  ▸ …                │
│ 4  Yuklama > 180                   6 tyutor ▸ …                │
│ 5  Qizil zona                     10 talaba ▸ San'at (5)       │
```
- Raqamlangan qatorlar (64 px balandlik): №, masala (28 px text-1), raqam (40 px semantik, tnum, o'ng tekis), "keyingi qadam" (text-3). Ikon + rangli chap chegara emas — raqam rangi + belgi.
- Eng past davomatli guruhlar — o'ng mini-jadval (5 qator) yoki ilova.

### S12. Ijobiy jihatlar + ma'lumot holati (arxetip C)

Headline: *"3 ta ijobiy siljish"* (chap) / "Ma'lumot holati" (o'ng, text-2)
- Chap: ≤ 4 ijobiy fakt, har biri: raqam (48 px `good`) + 1 qator izoh. Takror yo'q (S5 da aytilgan davomat bu yerda faqat bitta qator).
- O'ng: manbalar ro'yxati — ✓ sinxronlangan (vaqt), ○ yo'q ("KPI hali hisoblanmagan", "tashrif normasi belgilanmagan").
- Ma'lumot ziddiyati qoidasi: tenglik holatida ("eng past" ikki fakultet 91,6%) — ikkalasini ham nomlash yoki bir xil tie-break (S5 va S12 bitta manbadan).

---

## 6. Grafik spek

Umumiy:
- O'q chizig'i: faqat bazaviy (0) chiziq, 1 px `border-strong`. Boshqa o'q chiziqlari yo'q.
- Gridline: ≤ 4 ta, 1 px `grid`, punktirsiz. Bar grafiklarda qiymat yorlig'i bor bo'lsa — gridline va o'q yorliqlari YO'Q.
- Yorliq: kategoriya chapda o'ng tekislangan, qiymat bar oxirida (+12 px) yoki bar ichida (bar uzun bo'lsa, `#0A0F1C`). 24 px, tnum.
- Tartib: har doim qiymat bo'yicha kamayish (kurs/vaqt — tabiiy tartib).
- Tooltip (faqat hisobot rejimida): `surface-2`, radius 12, 20 px, ko'rsatish 120 ms.
- Animatsiya: kirish — 600 ms `cubic-bezier(0.22, 1, 0.36, 1)` (easeOutQuint); elementlararo stagger 40 ms (max 8 element, keyin bir vaqtda); raqam count-up 800 ms, xuddi shu easing. `prefers-reduced-motion` → 0 ms, raqamlar darhol yakuniy. Chop etishda animatsiya yo'q. Har slaydga kirganda faqat 1 marta.

| Grafik | Qachon | Spek |
|---|---|---|
| **Gorizontal bar** | kategoriya taqqoslash (≤ 8) | bar 28 px, oraliq 20 px, trek `track` (faqat % uchun, 0–100 da), uchi radius 6. Kategoriya > 8 → top-7 + "Boshqa". Animatsiya: `scaleX` 0→1 chapdan. |
| **Bullet bar** | qiymat vs me'yor | bar 24 px; me'yor — vertikal chiziq 3 px × 40 px `text-2` + yorliq "me'yor 95%" faqat 1-qatorda. Zona fonlari ishlatilmaydi (ortiqcha). |
| **Dot / dumbbell** | tor diapazon, oldingi vs joriy | nuqta Ø 18 (joriy, to'liq) / Ø 14 (oldingi, 3 px kontur `prev`); bog'lovchi 4 px. O'q kesilgan bo'lsa chap chetda "≈" belgisi + "85% dan". |
| **Lollipop** | reyting | chiziq 3 px `neutral-bar`, bosh Ø 20; top-3 `accent`. |
| **100% stacked bar** (donut o'rniga) | tarkib (2–5 qism) | balandlik 32 px, segmentlar orasida 2 px `bg` bo'shliq; yorliq segment ostida (nom + %), segment < 6% bo'lsa yorliq tashqarida guruhlanadi. |
| **Donut** | faqat 1 ta, 2 qismli ulush, markazda qahramon raqam bo'lsa | ichki radius 78%, uchlari to'g'ri (round emas), boshlanish 12:00, soat yo'nalishi. Bir slaydda ≤ 1. |
| **Gauge** | bitta % (to'langan/to'lanmagan, qamrov) | 270° yoy, qalinlik 28 px, trek `track`, qiymat semantik; me'yor — yoyga perpendikulyar 4 px chiziq; markazda display raqam. Animatsiya: yoy 900 ms. |
| **Butterfly** | 2 guruh (ayol/erkak, A/B fakultet) bir xil kategoriyalar bo'yicha | markaziy o'q 120 px yorliq ustuni; ikki tomon bir xil shkala (MAX umumiy); rang §2.4; qiymat tashqi uchda. |
| **Heatmap** | fakultet × kurs | katak 96×64, oraliq 4 px, radius 6; ketma-ket shkala §2.5; matn ichida; n < 30 → shtrix `repeating-linear-gradient(135deg, #2C3A52 0 2px, transparent 2px 8px)`, matn "n<30". Ostida 5 qadamli shkala-legend (yagona ruxsat etilgan legend). |
| **Sparkline** | stat ostida trend | 160×40, chiziq 2,5 px `text-2`, oxirgi nuqta Ø 8 `accent` + qiymat; o'q/grid yo'q; ≥ 3 nuqta bo'lmasa chizilmaydi. |
| **Chiziq (line)** | ≥ 3 davr dinamikasi | chiziq 3 px, nuqta Ø 10 faqat oxirgisi; seriya oxirida yorliq; y-o'q 3 gridline; x yorliqlari qisqa ("1-ch", "2-ch"). |
| **Histogram** | yuklama taqsimoti | ustun kengligi 80%, oraliq 20%; me'yor diapazoni fonda `accent-soft` band; ustun ustida son. |

### 6.7 Fakultet nomlari

Slaydda qisqa nom (≤ 18 belgi): "Maktabgacha ta'lim", "Tillar", "San'at va sport", "Tabiiy fanlar", "Aniq fanlar", "Tarix", "Iqtisod". To'liq nom — tooltip / hisobot / jadval muqobilida. Yorliq ustuni kengligi 300 px, bir qator.

---

## 7. Navigatsiya, boshqaruv, o'tishlar

- **Taqdimot rejimi = to'liq sahna.** Filtr paneli va eksport tugmalari slayd ustida doimiy turmaydi.
- **Boshqaruv paneli (overlay):** pastda markazda, `surface` 85% + 1 px `border`, radius 999, balandlik 56; tarkibi: ‹ · `07 / 12` · › · ⏯ auto · ⛶ to'liq ekran · ⚙ filtrlar. 2,5 s sichqoncha harakatsizligida yashirinadi (opacity 200 ms), harakat/klaviaturada qaytadi.
- **Filtrlar:** ⚙ → o'ng tomondan drawer (480 px). Joriy doira (davr · fakultet · kurs · jins) har slayd footerida text-3 bilan.
- **Progress:** kanvasning eng pastida 3 px chiziq `accent` (12 segment, joriy to'liq).
- **Klaviatura:** → ← Space PgUp/PgDn Home End; F — to'liq ekran; P — auto-play; G — slayd tanlash (thumbnail grid 4×3); Esc — overlay/hisobot; 1–9 — slaydga o'tish.
- **Slayd o'tishi:** cross-fade 280 ms + kontent 16 px yuqoriga siljish, `cubic-bezier(0.22,1,0.36,1)`. Slaydlararo slide/zoom/3D yo'q. Reduced-motion: darhol.
- **Auto-play:** standart 12 s/slayd (sozlanadi 8/12/20), progress segmenti to'lib boradi; hover yoki klaviatura bosilsa pauza; oxirida to'xtaydi (loop yo'q).
- **URL:** `?mode=slides&slide=5` saqlanadi; yashirilgan (shartli) slaydlar raqamlashga kirmaydi.
- **Hisobot rejimi:** xuddi shu slaydlar vertikal, 1920 kanvas kenglikka masshtablanadi (alohida responsive layout emas) + har slayd ostida yig'iladigan "Jadval" (ilova ma'lumotlari: kurs × jins, kurs bo'yicha qarz, top guruhlar).

---

## 8. Chop etish / PDF

- `@page { size: 338.67mm 190.5mm; margin: 0 }` (16:9, 1920×1080 @ 144 dpi ekvivalent) — A4 landscape emas (16:9 ni buzadi).
- Chop etish mavzusi: yorug' xarita — bg `#FFFFFF`, text-1 `#0B1220`, text-2 `#3B4862`, text-3 `#5B6780`, grid `#E5E9F0`; semantik: good `#0E8A5F`, warn `#B27700`, bad `#C8324B`; fakultet palitrasi o'zgarmaydi, faqat F6 limon → `#B8A800` (oqda o'qilishi uchun).
- Har slayd = 1 sahifa, `break-after: page`; overlay, tooltip, animatsiya yo'q; footer (manba + sahifa) majburiy.
- Ilova jadvallari PDF oxirida alohida sahifalar.

---

## 9. QILMANG

1. 3D, perspektiva, soyali/bo'rtma grafiklar.
2. Gradient bar/ustunlar, neon glow (fokusdan tashqari), glassmorphism/blur panellar.
3. Kanvasda 20 px dan (yoki har qanday holatda 14 px dan) kichik matn.
4. Legend'ga bog'liq grafik — to'g'ridan-to'g'ri yorliq qo'ying.
5. Bir slaydda > 1 donut; pie chart; 2 qismdan ko'p bo'lsa donut.
6. 0–100 o'qda 90–100 oralig'idagi qiymatlar (farq ko'rinmaydi) — dot plot / kesilgan o'q.
7. Bir slaydda > 3 grafik yoki > 4 stat kartochka.
8. "—", "hisoblanmagan", bo'sh panel bosh sahnada — slaydni yashiring.
9. Rang yagona ma'no tashuvchisi (belgi/matnsiz qizil/yashil).
10. Pushti/ko'k jins stereotipi.
11. KATTA HARFLI ism-familiyalar; kesilgan (…) guruh nomlari bosh ma'lumot sifatida.
12. Har qatorda birlik takrori ("mln", "talaba") — birlik sarlavhada.
13. Bo'lim nomi headline sifatida ("Talabalar davomati").
14. Bir xil faktni 2+ slaydda takrorlash (93,8% davomat 4 joyda).
15. Ma'nosiz reyting (hammasi 100% bo'lgan top-10).
16. Kulrang letterbox va brauzer xromi taqdimot sahnasida.
17. Chap chegarali rangli "alert" kartochkalar devori.
18. Animatsiya > 900 ms, bounce/elastic easing, har navbatda qayta animatsiya.

---

## 10. Qabul mezonlari

- [ ] Har slayd H1 da raqam bor va u slaydning asosiy grafigi bilan bir xil.
- [ ] 1920×1080 va 1440×900 da hech qanday matn < 14 px (ekran pikselida).
- [ ] Barcha matn ≥ 4,5:1 (text-3 gacha), grafik elementlar ≥ 3:1 fon bilan.
- [ ] Fakultet rangi barcha slaydlarda bir xil.
- [ ] Ma'lumotsiz bo'lim slaydi yashirilgan, S12 da qayd etilgan.
- [ ] `prefers-reduced-motion` va chop etishda animatsiya yo'q; PDF 16:9, har slayd 1 sahifa.
