# DESIGN V2 — Tyutor ERP dizayn tizimi (taklif)

> Muallif: Lead Product Designer / Design System (Staff) · Sana: 2026-12-11 · Holat: **TAKLIF** (D1/F1 qabul qilgach `docs/DESIGN.md` v2.0 ga ko'chiriladi).
> Asos: `docs/DESIGN.md` v1.1 (tokenlar, a11y, holat jadvallari §2/§3/§5 — **o'zgarmaydi, kuchga qoladi**), `docs/design/DESIGN-REVIEW.md` topilmalari.
> Tokenlar: `docs/design/tokens-v2.css` (mavjud `--te-*` nomlari saqlanadi; o'zgarganlar izoh bilan; yangi nomlar qo'shiladi).
> Ilhom: tyutor.hemis.uz (navy + teal, zich analitik dashboard), kpi-nsuni.uz (mezon kartasi, tasdiqlash oqimi); sifat etaloni — Material 3, Linear, Vercel, Stripe.
> Muhit: hamma narsa LOCAL `http://127.0.0.1:3200` da tekshiriladi.

---

## 0. Tamoyillar (o'lchanadigan)

| # | Tamoyil | O'lchov |
|---|---|---|
| P1 | **Raqam birinchi.** Har sahifada 5 soniyada topiladigan bitta asosiy raqam. | Hero element ekranning yuqori 40% ida; display-sm yoki kattaroq. |
| P2 | **Rang = ma'no.** Rang faqat holat, kategoriya yoki tanlovni bildiradi. Bezak — neytral. | Sahifada bir vaqtda ≤ 3 xromatik ton (brend + ≤ 2 holat), grafiklardan tashqari. |
| P3 | **Bitta ritm.** Barcha o'lchamlar 4px gridda, line-height 4 ga karrali. | `stylelint`: `px` qiymatlar 4 ga bo'linadi (1px chegara va 2px halqa istisno). |
| P4 | **Holatlar to'liq.** default/hover/focus/active/disabled/loading/error/empty — har interaktiv komponentda. | `/dev/ui` da har komponentning holat matritsasi. |
| P5 | **Klaviatura birinchi.** ⌘K, `/`, `[`, `g d` (go dashboard), `?` (yordam). | Har sahifa sichqonchasiz tugatiladi (E2E). |
| P6 | **Tez sezilsin.** Skeleton 300ms kechikish bilan, optimistik UI, harakat ≤ 240ms (drawer 320). | INP < 200ms, CLS < 0.05 (LCP sahifada). |
| P7 | **Ikki mavzu teng.** Dark — alohida dizayn qilingan (tonal elevation), invert emas. | Har snapshot light+dark. |

---

## 1. Rang palitrasi

### 1.1 Primitivlar (o'zgarmaydi + qo'shimcha)

Mavjud `--te-navy-*`, `--te-teal-*`, `--te-green|amber|red|blue|violet-*` saqlanadi. Qo'shiladi: `--te-navy-650 #3b4862`, `--te-teal-450 #1ec4ad`,
`--te-orange-600 #d9581a`, `--te-gold-700 #b27700`, `--te-magenta-600 #c93b74`, `--te-cyan-700 #0e7490` (data-viz uchun).

### 1.2 Semantik yuzalar va elevation (tonal)

| Daraja | Token | Light | Dark | Ishlatish |
|---|---|---|---|---|
| e0 | `--te-bg` | `#f3f6fa` | `#0b1220` | sahifa foni |
| e1 | `--te-surface` | `#ffffff` | `#111a2b` (**o'zgardi** `#121b2d`→) | karta, panel, jadval |
| e1-inset | `--te-surface-2` | `#f8fafc` | `#0e1626` (**o'zgardi**: dark'da inset — fondan ham chuqur) | karta ichidagi blok, jadval sarlavhasi |
| e2 | `--te-raised` | `#ffffff` + shadow-md | `#162136` | dropdown, popover, tooltip |
| e3 | `--te-overlay-surface` (yangi) | `#ffffff` + shadow-lg | `#1b2740` | drawer, sheet, dialog |
| e4 | `--te-toast-surface` (yangi) | `#131c2e` (inverse!) | `#21304b` | toast (light'da inverse — Material 3 snackbar) |

Dark elevation qoidasi: har daraja +3–4% yorug'lik va 1px `--te-edge` (`rgb(255 255 255 / .06)`) ichki chegara. Soya dark'da faqat e3+.

### 1.3 Matn va chiziq

| Token | Light | Dark | Kontrast (surface) |
|---|---|---|---|
| `--te-fg` | `#131c2e` | `#e6ebf3` | 17.0 / 14.4 |
| `--te-fg-muted` | `#4a5871` | `#a9b4c6` | 7.2 / 8.2 |
| `--te-fg-subtle` | `#5c6a82` | `#8b97ac` | 5.5 / 5.8 (e2 da 5.0) |
| `--te-fg-disabled` | `#9aa6b8` | `#56627a` | istisno |
| `--te-line` | `#d5dce7` (**o'zgardi** `#dfe5ee`) | oq 10% (**o'zgardi** 8%) | 1.38 / 1.34 (dekorativ) |
| `--te-line-strong` | `#6b7a93` (**o'zgardi** `#7d8aa0`) | `#62718c` | 4.35 / 3.49 — **barcha** input/checkbox/qidiruv chegarasi |
| `--te-line-subtle` | `#eef2f7` | oq 5% | jadval qator ajratgichi |

### 1.4 Brend

| Token | Light | Dark | Izoh |
|---|---|---|---|
| `--te-primary` | teal-700 `#0f766e` (oq matn 5.47) | **teal-500 `#14b8a6`** (o'zgardi; `#042f2c` matn 5.83) | dark'da katta solid yorqinligi pasaydi |
| `--te-primary-hover` | teal-800 | teal-400 | |
| `--te-primary-soft` | teal-50 | teal 16% | tanlangan nav, soft tugma |
| `--te-link` | teal-700 | teal-300 | matn havola (9.2:1 dark) |
| `--te-brand-navy` (yangi) | `#0b1f3a` | `#0b1f3a` | brend belgisi, auth fon, chop etish sarlavhasi |

### 1.5 Holat tonlari

DESIGN v1 §1.2 saqlanadi (success/warning/danger/info/violet/neutral × solid/soft/fg/line). O'zgarish: dark `*-soft` alfa 12% → **16%**, dark pill'larda `*-line` chegara majburiy.

### 1.6 Zone va KPI tier

v1 §1.3, §5 saqlanadi. Qo'shiladi: `--te-zone-none-pattern` (diagonal shtrix `line-strong` 2px/6px) — "ma'lumot yo'q" rang bilan emas, naqsh bilan.

---

## 2. Tipografiya

Shrift: **Inter Variable** (self-host `next/font/local`, subset latin + latin-ext + cyrillic, `wght 400–700`, `display: swap`), fallback `system-ui`.
Global `font-feature-settings: "cv11", "ss01", "ss03"`; raqamli kontekstda `.te-num` = `"tnum", "zero" 0`. Mono: `JetBrains Mono` emas — `ui-monospace` (requestId, kod).

| Rol (klass) | px / line-height | Vazn | Tracking | Ishlatish |
|---|---|---|---|---|
| `display-md` | 40 / 48 | 600 | −0.025em | KpiRing lg markazi, bitta hero raqam |
| `display-sm` | 30 / 36 | 600 | −0.02em | StatCard qiymati |
| `headline` (h1) | 24 / 32 | 600 | −0.015em | PageHeader sarlavhasi |
| `title-lg` (h2) | 18 / 28 | 600 | −0.01em | bo'lim sarlavhasi, Drawer/Dialog sarlavhasi |
| `title-sm` (h3) | 16 / 24 | 600 | −0.005em | Card / ChartCard sarlavhasi (**bir xil**) |
| `body` | 14 / 20 | 400 | 0 | asosiy matn, jadval katagi (comfortable) |
| `body-sm` | 13 / 20 | 400 | 0 | ikkilamchi matn, jadval compact, input |
| `label` | 13 / 20 | 500 | 0 | tugma, yorliq, tab, nav band |
| `caption` | 12 / 16 | 400–500 | 0.005em | hint, xato, meta, jadval sarlavhasi, badge md |
| `overline` | 11 / 16 | 600 | +0.04em, UPPERCASE (faqat `uz-Latn`; `uz-Cyrl` — sentence-case 12/16 500) | nav guruh sarlavhasi, eyebrow |
| `micro` | 11 / 16 | 500 | 0 | grafik o'q yorlig'i, badge sm, sanoq |

Qoidalar: shkaladan tashqari `text-[..]` taqiqlangan; bir kartada ≤ 3 o'lcham; raqam + birlik: birlik `0.6em muted` (masalan "12 480 **talaba**"); kasrlar vergul bilan (`79,72`), minglar ingichka bo'shliq (U+202F).
Mavjud Tailwind klasslar bilan moslik: `text-2xs/xs/sm/base/lg/xl` qoladi (lh yangilanadi), `text-2xl` → 24/32, `text-3xl` → 30/36, `text-4xl` → 40/48 (tokens-v2 izohlari).

---

## 3. O'lcham, bo'shliq, radius, elevation

### 3.1 Spacing (4px grid)

`--te-space-0.5` 2 · `1` 4 · `1.5` 6 · `2` 8 · `3` 12 · `4` 16 · `5` 20 · `6` 24 · `8` 32 · `10` 40 · `12` 48 · `16` 64.
Semantik: `--te-stack-gap` 16 (karta↔karta), `--te-section-gap` 32 (bo'lim↔bo'lim), `--te-page-px` 16/24/32 (mobil/tablet/desktop), `--te-card-p` 16/20, `--te-field-gap` 16, `--te-inline-gap` 8.

### 3.2 Boshqaruv balandligi va grid

`--te-h-xs` 24 · `sm` 28 · `md` 32 · `lg` 40 · `xl` 48 (yangi; auth, mobil CTA). Coarse: 32/40/44/48/52.
Layout: 12 ustun, gutter 16 (< 1280) / 24 (≥ 1280); breakpointlar 640/768/1024/1280/1536; kontent max 1600.
Qobiq: topbar 56, sidebar 248 (**o'zgardi** 256 → 248: nav band 216 + 2×16 padding) / collapsed 64, drawer 480/640/880 (`sm/md/lg`; **o'zgardi** 560/720 → md 640 tahlil paneli uchun etarli, lg 880 KPI tahlili ikki ustun).

### 3.3 Radius (konsentrik qoida)

| Token | px | Ishlatish |
|---|---|---|
| `--te-radius-xs` | 4 | checkbox, kbd, bar uchi |
| `--te-radius-sm` | 6 | badge sm (pill emas bo'lsa), tooltip |
| `--te-radius-md` | 8 | tugma, input, menu item, karta ichidagi blok |
| `--te-radius-lg` | 10 (**o'zgardi** 12) | dropdown, popover, toast |
| `--te-radius-card` | 12 (**o'zgardi** 14) | karta, dialog, drawer ichki bloklar |
| `--te-radius-xl` | 16 | auth karta, hero |
| `--te-radius-full` | 9999 | pill, avatar, chip, segment |

Konsentrik: ichki element radiusi = tashqi radius − padding (karta 12, padding 4 → ichki 8). Bir ko'rinishda ≤ 3 radius qiymati.

### 3.4 Soya (light) / chegara+ton (dark)

| Token | Light | Dark |
|---|---|---|
| `--te-shadow-1` (karta hero, StatCard hover) | `0 1px 2px rgb(11 18 32/.05), 0 1px 1px rgb(11 18 32/.03)` | `inset 0 1px 0 rgb(255 255 255/.04)` |
| `--te-shadow-2` (dropdown, popover, tooltip) | `0 4px 12px -2px rgb(11 18 32/.10), 0 2px 4px -2px rgb(11 18 32/.06)` | `0 8px 24px -6px rgb(0 0 0/.6), 0 0 0 1px rgb(255 255 255/.06)` |
| `--te-shadow-3` (drawer, dialog) | `0 16px 40px -8px rgb(11 18 32/.18), 0 4px 12px -4px rgb(11 18 32/.08)` | `0 24px 56px -8px rgb(0 0 0/.7), 0 0 0 1px rgb(255 255 255/.06)` |
| `--te-shadow-4` (toast, ⌘K) | `0 24px 64px -12px rgb(11 18 32/.28)` | `0 32px 72px -12px rgb(0 0 0/.75), 0 0 0 1px rgb(255 255 255/.08)` |

Eski nomlar (`xs/sm/md/lg/card`) aliaslar sifatida qoladi.

### 3.5 Harakat (Material 3 asosida)

| Token | Qiymat | Ishlatish |
|---|---|---|
| `--te-dur-1` | 80ms | tugma bosilishi, checkbox |
| `--te-dur-2` (= `fast`) | 120ms | hover, rang, tooltip chiqish |
| `--te-dur-3` (= `base`) | 180ms | popover, menu, toast kirish |
| `--te-dur-4` | 240ms | dialog, tab indikator, accordion |
| `--te-dur-5` (≈ `slow`, **o'zgardi** 260→320 sheet/drawer uchun) | 320ms | drawer/sheet kirish |
| `--te-dur-6` | 400ms | grafik kirish animatsiyasi, count-up |
| `--te-ease-standard` | `cubic-bezier(.2,0,0,1)` | umumiy |
| `--te-ease-decel` | `cubic-bezier(.05,.7,.1,1)` | kirish (emphasized decelerate) |
| `--te-ease-accel` | `cubic-bezier(.3,0,.8,.15)` | chiqish (emphasized accelerate) |

Chiqish kirishdan ~30% tezroq. `prefers-reduced-motion` → barcha 0ms, faqat opacity 120ms qoladi.

---

## 4. Ma'lumot vizualizatsiyasi

### 4.1 Kategorik palitra v2 (qat'iy tartib)

| Slot | Light | Oq ustida | Dark | Dark surface ustida | Nom |
|---|---|---|---|---|---|
| 1 | `#1f6fd1` | 4.94 | `#4c94ee` | 5.62 | ko'k (**o'zgardi**: teal → ko'k, brend/success bilan to'qnashuv yo'q, C-14) |
| 2 | `#d9581a` | 3.92 | `#e76624` | 5.18 | to'q sariq |
| 3 | `#0e8a79` | 4.26 | `#1fae98` | 6.20 | teal |
| 4 | `#b27700` | 3.80 | `#d28e05` | 6.24 | oltin |
| 5 | `#c93b74` | 4.82 | `#e24d8b` | 4.64 | magenta |
| 6 | `#6a4ce2` | 5.61 | `#9887ef` | 5.77 | binafsha |
| other | `#7d8aa0` | 3.49 | `#6b7891` | 3.91 | "Boshqa" |

Barcha light slotlar oq kartada ≥ 3:1 (v1: 3 ta FAIL edi). **Qabuldan oldin** `dataviz/validate_palette.js` (CVD ΔE ≥ 10 qo'shni juftlarda) bilan qayta tekshirilsin — xususan 2↔4 (to'q sariq ↔ oltin) deuteranopiyada yaqinlashadi; agar FAIL bo'lsa slot 4 o'rniga `#0e7490` (cyan-700) ishlatiladi.
Jins: qiz = slot 5, o'g'il = slot 1 (butun ilovada).

### 4.2 Ketma-ket (sequential) — teal, 7 qadam

v1 qiymatlari saqlanadi (`--te-seq-100…700`). Heatmapda 0 qiymat = `--te-sunken` + "—", rang emas. Legend — gradient emas, **bosqichli** (5 quti + chegaralar).

### 4.3 Diverging — ko'k ↔ qizil

v1 saqlanadi; o'rta (`--te-div-mid`) "o'zgarishsiz ±1%" diapazoni.

### 4.4 Holat ranglari grafikda

Zone (good/warn/bad) — faqat zone-bar va ZoneValue; KPI tier — KpiRing/KpiScaleBar/toifa histogrammasi. Kategorik seriyalar bilan aralashmaydi.

### 4.5 Belgi spetsifikatsiyasi (v1 §6.4 ga qo'shimcha)

- O'lchov: SVG koordinatalari **haqiqiy piksel** (`useChartSize` — `ResizeObserver`); shrift doim `micro 11/16` (o'q), `caption 12` (qiymat yorliqlari). viewBox cho'zish taqiqlangan.
- Bar: kategoriya band'ining 56–64% i, max 48px; uchi 4px; minimal ko'rinadigan balandlik 2px (0 dan farqli qiymat uchun).
- Kategoriya > 8 yoki eng uzun yorliq > band → avtomatik `horizontal`.
- O'q: faqat gorizontal grid (`--te-chart-grid`), 4–5 tick, `compact` format ("1,2 mln").
- Tooltip: `ChartTooltip` (e2, radius-lg, `caption` sarlavha + seriya qatorlari `body-sm tnum`), hit-maydon — butun band; klaviatura ←/→.
- Hover: boshqa belgilar `opacity .4` (180ms); tanlangan (filtr) — 2px `fg` kontur.
- Kirish animatsiyasi: bar `scaleY` 0→1 (400ms decel, 30ms stagger, max 8), donut `dashoffset`, line `pathLength`. Reduced motion → yo'q.
- Har grafikda: sarlavha (nima), subtitle (davr/manba), "Jadval ko'rinishi", "Demo" belgisi (kerak bo'lsa), oxirgi yangilanish vaqti `caption subtle`.

---

## 5. Kompozitsiya qoliplari

### 5.1 Sahifa skeleti
```
Topbar 56 ───────────────────────────────────────────────────────────────
PageHeader   [Breadcrumb (chuqur sahifa)]                         
             H1 24/32 · tavsif 13/20 muted         [ikkilamchi] [Primary]
             Tabs (line) ─────────────────────────────────────────────
             ↕ 24
FilterBar    [Qidiruv] [Select…] [Chip…]  ·  "3 filtr · Tozalash"   [Davr]
             ↕ 24
Hero         AI xulosa (to'liq kenglik)  yoki  KPI hero (KpiRing + ScaleBar)
             ↕ 16
StatGrid     4 × StatCard (auto-fit minmax 240)
             ↕ 32 (section-gap)
ChartGrid    12-ustun: 6+6 / 4+4+4 / 8+4
             ↕ 32
DataTable    karta ichida (toolbar + jadval + pagination)
```

### 5.2 Kontekstual primary
Ekranda (sahifa yoki dialog) **bitta** `primary`. Disclosure/forma ochilsa — formaning submit'i primary bo'ladi, sahifa CTA'si `secondary` ga tushadi.

### 5.3 Karta darajalari
**Hero** (shadow-1, padding 24, radius-card, ixtiyoriy `--te-hero-bg` 3% teal tint) · **Standard** (line, padding 20) · **Inset** (`surface-2`, chegarasiz, padding 12–16, radius-md).

### 5.4 Dashboard grid (1440)
Sidebar 248 + kontent 1192 − 2×32 = 1128px → 4 StatCard × 270, ChartCard 6/12 = 552px (Donut 160 + legenda 320 sig'adi), 4/12 = 360px (faqat Donut legenda pastda yoki Sparkline).
390: 1 ustun, StatCard'lar 2×2 **kompakt** (qiymat `title-lg`, split yashirin).

---

## 6. Komponentlar spetsifikatsiyasi

Har komponent: tokenlar orqali, ikki mavzu, `className`, klaviatura, matnlar `ui/strings.ts`. Holat matritsasi: **D**efault / **H**over / **F**ocus / **A**ctive / **Dis**abled / **L**oading / **E**rror.
Umumiy holat qoidalari: Hover = `--te-hover` overlay (yuza ustiga), Active = `--te-active`, Focus = `2px ring + 2px offset` (input ichida `0 0 0 4px ring/18%`), Disabled = `opacity .5` + `cursor:not-allowed` + `aria-disabled`, Loading = spinner/skeleton + `aria-busy`, Error = `danger` chegara + `caption danger-fg` xabar + `aria-invalid`.

### 6.1 AppShell
**Anatomiya:** `SkipLink` · `Sidebar` (chap) · `Topbar` (yuqori, sticky) · `Banner` slot · `main` (max 1600, page-px) · `CommandPalette` (portal) · `ToastRegion`.
**Qachon:** barcha autentifikatsiyalangan sahifalar. Auth sahifalar — `AuthLayout` (markazlashgan karta 400px, `--te-auth-bg`, `BrandMark` 40px + "Tyutor ERP" title-lg + OTM nomi body-sm muted, footer caption).
**Holatlar:** banner bor/yo'q; sidebar expanded/collapsed/mobil-sheet; offline (`navigator.onLine=false` → warning banner "Internet aloqasi yo'q"); HEMIS pauza banneri.
**Qoidalar:** `[` collapse, `⌘K` palette, `g` + harf navigatsiya, `?` qisqa tugmalar ro'yxati (Dialog). Mavzu `<head>` inline nonce skripti bilan (FOUC yo'q).

### 6.2 Sidebar (guruhlangan, collapse)
**Anatomiya:** `WorkspaceHeader` (BrandMark 28 + "Tyutor ERP" label 600 + OTM caption; bosilsa — workspace menyusi) · `NavGroup[]` (overline sarlavha, 20px oraliq) · `NavItem` (32px; ikon 16/20 + label 13/20 500 + `Count` o'ngda) · bo'sh joy · `SyncStatus` (nuqta + "Sinxron 09:10", warning/danger holatlar) · `CollapseButton`.
**NavItem holatlari:** D `nav-fg` ikon `nav-muted` · H `nav-hover` · F `nav-ring` inset · A (current) `nav-active` fon + `nav-active-fg` 600 + ikon `nav-active-fg` · Dis (ruxsatsiz — umuman ko'rsatilmaydi) · badge: `Count` (11/16 600, min-w 18, `neutral-soft`; muhim — `primary` solid).
**Collapsed (64):** faqat ikon (20), Tooltip o'ngda 0ms (label + sanoq + qisqa tugma), sanoq — 16px doira ikon ustida (raqam bilan, nuqta emas). Guruhlar orasi 1px `nav-line` 24px ichkarida.
**Mobil (< 1024):** `Sheet side="left"` 296px, xuddi shu komponent (`bg-nav`), band 44px.
**Qachon:** asosiy navigatsiya (UX §1.2 guruhlari). Ichki bo'limlar (Sozlamalar) — ikkinchi darajali `SubNav` (sahifa ichida chap ustun 220px), sidebar emas.

### 6.3 Topbar (⌘K, davr tanlagich, bildirishnoma)
**Anatomiya (chapdan):** `MenuButton` (< 1024) · `Breadcrumb` (Guruh / Sahifa — body-sm, oxirgisi fg 500; ≤ 3 daraja, o'rtasi `…` menyuga) · flex · `SearchTrigger` (320px, h-md, `surface-2` fon, `line` chegara, ikon search 16 + "Qidirish…" subtle + `Kbd ⌘K` o'ngda; < 768 → IconButton) · flex · `PeriodPicker` · `NotificationBell` · `UserMenu` (Avatar 28 + ism (md+) + chevron).
Til va mavzu → `UserMenu` ichiga (segment "O'zb | Ўзб", mavzu 3 holat: Yorug'/Qorong'i/Tizim).
**PeriodPicker:** `Button variant="secondary" size="sm"` "2026 · 4-chorak ▾" + holat nuqtasi (davr `open` success / `review` warning / `closed` info); popover: o'quv yillari bo'yicha guruhlangan choraklar ro'yxati (StatusPill bilan), "Joriy davr" yorlig'i. URL `?period=` bilan sinxron; KPI kontekstidan tashqari sahifalarda yashirin.
**NotificationBell:** IconButton + `Count` badge (danger solid, 11/16 600, max "99+", `ring-2 ring-topbar-solid`); popover 380×≤520 (e2): header "Bildirishnomalar" + `SegmentedControl` Hammasi/O'qilmagan + "Hammasini o'qildi" link; ro'yxat elementi: tone ikon 32 doira · sarlavha 13/20 500 · 2 qator body-sm muted · `formatRelative` caption · o'qilmagan nuqta 8px primary; footer "Barchasini ko'rish →". Bo'sh: EmptyState compact "Yangi bildirishnoma yo'q".
**Holatlar:** scroll>0 → pastki chiziq `line` → `line` + `shadow-1`; banner bo'lsa topbar ostida.

### 6.4 PageHeader (breadcrumb, amallar)
**Anatomiya:** `Breadcrumb` (faqat chuqurlik ≥ 2: `/tutors/[id]`, `/kpi/models/[id]/…`) · `Title` (headline 24/32; ixtiyoriy prefix — Avatar 40 yoki ikon) · `Meta` qatori (StatusPill, "Yangilangan 09:10", davr; caption subtle, `·` ajratgich) · `Description` (body-sm muted, max 72ch) · `Actions` (o'ngda: ≤ 1 primary + ≤ 2 secondary + `MoreMenu`) · `Tabs` (line, pastda, `-mb-px`).
**Holatlar:** loading (title skeleton 240×32), mobil — amallar title ostiga, ikkilamchilar `MoreMenu` ga.
**Qachon:** har sahifaning birinchi elementi. Topbar breadcrumb'i bo'lsa PageHeader breadcrumb'i ko'rsatilmaydi (dublikat yo'q).

### 6.5 StatCard (trend, sparkline)
**Anatomiya:** `Label` (body-sm 500 muted; ixtiyoriy info Tooltip ikon 14) · `Value` (display-sm tnum + birlik 0.6em muted) · `Trend` (pill: ↑/↓ ikon 12 + "4,2%" caption 600, `success-soft/danger-soft`; neytral ±1% → `neutral-soft` "→"; `deltaInverse`) + `deltaLabel` ("o'tgan chorakka") caption subtle · `Sparkline` (o'ngda yoki pastda, 96×32, 1.5px chiziq `chart-1`, oxirgi nuqta 4px, maydon 8% fill; zone bo'lsa chiziq rangi zone) · `Footer` (ixtiyoriy: `split` — "qiz 7 210 · o'g'il 5 270" yoki `Progress` "91 / norma 150").
**Ikon:** ixtiyoriy, **neytral** (32 plitka `sunken`, ikon 16 `muted`); rangli — faqat `status` propsi bilan (masalan zone bad).
**Holatlar:** D · H (href bo'lsa: `shadow-1`, `line-strong` chegara, label → fg, o'ngda chevron paydo bo'ladi 120ms) · F (ring) · L (skeleton: label 40%×12, value 55%×30, sparkline 96×32) · E (value "—" + caption danger-fg "Yuklanmadi" + retry ikon) · Empty (value "—", Tooltip "Ma'lumot yo'q").
**Qachon:** sahifa tepasidagi 3–5 asosiy raqam. 6+ bo'lsa — ikkinchi qator emas, `StatStrip` (bitta karta ichida 6 ustunli kompakt qator, ajratgichlar bilan).

### 6.6 ChartCard
**Anatomiya:** `CardHeader` (title-sm + subtitle body-sm muted + o'ngda: `SegmentedControl` Grafik/Jadval (xs), `MoreMenu`: CSV, PNG, "To'liq ekran") · `Legend` (sarlavha ostida, interaktiv: bosilsa seriya yashiriladi, `aria-pressed`) · `Plot` (min-h 200, ResizeObserver) · `Footer` (caption subtle: manba + "Yangilangan 09:10"; `Demo` badge warning).
**Holatlar:** L — `SkeletonChart kind` (bar/donut/line), 300ms kechikish · Empty — `EmptyState compact variant="no-data"` ("Bu davr uchun ma'lumot yo'q" + "Davrni o'zgartirish") · E — neytral blok, danger ikon, requestId, "Qayta urinish" · Data · Table-view.
**Qachon:** har grafik; grafik ChartCard'siz ishlatilmaydi (a11y muqobili kafolati).

### 6.7 DataTable (sticky header, ustun sozlash, zichlik, tanlash, bulk)
**Anatomiya:**
1. `Toolbar` — chap: `SearchInput` (280, `/` kbd, `line-strong` chegara), `FilterBar` chiplari; o'ng: natija soni (caption muted, `aria-live`), `ViewMenu` (ikon `columns` + "Ko'rinish": zichlik segment Qulay/Zich, ustunlar checkbox ro'yxati drag-tartib bilan, "Standartga qaytarish"), `Export` (DropdownMenu CSV/Excel, scope "Joriy sahifa / Hammasi"), asosiy amal.
2. `BulkBar` (tanlov > 0 bo'lsa toolbar o'rnini egallaydi, 180ms slide): "12 tanlandi" + "Hammasini tanlash (1 240)" link + amallar (secondary sm) + "Bekor" ghost. `primary-soft` fon.
3. `Header` — sticky (`top: 0` karta ichida yoki `top: topbar-h` sahifa skrolida), `surface-2`, caption 600 muted, sort tugma (ikon 14: ↕ subtle / ↑↓ fg), `aria-sort`; guruhlangan sarlavha (2 qator) `group` bo'yicha; ustun kengligini o'zgartirish tutqichi (4px, hover `line-strong`).
4. `Body` — qator 40/32 (coarse 48/44); hover `hover`; selected `selected` + chap 2px `primary`; active (drawer ochiq) `selected` + 600 birinchi ustun; `rowTone` chap 3px danger/warning; birinchi ustun sticky (`shadow` o'ngda skroll bo'lsa); raqamlar o'ngga tnum; bo'sh "—" subtle.
5. `SelectColumn` — 40px, Checkbox (header'da indeterminate), Shift+klik diapazon.
6. `RowActions` — oxirgi ustun 40px, `more` IconButton (hover'da ko'rinadi, fokusda doim), DropdownMenu.
7. `Footer` — jami qatori (surface-2, 600) va `Pagination` (chapda "1–50 / 1 240", o'ngda sahifa o'lchami 50/100/200 + oldingi/keyingi + raqamlar).
**Holatlar:** L (8 qator skeleton layoutga mos, header saqlanadi) · Empty (EmptyState compact + CTA) · No-results ("Filtrlarni tozalash") · E (Alert inline + requestId + retry) · Partial (sinxron davom etmoqda — info Alert toolbar ostida).
**Qoidalar:** zichlik va ustunlar `localStorage te-table:<id>` (bitta kalit); `Enter` → drawer, `Space` → tanlash, `j/k` → qator, `x` → tanlash. 390px: gorizontal skroll + sticky birinchi ustun yoki `cardLayout` (qator → karta; ≤ 4 maydon).
**Qachon:** > 5 qatorli har qanday ro'yxat. ≤ 5 qator va amalsiz — `DescriptionList` yoki oddiy `Table`.

### 6.8 FilterBar
**Anatomiya:** `FilterButton[]` (pill, h-sm, `line-strong` dashed chegara + plus ikon "Fakultet" → qiymat tanlangach solid chegara "Fakultet: Fizika-matematika ×") · `FilterChips` (tez filtrlar, `aria-pressed`, tanlangan `primary-soft`) · `ClearAll` link ("Tozalash", faqat ≥ 1 faol) · `SavedViews` (ixtiyoriy DropdownMenu "Saqlangan ko'rinishlar").
**Popover:** Combobox (qidiruvli, multi, checkbox), DateRange, Range slider (GPA).
**Mobil:** "Filtrlar (3)" tugmasi → `Sheet side="bottom"` 85vh, pastda sticky "Qo'llash (124 natija)" primary + "Tozalash".
**Holatlar:** faol filtr soni badge; URL `?f.faculty=..` (D2 qoidasi).

### 6.9 Tabs
**Variantlar:** `line` (sahifa bo'limlari; 40px; indikator 2px primary, 240ms siljiydi — `transform` bilan) · `pill`/`SegmentedControl` (ko'rinish almashtirish; 28px; tanlangan `surface` + `shadow-1` + `line-strong` chegara (light, L-7)) · `vertical` (sozlamalar SubNav).
**Holatlar:** D muted · H fg · F inset ring · A (selected) fg 600 + indikator · Dis 40% · Count badge (`TabCount`) · Overflow — skroll + chap/o'ng fade + strelka tugmalari (9 tab monitoring).
**Qachon:** `LinkTabs` — URL segmenti (`/dashboard/[tab]`); `Tabs` — sahifa ichki holat (drawer ichida).

### 6.10 Drawer / Sheet
**Anatomiya:** `Header` (sticky; title-lg + description body-sm muted; o'ngda: oldingi/keyingi (←/→, "3 / 48"), `MoreMenu`, Close) · `Body` (skroll, padding 24, bo'limlar 24 oraliq) · `Footer` (sticky; chapda ikkilamchi, o'ngda primary).
**O'lchamlar:** sm 480 (forma), md 640 (tahlil), lg 880 (KPI tahlili 2 ustun), full (mobil). Sheet: `side="bottom"` (mobil filtr, ≤ 85vh, tutqich 32×4).
**Harakat:** kirish 320ms decel (translateX 100%→0 + overlay fade), chiqish 200ms accel. Overlay `--te-overlay`. Esc, fon bosish (dismissible), fokus tuzog'i, fokus qaytarish; ochiq qator jadvalda `active`.
**Holatlar:** L (header skeleton + body skeleton), E (body ichida EmptyState error), dirty forma yopilganda `ConfirmDialog` "Saqlanmagan o'zgarishlar".
**Qachon:** ro'yxatdan kontekstni yo'qotmay tafsilot/tahrir. Mustaqil sahifa kerak bo'lsa (ulashiladigan URL) — `?drawer=id` + to'liq sahifa versiyasi.

### 6.11 Dialog (Modal, ConfirmDialog)
**Anatomiya:** ikon (ixtiyoriy, 40 doira tone-soft) · title-lg · description body muted · body · footer (o'ngda: Bekor (secondary) + Tasdiq (primary/danger)). O'lcham sm 400 / md 560 / lg 720.
**ConfirmDialog:** `tone danger` → tasdiq tugmasi danger; `requireComment` → Textarea (min 10 belgi, sanagich); `typeToConfirm` → input (masalan davr nomi); tasdiq async → loading, xato inline.
**Harakat:** 240ms decel, scale .96→1 + fade; chiqish 160ms.
**Qachon:** qaytarilmas/xavfli amal, qisqa majburiy kiritish. Uzun formalar — Drawer.

### 6.12 Toast
**Anatomiya:** tone ikon 20 · title 13/20 600 · description body-sm · action (link-tugma) · close · progress chizig'i (2px, pastda, avto-yopiladigan).
**Ko'rinish:** light'da **inverse** (`--te-toast-surface` navy, matn oq) — Material 3 snackbar, fondan aniq ajraladi; dark'da e4.
**Joy:** o'ng past (desktop), past markaz to'liq kenglik −16 (mobil). Stack max 3 (ustma-ust 8px offset, hover'da yoyiladi).
**Muddat:** 5s (info/success), 8s (warning), qo'lda (danger). Hover/fokusda pauza. `role=status` / `alert`.
**Qachon:** amal natijasi (saqlandi, yuborildi, xato). Fon jarayoni (eksport tayyor) — toast + bildirishnoma.

### 6.13 EmptyState
**Anatomiya:** ikon (40 doira `sunken`, ikon 20 — variant toni) · title-sm · description body-sm muted (max 48ch) · CTA (primary yoki secondary) + ikkilamchi link ("Yo'riqnoma").
**Variantlar:** `empty` (birinchi marta — CTA "Dalil qo'shish") · `no-results` (filtr — "Filtrlarni tozalash") · `no-data` (davr — "Davrni o'zgartirish") · `forbidden` (lock, warning — "Ruxsat so'rash") · `error` (neytral fon, danger ikon, requestId mono, "Qayta urinish") · `disabled` (funksiya o'chiq — "Sozlamalarda yoqish" admin uchun).
**O'lcham:** full (sahifa, py 64), compact (karta/jadval, py 32).
**Qachon:** har ro'yxat/grafik/panel bo'sh holati. Illyustratsiya ishlatilmaydi.

### 6.14 Skeleton
Primitiv `Skeleton` (radius-sm, `--te-skeleton` fon, shimmer `--te-skeleton-highlight` 1.6s) + kompozitlar `SkeletonStatCard`, `SkeletonTable`, `SkeletonChart kind`, `SkeletonDrawer`, `SkeletonText lines`.
Qoidalar: layoutni aynan takrorlaydi (CLS 0); 300ms dan tez kelgan javobda ko'rsatilmaydi (`useDelayedFlag`); konteynerda `aria-busy`, ichida sr-only "Yuklanmoqda…"; reduced motion → shimmer yo'q, opacity pulse ham yo'q.

### 6.15 Badge / StatusPill
**Badge:** `tone × variant (soft/outline/solid) × size (sm 20 / md 24)`; ikon yoki nuqta; `Count` (raqamli doira) alohida komponent.
**StatusPill:** nuqta 6px + matn; `running` → spinner 10; dark'da `*-line` 1px chegara; jadvalda `sm`. Yorliqlar — DESIGN v1 §2 (o'zgarmaydi).
**KpiCategoryBadge:** tier ikon (trophy/trendUp/minus/alert/circleDashed) + matn; `forced` → `.te-forced` shtrix + lock + Tooltip (buzilgan talab).
**Qachon:** Badge — teg/sanoq/xususiyat; StatusPill — workflow holati; KpiCategoryBadge — faqat KPI toifasi.

### 6.16 KPI ring / gauge
**KpiRing:** sm 56 / md 96 / lg 140 / xl 180 (hero); qalinlik d×0.09 (min 6); trek `kpi-track`; yoy tier solid, uchi yumaloq, 12 dan soat yo'nalishida; markazda ball (`display-md` lg da; kasr qismi 0.6em muted) + toifa (caption 600 tier-fg, forced → lock). Kirish: yoy 0→qiymat 600ms decel, count-up. `role=meter`.
**KpiGauge** (yangi, 180° yarim doira): bands (qoniqarsiz/qoniqarli/samarali/yuqori) segmentlari 2px oraliq bilan, qiymat ignasi + o'rtacha marker. Qachon: dashboard hero "Universitet o'rtacha KPI" — shkala konteksti muhim bo'lganda.
**KpiScaleBar:** 4 segment (diapazon proporsional), segment ostida nom + diapazon (caption), marker uchburchak 8px + qiymat yorlig'i; `markers[]` (tyutor + o'rtacha, ikkinchisi outline).

### 6.17 ProgressBar (`Progress`)
**Anatomiya:** label (body-sm) · qiymat o'ngda (caption tnum "10,5 / 12") · trek (h 4/6/8, radius-full, `sunken`) · to'ldirish (tone/zone) · ixtiyoriy marker (norma chizig'i 2px fg).
**Holatlar:** determinate, indeterminate (fayl yuklash boshlanishi — 1.2s siljuvchi segment), overflow (max'dan oshsa to'liq + "+10,70" caption subtle), error (danger + ikon).
**Qachon:** mezon balli (meter), yuklash (progressbar), yuklama "91 / norma 150".

### 6.18 Stepper (tasdiqlash oqimi)
**Anatomiya (gorizontal):** bosqich = doira 24 (done: primary solid + check; current: primary 2px halqa + ichki nuqta + `aria-current="step"`; upcoming: `line-strong` halqa; rejected: danger solid + x; returned: warning solid + undo; skipped: dashed) + label (label 500) + meta (caption subtle: aktyor, sana) · bog'lovchi chiziq 2px (done — primary, aks holda `line`).
Joriy bosqich yonida `SlaIndicator` pill ("2 kun qoldi" / "1 kun kechikdi").
**Vertikal** (drawer ichida): chap ustunda doiralar, o'ngda label + izoh (body-sm) — Timeline bilan birlashtirilishi mumkin.
**Qachon:** dalil marshruti (Topshirildi → Dekan → Komissiya → Tasdiqlandi), davr hayot sikli. ≤ 6 bosqich.

### 6.19 FileDropzone (`FileUpload`)
**Anatomiya:** zona (min-h 120, 1.5px dashed `line-strong`, radius-card, `surface-2`): upload ikon 24 · "Faylni shu yerga tashlang yoki **tanlang**" (link primary) · caption "PDF, JPG, PNG, DOCX, XLSX · 10 MB gacha · 10 tagacha" · `Fayl tanlash` tugma (klaviatura). Ro'yxat: har fayl qatori 48px — tur ikon (pdf/img/doc 20) · nom (truncate) + hajm caption · Progress xs · `scan_status` StatusPill · amallar (ko'rish, o'chirish, qayta urinish).
**Holatlar:** D · H/drag-over (`primary` dashed chegara, `primary-soft` fon, matn "Qo'yib yuboring") · F (ring) · Dis (opacity .5, "Davr yopilgan" sababi caption) · L (qatorda progress) · E (qator danger chegara + sabab: "Hajm 10 MB dan katta"; rad etilgan fayllar ro'yxatga qo'shilmaydi, zona ostida inline xato) · Infected (danger pill, faylni yuklab olish bloklangan).
**Qachon:** dalil, portfolio, import. Mobil — `capture` ixtiyoriy, zona 96px.

### 6.20 Timeline (audit / holat tarixi)
**Anatomiya:** `<ol>`; kun guruhi sarlavhasi (overline "12-dekabr, 2026"); element: chap — 8px nuqta (tone) yoki Avatar 24 + vertikal 1px `line` chiziq; o'ng — "**Aktyor** · rol" (body-sm 500 + muted) · amal ("holatni o'zgartirdi") · `from → to` StatusPill sm · izoh (inset blok `surface-2`, body-sm, 3 qatordan oshsa "Ko'proq") · vaqt (caption subtle, Tooltip'da to'liq sana-vaqt).
**Holatlar:** L (3 skeleton element), Empty ("Hali tarix yo'q"), "Yana yuklash" (cursor), filtr (amal turi).
**Qachon:** dalil tarixi, audit jurnali, sinxron tarixi. PII/sir ko'rsatilmaydi.

### 6.21 Avatar
**O'lchamlar:** xs 20 · sm 24 · md 32 · lg 40 · xl 56 · 2xl 72 (**o'zgardi**: 28/36 → 24/32 — 8-grid).
**Anatomiya:** rasm (HEMIS proksi) yoki initsiallar (2 harf, 600, fon — ismdan deterministik 6 neytral-ton xesh: `--te-avatar-1…6`, matn ≥ 4.5:1) · `ring-1 ring-line` · status nuqtasi (online) · `AvatarGroup` (−8px overlap, "+3").
**Holatlar:** loading (sunken doira), error (initsiallarga qaytish), dark (`brightness .92`).

### 6.22 Tooltip
**Anatomiya:** e2 inverse (light'da `#131c2e` fon + oq matn; dark'da `#21304b`), radius-sm, padding 6×8, caption 12/16, max-w 280, strelka 6px; ixtiyoriy `Kbd` (qisqa tugma).
**Xatti-harakat:** hover 400ms kechikish (keyingilari 0ms "warm-up" 300ms ichida), fokusda darhol, Esc yopadi, `aria-describedby`; touch'da long-press. Faqat qo'shimcha ma'lumot.
**Qachon:** ikon-tugma nomi, collapsed sidebar, qisqartirilgan matn, grafik belgi (ChartTooltip — alohida, boyroq).

### 6.23 Qo'shimcha primitivlar (qisqa)
`DropdownMenu` (e2, item 32px, ikon 16, kbd o'ngda, separator, danger item, submenu; ↑/↓/Home/End/harf) · `Combobox` (multi: chiplar + "+3", async, virtual ro'yxat > 100) · `DateRangePicker` (2 oy, presetlar: "Joriy chorak", "O'tgan chorak", "O'quv yili") · `Checkbox/Radio/Switch` (16px, `line-strong`, checked primary, indeterminate) · `CommandPalette` (e4, 640×≤480, input 48px, guruhlar: Sahifalar / Tyutorlar / Talabalar / Amallar, natija 40px ikon+label+hint, ↑/↓ Enter, so'nggi qidiruvlar) · `Kbd` · `DescriptionList` · `CopyField` · `SecretField` · `AiSummaryCard` (hero, `--te-ai-bg`, sparkles ikon, "AI tomonidan yaratilgan — tekshiring" caption, Yangilash, skeleton 4 qator).

---

## 7. Ikonografiya

Lucide geometriyasi (24 grid, 1.75 stroke ≤ 16px, 1.5 stroke ≥ 20px), `currentColor`, `aria-hidden` (nomlanmagan). O'lchamlar: **14 / 16 / 20 / 24** — boshqalari taqiqlangan.
Qo'shiladigan nomlar (lucide 1:1): `columns3, rows3, command, calendarRange, building2, house, clock, timer, paperclip, image, fileType (pdf), history, externalLink, gripVertical, squareCheck, squareMinus, bellOff, slidersHorizontal, undo2, circleCheck, circleX, circleAlert, mapPinned, phone, idCard, handshake, bookOpen, award, flag, eyeOff, arrowUpRight, arrowDownRight, sparkle, wifiOff, database, refreshCcwDot, listFilter, chartLine, chartPie, gauge`.

---

## 8. Grafik dvigateli talablari (F1)

1. `useChartSize(ref)` — `ResizeObserver`, SSR'da `width` fallback (`initialWidth` prop), haqiqiy px koordinatalar.
2. `ChartTooltip` + `useChartKeyboard` (←/→, Home/End, Enter = onClick).
3. Formatlash: `formatCompact` (o'q), `formatNumber` (tooltip), `formatPercent`.
4. Animatsiya util `useEnterAnimation` (IntersectionObserver — faqat ko'ringanda bir marta).
5. Yangi: `Sparkline`, `LineChart` (crosshair), `KpiScaleBar`, `KpiGauge`, `Heatmap`, `Histogram`.
6. Visual test: har grafik 3 ma'lumot holatida (bo'sh, 1 element, 30 element) × 2 kenglik (360, 720).

---

## 9. Dark mode qoidalari

- Tonal elevation (§1.2); soya faqat e3+.
- Solid katta yuzalar (> 40×40) uchun brend teal-500, yorqin 400/300 — faqat matn/ikon/chiziq.
- Status soft 16% + line chegara; grafik ranglari alohida dark slotlari (§4.1).
- Rasmlar `brightness(.92)`, oq fonli logolar uchun `--te-logo-plate` (oq 92% plastinka).
- Mavzu tanlovi: Yorug' / Qorong'i / Tizim (standart — Tizim); SSR'da inline nonce skript.

---

## 10. Kontent va mikro-matn (qisqa)

- Sarlavhalar sentence-case ("Tyutor KPI tahlili", "Tasdiqlash navbati").
- Tugmalar — fe'l ("Saqlash", "Yuborish", "Qaytarish"), noaniq "OK" yo'q.
- Raqam formati: `12 480`, `79,72`, `84%`, sana `10.12.2026`, vaqt `14:20`, nisbiy "5 daqiqa oldin".
- Bo'sh qiymat — `—` (em-dash), "null/undefined/0" emas.

---

## 11. Migratsiya rejasi (orqaga moslik)

| Bosqich | Ish | Egasi | Xavf |
|---|---|---|---|
| 0 | R-01 redirect, R-02 `/dev` ochiq, visual snapshot pipeline | B2, F1, Q | yo'q |
| 1 | Inter self-host; tokens-v2 → `tokens.css` (nomlar saqlanadi, qiymatlar yangilanadi); mavzu inline skript | D1, F1 | snapshot diff — kutilgan |
| 2 | Tooltip, DropdownMenu, SegmentedControl, Checkbox/Switch, Count — DataTable/ChartCard/LangSwitch nusxalarini almashtirish | F1 | F2/F3 importlari o'zgarmaydi |
| 3 | Grafik dvigateli (§8), StatCard v2 (sparkline/trend), KpiScaleBar/Gauge | F1 | dashboard vizual o'zgaradi |
| 4 | Topbar v2 (⌘K, PeriodPicker, Bell popover), Sidebar v2 | F1, B (search API) | — |
| 5 | Stepper, Timeline, FileDropzone, ConfirmDialog, DateRangePicker, Combobox | F1 | F3 KPI moduli bloklanmasin — 2-bosqich bilan parallel |

---

## 12. Sifat darvozasi (CI)

- Playwright visual: `/dev/ui` (kit), `/dev/ui?role=tutor|dean`, `/dev/kpi-panel`, `/login` × {1440×900, 390×844} × {light, dark} (+ `uz-Cyrl` 1440).
- axe-core: 0 serious.
- `scripts/contrast-check.mjs`: tokens-v2 dagi barcha juftliklar (§1.3, §4.1) — WCAG chegaralari.
- stylelint: hex/rgb komponentlarda yo'q, `text-[`, `rounded-[`, `shadow-[` yo'q; px 4 ga karrali.
- Lighthouse (lokal, `127.0.0.1:3200`): a11y ≥ 95, CLS < 0.05.
