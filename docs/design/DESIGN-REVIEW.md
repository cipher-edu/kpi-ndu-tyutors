# DESIGN REVIEW — Tyutor ERP (UI kit v1.1, qobiq, login)

> Muallif: Lead Product Designer / Design System (Staff) · Sana: 2026-12-11 · Holat: **tanqid + aniq yechimlar** (kod yozilmagan).
> Taqqoslash darajasi: Google Material 3, Linear, Vercel, Stripe Dashboard. Har topilma: **Joy → Muammo → Nega muhim → Yechim (token/komponent)**.
> Yechimlarning to'liq spetsifikatsiyasi: `docs/design/DESIGN-V2.md`, tokenlar: `docs/design/tokens-v2.css`.
> Muhit: faqat LOCAL — `http://127.0.0.1:3200` (prod domen chetda, foydalanuvchi qarori).

---

## 0. Metodologiya va cheklovlar

- Playwright (chromium) bilan `1440×900` va `390×844`, `prefers-color-scheme: light|dark`, deviceScaleFactor 1.
  Skript va rasmlar: `/private/tmp/claude-501/s/210393993340/scratchpad/shots/` (`shoot.mjs`, `shoot2.mjs`).
- Ko'rilgan holatlar: `/login` (boshlang'ich, "Tyutor login/parol" ochilgan, bo'sh yuborish xatosi, `?error=`), ikkala mavzu, ikkala o'lcham.
- **`/dev/ui`, `/dev/ui?role=tutor|dean`, `/dev/kpi-panel` — skrinshot qilinmadi**: middleware sessiyasiz so'rovni
  `307 → http://localhost:3200/login?next=/dev/ui` ga yo'naltiradi (pastda **R-01**). Topshiriq bo'yicha login talab qiladigan sahifalarga kirilmadi
  (cookie soxtalashtirilmadi). Shu sababli UI kit, qobiq, grafiklar va KPI paneli **manba kodi bo'yicha** tahlil qilindi
  (`src/components/ui/**`, `src/components/shell/**`, `src/components/dashboard/Overview.tsx`, `src/components/kpi/KpiAnalysisPanel.tsx`,
  `src/styles/tokens.css`, `src/styles/globals.css`) — o'lchamlar/klasslar koddan aniq olindi.
- Kontrast qiymatlari WCAG 2.x formulasi bilan hisoblandi (`/private/tmp/claude-501/s/210393993340/scratchpad/contrast.mjs`, `c2.mjs`).
- Taqqoslash: `~/Desktop/karvon-admin` (faqat o'qildi) — `docs/DESIGN.md`, `src/styles/tokens.css`, `src/components/ui/*`.

### Umumiy baho

| O'q | Baho (10) | Qisqa |
|---|---|---|
| Token arxitekturasi (2 qatlam, semantik, dark) | 8 | Kuchli asos, karvon'dan to'g'ri olingan. Kamchilik — elevation, motion, data-viz tokenlari to'liq emas. |
| A11y intizomi (aria, meter, figure, jadval ko'rinishi) | 8 | Spetsifikatsiya yaxshi; amalda bir nechta o'z qoidasini buzadi (R-07, R-12). |
| Vizual sayqal (tipografiya, ritm, ierarxiya) | 5 | "Bootstrap-admin" darajasida: shrift yuklanmaydi, sarlavha shkalasi tekis, kartalar bir xil vaznda, rangli ikon plitkalar shovqini. |
| Grafiklar sifati | 4 | SVG'da shrift masshtablanadi (R-05), tooltip native `title`, interaktivlik yo'q, light palitraning 3 sloti < 3:1. |
| Qobiq (shell) to'liqligi | 5 | ⌘K, davr tanlagich, bildirishnoma popoveri, Tooltip, DropdownMenu yo'q (DESIGN §8 va o'zi va'da qilgan). |
| Komponent qamrovi vs DESIGN §7 | 5 | ~45% bajarilgan: Tooltip, DropdownMenu, Combobox, DatePicker, Checkbox/Switch, CommandPalette, Stepper, Timeline, FileUpload, KpiScaleBar, ZoneValue, SegmentedControl, ConfirmDialog yo'q. |

Xulosa: asos (tokenlar, a11y niyati) Google darajasiga yaqin; **ijro** (shrift, ritm, grafik dvigateli, interaktiv primitivlar, holat sayqali) hali emas.
Eng katta ta'sirli 10 ta ish — §11.

---

## 1. Funksional / muhit topilmalari (dizayn QA'ni bloklaydi)

### R-01 · KRITIK · Middleware redirect `127.0.0.1` → `localhost`
- **Joy:** `src/middleware.ts` (`const url = req.nextUrl.clone(); url.pathname = LOGIN_PATH; … NextResponse.redirect(url)`).
- **Muammo:** `curl -I http://127.0.0.1:3200/dev/ui` → `location: http://localhost:3200/login?next=%2Fdev%2Fui`; `/dashboard` ham xuddi shunday.
  Next dev `nextUrl` hostini `localhost` deb normallashtiradi.
- **Nega muhim:** BRIEF: "Brauzerda `localhost` EMAS, `127.0.0.1` ochiladi (cookie domeni mos bo'lishi uchun)" va HEMIS OAuth `localhost`ni rad etadi.
  Foydalanuvchi har qanday himoyalangan sahifani ochganda boshqa originga tushadi → `te_theme`/`te_lang`/sessiya/state-PKCE cookie'lari yo'qoladi,
  OAuth callback `127.0.0.1` ga qaytadi, sessiya `localhost`da emas → **login sikli**. Lokal ish rejimi (foydalanuvchi qarori) to'g'ridan-to'g'ri buziladi.
- **Yechim (B2):** redirect URL'ni `new URL(LOGIN_PATH, process.env.APP_ORIGIN)` dan quring (ARCHITECTURE §0 — `APP_ORIGIN` yagona manba);
  yoki `req.headers.get("host")` ni whitelist bilan ishlating. E2E test: `127.0.0.1` dan himoyalangan yo'l → `Location` hosti `127.0.0.1`.

### R-02 · YUQORI · `/dev/*` vitrinalari middleware ortida
- **Joy:** `src/app/dev/ui/page.tsx` izohi: "sintetik foydalanuvchi, **sessiyasiz**"; `middleware.ts` `isPublicPath` — `/dev` yo'q.
- **Muammo:** UI kit vitrinasi faqat login bilan ochiladi — kod niyati va amaldagi xatti-harakat zid.
- **Nega muhim:** Dizayn QA, vizual regressiya (Playwright snapshot) va D1/D2 ko'rib chiqishi HEMIS loginisiz imkonsiz → dizayn sifati tekshirilmaydi (shu review ham kod bo'yicha qilindi).
- **Yechim (B2+F1):** `NODE_ENV === "development"` da `/dev/*` ni ochiq yo'l qiling (sahifa o'zi prod'da `notFound()`), yoki dev-only seed sessiya.
  Keyin `tests/visual/*.spec.ts` — har PR'da 5 sahifa × 2 mavzu × 2 viewport snapshot (DESIGN-V2 §12).

### R-03 · YUQORI · Inter shrifti umuman yuklanmaydi
- **Joy:** `src/app/layout.tsx` (next/font yo'q), `globals.css` (`@font-face` yo'q); `QUESTIONS.md:87` ochiq ("Inter woff2 … hozir system-ui").
- **Muammo:** `--te-font-sans: "Inter", …` faqat foydalanuvchida o'rnatilgan bo'lsa ishlaydi. Windows'da Segoe UI, Android'da Roboto, macOS'da SF Pro.
  `font-feature-settings: "cv11","ss01"` — Inter'ga xos, boshqa shriftlarda e'tiborsiz. Kirill/`ʻ` (U+02BB) glif sifati platformaga bog'liq.
- **Nega muhim:** Raqamlar asosiy kontent (ERP). Turli shriftlarda `tabular-nums` kengligi, jadval ustunlari, KPI ring markazidagi ball — tekis emas;
  dizayn "har mashinada boshqacha" ko'rinadi. Linear/Vercel darajasining birinchi sharti — boshqariladigan shrift.
- **Yechim (D1+F1):** `next/font/local` bilan **Inter Variable** (`InterVariable.woff2`, `wght 400–700`, subset latin + latin-ext + cyrillic, ~110 KB),
  `display: swap`, `adjustFontFallback`, CSS o'zgaruvchi `--te-font-sans` ga ulanadi. Raqamlar uchun `font-feature-settings: "tnum","cv11","ss01"`.
  D1 fayllarni `src/styles/fonts/` ga qo'yadi (SIL OFL — litsenziya fayli bilan).

### R-04 · O'RTA · Mavzu: birinchi yuklanishda FOUC va noto'g'ri ikon
- **Joy:** `src/app/layout.tsx` (cookie yo'q → `data-theme="light"`), `ThemeSync` (effektda), `ThemeToggle` (mount'da DOM'dan o'qiydi).
- **Muammo (skrinshotda ko'rinadi):** `login-d-dark.png` — OS qorong'i, sahifa qorong'i, lekin toggle **oy** ikonini ko'rsatadi (ya'ni "qorong'iga o'tish");
  interaksiyadan keyin (`login-form-dark.png`) — **quyosh**. Sabab: `ThemeToggle` effekti `ThemeSync` effektidan oldin ishlaydi. Shuningdek SSR light → hidratsiyadan keyin dark = oq miltillash.
- **Nega muhim:** Qorong'i mavzu — DESIGN §0 bo'yicha "asosiy vitrina"; har birinchi tashrifda oq chaqnash va noto'g'ri ikon — "arzon" sezgi.
- **Yechim:** D-51 da kelishilgan **CSP nonce'li inline skript** `<head>` da (`te_theme` cookie → localStorage → `matchMedia`) — React'dan oldin `data-theme` qo'yadi;
  `ThemeToggle` `useSyncExternalStore` bilan `data-theme` atributiga (MutationObserver) obuna bo'ladi. Toggle 3 holatli bo'lsin: Yorug' / Qorong'i / Tizim.

---

## 2. Login sahifasi (skrinshotlar bo'yicha)

Fayllar: `login-d-light.png`, `login-d-dark.png`, `login-m-light.png`, `login-m-dark.png`, `login-form-*.png`, `login-form-invalid-light.png`.

| # | Joy | Muammo | Nega muhim | Yechim |
|---|---|---|---|---|
| L-1 | Brend bloki | Logo — `TE` monogrammasi 38px plitkada; "Tyutor ERP" 16/600 va "Tizimga kirish" 18/600 — **ikkinchi darajali sarlavha birinchidan katta**. | Ierarxiya teskari: ko'z avval "Tizimga kirish"ga, brendga emas. Monogram — placeholder, ishonch bermaydi (universitet tizimi). | Brend: universitet gerbi/belgisi 40px + "Tyutor ERP" `title-lg 20/28 600` + OTM `body-sm muted`. "Tizimga kirish" o'chiriladi yoki `title-sm 16/24` ga tushiriladi (karta allaqachon login ekanini aytadi). `BrandMark` komponenti (DESIGN-V2 §6.1). |
| L-2 | Kompozitsiya 1440 | 420px karta bo'sh `#f3f6fa` maydon o'rtasida; vertikal markaz `top≈215px`, pastda 260px bo'shliq, chapda Next dev "N" belgisi. | Katta ekranda "bo'sh" — ishonch/brend kontekst yo'q. Stripe/Linear: karta yuqori 1/3 da (optik markaz), fon — yumshoq brend naqsh. | `AuthLayout`: karta `margin-top: clamp(48px, 14vh, 160px)` (optik markaz), fon — `--te-auth-bg` (navy→teal 4% radial gradient yoki nozik nuqta to'r), pastda footer: "© NavDU · Yordam · Holat" `caption`. |
| L-3 | Primary tugma, dark | Teal-400 `#2dd4bf` to'liq kenglikdagi 40px blok — ekrandagi eng yorqin element (L*≈78), to'q matn 7.79:1. | Qorong'i mavzuda yorqin katta solid — ko'zni "kuydiradi", Material 3 dark'da primary container tonlari pastroq. | Dark `--te-primary` solid → teal-500 `#14b8a6` (matn `#042f2c` 5.83:1), hover teal-400. Link/matn uchun teal-300 qoladi (`--te-link`). tokens-v2 §dark. |
| L-4 | "Tyutor login/parol bilan kirish" disclosure | Ochilganda karta ichida yana karta (`bg-surface-2` + border) — **ikki qavatli ramka**; "Kirish" tugmasi `secondary` (oq, kontur) — asosiy amal sifatida o'qilmaydi. | Card-in-card — ortiqcha chiziq, ritm buziladi. Formada submit — bitta aniq primary bo'lishi kerak; hozir sahifada 2 ta teng vaznli tugma. | Ichki konteyner chegarasi olib tashlansin (faqat `gap-4` + yuqorida `Divider`). Disclosure ochiq bo'lsa HEMIS tugmasi `secondary` ga tushadi, "Kirish" — `primary` (kontekstual primary qoidasi, DESIGN-V2 §5.2). |
| L-5 | Bo'sh yuborish (`login-form-invalid-light.png`) | Faqat yuqorida umumiy alert "Login va parolni kiriting."; maydonlar `aria-invalid`/qizil chegara olmaydi, maydon ostida xato yo'q, fokus birinchi xatoga ko'chmaydi. | DESIGN §4 o'zi talab qiladi: "Xato xulosa … + birinchi xatoga fokus", `aria-invalid`. Foydalanuvchi qaysi maydon xato ekanini ko'rmaydi. | `FieldRow error` → `--te-danger` chegara + 2px `--te-ring-danger` halqa + maydon ostida `caption danger-fg` ikon bilan; submit'da `focus()` birinchi invalid maydonga. Bo'sh maydon uchun klientda HTML5 `required` + maxsus xabar. |
| L-6 | Alert tonlari | Danger alert: `#fef3f2` fon + qizil ikon + qora matn — yaxshi; lekin radius 8 vs karta 14 vs ichki konteyner 12 — **3 xil radius bitta ko'rinishda**. | Radius shkalasi tartibsiz ko'rinadi (konsentrik qoida buzilgan). | Konsentrik radius qoidasi: ichki radius = tashqi − padding (DESIGN-V2 §3.3). Karta 12 → ichki element 8. |
| L-7 | Til/mavzu boshqaruvi | Karta ostida "O'zb | Ўзб" segmenti 24px balandlikda, mavzu ikon-tugmasi alohida, segment fonsiz holatda `O'zb` tanlanganini faqat oq fon ko'rsatadi (light'da fon `#f3f6fa` ustida oq = 1.08:1). | Tanlangan holat deyarli ko'rinmaydi (non-text 3:1 talab). Tap maqsadi 24px < 44 (mobil coarse — tokenlar 32 qiladi, lekin bu komponent `--te-h-*` ishlatmaydi). | `SegmentedControl` tanlangan segment: `bg-surface` + `shadow-xs` + `border line-strong` (3.49:1) yoki `primary-soft` fon + `primary-soft-fg` matn. Balandlik `--te-h-sm`. |
| L-8 | Matn | Pastdagi izoh 2 qator `fg-subtle` 12px — "Xodimlar … HEMIS orqali. Tyutorlar ham HEMIS orqali kirishi tavsiya etiladi." — HEMIS tugmasi ostidagi "hemis.nspi.uz sahifasiga o'tasiz" bilan takrorlanadi. | Matn shovqini; login ekranida har qator — kognitiv yuk. | Bitta qator qoldiring: "Barcha xodimlar va tyutorlar uchun tavsiya etiladi" tugma ostida; footerdagini olib tashlang. |
| L-9 | Mobil 390 | Karta `mx-4`, vertikal markazda; klaviatura ochilganda karta skroll qilinadi, lekin tepada 190px bo'sh. | Mobil'da kontent yuqoridan boshlanishi kerak (thumb zone, klaviatura). | `< 640px`: karta to'liq kenglik, chegarasiz (`bg-bg` ustida bevosita), `padding-top: 48px`, tugmalar `--te-h-lg` 48 (coarse). |
| L-10 | Fokus | Ochilgan formada login maydoni fokusda: dark'da teal halqa ko'rinadi (yaxshi); light'da `ring` teal-600 `#f3f6fa` ustida **3.45:1** — chegaraviy. | 3:1 dan o'tadi, lekin 1px input chegarasi bilan qo'shilib "qalinlashgan chegara"dek o'qiladi. | Fokus halqasi: `2px solid ring` + `2px offset` + input ichida `box-shadow: 0 0 0 4px rgb(ring/.18)` (Material 3 focus indicator). |

---

## 3. Vizual ierarxiya va kompozitsiya (qobiq + dashboard, kod bo'yicha)

### H-1 · Topbar breadcrumb sahifa sarlavhasini takrorlaydi
- **Joy:** `AppShell.tsx` — breadcrumb oxirgi bandi `font-semibold text-fg` ("Universitet dashboard"); `PageHeader` h1 22/700 — xuddi shu matn.
- **Muammo:** Ekranning yuqori 120px'ida bir xil nom ikki marta, ikkalasi ham qalin.
- **Nega:** Vertikal joy (900px ekranda ~13%) va diqqat isrofi. Linear/Vercel: topbar breadcrumb'i — `muted` va kontekst (guruh/ota), sarlavha — faqat bir marta.
- **Yechim:** Breadcrumb `body-sm muted`, oxirgi band `fg` lekin `500`; PageHeader'da breadcrumb faqat chuqur sahifalarda (`/tutors/[id]`) — DESIGN-V2 §6.4. Yoki topbar breadcrumb'ini butunlay PageHeader'ga ko'chirish (tavsiya).

### H-2 · StatCard qatori — "kamalak" ikon plitkalar
- **Joy:** `Overview.tsx:39–70` — 6 StatCard, har biri boshqa `tone` (primary, violet, danger, warning…) 36px rangli ikon plitkasi bilan; `Card.tsx` `toneBg`.
- **Muammo:** 6 xil to'yingan rang bir qatorda — rang semantikasi (danger = yomon) bezakka aylanadi; "Chetlatilgan" qizil plitkasi qiymat yaxshi bo'lsa ham qizil.
- **Nega:** DESIGN §0 "bezak kam" va §6.1 "holat ranglari kategorik sifatida ishlatilmaydi" qoidasiga zid. Google/Stripe: KPI kartalar monoxrom, rang faqat **o'zgarish yoki chegara** buzilganda.
- **Yechim:** `StatCard` ikon — `neutral` (sunken fon, `muted` ikon) standart; `tone` faqat `status` propsi orqali (qiymat zone'ga tushganda) va **qiymat yonidagi nuqta/pill**da. Sparkline + delta qo'shilsin (DESIGN-V2 §6.5).

### H-3 · Kartalar vazni bir xil — "asosiy" yo'q
- **Joy:** `Card`, `ChartCard`, `StatCard` — hammasi `border-line rounded-card bg-surface p-4/5`, soyasiz.
- **Muammo:** Sahifada 12–16 bir xil to'rtburchak; ko'z qayerdan boshlashni bilmaydi. Light'da `surface` vs `bg` 1.08:1, chegara 1.27:1 — kartalar fonga "eriydi".
- **Nega:** Dashboard o'qilishi — 5 soniya testi: "eng muhim raqam qaysi?" — javob yo'q.
- **Yechim:** 3 daraja: **Hero** (AI xulosa / asosiy KPI — `elevation-1` + kengroq padding 24), **Standard** (karta), **Inset** (`surface-2`, chegarasiz — karta ichidagi bloklar). Grid: `12-ustun`, StatCard 3/12, ChartCard 6/12 yoki 4/12 (DESIGN-V2 §5.4).

### H-4 · Card sarlavhasi vs ChartCard sarlavhasi nomuvofiq
- **Joy:** `Card.tsx` title `text-lg 16/24 600`, `ChartCard.tsx` title `text-base 14/20 600`.
- **Muammo:** Bir gridda yonma-yon ikki karta — sarlavha 2px farq bilan; ko'z "xato"ni sezadi.
- **Yechim:** Yagona `CardHeader` primitivi: sarlavha `title-sm 16/24 600` (T-2), subtitle `body-sm muted`, amallar o'ngda `size="xs"`.

### H-5 · Asosiy kontent kengligi 1600, lekin grid qoidasi yo'q
- **Joy:** `AppShell` `max-w-[var(--te-content-max)]`; sahifalar `grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6` (ad-hoc).
- **Muammo:** 1440 da 6 StatCard → 3+3 qator; 1536 da 6 ustun → karta kengligi ~200px, qiymat + split sig'maydi. Har sahifa o'z gridini yozadi.
- **Yechim:** `--te-grid-cols: 12`, `--te-gutter: 16/24`, breakpointlar `sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1536`; `StatGrid` `auto-fit minmax(220px,1fr)` (karta ≥ 220px kafolati).

---

## 4. Tipografiya

| # | Joy | Muammo | Nega muhim | Yechim |
|---|---|---|---|---|
| T-1 | `globals.css @theme` | Shkala 11/12/13/14/16/18/22/28/36 — qator balandliklari 14, 18, 26, 34 **4px gridga tushmaydi** (18, 26, 34). | Vertikal ritm buziladi: 13/18 matn yonida 32px tugma → baseline'lar suriladi; jadvalda 40px qatorda markazlash 1px siljiydi. | Barcha line-height 4 ga karrali: 11/16, 12/16, 13/20, 14/20, 16/24, 18/28, 24/32, 30/36, 40/48. DESIGN-V2 §2. |
| T-2 | Sarlavha qadamlar | 14 → 16 → 18 → 22: karta (16) va bo'lim (18) farqi 2px — ko'zga sezilmaydi; sahifa h1 22/**700**. | Material 3 / Linear qoidasi: qo'shni darajalar ≥ 1.2× yoki vazn farqi. 700 vazn Inter'da 22px da "og'ir". | h1 24/32 **600** −0.015em; h2 (bo'lim) 18/28 600; h3 (karta) 16/24 600 (karta va ChartCard bir xil); body 14/20 400; label 13/20 500. |
| T-3 | Raqamlar | StatCard 28/34 600, KpiRing lg 36/40; `te-num` faqat `tabular-nums`. | Katta raqamlarda Inter'da `tnum` + manfiy letter-spacing (−0.02em) bo'lmasa "tarqoq" ko'rinadi; `1` raqami tor. | `display-sm 30/36 600 −0.02em tnum` (StatCard), `display-md 40/48 600 −0.025em` (KpiRing lg). Kasr qismi `0.7em muted` ("79,**72**" → "79,72" bilan 72 kichraytirilgan — Stripe uslubi), ixtiyoriy. |
| T-4 | UPPERCASE `text-2xs tracking-wide` | Sidebar guruh sarlavhalari, eyebrow, legend — 11px UPPERCASE kirillda ~5% uzun va o'qilishi og'ir. | Kirill UPPERCASE 11px — WCAG 1.4.12 emas, lekin real o'qilish past; Linear guruh sarlavhalarini sentence-case 12px muted qiladi. | `overline` tokeni: 11/16 600 `+0.04em` UPPERCASE **faqat lotin**; `uz-Cyrl` da sentence-case 12/16 500 (`:lang(uz-Cyrl)` selektor). |
| T-5 | Ad-hoc o'lchamlar | `AppShell` bildirishnoma badge `text-[10px]`, `Badge` `leading-none`. | Shkaladan tashqari qiymat (10px) — DESIGN §0 "hex yo'q" kabi "px yo'q" qoidasi yo'q. 10px — minimal o'qilish chegarasidan past. | ESLint/stylelint qoidasi: `text-\[`, `leading-\[` taqiqlangan. Badge sanoq: 11/16 600. |

---

## 5. Spacing ritmi va zichlik

| # | Joy | Muammo | Yechim |
|---|---|---|---|
| S-1 | `Card` | Sarlavha `pt-4 md:pt-5`, tana `pt-3 md:pt-4`, `p-4 md:p-5` — 16/20 aralash; 20px 8-gridga tushmaydi, mobil↔desktop sakrash. | Karta padding: `--te-card-p` 20 (desktop) / 16 (mobil); header→body 12; bo'limlar orasi 24. Qoidalar: ichki ≤ tashqi (Gestalt proximity). |
| S-2 | Sahifa | `p-4 md:p-6`, kartalar orasi `gap-4` (16) — PageHeader→kontent ham 16 (`flex-col gap-4`). | Sahifa bo'limlari orasi 24–32 bo'lishi kerak, karta orasi 16: hozir hammasi 16 → bo'limlar "yopishgan". `--te-section-gap` 32, `--te-stack-gap` 16. |
| S-3 | DataTable zichligi | comfortable 40 / compact 32 — yaxshi; lekin zichlik tanlovi "⚙ settings" ikonli menyu ichida yashirin, holat saqlanmaydi (`useState`, localStorage yo'q). | Zichlik `te-density` localStorage + `<html data-density>`; toolbar'da `IconButton icon="rows"` (alohida). |
| S-4 | Sidebar | Band 36px, guruhlar orasi `mt-3` (12), guruh sarlavhasi `pb-1` (4). | Guruhlar orasi 20, sarlavha→band 6; band 32 (desktop, Linear), coarse 44. |

---

## 6. Rang va kontrast (WCAG, hisoblangan)

| # | Juftlik | Qiymat | Talab | Holat | Yechim |
|---|---|---|---|---|---|
| C-1 | Light `--te-chart-4` `#f2a600` / oq | **2.05:1** | grafik belgi ≥ 3:1 (1.4.11) | FAIL | `#b27700` (3.80) |
| C-2 | Light `--te-chart-5` `#ee7fac` / oq | **2.54:1** | ≥ 3:1 | FAIL | `#c93b74` (4.82) |
| C-3 | Light `--te-chart-2` `#f47230` / oq | **2.88:1** | ≥ 3:1 | FAIL | `#d9581a` (3.92) |
| C-4 | Light `--te-chart-1` `#0f9d8a` / `#f3f6fa` | 3.12 (oqda 3.38) | ≥ 3:1 | chegarada | `#0e8a79` (4.26) |
| C-5 | `--te-zone-none` light `#c4cedb` / oq | **1.59:1**; dark `#3a4760` / surface **1.84:1** | "ma'lumot yo'q" bar | FAIL | Rang emas, **naqsh**: `--te-zone-none-pattern` (diagonal shtrix, line-strong 3.49) + "—" matn |
| C-6 | Notif badge dark: oq / `#ef4444` (AppShell `text-white … dark:text-inverse`) | to'g'ri yo'l 4.98 (navy) | — | OK, lekin `IconButton dot` `ring-surface` translucent topbar ustida | ring rangi `--te-topbar-solid` |
| C-7 | Karta chegarasi light `#dfe5ee` / oq | 1.27:1; surface/bg **1.08** | dekorativ — talab yo'q | OK, ammo kartalar "eriydi" | `--te-line` `#d5dce7` (1.38) + `elevation-1` soya |
| C-8 | Dark `--te-line` oq 8% / surface | 1.25:1; surface/bg 1.09 | dekorativ | zaif | 10% (1.34) + karta yuqori ichki highlight `inset 0 1px 0 rgb(255 255 255/.04)` |
| C-9 | DataTable qidiruv input chegarasi `border-line` | **1.27:1** | input chegarasi ≥ 3:1 (o'z DESIGN §1.1 qoidasi!) | FAIL | `border-line-strong` (3.49) — barcha controllar `controlClasses` orqali |
| C-10 | Light `--te-chart-axis` `#c4cedb` | 1.59:1 | o'q chizig'i dekorativ, yorliq matn — subtle 5.47 | OK | — |
| C-11 | Light `--te-ring` teal-600 / `#f3f6fa` | 3.45:1 | ≥ 3:1 | OK (zaif) | halqa + 4px 18% glow (L-10) |
| C-12 | Light `--te-line-strong` `#7d8aa0` / bg | 3.22:1 | ≥ 3:1 | OK (zaif) | `#6b7a93` (4.35 / 4.01) — checkbox/radio ham aniqroq |
| C-13 | KPI ring trek light `#e5eaf2` / oq | 1.21:1 | trek dekorativ, yoy tier rangi ≥ 3:1 | OK | — |

Qo'shimcha:
- **C-14 Rang semantikasi to'qnashuvi:** brend teal (`primary`) ≈ `chart-1` teal ≈ `zone-good`/`success` yashil (ΔE kichik, CVD'da deyarli bir xil). Dashboardda teal seriya "yaxshi" deb o'qiladi.
  → `chart-1` brend tealdan farqlansin (ko'k-teal `#0e8a79` → mumkin bo'lsa `#1f6fd1` ko'k birinchi slot) — DESIGN-V2 §4.4 da tanlov va asos.
- **C-15 KPI tier "good" ko'k** dark'da `#3b82f6` / surface 4.68 — OK; lekin light `--te-kpi-good` blue-600 va `info` blue-700 bir xil oila: "Yuborildi" (info) va "Samarali" (good) pill'lari ajralmaydi. → KPI tier pill'lari **ikon bilan** (trophy/trend/minus/alert) majburiy (DESIGN §5 da bor, kodda `KpiCategoryBadge` yo'q — R-K).

---

## 7. Grafiklar sifati

### G-1 · KRITIK · Vertikal BarChart'da shrift va bar kengligi ma'lumot soniga qarab masshtablanadi
- **Joy:** `BarChart.tsx` — `viewBox = 40 + n×56` × `H`, `width="100%"`, matn `text-2xs` (11px) SVG ichida.
- **Muammo:** SVG o'lchami viewBox'ga proporsional cho'ziladi: 4 kategoriya (viewBox 264) 600px kartada → ×2.27 → yorliqlar **≈25px**, barlar 76px yo'g'on; 20 kategoriya (viewBox 1160) → ×0.52 → yorliqlar **≈5.7px** (o'qib bo'lmaydi). `max-h-[320px]` bo'yi kesadi, lekin kenglik masshtabi qoladi.
- **Nega:** Bir dashboardda grafiklar turli shrift o'lchamida — eng ko'zga tashlanadigan "havaskor" belgi. A11y: 5.7px — WCAG 1.4.4 buziladi.
- **Yechim:** `ResizeObserver` bilan haqiqiy kenglik o'lchanadi, koordinatalar **piksel**da hisoblanadi (viewBox = real px), shrift 11/12px doim; yoki server render uchun `preserveAspectRatio="none"` faqat barlar `<g>` da + yorliqlar HTML overlay'da. `useChartSize()` hook (DESIGN-V2 §8). Yorliq kesish 9 belgi emas — o'lchovga qarab, yoki avtomatik `horizontal`ga o'tish (> 8 kategoriya yoki eng uzun yorliq > band).

### G-2 · YUQORI · Tooltip — native `<title>`
- **Joy:** `BarChart`, `Donut` (`<title>`), barcha `IconButton` (`title=label`).
- **Muammo:** 500–1000ms kechikish, uslubsiz OS tooltip, klaviaturada ko'rinmaydi, mobil'da umuman yo'q. DESIGN §6.4 "har belgiga tooltip (hit maydoni belgidan katta); chiziq — crosshair" — bajarilmagan.
- **Yechim:** `ChartTooltip` (portal, `role="tooltip"`, 0ms hover / fokusda darhol), hit-maydon = butun band ustuni (`<rect fill="transparent">`), klaviatura: belgilar guruhi `tabindex=0`, ←/→. Tooltip anatomiyasi: sarlavha (kategoriya), seriya qatorlari (nuqta + nom + qiymat `tnum` o'ngga), ixtiyoriy delta.

### G-3 · Grafiklarda bo'sh / nol / bitta qiymat holatlari
- Donut `sum=0` → faqat trek + "0 Jami" — "ma'lumot yo'q" deyilmaydi. BarChart barcha qiymat 0 → `niceTicks(0)` o'q 0..? (tekshirilmagan). → `ChartCard empty` avtomatik: `sum === 0` → `EmptyState compact variant="no-data"` "Bu davr uchun ma'lumot yo'q".

### G-4 · Animatsiya va interaktivlik yo'q
- Barlar/donut statik. Hover `opacity-80` faqat `onBarClick` bo'lsa. Fokusga ko'rinadigan holat yo'q. → Kirish animatsiyasi 400ms `ease-out` (bar o'sishi `scaleY` 0→1 pastdan, donut `stroke-dashoffset`), `prefers-reduced-motion` → 0; hover — boshqa barlar `opacity .45` (focus+context), faol bar to'liq.

### G-5 · Donut legendasi va o'lchami
- Qalinlik `size×0.1` = 16px (160) — 22% radius emas, ~20% (spetsifikatsiya bilan farq kichik). Markaz `text-2xl` 22px — 160 donutda yaxshi; 200 da ham 22 (masshtab yo'q).
  Legenda o'ngda `sm:flex-row` — 390px'da pastga tushadi (yaxshi). → Markaz qiymati `size/7` (160→ 23, 200→ 28), segment `≥ 2%` dan kichik bo'lsa "Boshqa"ga.

### G-6 · Yetishmaydigan grafik turlari
- `LineChart/AreaChart`, `Heatmap`, `KpiScaleBar`, `Sparkline`, bullet — DESIGN §7.4 da bor, kodda yo'q. Dashboard "grant↔kontrakt dinamikasi", "davomat oylik" — chiziqsiz chizib bo'lmaydi. → Sprint prioriteti: `Sparkline` (StatCard uchun) → `LineChart` → `KpiScaleBar` → `Heatmap`.

### G-7 · Raqam formatlash
- BarChart o'q yorlig'i `fmt(tk)` — "12 480" lekin 1 000 000 da "1 000 000" (qisqartirish yo'q) → o'qda `compact` format ("1,2 mln", "12,5 ming"), tooltip'da to'liq.

---

## 8. Bo'sh holatlar, yuklanish, xato

| # | Joy | Muammo | Yechim |
|---|---|---|---|
| E-1 | `EmptyState` | Tuzilma yaxshi (ikon + sarlavha + tavsif + CTA, 5 variant). Ikon doirasi `bg-sunken text-muted` 48px — barcha variantlarda bir xil, "forbidden" va "empty" farqsiz. | Variant bo'yicha ikon tonlari: empty — neutral, no-results — neutral + "Filtrlarni tozalash" primary-soft, forbidden — warning-soft lock, error — danger-soft, disabled — neutral dashed doira. Sarlavha `title-sm`, tavsif max 48ch. |
| E-2 | Error variant | Butun blok `bg-danger-soft border-danger-line` — jadval/grafik o'rnida katta qizil quti. | Inline xato **neytral karta** + qizil ikon + `requestId` mono; qizil fon faqat sahifa darajasidagi `Alert` uchun (Linear/Vercel). |
| E-3 | Skeleton | Shimmer `--te-hover` (4.5% qora) `--te-sunken` ustida — deyarli ko'rinmaydi; StatCard skeletoni faqat qiymat qatorida (label haqiqiy). | Shimmer gradient `--te-skeleton-highlight` (light oq 60%, dark oq 6%), 1.6s, `ease-in-out`; skeletonlar real layoutni takrorlasin (StatCard: label 40% + value 55%×30 + sparkline 100%×24). 300ms kechikish bilan ko'rsatish (tez javobda miltillamasin). |
| E-4 | ChartCard loading | 6 ta tasodifiy balandlikdagi skeleton bar — Donut kartasida ham bar skeleton. | `SkeletonChart kind="bar|donut|line"`. |
| E-5 | DataTable loading | Natija soni `""` bo'lib qoladi (toolbar siljiydi). | `min-w` + skeleton 64px chip. |

---

## 9. Mikro-animatsiyalar va harakat

| # | Joy | Muammo | Yechim |
|---|---|---|---|
| M-1 | Toast | Kirish/chiqish animatsiyasi yo'q — paydo bo'ladi/yo'qoladi. Stack — `flex-col gap-2`, yangi pastga qo'shiladi. | Kirish: `translateY(8px)→0`, `opacity 0→1`, 180ms `--te-ease-out`; chiqish 120ms; hover'da taymer pauza; progress chizig'i (avto-yopiladiganlarda). Sonner uslubi stack (max 3, ustma-ust 8px offset). |
| M-2 | Popover/menu | User menyusi native `popover` — animatsiyasiz. | `@starting-style` bilan 120ms fade+scale(.98) (`.te-dialog` naqshi qayta ishlatiladi), `transform-origin` triggerga. |
| M-3 | Sidebar collapse | `transition-[width]` 180ms — yorliqlar darhol yo'qoladi (`!collapsed ? label : null`), sakrash. | Yorliqlar `opacity` + `clip` 120ms, kenglik 200ms `--te-ease`; collapse holatida Tooltip (o'ng tomonda, 0ms). |
| M-4 | Tugma bosilishi | Faqat rang o'zgaradi. | `active: scale(.98)` 80ms (faqat primary/secondary, `prefers-reduced-motion` dan tashqari). |
| M-5 | Raqamlar | StatCard qiymat o'zgarishi (filtr) — sakraydi. | `NumberFlow` uslubidagi 300ms count-up faqat filtr o'zgarganda (birinchi yuklanishda emas). |
| M-6 | Motion tokenlari | 3 davomiylik + 2 easing. Chiqish/kirish asimmetriyasi, emphasized easing yo'q. | Material 3 asosida: `--te-dur-1` 80 · `-2` 120 · `-3` 180 · `-4` 240 · `-5` 320 · `-6` 400; `--te-ease-standard`, `--te-ease-emphasized-decel`, `--te-ease-emphasized-accel`. tokens-v2. |

---

## 10. Ikonografiya

| # | Joy | Muammo | Yechim |
|---|---|---|---|
| I-1 | `icons.tsx` | 62 ta qo'lda yozilgan path (lucide uslubi, 1.75 stroke) — yaxshi yo'l. Yetishmaydi: `columns`, `rows`/`density`, `command`, `calendarRange`, `building` (fakultet), `home-visit`, `clock`/`timer` (SLA), `paperclip`, `image`, `file-pdf`, `history`, `externalLink`, `grip`, `checkSquare`, `minusSquare` (indeterminate), `bellOff`, `sliders`. | Ikon ro'yxati DESIGN-V2 §7 (40 qo'shimcha nom, lucide nomlari bilan 1:1). |
| I-2 | DataTable | "Ustunlar/zichlik" menyusi `settings` (tishli g'ildirak) ikonida — foydalanuvchi "tizim sozlamalari" deb o'ylaydi. | `columns` ikon + matn "Ko'rinish" (`sm` tugma), zichlik alohida. |
| I-3 | O'lchamlar | 11, 12, 13, 14, 16, 18, 22 px — 7 xil ikon o'lchami. | 3 o'lcham: 14 (inline/xs tugma), 16 (standart), 20 (nav, EmptyState compact); 24 (EmptyState). Stroke: 16 da 1.75, 20+ da 1.5 (optik moslash). |
| I-4 | Rangli ikon plitkalar | H-2 ga qarang. | — |

---

## 11. Qobiq (shell) va komponent qamrovi

### SH-1 · Topbar'da ⌘K, davr tanlagich, bildirishnoma popoveri yo'q
- **Joy:** `AppShell.tsx` header: breadcrumb · LangSwitch · ThemeToggle · bell (`<Link href="/notifications">`) · UserMenu.
- **Muammo:** DESIGN §8 va §7.5 `CommandPalette` va'da qilingan; KPI sahifalari uchun davr (chorak) — global kontekst, lekin tanlagich yo'q; qo'ng'iroq — sahifaga o'tish (popover emas).
- **Nega:** ERP'da eng ko'p takrorlanadigan amal — "tyutor/talabani topish". ⌘K bo'lmasa har qidiruv 3 klik. Davr global bo'lmasa har sahifa o'z selectini chizadi (nomuvofiqlik).
- **Yechim:** DESIGN-V2 §6.3 Topbar anatomiyasi: `[☰] [Breadcrumb] ——— [⌘K Qidirish… 320px] ——— [Davr ▾] [🔔] [Avatar ▾]`; til va mavzu → user menyusiga (topbar soddalashadi, Linear/Vercel).

### SH-2 · Sidebar
- Guruh sarlavhalari bor (yaxshi), collapse bor (yaxshi), `[` qisqa tugmasi bor. Kamchilik: collapsed holatda Tooltip yo'q (faqat `title`), badge collapsed'da `bg-accent` nuqta (raqam yo'qoladi), aktiv holat 3 kanal (fon + 3px bar + rang) — og'ir.
  Mobil drawer `Drawer` ichida `-mx-5 -my-4` hack, sidebar ranglari (`bg-nav`) emas `bg-surface`.
- **Yechim:** aktiv = `nav-active` fon + `fg` 600 vazn (bar olib tashlanadi yoki faqat collapsed'da); collapsed badge — 16px raqamli doira; mobil — `Sheet side="left"` sidebar komponentini **o'zini** qayta ishlatadi; sidebar pastida "Workspace" kartasi: OTM, joriy davr, sinxron holati (hozir footer'dagi "oxirgi sinxron" shu yerga).

### SH-3 · Footer sinxron chizig'i
- `<footer>` har sahifa ostida "oxirgi sinxron …" `text-xs subtle` — skroll oxirida, ko'rinmaydi. → Sidebar pastiga yoki topbar'da `SyncIndicator` (nuqta + "09:10", tooltipda tafsilot, xato bo'lsa warning).

### SH-4 · Yetishmaydigan primitivlar (DESIGN §7 va karvon'da bor)
| Komponent | DESIGN §7 | karvon-admin | tyutor kodi |
|---|---|---|---|
| Tooltip | ✓ | ✓ `Tooltip.tsx` | ✗ (native title) |
| DropdownMenu | ✓ | ✓ `Menu.tsx` | ✗ (DataTable o'zi qo'lda menyu yozgan) |
| Combobox | ✓ | ✓ | ✗ |
| DatePicker / DateRangePicker | ✓ | ✓ DatePicker | ✗ |
| Checkbox / Switch / RadioGroup | ✓ | ✓ `Choice.tsx` | ✗ (native input stilsiz — DataTable menyusida) |
| FileUpload | ✓ | ✓ `FileDrop.tsx` | ✗ |
| CommandPalette | ✓ | ⌘K | ✗ |
| Stepper, Timeline | ✓ | — | ✗ |
| KpiScaleBar, ZoneValue, KpiCategoryBadge, AiSummaryCard | ✓ | — | ✗ (KPI paneli `parts.tsx` da lokal) |
| SegmentedControl | ✓ | RadioGroup segmented | ✗ (ChartCard o'zi yozgan, LangSwitch o'zi yozgan — 3 nusxa) |
| ConfirmDialog | ✓ | Dialog | ✗ |
| Bulk select (DataTable) | ✓ `selected/bulkActions` | ✓ | ✗ |
| Sticky birinchi ustun | ✓ | — | tekshirilsin |

**Nega muhim:** F2/F3 parallel sahifa yozmoqda — primitiv yo'q bo'lsa har biri o'zinikini yozadi (allaqachon 3 xil segment, 2 xil menyu). Bu — "Google darajasi emas" hissining asosiy manbai: **nomuvofiqlik**.
**Yechim:** F1 uchun Sprint "UI kit 3-qism" — DESIGN-V2 §6 tartibida: Tooltip → DropdownMenu → SegmentedControl → Checkbox/Switch → Combobox → DateRangePicker → CommandPalette → Sheet → ConfirmDialog → FileDropzone → Stepper → Timeline → KpiScaleBar/ZoneValue/KpiCategoryBadge.

---

## 12. Dark mode

| # | Muammo | Yechim |
|---|---|---|
| DM-1 | Elevation faqat qora soya bilan (`shadow-lg` 0.7 qora) — navy fonda soya ko'rinmaydi; popover/modal fondan ajralmaydi (raised `#18233a` vs surface `#121b2d` = 1.10:1). | Dark'da elevation = **yengilroq yuza** (Material 3 tonal elevation): e0 `#0b1220`, e1 `#111a2b`, e2 `#162136`, e3 `#1b2740`, e4 `#21304b` + 1px `rgb(255 255 255/.06)` ichki chegara. |
| DM-2 | Primary to'liq solid teal-400 — juda yorqin (L-3). | teal-500 solid, teal-400 hover. |
| DM-3 | Status `*-soft` 12% alfa — navy ustida loyqa, pill'lar fondan kam ajraladi. | 16% alfa + `*-line` 1px chegara pill'larda (dark'da). |
| DM-4 | `zone-none` 1.84:1 — "ma'lumot yo'q" ko'rinmaydi. | naqsh (C-5). |
| DM-5 | Rasmlar/avatarlar — oq fonli HEMIS rasmlari qorong'ida "teshik". | Avatar `ring-1 ring-line` + `brightness(.92)` dark'da. |
| DM-6 | Topbar `rgb(11 18 32/.82)` + blur — kontent ostidan o'tganda chegarasi 7% oq; yaxshi. Scrollda soya yo'q. | `scroll > 0` → `--te-topbar-shadow` (1px chiziq kuchayadi). |

---

## 13. Eng muhim 10 topilma (prioritet tartibida)

1. **R-01** Middleware `127.0.0.1 → localhost` redirect — lokal login/cookie oqimini buzadi (B2, darhol).
2. **R-03** Inter yuklanmaydi — butun tipografiya platformaga bog'liq (D1+F1, `next/font/local`).
3. **G-1** Vertikal BarChart shrifti 5.7px–25px oralig'ida masshtablanadi (viewBox cho'zilishi) — grafiklar havaskorona ko'rinadi.
4. **SH-4** DESIGN §7 komponentlarining ~55% yo'q (Tooltip, Menu, Combobox, DatePicker, Checkbox/Switch, ⌘K, Stepper, Timeline, FileUpload…) → F2/F3 nusxa yozmoqda, nomuvofiqlik.
5. **C-1…C-3, C-5** Light chart palitrasi: slot 4 = 2.05, slot 5 = 2.54, slot 2 = 2.88, zone-none 1.59 — WCAG 1.4.11 FAIL.
6. **H-2/H-3** "Kamalak" StatCard ikonlari va bir xil vaznli kartalar — vizual ierarxiya yo'q; holat ranglari bezakka aylangan.
7. **SH-1** Topbar: ⌘K qidiruv, global davr tanlagich, bildirishnoma popoveri yo'q.
8. **T-1/T-2** Tipografiya shkalasi 4px gridga tushmaydi (18/26/34), sarlavha qadamlari 2px — ierarxiya sezilmaydi.
9. **R-02** `/dev/*` vitrinalari login ortida — vizual QA va regressiya snapshotlari imkonsiz.
10. **R-04 + L-5 + C-9** Holat sayqali: dark FOUC/noto'g'ri toggle ikon, login xatosida maydon `aria-invalid` yo'q, qidiruv input chegarasi 1.27:1 (o'z qoidasi ≥ 3:1).

---

## 14. Qabul mezonlari (Definition of Done — dizayn)

Har UI PR:
1. `/dev/ui` (sessiyasiz) Playwright snapshot: 1440×900 va 390×844, light/dark — diff ≤ 0.1% yoki tasdiqlangan.
2. axe-core: 0 serious/critical; kontrast — tokenlar `scripts/contrast-check` (tokens-v2 ichidagi juftliklar) PASS.
3. Faqat token/klass (hex, `text-[..px]`, `rounded-[..]` yo'q — stylelint/eslint).
4. 4 holat: loading (skeleton layoutga mos), empty, error (requestId), data; + forbidden (sahifa).
5. Klaviatura: Tab tartibi, fokus ko'rinadi, Esc, ⌘K ishlaydi.
6. `prefers-reduced-motion` va `forced-colors` da sinmaydi.
7. Kirill (`uz-Cyrl`) da 1440 va 390 — kesilish yo'q.
