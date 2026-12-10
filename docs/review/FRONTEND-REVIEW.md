# Frontend review — Staff darajasi (2026-12-11)

Ko'rib chiqilgan: `src/app/**` (api'dan tashqari), `src/components/**`, `src/styles/**`. Muhit: LOCAL `http://127.0.0.1:3200` (prod domen chetda).
Kod tahrirlanmadi. Egalar: **F1** (ui, shell, login/pending/maintenance, notifications, help, root layout), **F2** (dashboard, monitoring, tutors, students, visits, applications, me), **F3** (kpi, reports, settings, `/s/[token]`), backend topilmalari tegishli egasiga (B2/B3) ko'rsatilgan.

Severity: **P0** — ishlamaydi / foydalanuvchi to'xtab qoladi / DoD qizil; **P1** — jiddiy sifat/a11y/arxitektura nuqsoni; **P2** — izchillik, ishlash; **P3** — sayqal.

---

## 0. Tekshiruv natijalari (buyruq va natija)

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck` | **QIZIL — 34 xato.** 30 ta `src/components/settings/UsersView.tsx` (UserDto/RoleDto B3 shartnomasidan ajralgan: `fullName`, `department`, `identities`, `version`, `approveIdentity`, `validUntil` yo'q), 2 ta `src/app/(app)/settings/users/page.tsx:16,28`, 2 ta `src/app/dev/settings/[page]/page.tsx:58,64` (`loadUsers()` imzosi va `{items,total}` ↔ `UserDto[]`). DoD §7 bo'yicha sprint yopilmaydi. |
| `npm run lint` | 0 xato, 1 ogohlantirish (`postcss.config.mjs` anonim default export). Lekin **`jsx-a11y` qoidalari qattiq yoqilmagan** (faqat `next/core-web-vitals`) — a11y regressiyalarni lint ushlamaydi. |
| `npm test` | ishga tushirilmadi (vazifa doirasida emas). |

### curl — sahifalar holati (sessiyasiz)

| Yo'l | Status | Izoh |
|---|---|---|
| `/` | 307 → `http://localhost:3200/login` | **xost `localhost`ga almashadi** (§1, FE-01) |
| `/login` | 200 (35 ms) | |
| `/pending` | 307 → `http://127.0.0.1:3200/login` | server `redirect()` — to'g'ri xost |
| `/maintenance` | 200 | |
| `/dashboard`, `/dashboard/*`, `/tutors`, `/visits`, `/me`, `/settings/*`, `/notifications`, `/help`, `/kpi/*`, `/monitoring/*`, `/applications`, `/reports` | 307 → `localhost:3200/login?next=…` | middleware; sahifa mavjudligi farqlanmaydi |
| `/s/abc` | **404** (Next standart, inglizcha) | `/s/[token]` yo'q |
| Format bo'yicha to'g'ri soxta cookie bilan (middleware faqat formatni tekshiradi): `/monitoring/students`, `/nonexistent` | **404 "This page could not be found."** (inglizcha, brendsiz) | `not-found.tsx` yo'q |
| shu cookie bilan `/dev/ui`, `/dev/f2?view=dashboard|tutors|visits|student`, `/dev/kpi-panel`, `/dev/settings/features` | 200 (50–700 ms) | `/dev/f2` dashboard HTML = **304 KB** |
| `/dev/settings/users` | 404 (UsersView typecheck buzilgan holatda) | |

### `/dashboard` 404 masalasi
Hozirgi holatda `src/app/(app)/dashboard/page.tsx` bor va `/dashboard/overview` ga `redirect()` qiladi — **404 yopilgan**. Qolgan kamchiliklar:
- `src/server/auth/flows.ts:55` `DEFAULT_NEXT = "/dashboard"` → login'dan keyin **2 ta redirect** (callback → `/dashboard` → `/dashboard/overview`, tyutor uchun yana → `/me`). Tuzatish: `landingPath` `homePathFor(grants)` (`components/shell/nav.ts:151`) bilan yagona manbadan hisoblasin. Egasi: **B2** (F1 bilan).
- `flows.ts:457` `mustChange → "/settings/security"` — **sahifa yo'q** (404). `flows.ts:155` student fallback `"/s"` — sahifa yo'q **va** middleware `isPublicPath` faqat `/s/` prefiksini ochadi → `/s` login'ga yo'naltiriladi. Egasi: **B2 + F3**.

---

## 1. Eng muhim 10 topilma (qisqa)

1. **FE-01 P0** Local'da `127.0.0.1` → `localhost` redirect (I-D01 hali live'da qayta tiklanadi) — OAuth `state` cookie yo'qoladi.
2. **FE-02 P0** Sidebar menyusi va dashboard drill-down'lari **mavjud bo'lmagan sahifalarga** olib boradi (`/monitoring/*`, `/applications`, `/kpi/*`, `/reports`) → inglizcha Next 404. 22 ta sahifa yetishmaydi (§3).
3. **FE-03 P0** `typecheck` qizil (34 xato, `UsersView` ↔ B3 DTO). DoD buzilgan.
4. **FE-04 P0** Barcha F2 sahifalari **sintetik fixture**'da (`DATA_SOURCE="fixture"`), B3 servislari (`server/monitoring`, `server/org`, `server/students`, `server/visits`) tayyor bo'lsa ham ulanmagan. Sozlamalar mutatsiyalari mavjud bo'lmagan API'larni chaqiradi.
5. **FE-05 P1** Global xato chegaralari yo'q: `app/not-found.tsx`, `app/error.tsx`, `app/global-error.tsx`, `(app)/error.tsx` — yo'q. Faqat `notifications/error.tsx` bor. UX §3.2 dagi 403/404 to'liq sahifalari yo'q.
6. **FE-06 P1** F1 `DataTable` hech bir haqiqiy sahifada ishlatilmaydi; F2'da parallel "VAQTINCHALIK" nusxalar (Pagination, FilterBar, parseSort, PAGE_SIZES, grafiklar) — 2 ta ro'yxat tizimi.
7. **FE-07 P1** Jadval a11y: bosiladigan `<tr tabIndex=0>` + ichidagi `<Link>` → har qatorda 2 ta tab to'xtashi, `tr` roli yo'q; dashboard'da h1 → h3 (h2 tushib qolgan).
8. **FE-08 P1** i18n: Ўзб tanlagich bor, lekin sahifa matnlarining ~90% qattiq yozilgan lotincha (109 `.tsx` fayldan 15 tasi string katalogidan foydalanadi). Kirill rejimi "aralash" UI beradi.
9. **FE-09 P1** Streaming yo'q: tyutor profili va dashboard ketma-ket await (waterfall), `Suspense` bo'limlari yo'q; dashboard HTML 304 KB.
10. **FE-10 P1** `FilterBar` debounce effekti har URL o'zgarishidan keyin ortiqcha `router.replace` (qo'shimcha RSC so'rovi) beradi va "orqaga"da qidiruv maydoni URL bilan sinxronlanmaydi.

---

## 2. Topilmalar (to'liq)

### 2.1 Marshrutlash, auth oqimi, local muhit

| ID | Sev | Fayl:qator | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-01 | P0 | `src/middleware.ts:72-81,118-122` | `redirectUrl()` qo'shildi (I-D01), lekin live `curl http://127.0.0.1:3200/tutors` hali `Location: http://localhost:3200/login`. Sabab: APP_ORIGIN middleware (edge) jarayoniga yetib kelmayapti yoki fallback `new URL(path, req.url)` — `req.url` ham dev'da `localhost`ga normallashgan. Natija: login sahifasi localhost'da ochiladi → `te_oauth` cookie localhost'da → HEMIS callback 127.0.0.1 → `error=state`. | Fallback'da `req.url` ishlatmang: `Host`/`X-Forwarded-Host` sarlavhasidan origin yasang yoki nisbiy `Location: /login?next=` qaytaring. Middleware testi: `Host: 127.0.0.1:3200` → Location xosti 127.0.0.1. Dev serverni qayta yuklagach `curl -I` bilan tasdiqlash. | B2 (F1 tekshiradi) |
| FE-02 | P0 | `src/components/shell/nav.ts:50-81`; `src/components/dashboard/Overview.tsx:48,51,52` | Menyu RBAC bo'yicha ko'rinadi, lekin `/monitoring/students`, `/applications`, `/kpi/my|review|results|rating|incentives|contest|surveys|models|periods`, `/reports` sahifalari **yo'q** → standart inglizcha 404. Dashboard kartalari `/monitoring/status`, `/monitoring/attendance` ga havola. | Qisqa muddat: `NavItemDef.ready?: boolean` (yoki `flag: "ui.<module>"`) — qurilmagan band ko'rsatilmaydi yoki "Tez orada" holati bilan `EmptyState variant="disabled"` sahifasi. Uzoq muddat: §3 ro'yxati. Playwright smoke: menyudagi har href 200 qaytaradi (CI'da majburiy). | F1 (nav), F2/F3 (sahifalar) |
| FE-11 | P1 | `src/server/auth/flows.ts:55,263-265` | `DEFAULT_NEXT="/dashboard"` — ikki marta redirect; bosh sahifa mantiqi ikki joyda (`flows.landingPath` va `nav.homePathFor`). | Yagona `homePathFor` (sof funksiya `server/auth` ga ko'chirilsin yoki shared). | B2 + F1 |
| FE-12 | P1 | `flows.ts:457`, `flows.ts:155`, `middleware.ts:30` | `/settings/security` va `/s` sahifalari yo'q; `/s` public emas. | `/settings/security` (UX §1.3, Sprint 4 — hozircha parol almashtirish formasi) yoki boshqa yo'l; student fallback `/s/done` yoki `/login`. | B2, F3 |
| FE-13 | P2 | `src/app/dev/**` | `/dev/*` "sessiyasiz" deb hujjatlangan, lekin middleware cookie talab qiladi; ayni paytda faqat cookie **formati** tekshiriladi — har qanday 43 belgili qiymat bilan dev vitrina ochiladi (prod'da `notFound()` bor, OK). | Dev'da `/dev` ni `isPublicPath`ga qo'shing (faqat `NODE_ENV!=="production"`) yoki hujjatni tuzating. | F1/B2 |
| FE-14 | P2 | `src/app/(app)/dashboard/[tab]/page.tsx:20` | Noma'lum tab → redirect, lekin `requirePageUser` dan **oldin** — tartib izchil emas (boshqa sahifalarda auth birinchi). | Avval auth, keyin validatsiya. | F2 |

### 2.2 Xato chegaralari va 4 holat (DoD §6)

| ID | Sev | Fayl | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-05 | P1 | `src/app/` | Yo'q: `not-found.tsx` (root va `(app)`), `error.tsx` (`(app)` segment), `global-error.tsx`. Kutilmagan throw → Next standart (inglizcha, qobiqsiz) ekran. UX §3.2 matni: "Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." | `app/not-found.tsx` (PublicFrame), `app/(app)/not-found.tsx` (qobiq ichida), `app/(app)/error.tsx` (`EmptyState variant="error"` + `digest` = requestId + `reset`), `app/global-error.tsx` (minimal html). 403 uchun `forbidden()` (Next 15 `experimental.authInterrupts`) yoki `Forbidden` komponenti. | F1 |
| FE-15 | P1 | `src/app/(app)/**` | `error.tsx` faqat `notifications/` da. `loading.tsx` bor: settings, visits, me, me/students, tutors, tutors/[id], students/[id], dashboard/[tab], notifications. Yo'q: `help`, `me/tasks`, `settings/*` ichki (layout darajasida bor), `(app)` ildizi. | Har segment: `loading.tsx` (UX: 300 ms dan oldin ko'rsatilmasin — CSS `animation-delay`), `error.tsx` segment darajasida (yoki `(app)/error.tsx` umumiy). | F1 (umumiy), F2/F3 |
| FE-16 | P2 | `src/components/tutors/LoadError.tsx` vs `ui/EmptyState` | Ikki xil xato ko'rinishi. | `LoadError` → `EmptyState variant="error"` ustidagi yupqa adapter yoki o'chirish. | F2 |
| FE-17 | P2 | `src/app/(app)/me/tasks/page.tsx`, `dashboard/DashboardView.tsx:47-50`, `tutors/[id]/page.tsx:69-72` | Foydalanuvchiga "Sprint 2/3" matni ko'rsatiladi — ichki reja oshkor, professional emas. | "Bu bo'lim tez orada ishga tushadi" + nima kutish mumkinligi. Sprint raqami faqat dev'da. | F2 |

### 2.3 Server/Client chegarasi va ma'lumot olish

| ID | Sev | Fayl:qator | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-04 | P0 | `src/components/dashboard/load.server.ts:11`, `tutors/data.server.ts`, `visits/data.server.ts`, `dashboard/data.server.ts`, `settings/api.server.ts:14-24`, `kpi/api.server.ts`, `shell/notifications/api.server.ts` | Hamma F2 loader'lari `__fixtures__/synthetic` dan; B3 servislari (`server/monitoring/dashboard.ts`, `server/org/tutors.ts`, `server/students`, `server/visits`) va `/api/v1/*` (QUESTIONS: "amalga oshirilgan va testlangan") ulanmagan. Natija: local'da login qilgan haqiqiy foydalanuvchi **demo** raqamlarni ko'radi, `ContactReveal` fixture ID bilan real API'ga so'rov yuboradi → 404. Settings: `setFlag`, `putSecret`, `testIntegration`, `runSync` uchun route yo'q → "API hali ulanmagan". | Loader ichida to'g'ridan-to'g'ri `server/<domain>` servisini chaqirish (RSC ichida HTTP'siz), `DATA_SOURCE` env bilan emas, modul bo'yicha. Har loader uchun kontrakt testi (DTO zod sxemasi B3 bilan umumiy `src/server/<domain>/dto.ts`). B3: settings/feature-flags, integrations, sync/run route'lari. | F2, F3, B3 |
| FE-18 | P1 | `src/components/settings/types.ts` vs `src/server/org` | DTO'lar frontda qo'lda takrorlangan → FE-03 dagi drift. | DTO tiplari faqat B3 dan (`import type` `@/server/org/dto`) yoki zod sxemasidan `z.infer`. | F3, B3 |
| FE-19 | P1 | `src/app/(app)/tutors/[id]/page.tsx:32,66-68`; `dashboard/[tab]/page.tsx:24` | Ketma-ket await: profil → tab ma'lumoti; dashboardda hammasi bitta katta await. Streaming yo'q, LCP butun sahifa tayyor bo'lguncha. | Har karta/jadval bo'limini `async` Server Component + `<Suspense fallback={<SkeletonCard/>}>`; mustaqil so'rovlar `Promise.all`. Maqsad: TTFB < 200 ms, LCP < 2.5 s (ENG-STD §6). | F2 |
| FE-20 | P2 | butun loyiha | Kesh strategiyasi yo'q: `revalidate`, `unstable_cache`/`"use cache"`, `revalidateTag` ishlatilmaydi. Ma'lumot sinxron worker tomonidan yangilanadi (BRIEF qoida 2), ya'ni dashboard agregatlari soatlab o'zgarmaydi. | Agregatlar (overview, monitoring tablari) uchun `unstable_cache(fn, [scopeKey, filters], { tags: ["sync:students"], revalidate: 300 })`; worker sinxron tugaganda tag invalidatsiyasi (B3 → `revalidateTag` route yoki DB versiya kaliti). Scope kaliti keshga albatta kiradi (RBAC sızib chiqmasin). | F2, B3 |
| FE-21 | P1 | `src/components/settings/api.client.ts`; `FeatureSwitch.tsx`, `RunSyncButton.tsx`, `SecretUpdateButton.tsx`, `UsersView.tsx` | Mutatsiyalar client `fetch` → `/api/v1` + qo'lda holat. Server Actions ishlatilmaydi (BRIEF stek: "Route Handlers + Server Actions"). Muvaffaqiyatdan keyin `router.refresh()`/revalidatsiya izchil emas. | Ichki formalar uchun Server Actions (`"use server"` + zod + `requirePermission` + audit; `useActionState` + `useFormStatus`), progressive enhancement. API route'lar faqat tashqi/eksport uchun. Muvaffaqiyatdan keyin `revalidatePath`. 409 (version) uchun UX §3.2 banner. | F3 (B2 Origin tekshiruvi Server Actions'da ham) |
| FE-22 | P2 | `src/components/ui/EmptyState.tsx:1` | `EmptyState` butunlay client (faqat `onRetry` uchun) — har bo'sh/xato holat client JS'ga tushadi. | Server `EmptyState` + kichik client `RetryButton`. | F1 |
| FE-23 | P2 | `src/components/shell/AppShell.tsx:1` | Butun qobiq (nav, breadcrumb, footer, user menu) bitta client komponent; nav ma'lumoti har sahifada serializatsiya qilinadi. | Statik qism Server Component; client orollari: `SidebarToggle`, `MobileNav`, `ActiveLink` (faqat `usePathname`). | F1 |
| FE-24 | P2 | `src/components/tutors/TutorsTable.tsx:3-12`, `visits/VisitsTables.tsx:1` | Jadval to'liq client bo'lishi faqat saralash/qator bosish uchun; `cell` funksiyalari client bundle'ga. | Server `Table` + saralash sarlavhasi `<Link href="?sort=">` (JS'siz) — `Table` allaqachon hook'siz. Qator bosish o'rniga birinchi ustundagi havola. | F2 |

### 2.4 Accessibility (WCAG 2.2 AA)

| ID | Sev | Fayl:qator | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-07a | P1 | `src/components/ui/Table.tsx:157-167` + `tutors/TutorsTable.tsx:26` | `<tr tabIndex=0 onClick>` + ichida `<Link>`: har qatorda 2 tab to'xtashi (tutors sahifasida 24 qator → 48), `tr` interaktiv rol emas, screen reader "bosiladigan" deb e'lon qilmaydi. | Qator bosish — faqat sichqon uchun qulaylik; klaviatura uchun birinchi katakdagi yagona `<Link>` ("stretched link" `::after inset-0`). `tr` dan `tabIndex` olib tashlang. Drawer ochadigan qatorlar uchun `<button>` birinchi katakda. | F1 |
| FE-07b | P1 | `src/components/dashboard/charts.tsx:22`, `Overview.tsx` | Dashboard: `h1` → to'g'ridan-to'g'ri 10 ta `h3` (h2 yo'q). | Bo'lim sarlavhalari (`Umumiy ko'rsatkichlar`, `Taqsimotlar`, …) `h2`, kartalar `h3`; yoki karta `headingLevel={2}`. axe `heading-order`. | F2 |
| FE-25 | P1 | `src/components/ui/DataTable.tsx:277-311` | "Ustunlar" menyusi: ochilganda fokus ichkariga o'tmaydi, yopilganda tugmaga qaytmaydi, Tab tashqariga chiqsa ochiq qoladi. | Native `popover` (AppShell UserMenu kabi) yoki fokus boshqaruvi + `focusout` da yopish. | F1 |
| FE-26 | P1 | `src/components/shell/AppShell.tsx:132-176` | User menu `popover`: rollar ro'yxati, lekin UX §1.1 dagi scope ("Komissiya a'zosi · Fizika-matematika fak.") va "Profil" yo'q; `aria-haspopup`/`aria-expanded` yo'q. | `aria-haspopup="menu"` + `aria-expanded` (`toggle` hodisasi). Scope matni. | F1 |
| FE-27 | P2 | `src/components/tutors/Pagination.tsx:18-26` | O'chirilgan havolalar `aria-disabled` + `tabIndex=-1`, lekin `href` mavjud — screen reader bilan baribir faollashtiriladi; "1 / 5" `aria-current="page"` `span`da (ma'nosiz). | O'chirilgan holatda `<span>`; ui/Pagination'ga o'tish (FE-06). | F2 |
| FE-28 | P2 | `src/app/(app)/tutors/[id]/page.tsx:17`, `students/[id]/page.tsx:8` | Statik `title` ("Tyutor profili") — tab nomi va SR sahifa e'loni farqlanmaydi. | `generateMetadata` → `"{F.I.O} · Tyutor"`. Route o'zgarishida fokus `h1`/`main` ga (Next `scroll` + `#te-main tabIndex=-1` bor, `h1` fokus yo'q). | F2 |
| FE-29 | P2 | `src/components/shell/AppShell.tsx:270`, `ui/Avatar.tsx:8` | `text-[10px]`, `text-[9px]` — o'lcham shkaladan tashqari, 9 px o'qilmaydi. | `text-2xs` tokeni (min 11 px). | F1 |
| FE-30 | P2 | `eslint.config.mjs` | `jsx-a11y` faqat `next` minimal to'plami; axe test yo'q. | `plugin:jsx-a11y/strict` + Playwright `@axe-core/playwright` (paket o'rnatish — direktor qarori) har asosiy sahifada 0 serious/critical. | F1 + Q |
| FE-31 | P3 | `src/components/ui/Table.tsx:141-149` | Yuklanish skeleti darhol ko'rsatiladi (UX §3.2: 300 ms dan oldin emas). | CSS `animation: te-fade-in 0s 300ms both`. | F1 |

### 2.5 i18n

| ID | Sev | Fayl | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-08 | P1 | `src/app/login/**`, `components/{dashboard,tutors,visits,settings,kpi}/**`, `app/(app)/**` | String katalogi faqat `ui/strings.ts` va `shell/strings.ts` da (15/109 fayl). Sahifa sarlavhalari, filtr nomlari, ustun nomlari, holat matnlari, `TAB_LABEL`, `metadata.title` — qattiq lotincha. Ўзб tanlansa qobiq kirill, mazmun lotin. | Modul bo'yicha `strings.ts` (`uz`, `uz-Cyrl`) + server `getStrings(locale)`; lotin→kirill avtomatik transliteratsiya **ishlatilmasin** (atamalar). CI: `grep` qoidasi — `.tsx` ichida o'zbekcha literal taqiqlangan (allowlist bilan). | F1 (infra), F2/F3 (matnlar) |
| FE-32 | P2 | `src/components/ui/format.ts` | `uz-UZ` formatlash bor — yaxshi; lekin `tutors/[id]/page.tsx:42` staj `new Date().getFullYear()` server TZ'da; `GROUP_COLUMNS` sana `split("-").reverse()` qo'lda. | Barcha sana `formatDate` (Asia/Tashkent). | F2 |

### 2.6 Komponent API izchilligi va takror kod

| ID | Sev | Fayl | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-06 | P1 | `components/tutors/{Pagination,UrlControls,list}.ts(x)`, `components/dashboard/charts.tsx`, `components/ui/{DataTable,Pagination,listQuery,ChartCard,Donut,BarChart}` | F1 UI kit 2-qism tayyor, lekin F2 "VAQTINCHALIK" nusxalarni ishlatadi: `PAGE_SIZES`, `parseSort`, `sortParam` (2 nusxa, turli imzo), `Pagination` (2), `ChartDatum` (2), qidiruv debounce (2), `Meter` vs `Progress`. `DataTable` haqiqiy sahifada 0 marta. UX §3.1 talab qilgan CSV eksport, ustunlar, zichlik — tutors/visits'da yo'q. | Bitta PR: F2 jadvallari `DataTable urlState` ga, grafiklar `ChartCard/Donut/BarChart` ga, `tutors/list.ts` dan faqat server tomondagi `paginate/sortRows` qoladi (yoki `ui/listQuery`ga birlashadi). ESLint `no-restricted-imports`: `components/tutors/Pagination` taqiqlanadi. | F2 (F1 qo'llab) |
| FE-33 | P2 | `src/components/ui/index.ts` | Barrel server-xavfsiz va client modullarni aralashtiradi; client fayllar barreldan import qilsa butun kit bog'lanadi. | `@/components/ui` (server-xavfsiz) va `@/components/ui/client` ajratish yoki `optimizePackageImports`. Bundle analiz bilan tasdiqlash. | F1 |
| FE-34 | P2 | `src/components/ui/Card.tsx` `StatCard` vs `me/page.tsx:102-106` | Sahifa ichida qo'lda karta (`rounded-card border … p-4`) — StatCard API'si slot qabul qilmaydi. | `StatCard` ga `children`/`footer` slot. 4+ joyda `rounded-card border border-line bg-surface` o'rami takrorlanadi → `Panel` komponenti. | F1 |
| FE-35 | P3 | `src/components/ui/Badge.tsx:36-40`, `Button.tsx:20` | `text-white` qattiq; tokenlarda `--te-*-fg` on-solid varianti yo'q. | `--te-on-success` va h.k. tokenlar (D1). | F1 + D1 |

### 2.7 Qattiq kodlangan qiymatlar va dizayn

| ID | Sev | Fayl:qator | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-36 | P2 | `tutors/TutorsView.tsx:35,61-63`, `dashboard/data.server.ts:82`, `tutors/[id]/page.tsx:87` | Me'yor `150`, `120`, qamrov chegaralari `80/50` qattiq — `ZONE_DEFAULTS` va `app_settings.risk.rules` (B3 `/settings/risk-rules` mavjud) chetlab o'tilgan. | Chegaralar serverdan (`loadRiskRules()`), `zoneOf()` orqali yagona. | F2 |
| FE-37 | P2 | `src/styles/tokens.css:235` | `Inter` shrift faqat nomi bilan — yuklanmaydi (`next/font` yo'q), har mashinada boshqa shrift, raqam kengligi farqli. | `next/font/local` (shrift fayllarini repo'ga qo'shish, tarmoqsiz) + `font-feature-settings: "tnum"` `te-num` uchun. | F1 + D1 |
| FE-38 | P3 | `ui/BarChart.tsx:117` `h-[320px]`, `shell/PublicFrame.tsx:16` `max-w-[420px]/[560px]`, `AppShell.tsx:78` `w-[3px]` | Ixtiyoriy o'lchamlar token emas. | `--te-chart-h`, `--te-auth-w` tokenlari. | F1 |

### 2.8 Ishlash

| ID | Sev | Fayl | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-09 | P1 | `/dev/f2?view=dashboard` (= `/dashboard/overview`) | HTML 304 KB (RSC payload + SSR markup; ustiga butun qobiq client props). Streaming yo'q (FE-19). | Agregatlarni serverda tayyorlash (faqat ko'rsatiladigan slice'lar), client'ga uzatiladigan props minimal; Suspense. Byudjet: sahifa HTML ≤ 100 KB gz, client JS route uchun ≤ 120 KB gz (`next build` hisobotida CI qo'riqchisi). | F2, F1 |
| FE-10 | P1 | `src/components/tutors/UrlControls.tsx:47-54` | Debounce effekti `update` ga bog'liq; `update` har URL o'zgarishida yangilanadi → filtr tanlangandan 300 ms keyin ortiqcha `router.replace` (bir xil URL, qo'shimcha server render). Dev StrictMode'da mount'da ham. "Orqaga" bosilganda `q` input eski qiymatda qoladi. | Faqat `q` o'zgarganda yuborish (`lastSent` ref — DataTable'dagi kabi) va URL → input sinxroni. Yaxshisi FE-06 bo'yicha `DataTable` ga o'tish. | F2 |
| FE-39 | P2 | ro'yxatlar | Sahifa hajmi 200 gacha, virtualizatsiya yo'q; monitoring 9 tab (tyutor kesimida, ~150–300 qator) uchun kerak bo'ladi. | Server sahifalash saqlanadi (yaxshi); 200 qatorli jadvallarda `content-visibility: auto` qatorlarga — kutubxonasiz. | F1 |
| FE-40 | P3 | `src/components/ui/DataTable.tsx:201` | Zichlik tanlovi saqlanmaydi (UX: foydalanuvchi menyusidan, cookie). | `te_density` cookie, server birinchi renderda. | F1 |

### 2.9 Tiplar

| ID | Sev | Fayl:qator | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|---|
| FE-03 | P0 | `src/components/settings/UsersView.tsx` (30), `settings/users/page.tsx:16,28`, `dev/settings/[page]/page.tsx:58,64` | Typecheck qizil. | DTO'ni B3 manbasidan olish (FE-18); `loadUsers(session)` imzosi; `Record<UserStatus,…>` indekslash uchun `status as UserStatus` emas, tor tip. | F3 |
| FE-41 | P2 | `src/app/login/page.tsx:22` | `as LoginErrorCode` — tekshiruvdan oldin cast. | `isLoginErrorCode()` type guard. | F1 |
| FE-42 | P3 | `src/components/visits/ContactReveal.tsx:20-26` | Javob `unknown` qo'lda tor qilinadi. | zod sxemasi (`ContactDto`). | F2 |

---

## 3. Marshrut xaritasi: UX.md ↔ mavjud sahifalar

**Mavjud (19):** `/`, `/login`, `/pending`, `/maintenance`, `/notifications`, `/help`, `/dashboard` (→overview), `/dashboard/[tab]` (faqat `overview` to'liq; `risk`, `social`, `rating`, `tutor-kpi` — "disabled" plashka), `/tutors`, `/tutors/[id]` (`kpi`, `monitoring` tablari plashka), `/students/[id]`, `/visits`, `/me`, `/me/students`, `/me/tasks` (plashka), `/settings` (→birinchi), `/settings/features`, `/settings/integrations`, `/settings/sync`, `/settings/users`.

**Yetishmaydi (22 + 2 auth yo'li):**

| # | Yo'l (UX §) | Egasi | Menyuda bormi | Backend tayyor? |
|---|---|---|---|---|
| 1 | `/monitoring/[tab]` — 9 tab + AI xulosa (§4.5) | F2 | **ha** | `/api/v1/monitoring/[tab]` bor |
| 2 | `/applications` (§4.7) | F2 | **ha** | yo'q |
| 3 | `/kpi/my` (§4.9.1) + dalil drawer `?submission=` (§4.9.2) | F3 | **ha** (tyutor) | yo'q |
| 4 | `/kpi/review` (§4.9.3) | F3 | **ha** | yo'q |
| 5 | `/kpi/results` (§4.9.4) | F3 | **ha** | engine bor |
| 6 | `/kpi/rating` (§4.9.5) | F3 | **ha** | — |
| 7 | `/kpi/incentives` (§4.9.6) | F3 | **ha** | — |
| 8 | `/kpi/models` (§4.9.7) | F3 | **ha** | — |
| 9 | `/kpi/models/[id]/versions/[v]` — konstruktor | F3 | yo'q | — |
| 10 | `/kpi/models/weights` (§4.9.8) | F3 | yo'q | — |
| 11 | `/kpi/periods` (§4.9.9) | F3 | **ha** | — |
| 12 | `/kpi/periods/[id]` | F3 | yo'q | — |
| 13 | `/kpi/surveys` (§4.9.10) | F3 | **ha** | — |
| 14 | `/kpi/contest` (§4.9.11, flag) | F3 | flag bilan | — |
| 15 | `/reports` (§4.10) | F3 | **ha** | — |
| 16 | `/settings/participants` (§4.11.4) | F3 | yo'q (ichki nav) | — |
| 17 | `/settings/calendar` (§4.11.6) | F3 | yo'q | — |
| 18 | `/settings/risk-rules` (§4.11.7) | F3 | yo'q | **`/api/v1/settings/risk-rules` bor** |
| 19 | `/settings/audit` (§4.11.8) | F3 | yo'q | — |
| 20 | `/settings/security` (§1.3, Sprint 4; `flows.ts:457` ga yo'naltiradi) | F3 | yo'q | — |
| 21 | `/s/[token]` anonim so'rovnoma (§4.12) | F3 | — (public) | survey-cookie bor |
| 22 | Global: `not-found`, `error`, `global-error`, 403 sahifa (§3.2) | F1 | — | — |
| + | `/s` (student OAuth fallback, `flows.ts:155`), `/kpi/my?tab=result` | B2/F3 | — | — |

Shuningdek qobiqda UX §1.1 dagi elementlar yo'q: `⌘K` global qidiruv, **davr tanlagich** (`?periodId=`), banner sloti ishlatilmaydi (`stale_sync` >48 soat, maintenance), "Profil"; klaviatura §3.6 (`J/K`, `G`+harf, `?`) — faqat `[`, `/`, `Esc` bor.

**Tartib taklifi (qiymat/xarajat):** (1) FE-01, FE-03, FE-05 + menyuda qurilmagan bandlarni yashirish — 1 kun; (2) F2 loader'larini B3 servislariga ulash + `/monitoring/[tab]` (API tayyor) — eng katta biznes qiymati (BRIEF "Tyutor monitoringi"); (3) `/settings/risk-rules` (API tayyor); (4) KPI moduli `/kpi/my` → `/kpi/review` → `/kpi/results` (asosiy e2e yo'l: login → dalil → baholash → reyting); (5) qolganlari.

---

## 4. "Google darajasi" qabul mezonlari (frontend, o'lchanadigan)

Har PR/sahifa uchun Q shu ro'yxat bo'yicha qabul qiladi:
1. `npm run typecheck && npm run lint && npm test` — 0 xato (hozir: **34 xato**).
2. Menyudagi har havola va har sahifadagi ichki havola 200/redirect qaytaradi — Playwright crawl testi (hozir: 13+ singan havola).
3. Har segmentda `loading` / `error` / bo'sh / ma'lumot holatlari va qobiq ichidagi o'zbekcha 404/403 (hozir: 1 ta `error.tsx`).
4. axe: 0 serious/critical; to'liq klaviatura yo'li (Tab tartibi, fokus ko'rinadi, modal/menyu fokusni boshqaradi); sarlavha ierarxiyasi uzluksiz.
5. Ishlash byudjeti (`next build` + Lighthouse, local prod build, 4× CPU throttle): LCP < 2.5 s, INP < 200 ms, CLS < 0.1, route client JS ≤ 120 KB gz, HTML ≤ 100 KB gz.
6. Haqiqiy ma'lumot: prod/local sessiyada fixture yo'q; `demo` nishoni faqat `/dev`.
7. i18n: yangi `.tsx` da o'zbekcha literal yo'q; har ekran `uz-Cyrl` da to'liq.
8. Yagona komponentlar: ro'yxat = `DataTable`, grafik = `ChartCard`; takror util topilsa PR qaytariladi.
9. Tokenlar: `#hex`, `text-[Npx]`, `text-white` — lint bilan taqiqlangan (allowlist `tokens.css`).
10. Har mutatsiya: Server Action + zod + RBAC + audit + optimistik qulf (409 UX) + muvaffaqiyat/xato toast + `revalidatePath`.

---

## 5. Ijobiy tomonlar (saqlansin)
- Native `<dialog>`/`popover` (Drawer, Modal, UserMenu) — fokus tuzog'i va Esc brauzerdan; fokus qaytarish bor.
- `Table`: `caption`, `scope="col"`, `aria-sort`, sr-only saralash matni; `Tabs` — WAI-ARIA qo'lda faollashtirish; `LinkTabs` JS'siz.
- CSV: BOM, CRLF, formula-injection himoyasi; fayl nomi Toshkent sanasi bilan.
- Login: parol saqlanmaydi, 429/CAPTCHA taymeri, avtomatik qayta yuborish yo'q, bfcache holati tiklanadi.
- `load()` qatlami: PII'siz strukturali log + requestId; scope tashqarisi → `notFound()`.
- Mavzu cookie'dan serverda (`data-theme`) — miltillashsiz; `prefers-reduced-motion`, `:focus-visible` tokenlari bor; skip-link.
