# DESIGN — Tyutor ERP dizayn tizimi (D1)

> Egasi: **D1** · Sana: 2026-12-10 · Holat: v1.1 (Sprint 0; Q moslashtirishi D-46/D-47: holat yorliqlari, sahifalash, yangi `SegmentedControl`, `Slider`, `CommandPalette`, `FilePreview`).
> Kod: tokenlar `src/styles/tokens.css` (2 qatlam, `--te-*`), Tailwind theme + base `src/styles/globals.css`,
> komponentlar `src/components/ui/*` (F1, `import { … } from "@/components/ui"`), qobiq `src/components/shell/*` (F1).
> Struktura, a11y qoidalari va komponent API uslubi — `~/Desktop/karvon-admin` (sinalgan) dan olingan; vizual yo'nalish — `tyutor.hemis.uz` (BRIEF "Namuna 1").
> Ekran oqimlari, matnlar va holatlar (bo'sh/yuklanmoqda/xato/403) — `docs/UX.md` (D2). Ziddiyat — `docs/board/QUESTIONS.md`.

**Ulash (F1):** `src/app/globals.css` →
```css
@import "tailwindcss";
@import "../styles/globals.css";   /* tokens.css ni o'zi import qiladi */
```

---

## 0. Uslub yo'nalishi

- **Analitik ERP-dashboard**: tinch, zich, raqamlar birinchi. Ma'lumot ko'p — bezak kam: 1px chegara, past soya, gradient faqat AI kartasida.
- **Qorong'i mavzu (asosiy vitrina)**: chuqur navy fon `#0b1220`, kartalar `#121b2d`, ichki yuzalar `#18233a`, sidebar eng to'q `#070c17`.
  Aksent — **teal/yashil** (`#2dd4bf`), holatlar — yashil/sariq/qizil hudud. Bu tyutor.hemis.uz ko'rinishiga yaqin.
- **Yorug' egizak (standart)**: sovuq kulrang-ko'kish fon `#f3f6fa`, oq kartalar, teal-700 asosiy rang. Ikkala mavzu **alohida tanlangan** (avtomatik invert emas).
- **Tanish naqshlar**: KPI kartalar qatori → donut/bar grafik kartalari → jadval; qatorni bosish → **o'ng drawer** (tahlil paneli); chip filtrlar jadval ustida; AI xulosa kartasi sahifa tepasida.
- Rang hech qachon yagona belgi emas: har holat/toifa — **matn + nuqta/ikon**, grafiklarda legend + to'g'ridan-to'g'ri yorliq.
- Qattiq hex/rgb komponentlarda **taqiqlangan** (ARCHITECTURE §15 DoD 6). Yangi token kerak bo'lsa — D1 ga so'rov (`QUESTIONS.md`).

---

## 1. Tokenlar

Ikki qatlam:
1. **Primitivlar** `--te-navy-*`, `--te-teal-*`, `--te-green|amber|red|blue|violet-*` — faqat `tokens.css` ichida ishlatiladi.
2. **Semantik** `--te-*` — komponentlar faqat shularni (Tailwind klasslari orqali) o'qiydi. Mavzu almashganda faqat 2-qatlam o'zgaradi.

### 1.1 Yuza, matn, chiziq

| Tailwind klass | Token | Yorug' | Qorong'i | Ishlatish |
|---|---|---|---|---|
| `bg-bg` | `--te-bg` | `#f3f6fa` | `#0b1220` | sahifa foni |
| `bg-surface` | `--te-surface` | `#ffffff` | `#121b2d` | karta, panel, input, drawer |
| `bg-surface-2` | `--te-surface-2` | `#f8fafc` | `#18233a` | jadval sarlavhasi, ichki karta, footer |
| `bg-sunken` | `--te-sunken` | `#eef2f7` | `#0e1626` | trek, skeleton, ikon foni |
| `bg-raised` | `--te-raised` | `#ffffff` | `#18233a` | popover, dropdown, toast |
| `bg-hover` / `bg-active` | `--te-hover/active` | qora 4.5% / 8% | oq 5% / 9% | holatlar |
| `bg-selected` | `--te-selected` | teal-50 | teal 14% | tanlangan qator/band |
| `bg-overlay` | `--te-overlay` | navy 48% | qora 66% | modal/drawer orqa foni |
| `text-fg` | `--te-fg` | `#131c2e` | `#e6ebf3` | asosiy matn |
| `text-muted` | `--te-fg-muted` | `#4a5871` | `#a9b4c6` | ikkilamchi matn, yorliq |
| `text-subtle` | `--te-fg-subtle` | `#5c6a82` | `#8b97ac` | hint, meta, o'q yozuvlari |
| `text-disabled` | `--te-fg-disabled` | `#9aa6b8` | `#56627a` | o'chirilgan (kontrast talab qilinmaydi) |
| `text-link` | `--te-link` | teal-700 | teal-300 | havola |
| `border-line` | `--te-line` | `#dfe5ee` | oq 8% | karta, ajratgich |
| `border-line-strong` | `--te-line-strong` | `#7d8aa0` | `#62718c` | **input/checkbox chegarasi** (≥ 3:1) |
| `border-line-subtle` | `--te-line-subtle` | navy-100 | oq 4.5% | jadval qatorlari orasi |

### 1.2 Brend va holat tonlari

Har ton 4 ko'rinishda: `bg-<ton>` (solid), `bg-<ton>-soft` (fon), `text-<ton>-fg` (soft fon ustidagi matn), `border-<ton>-line`.

| Ton | Yorug' solid / fg | Qorong'i solid / fg | Ma'no |
|---|---|---|---|
| `primary` | teal-700 `#0f766e` / `#0f5f58` | teal-400 `#2dd4bf` / teal-200 | asosiy amal, tanlangan, brend |
| `accent` | teal-500 / `#047857` | teal-400 / teal-300 | faqat urg'u (indikator, AI chizig'i); **yorug'da accent solid — matn emas** |
| `success` | green-700 / green-800 | green-500 / green-300 | tasdiqlangan, muvaffaqiyat |
| `warning` | amber-700 / amber-800 | amber-500 / amber-300 | kutilmoqda, ogohlantirish, qaytarilgan |
| `danger` | red-700 / red-800 | red-500 / red-300 | rad etilgan, xato, kritik |
| `info` | blue-700 / blue-800 | blue-500 / blue-300 | yangi, topshirilgan, ma'lumot |
| `violet` | violet-700 / violet-800 | violet-500 / violet-300 | ko'rib chiqilmoqda, maxsus |
| `neutral` | navy-100 fon / navy-700 | oq 6% / `#c3ccda` | qoralama, arxiv, neytral chip |

Solid fon ustidagi matn: yorug'da `text-white` (primary 5.47:1, success/warning 5.02:1, danger 5.62:1, info 6.7:1),
qorong'ida `text-inverse`/`text-primary-fg` (to'q navy; primary 7.79:1).

### 1.3 Hudud ranglari (zone) — yashil/sariq/qizil

| Klass | Yorug' | Qorong'i | Ishlatish |
|---|---|---|---|
| `bg-zone-good` / `-soft` | green-600 / green-50 | green-500 / 12% | yaxshi hudud |
| `bg-zone-warn` / `-soft` | amber-600 / amber-50 | amber-500 / 12% | o'rta hudud |
| `bg-zone-bad` / `-soft` | red-600 / red-50 | red-500 / 12% | yomon hudud |
| `bg-zone-none` | navy-300 | `#3a4760` | ma'lumot yo'q |

Zone **solid** — faqat grafik belgi (bar, nuqta, chiziq; oq kartada ≥ 3:1). Zone matni — `text-success-fg|warning-fg|danger-fg`.

### 1.4 Qobiq

`bg-nav`, `text-nav-fg`, `text-nav-muted`, `bg-nav-hover`, `bg-nav-active`, `text-nav-active-fg`, `bg-nav-active-bar` (aktiv bandning chap 3px chizig'i),
`border-nav-line`, `bg-topbar` (yarim shaffof + `backdrop-blur`), `bg-banner`/`text-banner-fg` (bildirishnoma banneri).
Yorug': oq sidebar; qorong'i: `#070c17` (fondan to'qroq). Sidebar ichida fokus halqasi `--te-nav-ring`.

### 1.5 AI xulosa kartasi
`--te-ai-bg` (teal→ko'k yengil gradient), `--te-ai-line` (chap 3px chiziq / chegara), `--te-ai-icon`. Faqat `AiSummaryCard` ishlatadi.

### 1.6 Tipografiya

Shrift: `Inter` (self-host `next/font/local`, F1) → `system-ui`. **Lotin + kirill** (O'zb/Ўзб) glif to'plami majburiy: `ʻ` (U+02BB, `oʻ gʻ`), `ў қ ғ ҳ`.
Matnda apostrof `'` emas, `ʻ`/`ʼ` ishlatilishi i18n (D2/F1) qaroriga bog'liq — shrift ikkalasini ko'rsatadi.
Raqamlar: `.te-num` (tabular-nums) — jadval, ball, foiz, sana.

| Klass | o'lcham/qator | vazn | Ishlatish |
|---|---|---|---|
| `text-2xs` | 11/14 | 500 | legend, o'q yozuvi, sidebar guruh sarlavhasi (UPPERCASE, `tracking-wide`) |
| `text-xs` | 12/16 | 500 | badge, hint, xato, jadval sarlavhasi |
| `text-sm` | 13/18 | 400–500 | tugma, input, yorliq, jadval katagi |
| `text-base` | 14/20 | 400 | asosiy matn (html baza 14px) |
| `text-lg` | 16/24 | 600 | karta sarlavhasi, drawer/modal sarlavhasi |
| `text-xl` | 18/26 | 600 | bo'lim sarlavhasi |
| `text-2xl` | 22/28 | 700 | `PageHeader` sarlavhasi |
| `text-3xl` | 28/34 | 600 | StatCard qiymati |
| `text-4xl` | 36/40 | 700 | KpiRing markazidagi ball (lg) |

### 1.7 Bo'shliq, o'lcham, radius, soya

- **4px grid** (`--te-space-1..8` = Tailwind `1..8`). Sahifa `p-4 md:p-6`; karta ichi `p-4 md:p-5`; kartalar orasi `gap-4`; forma maydonlari orasi `gap-4`; jadval katagi `--te-cell-px` 12 (compact 10).
- **Boshqaruv balandligi**: `--te-h-xs` 24 · `--te-h-sm` 28 · `--te-h-md` 32 (standart) · `--te-h-lg` 40. Coarse pointer: 32/40/44/48 (≥ 44px tap avtomatik).
- **Jadval qatori**: comfortable 40 / compact 32 (mobil 48/44).
- **Qobiq**: topbar 56, sidebar 256 (yig'ilgan 64), drawer 560 (lg 720, mobil 100%), kontent max 1600.
- **Radius**: `rounded-xs` 4 · `-sm` 6 · `-md` 8 (input, tugma) · `-lg` 12 (ichki karta, dropdown) · `rounded-card` 14 (karta, modal, drawer ichki bloklari) · `rounded-full` (chip, pill, avatar, KpiRing).
- **Soya**: `shadow-card` (deyarli yo'q — karta asosan 1px `border-line`), `shadow-xs` (tugma), `-md` (dropdown, popover), `-lg` (modal, drawer, toast).

### 1.8 Z-index va harakat
`sticky 10` · `topbar 20` · `sidebar 30` · `dropdown 40` · `overlay 50` · `drawer 60` · `modal 70` · `popover 80` · `toast 90` · `tooltip 100`.
Modal/Drawer — native `<dialog>` (top layer, `.te-dialog` / `.te-drawer`), toast hududi `popover="manual"`.
`--te-dur-fast` 120ms (hover) · `--te-dur-base` 180ms (popover, modal) · `--te-dur-slow` 260ms (drawer) · `--te-ease`. `prefers-reduced-motion` → 0ms, shimmer o'chadi.

### 1.9 Mavzu va til
- `<html data-theme="light|dark">`. Saqlash: **cookie `te_theme`** (SSR'da miltillashsiz; httpOnly emas, sir emas) + `localStorage` zaxira; yo'q bo'lsa `prefers-color-scheme`.
  Root layout'da `<html data-theme>` serverda qo'yiladi (cookie'dan); cookie yo'q bo'lsa kichik inline skript (CSP nonce bilan, B2).
- Til: `<html lang="uz-Latn|uz-Cyrl">`, cookie `te_lang` (`uz` | `uz-Cyrl`). Topbar'da segment "O'zb | Ўзб". Kirill matn lotindan ~5% uzun — tugma/ustunlar `truncate` + `title`.
- Cookie nomlari B2 bilan kelishiladi (QUESTIONS'ga yozildi).

---

## 2. Holat ranglari — YAGONA MANBA

F1 bularni `src/components/ui/status.ts` da **bitta joyda** (`STATUS_TONES`) e'lon qiladi; F2/F3 faqat `<StatusPill domain="…" status={…}/>` ishlatadi.
Kalitlar — ARCHITECTURE §6 enumlari. **Ton (rang) — shu jadval (D1); yorliq matni — D2 (`UX.md` §3.7)**; quyidagi yorliqlar UX bilan moslashtirilgan (Q, D-46).

| Domen (`domain`) | status → ton · yorliq |
|---|---|
| `submission` (`kpi_submissions.status`) | `draft` neutral · Qoralama — `submitted` info · Yuborildi — `in_review` violet · Ko'rib chiqilmoqda — `returned` warning · Qaytarildi — `approved` success · Tasdiqlandi — `rejected` danger · Rad etildi |
| `period` (`kpi_periods.status`) | `draft` neutral · Qoralama — `open` success · Ochiq — `review` warning · Ko'rib chiqish — `closed` info · Yopilgan — `archived` neutral · Arxiv |
| `modelVersion` | `draft` neutral · Qoralama — `published` success · Nashr qilingan — `archived` neutral · Arxiv |
| `result` (`kpi_results.status`) | `provisional` warning · Oraliq — `final` success · Yakuniy |
| `flag` (`kpi_flags.status`) | `proposed` warning · Taklif — `confirmed` danger · Tasdiqlangan — `revoked` neutral · Bekor qilingan |
| `incentive` | `proposed` warning · Taklif — `approved` success · Tasdiqlangan |
| `survey` | `draft` neutral · Qoralama — `open` success · Ochiq — `closed` info · Yopilgan |
| `contest` | `draft` neutral — `nomination` info · Nominatsiya — `judging` violet · Baholash — `finished` success · Yakunlangan |
| `user` (`users.status`) | `pending` warning · Tasdiq kutilmoqda — `active` success · Faol — `blocked` danger · Bloklangan |
| `sync` (`sync_runs.status`) | `queued` neutral · Navbatda — `running` info · Bajarilmoqda (spinner) — `success` success · Muvaffaqiyatli — `partial` warning · Qisman — `failed` danger · Xato — `cancelled` neutral · Bekor |
| `job` (`jobs.status`) | `queued` neutral — `running` info — `done` success — `failed` danger |
| `secret` (`integration_secrets.status`) | `unknown` neutral · Tekshirilmagan — `ok` success · Ulangan — `invalid` danger · Kalit noto'g'ri — `rate_limited` warning · Limitga tushdi |
| `anomaly` severity | `low` info · Past — `medium` warning · O'rta — `high` danger · Yuqori; status `open` danger · Ochiq — `ack` warning · Ko'rildi — `resolved` success · Hal qilingan |
| `visitPush` (`hemis_push_status`) | `pending` neutral — `sent` success — `failed` danger — `skipped` neutral |
| `file` (`scan_status`) | `pending` neutral · Tekshirilmoqda — `clean` success · Toza — `infected` danger · Xavfli — `skipped` neutral |
| `risk` (talaba AI xavfi) | `high` danger · Yuqori xavf (+ "Kritik" nishoni: yuqori + ≥ 2 signal, ARCHITECTURE §11.1) — `medium` warning · O'rta — `stable` success · Barqaror |
| `sla` (dalil muddati) | `ok` neutral · "2 kun qoldi" — `due_soon` warning · "Bugun" — `overdue` danger · "1 kun kechikdi" |

Qoidalar: pill = nuqta + matn (rang yagona belgi emas); `running` — nuqta o'rnida spinner; jadvalda pill `size="sm"`.

---

## 3. Hudud (zone) qoidalari

`zoneOf(value, thresholds)` — F1 `ui/zone.ts` (sof funksiya). Chegaralar konfiguratsiyadan (`app_settings`/risk-rules, B3) keladi; quyidagilar **standart**:

| Ko'rsatkich | good (yashil) | warn (sariq) | bad (qizil) |
|---|---|---|---|
| Tashrif qamrovi % | ≥ 80 | 50–79.99 | < 50 (≤ 10 — chegaraviy buzilish, `danger` nishon) |
| Davomat % | ≥ 85 | 75–84.99 | < 75 |
| GPA | ≥ 3.5 | 2.4–3.49 | < 2.4 |
| Kontrakt to'lovi % | 100 | 50–99 | < 50 |
| Tyutor yuklamasi (talaba) | 120–150 | 100–119 yoki 151–180 | < 100 yoki > 180 |
| Risk guruhi | barqaror | o'rta | yuqori |

Ko'rinish: jadval katagida `ZoneValue` (qiymat + 8px nuqta + sr-only "yaxshi/o'rta/yomon"), qatorda emas — katakda. Bar grafikda bar rangi zone solid.

---

## 4. Accessibility (WCAG 2.2 AA)

- **Kontrast**: matn ≥ 4.5:1, katta matn / ikon / input chegarasi / grafik belgi ≥ 3:1. Hisoblangan qiymatlar §9. `text-disabled` istisno (WCAG ruxsat beradi).
- Yorug'da `accent`, `zone-warn`, `chart-2/4/5` **matn sifatida taqiqlangan** — ular uchun `*-fg` yoki `text-fg` ishlating.
- **Fokus** doim ko'rinadi: `:focus-visible` 2px `ring` + 2px offset; inputlarda chegara `ring` + 25% halqa. `outline:none` faqat o'rnini bosuvchi bilan. Jadval qatori/katak ichida `.te-focus-inset`.
- **Klaviatura**: barcha amal klaviaturadan. Tabs ←/→/Home/End (avtomatik faollashtirish yo'q, Enter/Space); Menu/Select ↑/↓/Home/End/harf; Combobox ↓/↑/Enter/Esc; Chip filtrlar — `role="group"` ichida `aria-pressed` tugmalar; Modal/Drawer Esc + fokus tuzog'i + fokusni ochgan elementga qaytarish; DataTable qatori `Enter` → drawer; `⌘K`/`Ctrl K` tezkor o'tish; `[` sidebar yig'ish.
- **Ikon-tugma** `label` (aria-label) majburiy. Tooltip faqat qo'shimcha ma'lumot (asosiy ma'lumot tooltip ichida yashirilmaydi).
- **Forma**: `FieldRow` label ↔ control, `aria-describedby` (hint/xato), `aria-invalid`, majburiy `*` + sr-only "(majburiy)". Xato xulosa formaning tepasida `role="alert"` + birinchi xatoga fokus.
- **Grafiklar**: har grafikda `<figure>` + `<figcaption>` (sarlavha), SVG `role="img"` + `aria-label` (qisqa xulosa: "Yashash joyi: TTJ 34%, ijara 41%…"), **"Jadval ko'rinishi"** almashtirgichi (`ChartCard` ichida) — ekran o'quvchi va chop etish uchun. Hover tooltip klaviaturada ham (belgilar `tabindex` guruh, ←/→).
- **KPI**: KpiRing va KpiScaleBar `role="meter"` (`aria-valuemin/max/now`, `aria-valuetext="79,72 ball — samarali"`). Toifa har doim matn bilan.
- **Jonli hududlar**: toast `aria-live="polite"` (xato — `assertive`, `role="alert"`); yuklanish `aria-busy`; jadval `aria-sort`; menyu `aria-current="page"`; bildirishnoma qo'ng'irog'i soni `aria-label="Bildirishnomalar, 3 ta o'qilmagan"`.
- **Mobil/responsive**: 1280px va 390px da sinmaydi (DoD); < 1024px sidebar → chap drawer; < 640px drawer to'liq ekran, jadval gorizontal skroll (birinchi ustun sticky).
- **Harakat**: `prefers-reduced-motion` hurmat qilinadi. **forced-colors**: grafiklarda shtrix/texture, holat pill'larda chegara saqlanadi.
- Til: `lang` atributi o'zgaradi; aralash matnli joylarda (`HEMIS` nomlari) `lang` qo'yish shart emas.

---

## 5. KPI toifa ranglari — YAGONA MANBA

4 bosqichli ordinal shkala + "baholanmagan". Ranglar modelga bog'liq emas — **daraja** (tier) ga bog'liq. F1 `ui/kpi.ts` da `KPI_CATEGORY` xaritasi.

| Tier token | 501 (`otfiv501`) | 656 (`vm656`) | Ton | Ikon |
|---|---|---|---|---|
| `kpi-top` (yashil) | `excellent` · A'lo · 86–100 · ustama ≤ 100% | `high` · Yuqori · 85–100 | success | `trophy` |
| `kpi-good` (ko'k) | `good` · Yaxshi · 71–85 · ≤ 50% | `effective` · Samarali · 70–84 | info | `trending-up` |
| `kpi-mid` (sariq) | `satisfactory` · Qoniqarli · 56–70 · ≤ 25% | `satisfactory` · Qoniqarli · 50–69 | warning | `minus` |
| `kpi-low` (qizil) | `unsatisfactory` · Qoniqarsiz · 1–55 · intizomiy taklif | `unsatisfactory` · Qoniqarsiz · < 50 | danger | `alert-triangle` |
| `kpi-none` (kulrang) | `not_evaluated` · Baholanmagan (Q-06) | `not_evaluated` | neutral | `circle-dashed` |
| **majburiy** (`category_forced=true`) | `kpi-low` + `.te-forced` shtrix + `lock` ikon + "Majburiy: chegaraviy talab buzildi" | | danger | `lock` |

Qoidalar:
- Ball **o'zgarmaydi va ko'rsatiladi** (masalan 79.72), lekin toifa pill "Qoniqarsiz (chegaraviy talab)" (UX §3.7, ARCHITECTURE §7.6). Tooltip/izoh: buzilgan talab matni.
- Chegaralar (86/71/56 va 85/70/50) **koddan emas**, model versiyasidan (`policy`/toifa jadvali) olinadi — UI faqat `category_code` → tier xaritasini biladi.
- "Yaxshi/samarali" uchun ko'k tanlandi (teal brend bilan aralashmasin; qizil↔yashil CVD juftligini ko'k ajratadi).
- Overflow (Q-04, cap 100): ball yonida `+10,70` `text-subtle` "cap'dan ortiq" tooltip bilan.

---

## 6. Grafik palitrasi

Validatsiya: `dataviz/validate_palette.js` (OKLab ΔE, CVD simulyatsiya) bilan tekshirildi.

### 6.1 Kategorik (qat'iy tartib — aylantirilmaydi)

| Slot | Token | Yorug' | Qorong'i |
|---|---|---|---|
| 1 | `--te-chart-1` teal | `#0f9d8a` | `#1fae98` |
| 2 | `--te-chart-2` orange | `#f47230` | `#e76624` |
| 3 | `--te-chart-3` blue | `#257de0` | `#338ced` |
| 4 | `--te-chart-4` yellow | `#f2a600` | `#d28e05` |
| 5 | `--te-chart-5` magenta | `#ee7fac` | `#e24d8b` |
| 6 | `--te-chart-6` violet | `#6a4ce2` | `#9887ef` |
| — | `--te-chart-other` | navy-400 | `#6b7891` |

Natija: yorug' (oq fon) — qo'shni juftlar CVD ΔE min 10.9, oddiy ko'rish min 20.5 — PASS; slot 2/4/5 oq fonda < 3:1 → **yengillik qoidasi**: to'g'ridan-to'g'ri yorliq yoki jadval ko'rinishi majburiy.
Qorong'i (`#141d2e`) — barcha tekshiruv PASS (CVD min 13.8, kontrast ≥ 3:1).
**Barcha juftlar** (scatter, xarita, kichik ko'paytmalar) uchun faqat **1–3 slot** (PASS ikkala mavzuda). 7+ seriya → "Boshqa" yoki kichik ko'paytmalar.

- **Rang sub'ektga bog'liq, o'ringa emas**: filtr seriyalar sonini o'zgartirsa, qolganlar rangini saqlaydi (`colorKey` → slot xaritasi).
- Holat ranglari (zone/kpi) kategorik seriya sifatida **ishlatilmaydi** va aksincha.
- Jins: `--te-chart-female` (slot 5) / `--te-chart-male` (slot 3) — butun ilovada bir xil.
- Matn (qiymat, legend, yorliq) — doim `text-fg`/`text-muted`, seriya rangida emas.

### 6.2 Ketma-ket (sequential) — teal `--te-seq-100…700`
Heatmap, tumanlar/hududlar xaritasi, fakultet × oy matritsasi. Yorug'da 100 → 700 och → to'q; qorong'ida 100 (fonga yaqin) → 700 (yorqin). Ordinal (bosqichli) ishlatishda 200 dan boshlang.

### 6.3 Diverging — ko'k ↔ qizil, o'rta kulrang
`--te-div-neg-2, -neg-1, -mid, -pos-1, -pos-2`: o'sish/kamayish, grant↔kontrakt o'tishlari, oldingi davrga nisbatan o'zgarish. O'rta nuqta — rang emas, kulrang.

### 6.4 Belgi spetsifikatsiyasi
Bar: ingichka (kategoriya kengligining ≤ 60%), ma'lumot uchi 4px yumaloq, asosga yopishgan; segmentlar va qo'shni barlar orasida **2px `--te-chart-gap`**.
Chiziq 2px, marker ≥ 8px (2px surface halqa). Donut: qalinlik 14–18px (radiusning ~22%), segmentlar orasi 2px, markazda jami.
Grid — `--te-chart-grid`, faqat gorizontal; o'qlar `--te-chart-axis`, yorliqlar `text-2xs text-subtle`. **Ikki Y o'qli grafik taqiqlangan**.
Hover: bar/donut/katak — har belgiga tooltip (hit maydoni belgidan katta); chiziq — crosshair + tooltip. Filtrlar — grafiklar ustida bitta qatorda.
Sarlavha — nimani ko'rsatishi ("Yashash joyi bo'yicha talabalar"), xulosa emas. Demo/sintetik ma'lumot bo'lsa grafikda "Demo ma'lumot" belgisi.

---

## 7. Komponentlar API (F1 implementatsiya qiladi)

Barchasi `@/components/ui` dan, `"use client"` faqat kerak joyda. Matnlar `ui/strings.ts` (uz / uz-Cyrl, `UiStringsProvider`). Props nomlari inglizcha, karvon uslubi.
Har komponent: tokenlar orqali (hex yo'q), ikkala mavzu, klaviatura, `className` qabul qiladi, `forwardRef` (interaktivlar).

### 7.1 Asosiy

| Komponent | Props | Eslatma |
|---|---|---|
| `Button` | `variant: primary\|secondary\|ghost\|soft\|danger\|danger-ghost\|link`, `size: xs\|sm\|md\|lg`, `shape: rounded\|pill`, `loading`, `iconLeft`, `iconRight`, `fullWidth` + button attrs | standart `secondary`, `type="button"`; `loading` → `aria-busy`, disabled; sahifada bitta `primary` |
| `IconButton` | `icon`, `label` (**majburiy**), `variant`, `size`, `shape`, `loading`, `dot` (yangi belgisi) | `aria-label=label`, Tooltip avtomatik |
| `Badge` | `tone: neutral\|primary\|accent\|success\|warning\|danger\|info\|violet`, `variant: soft\|outline\|solid`, `size: sm\|md`, `icon`, `dot` | pill; sanoq, teg |
| `StatusPill` | `domain` (§2) + `status` **yoki** `label` + `tone`; `size` | nuqta + matn; `running` → spinner |
| `KpiCategoryBadge` | `code` (`excellent\|good\|…\|high\|effective\|not_evaluated`), `forced?`, `reason?`, `size` | §5; `forced` → shtrix + lock + tooltip(reason) |
| `ZoneValue` | `value`, `zone: good\|warn\|bad\|none` (yoki `thresholds`), `format` (`percent\|number\|gpa`), `suffix` | katak uchun: qiymat + nuqta + sr-only |
| `Avatar` | `src?`, `name` (initsiallar), `size: xs 20\|sm 28\|md 36\|lg 56\|xl 72`, `status?: online\|offline`, `shape: circle` | rasm yo'q/xato → initsiallar `bg-primary-soft text-primary-soft-fg`; `alt=name`; HEMIS rasm URL — faqat proksi orqali (B3) |
| `AvatarName` | `name`, `subtitle`, `src`, `href?` | jadvaldagi "Tyutor" ustuni |
| `Tooltip` | `content`, `side`, child — fokuslanadigan element | 400ms kechikish, Esc yopadi |
| `Kbd`, `Spinner`, `Icon` | `Icon name size strokeWidth` (lucide uslubi, 1.75 stroke) | ikon to'plami — F1 (`ui/icons.tsx`) |

### 7.2 Kartalar va ko'rsatkichlar

| Komponent | Props | Eslatma |
|---|---|---|
| `Card` | `title`, `subtitle`, `eyebrow`, `actions`, `footer`, `padding: none\|sm\|md`, `as` | `bg-surface border border-line rounded-card`; sarlavha chizig'i: chapda nom, o'ngda `Button size="xs" shape="pill"` |
| `StatCard` | `label`, `value`, `unit`, `icon`, `tone?` (ikon foni), `delta` (%), `deltaLabel`, `split?: {label,value,tone}[]` (masalan qiz/o'g'il), `progress?: {value,max,label}` (masalan "91 / norma 150"), `href?`, `loading` | tyutor.hemis kartalari: "Jami talabalar 12 480 · qiz 7 210 · o'g'il 5 270"; qiymat `text-3xl te-num`; `delta` musbat — `success-fg` ↑, manfiy — `danger-fg` ↓ (ma'nosi teskari bo'lsa `deltaInverse`) |
| `StatGrid` | children | `grid gap-4 sm:grid-cols-2 xl:grid-cols-4` |
| `AiSummaryCard` | `title` ("AI xulosa"), `content` (markdown-lite: paragraf, ro'yxat, **qalin**), `generatedAt`, `model?`, `onRefresh`, `refreshing`, `disabled` (flag `ai.summary` o'chiq), `error` | `--te-ai-*`; "Yangilash" tugmasi; vaqt "10.12.2026 14:20"; "AI tomonidan yaratilgan — tekshiring" izohi `text-subtle`; o'chiq bo'lsa EmptyState |
| `Progress` | `value`, `max=100`, `tone?` yoki `zone?`, `size: xs 4\|sm 6\|md 8`, `label`, `showValue`, `valueText` | `role="progressbar"`/`meter`; mezon qatori: "1.1 Tashrif qamrovi · 10.5/12" |
| `CriterionRow` | `code`, `title`, `score`, `max`, `explain` ("Hisob: …"), `source: auto\|approved\|override`, `status: ok\|missing\|pending` | Progress + izoh; `override` → `Badge tone="violet"` "Qo'lda tuzatilgan"; `missing` → "Ma'lumot yo'q" |

### 7.3 KPI vizuallar

| Komponent | Props | Spetsifikatsiya |
|---|---|---|
| `KpiRing` | `value` (0–100), `max=100`, `category` (code), `forced?`, `size: sm 56\|md 96\|lg 140`, `thickness?`, `label?`, `sublabel?` (masalan "#3 reyting") | SVG aylana: trek `--te-kpi-track`, yoy — tier solid rangi, uchi yumaloq, 12 soatdan soat yo'nalishida; markazda ball (`te-num`, lg — `text-4xl`) va toifa nomi `text-xs`; `forced` → yoy `kpi-low` + lock; `role="meter"` |
| `KpiScaleBar` | `bands: {code,from,to}[]` (model versiyasidan), `value?`, `marker?: "pin"\|"line"`, `showLabels`, `compact` | Gorizontal 4 segmentli chiziq (qoniqarsiz/qoniqarli/samarali/yuqori), segment kengligi diapazonga proporsional, 2px oraliq, segment ostida nom + diapazon ("50–69"); `value` → uchburchak marker + qiymat; o'rtacha va tanlangan tyutor uchun 2 marker mumkin (`markers[]`) |
| `BlockScoreCard` | `index`, `title`, `evaluator` (rol nomi), `score`, `max`, `criteria: CriterionRow[]`, `auto: boolean` | "Tyutor KPI tahlili" paneli bloki (F3 ishlatadi) |
| `ThresholdList` | `items: {code,label,passed,detail}[]` | ✓ success / ✗ danger ikon + matn; buzilgan birinchi |

### 7.4 Grafiklar (sof SVG, kutubxonasiz; `ChartCard` ichida)

| Komponent | Props | Eslatma |
|---|---|---|
| `ChartCard` | `title`, `subtitle`, `actions`, `legend?`, `table: {columns, rows}` (jadval ko'rinishi uchun), `loading`, `empty`, `demo?` | `<figure>`; "Grafik / Jadval" segment; eksport CSV (flag `export.excel`) |
| `Donut` | `data: {key,label,value,color?}[]`, `total?`, `centerLabel`, `centerValue`, `size: 160\|200`, `maxSlices=6` (qolgani "Boshqa"), `onSliceClick?` | rang `colorKey` → kategorik slot (§6.1); legend o'ngda/pastda: nuqta + nom + qiymat + % (`te-num`) |
| `BarChart` | `data: {key,label,values: Record<series,number>}[]`, `series: {key,label,color?}[]`, `orientation: vertical\|horizontal`, `stacked`, `zoneBy?` (qiymat → zone rangi), `valueFormat`, `referenceLine?: {value,label}` (masalan "Norma 150"), `onBarClick?`, `maxBars?` | uzun kategoriya nomlari → `horizontal`; `zoneBy` bo'lsa kategorik rang emas, zone rangi + legend "yashil/sariq/qizil hudud" |
| `LineChart` / `AreaChart` | `series`, `x` (sana), `yDomain`, `valueFormat` | dinamika (davomat oylik, grant↔kontrakt); crosshair tooltip |
| `Heatmap` | `rows`, `cols`, `values`, `scale: sequential\|zone` | `--te-seq-*` |
| `Legend` | `items: {label,color,value?}[]`, `interactive?` (seriyani yashirish) | |

Histogramma (ball oraliqlari, tyutorlar taqsimoti) — `BarChart` (`vertical`, oraliq yorliqlari, `--te-chart-1`); bullet bar (11 yo'nalish max/to'plangan) — `Progress` qatorlari.
Xarita (viloyat/tuman choropleth, `--te-seq-*`) — Sprint 3, spetsifikatsiya ochiq (ISSUES I-22).

### 7.5 Navigatsiya, filtr, forma

| Komponent | Props | Eslatma |
|---|---|---|
| `Tabs` / `TabPanel` | `items: {id,label,count?,dot?,disabled?,href?}[]`, `value`, `onChange`, `idBase`, `variant: line\|pill`, `size`, `overflow: scroll\|menu` | 9 tabli monitoring → `scroll` + strelkalar; `href` bo'lsa link-tab (`/dashboard/[tab]`) |
| `FilterChips` | `options: {value,label,count?,tone?}[]`, `value: string[]`, `onChange`, `multiple`, `allLabel` | pill tugmalar `aria-pressed`; tyutor.hemis Risk AI: "Yuqori xavf · O'rta · Barqaror · Davomat<75 · GPA<2.4 · Kontrakt" |
| `FilterBar` | `children` (Select'lar), `active: {id,label}[]`, `onRemove`, `onClear`, `end` | bitta qator; mobil — "Filtrlar (3)" tugmasi → pastdan sheet/drawer; holat URL query'da (D2) |
| `Toolbar` | children (chap), `end` (o'ng) | |
| `SearchInput` | `value`, `onChange`, `debounce=300`, `shortcut` (`/`) | Esc tozalaydi |
| `Select` | `options: {value,label,disabled?}[]`, `value`, `onChange`, `placeholder`, `size`, `clearable` | native `<select>` (oddiy); ko'p variantli/qidiruvli → `Combobox` |
| `Combobox` | `options: {value,label,hint?}[]`, `value \| value[]`, `multiple`, `onChange`, `clearable`, `loadOptions?` (async), `filter` | fakultet, tyutor, guruh tanlash |
| `Input`, `Textarea`, `NumberInput`, `Checkbox`, `Switch`, `RadioGroup`, `DatePicker`, `DateRangePicker` | karvon API'si bilan bir xil | `DateRangePicker` — davr (`starts_on/ends_on`), `min ≤ max` tekshiruvi |
| `FieldRow`, `FormSection`, `FormActions` | `label`, `hint`, `error`, `required`, `optional`, `layout: top\|side` | `FormRenderer` (`fields_schema` → forma) Sprint 2 da shu bloklardan |
| `Breadcrumbs`, `PageHeader` | `title`, `description`, `meta`, `actions`, `breadcrumbs`, `tabs` | |
| `Pagination` | `page`, `size`, `total`, `onPageChange`, `onSizeChange`, `sizes=[50,100,200]` | standart **50** (BRIEF); API `size ≤ 200` va UX §3.1 bilan mos (D-46) |
| `SegmentedControl` | `items: {value,label}[]`, `value`, `onChange`, `size` | `Tabs variant="pill"` ustidagi yupqa o'ram (`role="radiogroup"`): "Doska \| Jadval", "Jami \| A \| B", "O'zb \| Ўзб" |
| `Slider` | `value`, `min`, `max`, `step`, `onChange`, `label`, `valueText`, `linkedInput?` | og'irliklar wA/wB (UX §4.9.8); ←/→ qadam, PageUp/PageDown ×10; `aria-valuetext`; input bilan bog'langan |
| `CommandPalette` | `open`, `onClose`, `groups: {label, items: {id,label,hint?,href}[]}[]`, `loadItems?(q)` | `⌘K`/`Ctrl K` (topbar); `role="dialog"` + combobox; natijalar scope bo'yicha serverdan (`GET /api/v1/search`) |

### 7.6 DataTable

```ts
type Column<T> = {
  id: string; header: ReactNode; cell: (row: T) => ReactNode;
  sortable?: boolean; sortValue?: (row: T) => string | number | null;
  align?: "start" | "end" | "center";          // raqamlar "end" + te-num
  width?: number | string; minWidth?: number;
  hideable?: boolean; defaultHidden?: boolean; // ustun tanlash
  sticky?: "start";                            // birinchi ustun (F.I.O)
  truncate?: boolean; wrap?: boolean;
  exportValue?: (row: T) => string | number;   // CSV/Excel uchun (yo'q bo'lsa sortValue)
  group?: string;                              // ikki qatorli sarlavha (masalan "Davomat": kunlik/oylik)
};
type DataTableProps<T> = {
  columns: Column<T>[]; rows: T[]; getRowId: (r: T) => string; caption: string;
  // saralash: boshqariladigan (server) yoki klient
  sort?: { id: string; dir: "asc" | "desc" } | null; onSortChange?: (s) => void;
  // qidiruv
  search?: { value: string; onChange: (v: string) => void; placeholder?: string };
  // sahifalash (server: total bilan)
  pagination?: PaginationProps;
  // ustun tanlash (localStorage: `te-cols:<tableId>`)
  tableId?: string; columnVisibility?: Record<string, boolean>; onColumnVisibilityChange?;
  // eksport — flag `export.excel` o'chiq bo'lsa yashiriladi; server eksporti bo'lsa onExport
  export?: { filename: string; formats: ("csv" | "xlsx")[]; onExport?: (fmt) => void; scope?: "page" | "all" };
  selected?: Set<string>; onSelectedChange?; bulkActions?: (ids, clear) => ReactNode;
  rowActions?: (row: T) => DropdownItem[];
  onRowClick?: (row: T) => void; activeRowId?: string;   // drawer ochiq qator belgilanadi
  rowTone?: (row: T) => "danger" | "warning" | undefined; // chap 3px chiziq (masalan "Kritik")
  loading?: boolean; error?: string; onRetry?: () => void; empty?: ReactNode;
  density?: "comfortable" | "compact"; onDensityChange?;
  toolbar?: ReactNode; filters?: ReactNode; stickyHeader?: boolean; maxHeight?: number | string;
  footer?: ReactNode;                           // jami qatori
};
```
- Toolbar tartibi: chap — `SearchInput`, filtr chiplari; o'ng — natija soni, zichlik, **Ustunlar** (checkbox menyu), **Eksport** (CSV/Excel), asosiy amal.
- Sarlavha `bg-surface-2 text-xs font-medium text-muted`, saralanadigan sarlavha — tugma, `aria-sort`, ikon ↑/↓/↕.
- Qator hover `bg-hover`, faol (drawer ochiq) `bg-selected`; `onRowClick` → qator `tabindex=0`, `Enter` ochadi; ichki tugmalar bosilganda qator hodisasi to'xtatiladi.
- Raqamli ustunlar o'ngga, `te-num`, `—` bo'sh qiymat uchun. Reyting: `#` ustuni + medal ikoni 1–3.
- Holatlar: `loading` → 8 qator skeleton (sarlavha saqlanadi); `error` → `Alert` + "Qayta urinish"; bo'sh → `EmptyState compact`; filtr bo'yicha bo'sh → "Filtrlarni tozalash".
- 390px: gorizontal skroll, birinchi ustun sticky, `hideable` ustunlar standart yashirin bo'lishi mumkin (`defaultHidden` mobil).
- Eksport PII siyosatiga bo'ysunadi (B3 hal qiladi; UI faqat chaqiradi).

### 7.7 Overlay va qayta aloqa

| Komponent | Props | Eslatma |
|---|---|---|
| `Drawer` | `open`, `onClose`, `title`, `description`, `side: right\|left`, `size: md 560\|lg 720\|full`, `headerExtra`, `footer`, `dismissible`, `initialFocus`, `loading` | native `<dialog>`, o'ngdan `.te-drawer`; sarlavha sticky, footer sticky; mobil 100%; **"Tyutor KPI tahlili"**: `size="lg"`, header — Avatar lg + ism + nishonlar (lavozim, staj, talabalar, koef ×0.95, reyting #), body — KpiRing lg + KpiScaleBar + 5 `BlockScoreCard` + `ThresholdList`; ←/→ (yoki tugmalar) oldingi/keyingi tyutor |
| `Modal` | `open`, `onClose`, `title`, `description`, `footer`, `size: sm\|md\|lg\|xl`, `dismissible`, `initialFocus` | |
| `ConfirmDialog` | `open`, `onClose`, `onConfirm` (Promise), `title`, `description`, `confirmLabel`, `tone: danger\|primary`, `requireComment?` (rad/qaytarish izohi majburiy), `typeToConfirm?` | dalil rad etish/qaytarish, davr yopish |
| `Toast` / `useToast()` | `toast({title, description, tone, duration, action})`, `success`, `error`, `dismiss` | o'ng past; 5s (xato — qo'lda yopiladi); max 3 |
| `Alert` | `tone`, `title`, `children`, `action`, `dismissible` | sahifa ichida |
| `Banner` | `tone`, `children`, `action`, `onDismiss` | topbar ostida (texnik xizmat, HEMIS 429 pauza, announcement) |
| `EmptyState` | `icon`, `title`, `description`, `action`, `compact`, `variant: empty\|no-results\|forbidden\|error\|disabled` | matnlar D2 |
| `Skeleton` | `width`, `height`, `radius`, `lines` + `SkeletonCard`, `SkeletonTable`, `SkeletonChart` | `.te-skeleton`, `aria-hidden`; konteynerda `aria-busy` |
| `DropdownMenu` | karvon API | |

### 7.8 Fayl, jarayon, tarix

| Komponent | Props | Eslatma |
|---|---|---|
| `FileUpload` | `accept` (standart PDF, JPG, PNG, WebP, DOCX, XLSX), `maxSize=10MB`, `maxFiles=10`, `value: UploadItem[]`, `onAdd(files)`, `onRemove(id)`, `onRetry(id)`, `disabled`, `hint` | drop-zona + "Fayl tanlash" tugmasi (klaviatura); har fayl qatori: ikon, nom, hajm, progress, `scan_status` pill, o'chirish; rad sabablari (tur, hajm, soni) inline `danger-fg`; kamera (mobil `capture` ixtiyoriy) |
| `Stepper` (tasdiqlash) | `steps: {id,label,status: done\|current\|upcoming\|rejected\|returned\|skipped, actor?, at?, note?}[]`, `orientation: horizontal\|vertical`, `compact` | dalil marshruti: Topshirildi → (Dekan) → Komissiya → Tasdiqlandi; joriy bosqich `primary`, rad — `danger`, qaytarilgan — `warning`; `aria-current="step"`; SLA nishoni joriy bosqich yonida |
| `Timeline` (audit) | `items: {id, at, actor: {name, role, avatar?}, action, from?, to?, comment?, tone?, meta?}[]`, `groupByDay`, `loadMore?` | vertikal chiziq + nuqta (ton); "12.12.2026 14:20 · Komissiya a'zosi · Qaytarildi → izoh"; `from → to` StatusPill bilan; `<ol>` semantikasi; sir/PII ko'rsatilmaydi |
| `SlaIndicator` | `dueAt`, `status` | §2 `sla` domeni |
| `CopyField` | `value`, `label` | Sozlamalar → Integratsiyalar callback URL (faqat o'qish + "Nusxalash"), ARCHITECTURE §0 |
| `FilePreview` | `fileId`, `mime`, `name`, `height?` | baholash drawerida PDF (`<iframe sandbox>` `/api/v1/files/:id?inline=1`) va rasm ko'rinishi; boshqa turlar — "Yuklab olish" |
| `SecretField` | `hint` (oxirgi 4), `status`, `onReplace` | qiymat hech qachon ko'rsatilmaydi, faqat almashtiriladi |

---

## 8. Qobiq (shell)

- **Layout** (`src/app/(app)/layout.tsx`, F1): serverda `requireUser` (B2) → `filterNav(NAV, can)` → `<AppShell nav user locale theme notificationsCount banner>`.
- **Menyu** — bitta fayl `src/components/shell/nav.ts`; har band `perm` (B2 `rbac.ts`). Ruxsatsiz band ko'rinmaydi (himoya — serverda).
  Guruhlar va bandlar — **UX.md §1.2** (yagona manba, D-47): *Umumiy* — Universitet dashboard, Tyutorlar, Tyutor monitoringi, Tashriflar, Arizalar monitoringi · *KPI* — Dalillarim, Tasdiqlash navbati (soni), Natijalar, Reyting, Rag'batlantirish, Tanlov, So'rovnomalar, Modellar, Davrlar · *Hisobotlar* · *Tizim* — Sozlamalar, Yordam va yo'riqnoma, Chiqish. Tyutor: Mening kabinetim (`/me`) birinchi. Talabalar ro'yxati alohida band emas (drill-down → `/students/[id]`).
- **Sidebar** (desktop ≥ 1024): logo + "Tyutor ERP" + OTM nomi; bandlar 36px, ikon 18 + matn `text-sm`; aktiv — `bg-nav-active text-nav-active-fg` + chap 3px `bg-nav-active-bar`, `aria-current="page"`; badge-sanoq o'ngda; yig'ish `[` (64px, ikon + tooltip), holat cookie/localStorage. Pastda: til segmenti, mavzu, "Chiqish".
  < 1024px: hamburger → chap drawer.
- **Topbar** 56px sticky, `bg-topbar backdrop-blur border-b border-nav-line`: chapda breadcrumb (Guruh / Band), o'rtada `⌘K` qidiruv/tezkor o'tish, o'ngda —
  davr tanlagich (KPI sahifalarida, ixtiyoriy), **til** "O'zb | Ўзб" (segment, `aria-pressed`), **mavzu** ☀/☾ (`IconButton label="Qorong'i mavzu"`), **bildirishnomalar** qo'ng'irog'i (son badge, max "99+"),
  foydalanuvchi menyusi (Avatar, ism, rollar scope bilan; "Profil", "Chiqish"). Rol almashtirgich **yo'q** — ruxsatlar union (ARCHITECTURE §5.1, UX §1.1).
- **Bildirishnomalar**: qo'ng'iroq → popover (360px): tablar "Hammasi / O'qilmagan", har yozuv — ikon (kind tonida), sarlavha, 2 qator matn, nisbiy vaqt, o'qilmagan nuqta; "Hammasini o'qildi deb belgilash"; "Barchasi" → `/notifications`. Yangi kelsa toast emas — faqat badge (spam yo'q); kritik (SLA o'tdi) — toast ham.
- **Banner** (topbar ostida, butun kenglik): `announcements`, texnik xizmat, "HEMIS bilan aloqa vaqtincha to'xtatildi (429)" — `Banner tone`; yopilgani cookie'da (id bo'yicha).
- **Sahifa**: `PageHeader` (sarlavha + tabs + amallar) → (AI xulosa) → `StatGrid` → grafik kartalar `grid lg:grid-cols-2 2xl:grid-cols-3` → jadval kartasi.
- Login / pending / maintenance — markazlashgan karta (420px) navy fonda (qorong'i) yoki `bg-bg` (yorug'); asosiy tugma "HEMIS orqali kirish", ikkilamchi "Login va parol (tyutor)".

---

## 9. Kontrast jadvali (hisoblangan, WCAG nisbat)

| Juftlik | Yorug' (`#fff` / `#f3f6fa`) | Qorong'i (`#121b2d` / `#0b1220`) |
|---|---|---|
| `fg` | 17.0 / 15.7 | 14.4 / 15.6 |
| `fg-muted` | 7.2 / 6.6 | 8.2 / 8.9 |
| `fg-subtle` | 5.5 / 5.1 | 5.8 / 6.4 |
| `primary` (matn/havola) | 5.5 / 5.1 | 9.2 / 10.1 |
| `success/warning/danger/info/violet-fg` | 7.1 / 7.1 / 8.3 / 8.7 / 9.0 | 12.3 / 11.9 / 9.1 / 9.5 / 9.3 |
| `*-fg` o'z `*-soft` fonida | 6.8–8.0 | ≥ 8 |
| `line-strong` (input chegarasi) | 3.5 / 3.2 | 3.5 / 3.8 |
| `ring` | 3.7 / 3.5 | 11.6 / 12.7 |
| `zone-good/warn/bad` (grafik) | 3.3 / 3.2 / 4.8 (oq kartada) | 7.6 / 8.0 / 4.6 |
| `kpi-good` | 5.2 | 4.7 |
| Oq matn primary/danger/success tugmada | 5.5 / 5.6 / 5.0 | — (to'q matn: primary 7.8) |
| `nav-fg` / `nav-muted` (`#070c17`) | — | 14.8 / 6.8 |

Eslatma: `zone-warn` (`#d97706`) va `zone-good` sahifa foni (`#f3f6fa`) ustida 3:1 ga yaqin — **grafiklar faqat `bg-surface` karta ichida**.

---

## 10. Qo'llanma (F2/F3/D2 uchun qisqa)

- **Dashboard tab**: `PageHeader tabs` → `StatGrid` (4 `StatCard`) → `ChartCard`lar (`Donut` yashash joyi/ijtimoiy toifa/GPA/jins; `BarChart` hududlar, davomat `zoneBy`, kontrakt to'lov) → `DataTable`.
- **Ro'yxat**: `PageHeader` → `FilterBar` (Select: fakultet, kurs, tyutor…) + `FilterChips` → `DataTable` (qidiruv, saralash, sahifalash 50, ustunlar, eksport) → qator → `Drawer`.
- **Tyutor KPI tabi**: StatCard'lar (o'rtacha KPI, eng yuqori, me'yor, chegaraviy buzilishlar) → `KpiScaleBar` (o'rtacha marker) → reyting `DataTable` (bloklar 1–5, KPI, `KpiCategoryBadge`) → qator → "Tyutor KPI tahlili" `Drawer` (§7.7).
- **Dalil**: `FileUpload` + `FormRenderer` → `Stepper` → `Timeline` (audit); rad/qaytarish — `ConfirmDialog requireComment`. Natija — toast.
- **Monitoring**: `AiSummaryCard` → `Tabs overflow="scroll"` (9) → `DataTable` (`group` ustun sarlavhalari) — har ko'rsatkich katagi `ZoneValue`.
- Hex yozmang; yangi ton/token kerak bo'lsa — D1 ga `QUESTIONS.md` orqali.
