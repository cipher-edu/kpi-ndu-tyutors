# Sahifa spetsifikatsiyasi — Kirish, tizim ekranlari, Sozlamalar, Hisobotlar, Yordam

> Muallif: Product Design + PM (UX lead) · Sana: 2026-12-11 · Holat: **v1 — qabul uchun (Q)**.
> Asos (ustunlik tartibida): `docs/ARCHITECTURE.md` (§0, §4, §5, §6, §9, §10, §11, §12, §14) → `docs/board/DECISIONS.md` (D-01…D-68) →
> `docs/UX.md` (§1.3, §3, §4.1, §4.10, §4.11) → `docs/DESIGN.md` (§2, §5, §7) → `docs/reference/BRIEF.md` → `docs/board/QUESTIONS.md` (standart qiymatlar).
> Bu hujjat UX.md'ni **bekor qilmaydi** — uni o'lchanadigan talablar, qabul mezonlari va joriy kod bilan farq ro'yxati bilan to'ldiradi.
> Ziddiyat bo'lsa — ARCHITECTURE ustun; bu hujjatdagi yangi taklif `[TAKLIF]` belgisi bilan va Q qarorini kutadi.

**Muhit qarori (foydalanuvchi, 2026-12-11):** production domen hozircha chetda (Q-01 ochiq). Hamma narsa **LOCAL** — `http://127.0.0.1:3200`
(PGlite + `npm run dev`, HEMIS mock `:3299` yoki haqiqiy HEMIS faqat sinxron/login orqali). Barcha qabul mezonlari shu muhitda tekshiriladi.
Prod'ga oid UI elementlari (prod callback qatori va h.k.) "hali tasdiqlanmagan" holatida ko'rsatiladi va **nusxalanmaydi**.

---

## Mundarija
- [0. Umumiy qoidalar (barcha sahifalarga)](#0-umumiy-qoidalar-barcha-sahifalarga)
- [1. Kirish `/login`](#1-kirish-login)
- [2. Kutish va rad `/pending`](#2-kutish-va-rad-pending)
- [3. Texnik xizmat `/maintenance`](#3-texnik-xizmat-maintenance)
- [4. Sozlamalar qobig'i `/settings`](#4-sozlamalar-qobigi-settings)
- [5. Foydalanuvchilar va rollar `/settings/users`](#5-foydalanuvchilar-va-rollar-settingsusers)
- [6. Integratsiyalar `/settings/integrations`](#6-integratsiyalar-settingsintegrations)
- [7. Sinxronlash va ma'lumot sifati `/settings/sync`](#7-sinxronlash-va-malumot-sifati-settingssync)
- [8. Funksiya kalitlari va texnik xizmat `/settings/features`](#8-funksiya-kalitlari-va-texnik-xizmat-settingsfeatures)
- [9. KPI qatnashuvchilari `/settings/participants`](#9-kpi-qatnashuvchilari-settingsparticipants)
- [10. Ish kalendari `/settings/calendar`](#10-ish-kalendari-settingscalendar)
- [11. Risk va anomaliya qoidalari `/settings/risk-rules`](#11-risk-va-anomaliya-qoidalari-settingsrisk-rules)
- [12. Audit jurnali `/settings/audit`](#12-audit-jurnali-settingsaudit)
- [13. Hisobotlar `/reports`](#13-hisobotlar-reports)
- [14. Yordam va yo'riqnoma `/help`](#14-yordam-va-yoriqnoma-help)
- [15. Ochiq savollar va egalar](#15-ochiq-savollar-va-egalar)

---

## 0. Umumiy qoidalar (barcha sahifalarga)

### 0.1 "Google darajasi" — o'lchanadigan sifat chegarasi (har sahifa uchun DoD qo'shimchasi)

| # | Talab | O'lchov / tekshiruv |
|---|---|---|
| Q1 | **Sintetik (mock) ma'lumot hech qachon "haqiqiy" ko'rinishida ko'rsatilmaydi** | `Loaded<T>` ga `source: "live" \| "mock"` maydoni; `mock` bo'lsa sahifa tepasida `warning` banner "Namuna ma'lumot — HEMIS/servis hali ulanmagan" + har karta burchagida "NAMUNA" nishoni. `NODE_ENV=production` da `mock.ts` import qilinsa build xatosi (ESLint `no-restricted-imports` + vitest grep testi). tyutor.hemis.uz "KPI tabida 3 tyutorli demo" xatosi shu bilan yopiladi |
| Q2 | Har sahifada 4+ holat (skeleton, bo'sh, xato, ruxsat yo'q) + kontekstga xos holatlar (davr yopiq, eskirgan, flag o'chiq) | Playwright: har holat uchun alohida stsenariy (mock server javobi bilan) |
| Q3 | Tezlik (local, 127.0.0.1, PGlite, sovuq kesh emas) | TTFB p95 < 300 ms, LCP < 1.5 s (login), < 2.5 s (sozlamalar); jadval sahifasi ≤ 200 qator serverda sahifalanadi |
| Q4 | Klaviatura | barcha amallar sichqonchasiz; fokus halqasi ko'rinadi; modal fokus tuzog'i; `Esc` yopadi; Tab tartibi vizual tartibga mos |
| Q5 | A11y | axe-core 0 ta `serious/critical`; kontrast ≥ 4.5:1 (DESIGN §9); rang yagona belgi emas |
| Q6 | URL = holat | tab, filtr, saralash, sahifa, ochiq drawer — query'da; havola ochilganda aynan shu ekran tiklanadi; "Orqaga" tugmasi ishlaydi |
| Q7 | Audit | har mutatsiya `audit_log` ga (actor, before/after redakt) — har sahifaning qabul mezonida tekshiriladi |
| Q8 | Sirlar | sir qiymati DOM, HTML, RSC payload, log, URL'da hech qachon yo'q — Playwright `page.content()` + network javoblarida grep |
| Q9 | Ma'lumot yoshi | HEMIS'dan kelgan har raqam yonida yoki sahifa sarlavhasida "Ma'lumot holati: {sana vaqt} (HEMIS)"; > 48 soat → warning, > 7 kun → danger |
| Q10 | Matnlar | hamma matn `ui/strings.ts` kalitlarida (kirill Sprint 3), o'zbek lotin, `'` (o'zbek apostrofi bir xil: `'`), raqam `1 234`, sana `dd.mm.yyyy`, vaqt `HH:mm`, TZ `Asia/Tashkent` |

### 0.2 Breakpointlar va grid
- **Desktop 1440:** sidebar 248 px + kontent max 1200 px, 12 ustunli grid, gutter 24. Sozlamalar: ichki menyu 220 px + kontent.
- **Laptop 1280:** sidebar 248 (yig'ilgan 64), kontent to'liq, KPI kartalar 4 ustun; sozlamalar ichki menyusi 200 px.
- **Mobil 390:** sidebar → chap sheet; sozlamalar ichki menyusi → sahifa tepasida gorizontal skroll qilinadigan `LinkTabs` (sticky); kartalar 2 ustun (kichik) yoki 1; jadval → karta ro'yxati (asosiy) yoki gorizontal skroll + sticky 1-ustun; drawer → to'liq ekran; pastki yopishqoq amal paneli; teginish nishoni ≥ 44 px.
- < 1024 px: sidebar drawer; < 640 px: drawer to'liq ekran (DESIGN §4).

### 0.3 Jadval standarti (barcha sozlamalar jadvallari)
- Server sahifalash `?page=&size=` (`50|100|200`, D-46), saralash `?sort=-col,col2` (whitelist), qidiruv `?q=` (300 ms debounce, `/` fokus), filtrlar `?filter[key]=a,b`.
- Qator 40 px (ixcham 32), raqamlar o'ngga + `te-num`, bo'sh qiymat `—`, uzun matn `truncate` + `title`.
- Qator bosish → o'ng drawer (`?<entity>=<id>` URL'da); `J/K` qator, `Enter` ochish.
- Ustun kengligi: jadvallarda px'da berilgan (min) qiymatlar — 1440 da; 1280 da `hideable` ustunlar avtomatik yashirilmaydi, gorizontal skroll faqat < 1024.

### 0.4 Ma'lumot manbalari qoidasi (BRIEF qoida 2)
**Hech bir sahifa HEMIS'ni to'g'ridan-to'g'ri chaqirmaydi.** Istisnolar (hammasi `hemisFetch` limitatori orqali): OAuth start/callback, tyutor login,
"Ulanishni tekshirish" (≤ 1 marta / 15 daq har kalit uchun, BRIEF qoida 6), "Hozir sinxronlash" (navbatga qo'yadi, o'zi chaqirmaydi).

### 0.5 Global holat matnlari (barcha sahifalarda bir xil, `ui/strings.ts`)

| Kalit | Matn |
|---|---|
| `state.loading` | (matnsiz skeleton; screen reader: "Yuklanmoqda…") |
| `state.error` | "Ma'lumotni yuklab bo'lmadi. [Qayta urinish] · ID: {requestId}" |
| `state.forbidden` | "Bu bo'limga kirish huquqingiz yo'q. Kerak bo'lsa administratorga murojaat qiling." |
| `state.notFound` | "Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." |
| `state.featureOff` | "Bu funksiya hozircha o'chirilgan. Yoqish: Sozlamalar → Funksiya kalitlari ({flag})." (admin'ga havola; boshqalarga havolasiz) |
| `state.stale` | "Ma'lumot {N} soat oldin yangilangan (HEMIS). [Sinxronlash holati]" |
| `state.mock` | "Namuna ma'lumot — servis hali ulanmagan. Qarorlar uchun ishlatmang." |
| `state.conflict` | "Bu yozuvni {ism} {HH:mm} da o'zgartirdi. [Yangisini yuklash]" |
| `state.offline` | "Internet aloqasi yo'q. O'zgarishlar saqlanmadi." |
| `state.periodClosed` | "Davr yopilgan — o'zgartirish mumkin emas." |

---

## 1. Kirish `/login`

### 1.1 URL, maqsad, rollar
- **URL:** `/login` · query: `?error=<enum>` · `?next=<ichki yo'l>` · `?method=tutor` (parol formasi ochiq) · `?retry=<daq>` (faqat `error=rate`) · `[TAKLIF] ?method=emergency` (faqat `EMERGENCY_LOGIN_ENABLED=1`).
- **Maqsad (savol):** "Men tizimga qanday kiraman va kirolmasam — nima uchun va keyin nima qilaman?" — 1 bosishda OAuth, har xato uchun aniq sabab + keyingi qadam.
- **Rollar:** ochiq (sessiyasiz). Sessiya bor va `active` → `homePathFor(grants)` ga 302 (tyutor `/me`, qolgan `/dashboard/overview`, `next` bo'lsa o'sha). `pending` → `/pending`.

### 1.2 Ma'lumot manbalari
| Element | Manba | Chastota |
|---|---|---|
| HEMIS tugmasi | `GET /api/auth/hemis/employee/start?next=` → 302 HEMIS `/oauth/authorize` (state+PKCE `te_oauth` cookie, 10 daq) | har bosishda |
| Callback | `GET /api/auth/hemis/employee/callback` (redirect_uri = `${APP_ORIGIN}/api/auth/hemis/employee/callback`) | — |
| Tyutor formasi | `POST /api/auth/tutor/login` → HEMIS `/ver1/tutor/auth/login` + `profile/index` (limitator + kiruvchi limit 5/15 daq login, 8/10 daq IP, global 6/10 daq, D-50/D-60) | har yuborishda |
| Favqulodda | `POST /api/auth/login` (scrypt, lockout) | — |
| Xato | `?error=` enum (§4.6) yoki JSON `error.code` | — |
| HEMIS manbasi | faqat login paytida `oauth/api/user`, `profile/index` (kesh yo'q, BRIEF 6) | — |

### 1.3 Layout
Bitta markaziy karta (`PublicFrame`, kenglik 400 px desktop/laptop, mobil to'liq − 16 px chekka):
1. Logotip + "Tyutor ERP" + "Navoiy davlat universiteti".
2. **[TAKLIF] Muhit chizig'i (faqat dev):** `APP_ORIGIN` = `http://127.0.0.1:3200` bo'lsa kichik neutral chip "Lokal rejim · 127.0.0.1:3200". HEMIS mock ulangan bo'lsa (`HEMIS_ALLOW_HTTP=1`) — warning chip "HEMIS mock (:3299)".
3. Sarlavha "Tizimga kirish".
4. Xato `Alert` (bo'lsa) — `role="alert"`, fokus.
5. **Asosiy tugma** "HEMIS orqali kirish (xodim)" (primary, lg, to'liq kenglik) + ostida "hemis.nspi.uz sahifasiga o'tasiz".
6. "yoki" ajratgich.
7. Disclosure "Tyutor login/parol bilan kirish" → forma (Login, Parol + 👁, [Kirish]).
8. Pastki izoh + havolalar: "Yordam" (`/help#kirish`) · til · mavzu.
- KPI kartalar / grafik / jadval / filtr — **yo'q** (bu sahifa bitta vazifa).

### 1.4 Interaksiyalar
- HEMIS tugmasi `<a href>` (fetch emas), bosilgach spinner "HEMIS'ga ulanmoqda…", qayta bosish bloklangan, bfcache'dan qaytsa tiklanadi.
- Forma: `Enter` yuboradi; bo'sh maydon → client validatsiya; xatodan keyin parol tozalanadi va fokus parolga; 429 → forma `disabled` + taymer `mm:ss` + HEMIS tugmasiga fokus. **Avtomatik qayta yuborish yo'q.**
- **[TAKLIF] Kanonik host (local):** brauzer `http://localhost:3200` ochsa middleware 308 → `http://127.0.0.1:3200{path}{query}` (faqat `NODE_ENV=development` va `APP_ORIGIN` host'i `127.0.0.1` bo'lsa). Sabab: `te_oauth` cookie `localhost` da yoziladi, callback `127.0.0.1` ga keladi → har doim `error=state`. Bu eng ko'p uchraydigan local xato.
- Klaviatura: `Tab` tartibi: HEMIS tugmasi → disclosure → login → parol → 👁 → Kirish → Yordam.
- Eksport/bulk — yo'q.

### 1.5 Holatlar
| Holat | Ko'rinish |
|---|---|
| Yuklanish | server render, skeleton yo'q; tugma ichida spinner |
| Xato kodlari | jadval §1.6 |
| HEMIS OAuth sozlanmagan (`CONFIG`) | **[TAKLIF] yangi kod `error=config`** (hozir `oauth` ga tushadi): "Kirish hali sozlanmagan. Administrator: Sozlamalar → Integratsiyalar → "1. Kirish (HEMIS OAuth)" da Client ID va secret kiritilsin." Tugma o'chiq emas (sozlangach darhol ishlaydi) |
| Maintenance | `/login` maintenance'dan ozod; HEMIS tugmasi ham ishlashi uchun `/api/auth/hemis/**` ozod bo'lishi kerak (§3) — aks holda xom JSON 503 ko'rinadi |
| Sessiya bor | darhol redirect (sahifa ko'rinmaydi) |
| Ruxsat yo'q / davr yopiq / eskirgan | qo'llanmaydi |

### 1.6 Mikro-matnlar
| Kod | Ton | Matn | Asosiy amal |
|---|---|---|---|
| `state` | warning | "Kirish seansi eskirdi yoki buzildi. Qaytadan urinib ko'ring." + (dev, host mos emas bo'lsa) "Brauzerda `127.0.0.1:3200` manzilini oching, `localhost` emas." | "Qayta urinish — HEMIS orqali kirish" |
| `denied` | warning | "Siz HEMIS'da ruxsat bermadingiz. Kirish uchun ruxsat kerak." | Qayta urinish |
| `oauth` | danger | "HEMIS bilan bog'lanishda xatolik. Birozdan so'ng urinib ko'ring." | Qayta urinish |
| `config` [TAKLIF] | warning | yuqorida | — |
| `hemis_down` | danger | "HEMIS hozir javob bermayapti. 5–10 daqiqadan so'ng urinib ko'ring." | — |
| `foreign` | danger | "Bu akkaunt boshqa OTMga tegishli. Navoiy davlat universiteti akkaunti bilan kiring." | — |
| `blocked` | danger | "Akkauntingiz bloklangan. Administrator bilan bog'laning." | — |
| `rate` | warning | "Juda ko'p urinish. {N} daqiqadan so'ng qayta urining." | — |
| `INVALID_CREDENTIALS` | danger | "Login yoki parol noto'g'ri." | fokus parol |
| `RATE_LIMIT`/`LOCKED` | warning | "Urinishlar soni oshdi. {mm:ss} dan keyin qayta urining yoki HEMIS orqali kiring." | HEMIS tugmasi |
| `HEMIS_CAPTCHA` | warning | sarlavha "HEMIS qo'shimcha tekshiruv so'ramoqda" · "Parol bilan kirish vaqtincha cheklangan (HEMIS xavfsizlik limiti). Iltimos, HEMIS orqali kiring — bu usul limitga tushmaydi." · "Parol bilan qayta urinish: {mm:ss} dan keyin" | HEMIS tugmasi |
| `HEMIS_UNAVAILABLE` | danger | "HEMIS tyutor xizmati javob bermayapti. HEMIS orqali kirishni sinab ko'ring." | — |
| NETWORK | danger | "Internet aloqasi yo'q yoki server javob bermadi. Qayta urinib ko'ring." | — |
| GENERIC | danger | "Kirishda xatolik yuz berdi. Birozdan so'ng urinib ko'ring. ID: {requestId}" | — |
| Tugmalar | | "HEMIS orqali kirish (xodim)" · "Kirish" · "Tyutor login/parol bilan kirish" · "Parolni ko'rsatish/yashirish" | |
| Izoh | | "Xodimlar (rahbariyat, komissiya, dekanat) — HEMIS orqali. Tyutorlar ham HEMIS orqali kirishi tavsiya etiladi." | |

### 1.7 Qabul mezonlari (Given/When/Then) va e2e
1. **Given** sessiyasiz foydalanuvchi, **When** "HEMIS orqali kirish" bosadi, **Then** 302 → `{HEMIS_EMPLOYEE_PORTAL_URL}/oauth/authorize` da `redirect_uri=http://127.0.0.1:3200/api/auth/hemis/employee/callback` (belgima-belgi), `state`, `code_challenge_method=S256`; `te_oauth` cookie httpOnly, `Path=/api/auth/hemis`, Max-Age 600.
2. **Given** `http://localhost:3200/login` ochilgan (dev), **When** sahifa yuklanadi, **Then** 308 → `http://127.0.0.1:3200/login` (query saqlanadi). [TAKLIF]
3. **Given** HEMIS mock `CAPTCHA_REQUIRED` qaytaradi, **When** tyutor parol bilan kiradi, **Then** UI CAPTCHA alerti, forma `disabled`, HEMIS tugmasiga fokus, 20 parallel urinishda HEMIS mock ≤ 5 chaqiruv oladi (SR-RL), avtomatik qayta yuborish 0.
4. **Given** 5 ta xato parol 15 daqiqada bitta login bilan, **When** 6-urinish, **Then** `429 RATE_LIMIT` + `Retry-After`, HEMIS'ga so'rov **yuborilmaydi** (`hemis_request_log` da yangi yozuv yo'q).
5. **Given** `?error=foreign`, **When** sahifa ochiladi, **Then** danger alert aynan §1.6 matni bilan; HEMIS xom matni DOM'da yo'q.
6. **Given** `?next=//evil.com`, **When** OAuth muvaffaqiyatli, **Then** redirect `/dashboard/overview` (ichki emas yo'l rad).
7. **Given** OAuth client sozlanmagan, **When** HEMIS tugmasi bosiladi, **Then** `/login?error=config` va admin uchun yo'l-yo'riq matni. [TAKLIF]
8. **Given** parol formasi, **When** xato javob, **Then** parol maydoni bo'sh, `aria-invalid=true`, `role=alert` e'lon qilinadi.
- **E2E (Playwright, HEMIS mock :3299):** `auth.oauth-happy.spec` (start → mock authorize → callback → `/dashboard/overview`), `auth.oauth-pending.spec` (yangi xodim → `/pending`), `auth.tutor-captcha.spec`, `auth.tutor-lockout.spec`, `auth.localhost-canonical.spec`, `auth.open-redirect.spec`, `auth.a11y.spec` (axe).

### 1.8 Ilhom va yaxshilanish
| tyutor.hemis.uz / shablon | Bizda |
|---|---|
| Login/parol asosiy, 429/CAPTCHA'da foydalanuvchi qotib qoladi | OAuth asosiy, parol — zaxira disclosure; CAPTCHA → darhol OAuth'ga yo'naltirish, taymer |
| Shablon: token URL query'da frontga, localStorage'da | httpOnly `te_session`, token hech qachon URL/JS'da emas |
| Shablon: `employee-list` mos kelmasa `items[0]`, har xodimga avtomatik rol | aniq moslik yoki `not_participant`; avtomatik rol yo'q (faqat HEMIS tutor guruhlari → `tutor`) |
| Xom HEMIS xabari | enum → o'zbekcha matn, `requestId` |
| `localhost` muammosi (HEMIS rad etadi) | 127.0.0.1 kanonik host redirect [TAKLIF] |

### 1.9 Hozirgi holat → kerak
| Hozirgi holat (kod 2026-12-11) | Kerak |
|---|---|
| `src/app/login/page.tsx`, `TutorLoginForm.tsx`, `HemisLoginButton.tsx`, `messages.ts` — UX §4.1.1 ning deyarli to'liq bajarilishi (enum, CAPTCHA, taymer, parol tozalash, bfcache) | saqlansin |
| `CONFIG` (client_id/secret yo'q) → `hemisLoginError` → `oauth` umumiy xato (`src/server/auth/flows.ts`) | `config` kodi + admin yo'riqnomasi (B2 enum `LOGIN_ERRORS`, F1 matn) |
| `localhost` ↔ `127.0.0.1` kanonikizatsiya yo'q | dev middleware 308 (B2) |
| Maintenance'da `/api/auth/hemis/**` ozod emas → login sahifasidagi HEMIS tugmasi xom JSON 503 | §3.9 |
| `rate` xatosida OAuth start/callback `?retry=` qo'ymaydi → "Birozdan so'ng" (daqiqa yo'q) | `loginError(req,"rate")` ga `retry=<daq>` (B2) |
| Favqulodda kirish UI yo'q (faqat API) | `?method=emergency` disclosure, faqat flag yoqilganda server render qiladi [TAKLIF] |
| Muhit chipi yo'q | dev chip [TAKLIF] |

---

## 2. Kutish va rad `/pending`

### 2.1 URL, maqsad, rollar
- **URL:** `/pending` · `?reason=not_participant|blocked` (sessiyasiz holatlar uchun).
- **Maqsad:** "Kirdim, lekin nega ichkariga kira olmayapman va qancha kutaman?" — holat, sabab, kim hal qiladi, qanday tezlashtirish.
- **Rollar:** `pending` sessiya egasi; `not_participant`/`blocked` — sessiyasiz. `active` → bosh sahifaga.

### 2.2 Ma'lumot manbalari
| Element | Manba | Chastota |
|---|---|---|
| Ism, bo'lim | sessiya (`users.name`, `employees.department_id → departments.name`) | render |
| So'rov vaqti | `users.created_at` | render |
| Holat tekshiruvi | `GET /api/auth/me` | 60 s (faqat tab ko'rinsa); xatoda backoff 60→120→240 s (max 5 daq) |
| HEMIS ID (not_participant) | **[TAKLIF]** callback yozadigan `te_login_hint` — seal qilingan, httpOnly, 10 daq, `Path=/pending`, faqat `{hemisId, portal}` (PII emas, URL'da emas) | bir marta |
| HEMIS | yo'q | — |

### 2.3 Layout (bitta markaziy karta, 520 px; mobil to'liq)
1. Ikon doira (pending — info, blocked — lock, not_participant — alert).
2. Sarlavha + matn (§2.6).
3. **Ma'lumot ro'yxati** (`dl`, faqat pending): "F.I.O" · "Bo'lim" · "Kirish usuli: HEMIS OAuth" · "So'rov yuborilgan: 11.12.2026 09:14" · "Holat: Administrator tasdig'i kutilmoqda".
4. **[TAKLIF] "Keyingi qadamlar" ro'yxati:** 1) Admin rol beradi (odatda 1 ish kuni ichida) 2) Bildirishnoma keladi 3) Sahifa avtomatik ochiladi.
5. Amallar: [Sahifani yangilash] (primary) · [Chiqish] (secondary). not_participant: [Kirish sahifasiga qaytish] + [HEMIS ID'ni nusxalash].
6. `aria-live="polite"` qatori: "Oxirgi tekshiruv: 09:21. Keyingisi 1 daqiqadan so'ng."

### 2.4 Interaksiyalar
- Poll → `active && roles>0` → `location.assign("/")`; 401 → `/login`.
- Nusxalash (HEMIS ID) → toast "Nusxalandi".
- Klaviatura: Tab → asosiy tugma birinchi.

### 2.5 Holatlar
| Holat | Ko'rinish |
|---|---|
| pending | info |
| not_participant | warning; HEMIS ID bo'lsa ko'rsatiladi, yo'q bo'lsa "HEMIS profilingizdagi ID" |
| blocked | danger-soft; faqat [Chiqish]/[Kirish sahifasiga qaytish] |
| Poll xatosi | qator "Tekshirib bo'lmadi, {N} daqiqadan so'ng qayta uriniladi" (toast emas) |
| Sessiya DB xatosi | sessiyasiz holat (500 emas) — hozir bajarilgan |

### 2.6 Mikro-matnlar
- pending: **"So'rovingiz administratorga yuborildi"** — "Siz HEMIS orqali muvaffaqiyatli kirdingiz: **{F.I.O}**, {bo'lim}. Tyutor ERP'dan foydalanish uchun administrator sizga rol berishi kerak. Rol berilgach, bildirishnoma olasiz va bu sahifa avtomatik ochiladi. Shoshilinch bo'lsa: Yoshlar bilan ishlash bo'limiga murojaat qiling."
- not_participant: **"Siz tizim ishtirokchilari ro'yxatida topilmadingiz"** — "HEMIS akkauntingiz universitet xodimlari ro'yxatiga mos kelmadi yoki hali sinxronlanmagan (xodimlar har kuni 02:20 da yangilanadi). Administrator bilan bog'laning va HEMIS ID'ingizni ayting: **{hemisId}**."
- blocked: **"Akkaunt bloklangan"** — "Administrator bilan bog'laning."
- Tugmalar: "Sahifani yangilash", "Chiqish", "Kirish sahifasiga qaytish", "HEMIS ID'ni nusxalash".

### 2.7 Qabul mezonlari va e2e
1. **Given** `pending` sessiya, **When** admin rol beradi, **Then** ≤ 60 s ichida sahifa `/dashboard/overview` (yoki tyutor `/me`) ga o'tadi, foydalanuvchi hech narsa bosmaydi.
2. **Given** tab yashirin, **When** 5 daqiqa o'tadi, **Then** `/api/auth/me` ga 0 so'rov.
3. **Given** OAuth `not_participant`, **When** `/pending?reason=not_participant`, **Then** HEMIS ID ko'rsatiladi va URL'da HEMIS ID yo'q. [TAKLIF]
4. **Given** `active` foydalanuvchi, **When** `/pending` ochadi, **Then** 302 bosh sahifaga.
5. **Given** `blocked` va sessiya bor, **When** sahifa, **Then** faqat Chiqish; boshqa yo'l → `/pending`.
6. **Given** yangi pending foydalanuvchi, **When** u yaratiladi, **Then** barcha `admin`/`superadmin` larga in-app bildirishnoma "Yangi foydalanuvchi rol kutmoqda: {F.I.O}" havolasi `/settings/users?status=pending&user=<id>`.
- **E2E:** `pending.poll-activates.spec`, `pending.hidden-tab-no-poll.spec`, `pending.not-participant-hint.spec`.

### 2.8 Ilhom va yaxshilanish
tyutor.hemis.uz'da bu holat yo'q (har xodimga avtomatik "teacher" — shablon xatosi). Bizda: aniq holat, sabab, kim hal qiladi, avtomatik ochilish, adminga bildirishnoma.

### 2.9 Hozirgi holat → kerak
| Hozirgi | Kerak |
|---|---|
| `src/app/pending/page.tsx` 3 holat, `PendingPoller` 60 s, tab ko'rinishi tekshiruvi — bajarilgan | saqlansin |
| Bo'lim, so'rov vaqti, "Keyingi qadamlar" yo'q | qo'shilsin |
| not_participant'da HEMIS ID ko'rsatilmaydi (UX §4.1.2 talab qiladi) | `te_login_hint` cookie (B2) + ko'rsatish (F1) |
| Poll xatosida backoff yo'q, "oxirgi tekshiruv" qatori yo'q | qo'shilsin |
| Adminga bildirishnoma — tekshirilmagan | B2/B3 `notifications` (Sprint 1) |

---

## 3. Texnik xizmat `/maintenance`

### 3.1 URL, maqsad, rollar
- **URL:** `/maintenance` (middleware yo'naltiradi). Maqsad: "Tizim qachon ishlaydi?" — sabab, taxminiy tugash, avtomatik qaytish.
- **Rollar:** hamma; superadmin — "Boshqaruvga o'tish" havolasi va `[TAKLIF]` maintenance'da ham kira oladi.

### 3.2 Ma'lumot manbalari
| Element | Manba | Chastota |
|---|---|---|
| Rejim | `MAINTENANCE_MODE=1` (env) **yoki** `app_settings.maintenance = {enabled, message, until, startedBy, startedAt}` (`isMaintenance()`, 30 s kesh) | middleware har so'rovda (Edge: env; DB — `/api/internal/maintenance` 30 s kesh, ARCH §12) |
| Xabar, tugash vaqti | `app_settings.maintenance.message/until` — **query'dan emas** | render |
| HEMIS | yo'q | — |

### 3.3 Layout
Markaziy karta 520 px: ikon → "Texnik ishlar" → xabar (admin matni, ≤ 280 belgi) → "Taxminan {HH:mm} gacha ({N} daqiqa)" → "Sahifa avtomatik yangilanadi (har 60 soniyada)" → [Hozir tekshirish]. Superadmin: tepada "Boshqaruvga o'tish".

### 3.4 Interaksiyalar
- 60 s `<meta refresh>` (JS'siz) — saqlanadi; `[TAKLIF]` `until` o'tgach ham davom etsa matn "Ishlar kutilganidan uzoqroq davom etmoqda".
- API so'rovlari: `503 MAINTENANCE` + `Retry-After: <soniya gacha until yoki 300>`.

### 3.5 Holatlar
rejim yoqilgan (asosiy) · `until` yo'q · `until` o'tgan · rejim o'chgan → `/` ga redirect (hozir: foydalanuvchi "Hozir tekshirish" bossa `/` → ichkariga).

### 3.6 Mikro-matnlar
"Texnik ishlar" · "Tizimda texnik ishlar olib borilmoqda. Taxminan {HH:mm} gacha. Noqulaylik uchun uzr so'raymiz." · "Sahifa avtomatik yangilanadi (har 60 soniyada)." · "Hozir tekshirish" · "Boshqaruvga o'tish" · until o'tgan: "Ishlar kutilganidan uzoqroq davom etmoqda. Sahifa avtomatik yangilanadi."

### 3.7 Qabul mezonlari va e2e
1. **Given** `app_settings.maintenance.enabled=true` (UI'dan yoqilgan, §8), **When** tyutor `/dashboard` ochadi, **Then** ≤ 30 s ichida `/maintenance` ga yo'naltiriladi (env'siz).
2. **Given** maintenance, **When** `GET /api/v1/tutors`, **Then** `503 {error:{code:"MAINTENANCE"}}` + `Retry-After`.
3. **Given** maintenance va superadmin, **When** `/login` → HEMIS orqali kiradi, **Then** OAuth oqimi ishlaydi (`/api/auth/hemis/**` ozod) va superadmin `/settings/features#maintenance` ga kiradi; boshqa rol kirsa → `/maintenance`. [TAKLIF]
4. **Given** `until=15:00` saqlangan, **When** sahifa, **Then** "Taxminan 15:00 gacha" (query parametrisiz).
5. **Given** worker ishlayapti, **When** maintenance yoqiladi, **Then** yangi job olinmaydi (ARCH §11), davom etayotgan sync run tugaydi yoki `cancelled`.
- **E2E:** `maintenance.db-toggle.spec`, `maintenance.superadmin-bypass.spec`, `maintenance.api-503.spec`.

### 3.8 Ilhom va yaxshilanish
kpi-nsuni.uz'da "texnik xizmat rejimi" — funksiya kaliti sifatida. Bizda flag emas, alohida superadmin paneli (sabab, tugash vaqti, kim yoqdi — audit), API 503 + `Retry-After`.

### 3.9 Hozirgi holat → kerak
| Hozirgi | Kerak |
|---|---|
| Middleware faqat `MAINTENANCE_MODE=1` (env) — DB rejimi ulanmagan (`src/middleware.ts` izohi "Sprint 3") | DB rejimi (B2) |
| Redirect `url.search=""` qiladi → `?until=` hech qachon kelmaydi; sahifa `until` ni query'dan o'qiydi (soxtalashtiriladigan) | `until`/`message` DB'dan (F1 + B2) |
| `/api/auth/hemis/**` va `/api/auth/tutor/login` ozod emas → superadmin OAuth bilan kira olmaydi, login sahifasidagi tugma xom JSON | ozod qilish + rolga qarab keyingi redirect (B2) |
| API 503 da `Retry-After` yo'q | qo'shilsin |
| `/settings/features` dagi "Texnik xizmat" paneli — "Sprint 3" matni | §8 bo'yicha boshqaruv |

---

## 4. Sozlamalar qobig'i `/settings`

### 4.1 URL, maqsad, rollar
- **URL:** `/settings` → ruxsat etilgan birinchi bo'limga 302. Ichki menyu (UX §1.3) ruxsat bo'yicha filtrlanadi; hech biri yo'q → 404.
- **Maqsad:** tizim konfiguratsiyasi bir joyda, har bo'lim — bitta mas'uliyat.
- **Rollar va menyu tartibi (yakuniy):**

| # | Band | URL | Ruxsat | superadmin | admin | dean |
|---|---|---|---|---|---|---|
| 1 | Foydalanuvchilar va rollar | `/settings/users` | `users.read` | A | A | S (o'qish) |
| 2 | Integratsiyalar | `/settings/integrations` | `integrations.read` | A (yozish) | o'qish + tekshirish | — |
| 3 | Sinxronlash va ma'lumot sifati | `/settings/sync` | `sync.run` | A | A | — |
| 4 | Funksiya kalitlari | `/settings/features` | `settings.manage` | A (+Texnik xizmat) | A | — |
| 5 | KPI qatnashuvchilari | `/settings/participants` | `tutors.manage` | A | A | — |
| 6 | Ish kalendari | `/settings/calendar` | `settings.manage` | A | A | — |
| 7 | Risk va anomaliya qoidalari | `/settings/risk-rules` | `settings.manage` | A | A | — |
| 8 | Audit jurnali | `/settings/audit` | `audit.read` | A | A | — |
| 9 | Xavfsizlik (Sprint 4) | `/settings/security` | `security.manage` | A | — | — |

> [TAKLIF] Tartib "eng ko'p ishlatiladigan → kam" tamoyili bilan o'zgartirildi: kundalik ish — foydalanuvchilarni tasdiqlash (pending) birinchi. Menyu bandida hisoblagich nishoni: Foydalanuvchilar (pending soni), Sinxronlash (ochiq high anomaliya + failed run soni), Integratsiyalar (`invalid|rate_limited` bo'lsa qizil nuqta).

### 4.2 Layout
- 1440/1280: chap ichki menyu (220/200 px, sticky) + kontent. Har sahifa: `PageHeader` (sarlavha, tavsif, o'ng — asosiy amal) → (ixtiyoriy) KPI kartalar → kontent.
- 390: ichki menyu → sticky gorizontal `LinkTabs` (joriy band ko'rinadigan joyga avtomatik skroll).

### 4.3 Hozirgi holat → kerak
| Hozirgi | Kerak |
|---|---|
| `SETTINGS_NAV` — 4 band (features, integrations, sync, users); tartib features birinchi | 8 band, tartib §4.1, hisoblagich nishonlari |
| participants, calendar, risk-rules, audit sahifalari **yo'q** | §9–§12 |

---

## 5. Foydalanuvchilar va rollar `/settings/users`

### 5.1 URL, maqsad, rollar
- **URL:** `/settings/users?status=pending|active|blocked&role=<kod>&faculty=<id>&auth=oauth|tutor_api|password&q=&sort=status,fullName&page=1&size=50&user=<id>`
- **Maqsad:** "Kim tizimga kira oladi, qaysi rol va qaysi doirada, va kim navbatda kutmoqda?"
- **Rollar (RBAC §5.2, D-61):**

| Amal | superadmin | admin | dean |
|---|---|---|---|
| Ro'yxatni ko'rish | hamma | hamma | faqat o'z fakulteti xodimlari (`users.read` S) |
| Rol berish/olish | hamma rol | `leadership, commission, prevention_inspector, dean, tutor`; **`admin`, `commission_chair`, `superadmin` — yo'q**; superadmin qatorlari faqat o'qish | — |
| O'ziga rol berish/olish | **taqiq** | **taqiq** | — |
| Faollashtirish/bloklash | hamma (o'zidan tashqari) | superadmin'dan tashqari | — |
| Identity tasdiqlash (Q-03) | ha | ha | — |
| Yangi foydalanuvchi (HEMIS xodimidan) | ha | ha | — |

### 5.2 Ma'lumot manbalari
| Blok | Manba | Yangilanish |
|---|---|---|
| Ro'yxat | `GET /api/v1/users` (`listUsers`, scope) — `users`, `user_roles`, `user_identities`, `employees`, `departments` | har ochilishda (no-store) |
| Drawer | `GET /api/v1/users/:id` (rollar tarixi, identities, sessiyalar soni, oxirgi kirish IP — faqat superadmin) | ochilganda |
| Rol berish | `POST /api/v1/users/:id/roles`; olish `DELETE …/roles/:roleId` (sabab majburiy) | — |
| Holat | `PATCH /api/v1/users/:id {status, version}` → `revokeAllUserSessions` | — |
| Identity | `POST /api/v1/users/:id/identities/:identityId/approve` | — |
| Yangi | `POST /api/v1/users {employeeId}` — xodim qidiruvi `GET /api/v1/employees?q=` [TAKLIF endpoint] | — |
| Fakultetlar | `GET /api/v1/departments?kind=faculty` [TAKLIF endpoint, B3] | 24 soat kesh |
| HEMIS manbasi | `employees` (sync 02:20 kunlik), `departments` (02:00) — faqat sinxron orqali | kunlik |

### 5.3 Layout
**1440/1280:**
1. `PageHeader`: "Foydalanuvchilar va rollar" · tavsif · o'ng: [+ Yangi foydalanuvchi] (admin+).
2. **KPI kartalar (4, bosiladigan — filtr qo'yadi):**
   - "Kutilmoqda" — son + "eng eskisi: {N} kun" (≥ 2 ish kuni → warning ton). Sabab: tasdiqlash SLA'si ko'rinsin.
   - "Faol" — son + split "OAuth / Tyutor API / Parol".
   - "Rolsiz faol" — `active` lekin aktiv rol yo'q (rol muddati tugagan) — anomaliya, warning.
   - "Bloklangan" — son.
3. Toolbar: qidiruv (F.I.O, login, HEMIS ID) · chip filtr "Holat" (Kutilmoqda/Faol/Bloklangan) · select "Rol" · select "Fakultet" · select "Kirish usuli" · o'ngda: natija soni, Ustunlar, [Eksport CSV].
4. Jadval:

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| ☐ (bulk) | checkbox | — | — | 40 |
| F.I.O (avatar + login ostida) | matn | ✓ | q | min 240, sticky |
| Bo'lim | `departments.name.uz` | ✓ | fakultet | min 200 |
| Rollar | chiplar "Komissiya a'zosi · 2 fak." (tooltip — fakultet nomlari, asos hujjati, muddat) | — | rol | min 220 |
| Holat | `StatusPill` Kutilmoqda (info) / Faol (success) / Bloklangan (danger) | ✓ (standart: pending → active → blocked) | holat | 120 |
| Kirish usuli | HEMIS OAuth / Tyutor API / Parol (favqulodda) | — | auth | 130 |
| Oxirgi kirish | nisbiy ("3 soat oldin"), tooltip aniq | ✓ | — | 140 |
| Kutmoqda | faqat pending: "{N} kun" (≥ 2 ish kuni warning) | ✓ | — | 100 |
| ⋯ | menyu | — | — | 48 |

5. Sahifalash 50/100/200.
**Drawer (560 px, `?user=<id>`):** sarlavha (avatar, F.I.O, holat) → bo'limlar: "Rollar" (aktiv ro'yxat: rol, doira, asos hujjati, amal qilish muddati, kim berdi/qachon, [Olib tashlash]) → "[+ Rol qo'shish]" forma (rol*, doira* global/fakultet(lar), asos hujjati № va sana — `commission`/`commission_chair` uchun majburiy, amal qilish muddati) → "Identifikatsiya" (OAuth xodim / Tyutor API, holat, [Tasdiqlash]) → "Holat" ([Faollashtirish] / [Bloklash] — sabab majburiy) → "Tarix" (`Timeline`, audit'dan oxirgi 20).
**390:** kartalar 2×2; jadval → karta ro'yxati (F.I.O, rollar chiplari, holat); drawer → to'liq ekran.

### 5.4 Interaksiyalar
- KPI karta → filtr (`?status=pending`) → qator → drawer → rol berish (drill-down).
- **Bulk (admin+):** tanlangan pending'lar uchun "Rol berish" — faqat bitta rol + bitta doira (masalan 12 ta tyutorga `tutor` self); "Bloklash" (sabab bitta, hammasiga). Bulk ichida superadmin yoki o'zi bo'lsa — o'sha qatorlar o'tkazib yuboriladi va natija hisoboti "10 ta bajarildi, 2 ta o'tkazildi (sabab)".
- **Eksport:** CSV (UTF-8 BOM) — F.I.O, login, bo'lim, rollar (doira bilan), holat, kirish usuli, oxirgi kirish; IP va sessiyalar — **yo'q**. Eksport audit `users.export`.
- **Klaviatura:** `/` qidiruv, `J/K`, `Enter` drawer, `Esc`; drawer'da `R` — rol qo'shish formasiga fokus.
- Optimistik qulf: `version` (409 → `state.conflict`).

### 5.5 Holatlar
| Holat | Ko'rinish |
|---|---|
| Loading | 4 skeleton karta + 8 skeleton qator |
| Birinchi marta (faqat superadmin bor) | "Hozircha boshqa foydalanuvchi yo'q. Xodimlar HEMIS orqali birinchi marta kirganda shu yerda "Kutilmoqda" holatida paydo bo'ladi. [Yangi foydalanuvchi qo'shish]" |
| Pending yo'q (filtr `pending`) | `EmptyState` success: "Kutayotgan foydalanuvchi yo'q." |
| Filtr natijasiz | "Hech narsa topilmadi · [Filtrlarni tozalash]" |
| Xato | `state.error` |
| Ruxsat yo'q | 403 → `state.forbidden` (menyuda band ko'rinmaydi) |
| Dekan | o'qish rejimi banner "Siz faqat o'z fakultetingiz xodimlarini ko'rasiz. O'zgartirish — administrator." |
| Eskirgan | `employees` sinxroni > 48 soat → sarlavha yonida warning "Xodimlar ro'yxati {N} soat oldin yangilangan" |
| Mock | `state.mock` (Q1) |

### 5.6 Mikro-matnlar
- Sarlavha: "Foydalanuvchilar va rollar"; tavsif: "Kutilayotganlar birinchi. Rol berish, bloklash va identifikatsiyani tasdiqlash audit jurnaliga yoziladi."
- Tugmalar: "Yangi foydalanuvchi", "Rol qo'shish", "Saqlash", "Olib tashlash", "Faollashtirish", "Bloklash", "Tasdiqlash", "Eksport (CSV)".
- Forma yordamchi: Doira — "Global — butun universitet; Fakultet — faqat tanlangan fakultet(lar) ma'lumoti". Asos hujjati — "Buyruq raqami va sanasi, masalan: 245-B, 01.12.2026".
- Validatsiya: "Komissiya roli uchun asos hujjati majburiy." · "Kamida bitta fakultet tanlang." · "O'zingizga rol bera olmaysiz." · "Bu rolni faqat superadmin beradi."
- Tasdiqlash dialoglari:
  - Bloklash: sarlavha "{F.I.O} bloklansinmi?" · "Foydalanuvchining barcha faol sessiyalari darhol tugatiladi va u tizimga kira olmaydi." · Sabab* · [Bekor qilish] [Bloklash] (danger).
  - Rol olib tashlash: "“{rol}” roli olib tashlansinmi?" · "Foydalanuvchi sessiyalari yangilanadi; ochiq baholash navbati boshqalarga o'tadi." · Sabab* · [Olib tashlash] (danger).
  - Bulk: "{N} foydalanuvchiga “{rol}” ({doira}) berilsinmi?" · [Rol berish].
- Toast: "Rol berildi", "Foydalanuvchi bloklandi. {N} ta sessiya tugatildi."

### 5.7 Qabul mezonlari va e2e
1. **Given** admin, **When** `commission_chair` yoki `admin` rolini bermoqchi bo'ladi, **Then** UI'da bu variantlar yo'q **va** API to'g'ridan chaqirilsa `403` (D-61) + audit `roles.assign_denied`.
2. **Given** admin o'z qatori, **When** rol qo'shish/bloklash, **Then** tugmalar ko'rinmaydi; API `403`.
3. **Given** `commission` roli, **When** asos hujjati bo'sh saqlanadi, **Then** maydon ostida xato, so'rov yuborilmaydi; server ham `400 VALIDATION fields.basisDoc`.
4. **Given** foydalanuvchi bloklanadi, **When** u keyingi so'rov yuboradi, **Then** `401` va `/login?error=blocked`; `sessions` da uning yozuvlari 0.
5. **Given** dekan (fakultet F1), **When** `/settings/users`, **Then** faqat F1 xodimlari; boshqa fakultet foydalanuvchisi `?user=<id>` bilan ochilsa — 404.
6. **Given** 12 pending tyutor tanlangan, **When** bulk "tutor (self)" beriladi, **Then** 12 ta `user_roles` + 12 audit yozuvi, har biriga bildirishnoma; xato bo'lgani alohida ko'rsatiladi.
7. **Given** 600 foydalanuvchi, **When** sahifa 2 (`?page=2&size=200`), **Then** server 200 qator qaytaradi, TTFB p95 < 300 ms, URL'dan holat tiklanadi.
8. **Given** fakultet doirali rol berish, **When** fakultet tanlanadi, **Then** `facultyId` haqiqiy `departments.id` (uuid) — `400` qaytmaydi.
- **E2E:** `users.pending-approve.spec`, `users.d61-guard.spec`, `users.block-revokes-sessions.spec`, `users.dean-scope-404.spec`, `users.bulk-assign.spec`, `users.url-state.spec`.

### 5.8 Ilhom va yaxshilanish
| Namuna | Bizda |
|---|---|
| kpi-nsuni.uz "rollar bo'yicha kirish" — flag darajasida, doirasiz | rol + doira (global/fakultet/self) + asos hujjati + muddat, union ruxsatlar |
| Shablon: OAuth'da har xodimga avtomatik rol | rol faqat admin qo'lida (tyutor — HEMIS guruhlaridan) |
| tyutor.hemis.uz: tyutor yuklamasi 260/57 guruh — tizim ogohlantirmaydi | drawer'da tyutor roli yonida "Yuklama: {talaba}/{me'yor}" nishoni (`tutor_overload` anomaliyasi bilan bog'langan), rol berishga to'sqinlik qilmaydi |

### 5.9 Hozirgi holat → kerak
| Hozirgi (kod) | Kerak |
|---|---|
| `users/page.tsx` o'qish paytida `loadUsers()` argumentsiz edi (`api.server.ts` `actor` kutadi) — parallel ravishda `loadUsers(session)` ga tuzatildi | `npm run typecheck` toza bo'lsin (F3) |
| `UsersView` — client'da filtrlash/saralash, birinchi 200 ta | server sahifalash + URL query (§5.1) |
| Fakultetlar `MOCK_FACULTIES` (uuid emas) → fakultet doirali rol berish doim `400` (izohda tan olingan) | `GET /api/v1/departments?kind=faculty` (B3) |
| D-61 qisman UI'da (`D61_SUPER_ONLY`), "B2 `canAssignRole` hali tekshirmaydi" | serverda majburiy + test (B2) |
| KPI kartalar, bulk, eksport, "Kutmoqda N kun", rolsiz-faol, Tarix bo'limi yo'q | qo'shilsin |
| [Yangi foydalanuvchi] (xodim qidiruvi) yo'q | B3 `employees` qidiruv endpointi |

---

## 6. Integratsiyalar `/settings/integrations`

### 6.1 URL, maqsad, rollar
- **URL:** `/settings/integrations` · `?edit=<key>` (kalit modali ochiq — faqat superadmin; sir hech qachon URL'da emas).
- **Maqsad:** "HEMIS bilan ulanishlar ishlayaptimi, qaysi kalit qayerdan olinmoqda, HEMIS client'ga aynan nima yozish kerak?"
- **Rollar:** superadmin — o'qish, kalit yozish, tekshirish; admin — o'qish + tekshirish (`integrations.read`); boshqalar — 404.

### 6.2 Ma'lumot manbalari
| Blok | Manba | Yangilanish |
|---|---|---|
| Kartalar | `GET /api/v1/settings/integrations` → `{key, configured, hint, source: env\|db, status, lastCheck, updatedAt, updatedBy, publicConfig}` — `integration_secrets` + env (DB > env, D-05); **sir hech qachon** | har ochilishda |
| Callback | serverda `${APP_ORIGIN}${hemisCallbackPath(portal)}` (B2 `oauthRedirectUri`) — `Host` sarlavhasidan emas | render |
| Base URL | faqat env (`HEMIS_API_BASE_URL`, D-62) — ko'rsatiladi, tahrirlanmaydi | render |
| Kalit yozish | `PUT /api/v1/settings/integrations/:key {secret}` / `{clientId}` → javob sirsiz DTO | — |
| Tekshirish | `POST /api/v1/settings/integrations/:key/test` → `hemis_api`: `GET /v1/data/version-info`; OAuth: konfiguratsiya + authorize URL HEAD emas (HEMIS'ga so'rovsiz — faqat client_id/secret mavjudligi + oxirgi muvaffaqiyatli login vaqti); telegram `getMe`; smtp `EHLO` | **≤ 1 marta / 15 daq har kalit** (BRIEF qoida 6), serverda majburiy |
| So'rovlar qatori | `GET /api/v1/settings/hemis-requests?minutes=60` (`hemis_request_log`, `hemis_rate_state`) | 60 s (sahifa ochiq va ko'rinsa) |

### 6.3 Layout
**1440/1280** (bir ustun kartalar, max 960 px — o'qish qulayligi uchun):
0. `PageHeader` "Integratsiyalar" · tavsif "HEMIS bilan ikki mustaqil ulanish: kirish (OAuth) va ma'lumot yuklash (Backend API). Kalit qiymatlari hech qachon ko'rsatilmaydi."
   admin uchun info alert: "Siz o'qish va tekshirish huquqiga egasiz. Kalitlarni faqat superadmin yozadi."
1. **Holat lentasi (KPI qatori, 4 mini-karta):** "Kirish (OAuth)" holati · "Ma'lumot yuklash" holati · "HEMIS so'rovlari: {x}/s (limit {y}/s)" · "Oxirgi 429: {nisbiy}". Sabab: admin bir qarashda "yashil/qizil" ko'rsin.
2. **Karta "1. Kirish — HEMIS OAuth (xodim portali: hemis.nspi.uz)"** — status pill; `dl`: Client ID (ochiq, [Tahrirlash]) · Client secret (`•••••••• ab12`, manba, kim/qachon, [Yangilash]) · **Callback bloki** · "Oxirgi muvaffaqiyatli kirish".
   **Callback bloki (aniq talab):**
   | Qator | Qiymat | Nusxalash |
   |---|---|---|
   | Lokal dev (joriy) | `http://127.0.0.1:3200/api/auth/hemis/employee/callback` | [⧉ Nusxalash] |
   | Production | domen tasdiqlanmagan bo'lsa: kulrang "Domen hali tasdiqlanmagan (Q-01) — tasdiqlangach shu yerda paydo bo'ladi"; tasdiqlangan bo'lsa `https://<domen>/api/auth/hemis/employee/callback` | faqat tasdiqlangan bo'lsa |
   | Vergul bilan birlashtirilgan | `https://<domen>/…/callback,http://127.0.0.1:3200/…/callback` (faqat prod tasdiqlangan bo'lsa) | [⧉ Ikkalasini nusxalash] |
   Ostida: "HEMIS client sozlamasiga aynan shu qatorni kiriting: oxirida "/" yo'q, query yo'q. localhost emas — 127.0.0.1."
   Prod domen manbai — `[TAKLIF]` env `PUBLIC_PROD_ORIGIN` (ixtiyoriy, faqat ko'rsatish uchun; redirect_uri hamon `APP_ORIGIN` dan).
3. **Karta "1b. Kirish — HEMIS OAuth (talaba portali, ixtiyoriy — so'rovnoma)"** — xuddi shunday; sozlanmagan bo'lsa neutral "Sozlanmagan" + `surveys.student_oauth` o'chiq ekanligi haqida izoh.
4. **Karta "2. Ma'lumot yuklash — HEMIS Backend API ("API User" token)"** — Base URL (faqat env, tahrirlanmaydi) · Token (`•••• 9f3c`, manba) · Callback: "kerak emas" · warning "Bu token kirish (OAuth) kalitidan butunlay alohida…" · [Ulanishni tekshirish] + "Oxirgi tekshiruv: 09:00 · version-info OK · 340 ms" · so'rovlar qatori + [Batafsil] → `/settings/sync?tab=hemis`.
5. **Grid 2 ustun:** "3. Telegram bot" · "3b. SMTP" · "4. AI xulosa provayderi (ixtiyoriy)" — har birida: kalit, holat, tekshirish, bog'liq flag holati ("`notify.telegram` — yoqilgan").
**390:** hammasi bir ustun; callback qatori o'raladi (`break-all`, mono), nusxalash tugmasi to'liq kenglik 44 px.

### 6.4 Interaksiyalar
- **Kalit yangilash (modal, superadmin):** bitta `type=password` input "Yangi qiymat", `autocomplete="off"`, `spellcheck=false`, paste ruxsat; "Saqlangandan keyin qiymat qayta ko'rsatilmaydi." · [Bekor qilish] [Saqlash va tekshirish]. Muvaffaqiyat → input darhol tozalanadi, modal yopiladi, karta yangi `hint` + status. Xato → "Kalit noto'g'ri (401)" — qiymat input'da **qolmaydi**.
- **Client ID tahrirlash:** inline input, faqat raqam/harf (zod), [Saqlash].
- **Nusxalash:** `navigator.clipboard.writeText` → toast "Nusxalandi"; clipboard API yo'q (http, 127.0.0.1 secure context hisoblanadi — ishlaydi) bo'lsa matn tanlab beriladi.
- **Tekshirish throttling:** oxirgi tekshiruvdan < 15 daq bo'lsa tugma o'chiq + tooltip "Keyingi tekshiruv {mm} daqiqadan so'ng (HEMIS limiti)"; server ham `429 RATE_LIMIT` + `Retry-After`.
- **Circuit ochiq:** karta 2 da danger banner "HEMIS limitiga tushildi — barcha HEMIS chaqiruvlari {HH:mm:ss} gacha to'xtatilgan" + taymer; Tekshirish o'chiq.
- Eksport/bulk — yo'q (sirlar sahifasi).
- Klaviatura: modal fokus tuzog'i, `Esc` — bekor (qiymat tozalanadi).

### 6.5 Holatlar
| Holat | Ko'rinish |
|---|---|
| Loading | 5 skeleton karta |
| Birinchi marta (hech narsa sozlanmagan) | karta 1 tepasida info "Boshlash: 1) HEMIS'da OAuth client so'rang va callback'ni kiriting 2) Client ID va secret'ni shu yerga yozing 3) "API User" tokenini kiriting 4) Sinxronlashni ishga tushiring." + [Yo'riqnoma] → `/help#hemis-ulash` |
| `APP_ORIGIN` yo'q/noto'g'ri | danger "APP_ORIGIN o'rnatilmagan yoki noto'g'ri — callback manzilini yasab bo'lmaydi. Server env'ini tekshiring." |
| `invalid` | danger pill "Kalit noto'g'ri" + oxirgi xato |
| `rate_limited` | warning "Limitga tushdi" + pauza tugash vaqti |
| manba env | izoh "Manba env. DB'ga yozilsa env ustidan ustun bo'ladi." |
| Xato | `state.error` |
| Ruxsat yo'q | 404 (menyuda yo'q) |
| Mock | `state.mock` + barcha pill'lar "NAMUNA" (Q1) — **hozirgi kodda majburiy** |

### 6.6 Mikro-matnlar
- Sarlavhalar §6.3 dagi kabi; tugmalar: "Yangilash", "Tahrirlash", "Saqlash va tekshirish", "Ulanishni tekshirish", "Nusxalash", "Ikkalasini nusxalash", "Batafsil".
- Status: "Ulangan" / "Kalit noto'g'ri" / "Limitga tushdi" / "Tekshirilmagan" / "Sozlanmagan" (D-46).
- Modal: sarlavha "{Integratsiya} — kalitni yangilash"; matn "Yangi qiymat saqlangach eski kalit darhol ishlatilmay qoladi. Qiymat qayta ko'rsatilmaydi va nusxalab bo'lmaydi."; label "Yangi qiymat".
- Ogohlantirish (OAuth secret'ni API token kartasiga yozishga urinish — `[TAKLIF]` heuristika: uzunlik/format bir xil bo'lsa): "Bu qiymat OAuth client secret'ga o'xshaydi. Backend API tokeni boshqa kalit — HEMIS administratoridan "API User" tokenini so'rang."

### 6.7 Qabul mezonlari va e2e
1. **Given** superadmin yangi API token saqlaydi, **When** sahifa qayta yuklanadi, **Then** HTML, RSC payload va barcha network javoblarida token qiymati **yo'q** (Playwright grep), faqat oxirgi 4 belgi.
2. **Given** admin, **When** sahifa, **Then** [Yangilash]/[Tahrirlash] tugmalari yo'q; `PUT /settings/integrations/hemis_api` → 403 + audit.
3. **Given** `APP_ORIGIN=http://127.0.0.1:3200`, **When** callback nusxalanadi, **Then** clipboard'da aynan `http://127.0.0.1:3200/api/auth/hemis/employee/callback` (oxirida `/` yo'q).
4. **Given** prod domen tasdiqlanmagan, **When** sahifa, **Then** Production qatorida nusxalash tugmasi yo'q va `<ERP_DOMEN>` kabi placeholder nusxalanmaydi.
5. **Given** "Ulanishni tekshirish" 10:00 da bosilgan, **When** 10:05 da yana bosiladi, **Then** tugma o'chiq; to'g'ridan API → 429; HEMIS'ga 2-so'rov yo'q.
6. **Given** HEMIS 429 qaytargan (circuit ochiq), **When** sahifa ochiq, **Then** ≤ 60 s ichida danger banner va taymer paydo bo'ladi.
7. **Given** kalit saqlandi, **When** audit ochiladi, **Then** `integration.secret.update` yozuvi, `before/after` da sir yo'q (`[yashirin]`).
- **E2E:** `integrations.secret-never-leaks.spec`, `integrations.admin-readonly.spec`, `integrations.callback-copy.spec`, `integrations.test-throttle.spec`, `integrations.circuit-banner.spec`.

### 6.8 Ilhom va yaxshilanish
| Namuna | Bizda |
|---|---|
| kpi-nsuni.uz "integratsiya tokenlari (qiymat ko'rsatilmaydi, faqat yangilanadi)" | xuddi shunday + manba (env/db), hint, kim/qachon, status, tekshiruv, so'rovlar/daq, 429 |
| Shablon: OAuth va ma'lumot kaliti aralash | ikki karta, ikki getter, "boshqa kalit" ogohlantirishi (D-03) |
| Callback qo'lda yoziladi → `/` xatosi, `localhost` | serverda yasalgan, faqat o'qish + nusxalash, prod tasdiqlanmagan bo'lsa nusxalanmaydi |

### 6.9 Hozirgi holat → kerak
| Hozirgi (kod) | Kerak |
|---|---|
| `loadIntegrations()` va `loadHemisRequests()` — **`MOCK_INTEGRATIONS`, `MOCK_HEMIS_REQUESTS`** ("Ulangan", "Oxirgi 429", "@tyutor_erp_bot" — o'ylab topilgan) haqiqiy ko'rinishda | real servis (B2/B3: `GET /settings/integrations`, `/settings/hemis-requests`); ulanguncha `state.mock` banneri — **blocker** (Q1, demo-ma'lumot anomaliyasi) |
| `callbacks.server.ts` dev bo'lmagan muhitda joriy origin'ni "Production" deb ko'rsatadi; dev'da prod qatori umuman yo'q | §6.3 jadvali: dev qatori + prod (tasdiqlanmagan placeholder), birlashtirilgan qator |
| `TestConnectionButton` — throttling yo'q | 15 daq UI + server (B2) |
| Holat lentasi (KPI qatori) yo'q; circuit banneri faqat `status==="rate_limited"` da statik | qo'shilsin, 60 s yangilanish |
| `SecretUpdateButton` — mavjud (99 qator), modal | qabul mezoni 1 bilan tekshirilsin |

---

## 7. Sinxronlash va ma'lumot sifati `/settings/sync`

### 7.1 URL, maqsad, rollar
- **URL:** `/settings/sync?tab=resources|schedule|history|conflicts|anomalies|hemis` · `&run=<id>` (run drawer) · `&status=` `&resource=` `&from=&to=` (tarix filtrlari) · `&severity=&rule=&astatus=` (anomaliya filtrlari) · `&minutes=60|180|1440` (HEMIS tab).
- **Maqsad:** "HEMIS ma'lumoti qachon va qanchalik to'liq yangilandi, nima buzildi, HEMIS limitiga qanchalik yaqinmiz?"
- **Rollar:** `sync.run` — superadmin, admin (A). Boshqalar — 404. Jadval tahriri — `settings.manage` (admin+).

### 7.2 Ma'lumot manbalari
| Tab | Manba | Yangilanish |
|---|---|---|
| Resurslar | `GET /api/v1/settings/sync` → `sync_cursors`, oxirgi `sync_runs` har resurs, `jobs` (navbatda/ishlayotgan) | 10 s poll — faqat `running` run bo'lsa; aks holda ochilishda |
| Jadval | `app_settings.sync.schedule` (`GET/PUT /api/v1/settings/sync/schedule` [TAKLIF]) | ochilishda |
| Tarix | `GET /api/v1/sync/runs?resource&status&from&to&page` ; drawer `GET /sync/runs/:id` (+ `sync_errors` PII'siz) | ochilishda |
| Konfliktlar | `GET /api/v1/sync/conflicts`, `POST /sync/conflicts/:id/resolve` | ochilishda |
| Anomaliyalar | `GET /api/v1/anomalies?rule&severity&status`, `POST /anomalies/:id/transition` | ochilishda |
| HEMIS so'rovlari | `GET /api/v1/settings/hemis-requests?minutes=` (`hemis_request_log` agregat: daqiqa bo'yicha jami/429/5xx, endpoint top-10 (query'siz), joriy rps, cho'qqi, circuit, `paused_until`) | 60 s |
| Qo'lda ishga tushirish | `POST /api/v1/sync/run {resource, mode}` → 202 `{jobId}`; 409 `SYNC_BUSY` | — |
| HEMIS | **sahifa HEMIS'ni chaqirmaydi**; worker chaqiradi | — |

### 7.3 Layout
**Umumiy tepa (barcha tablar ustida) — KPI kartalar (4):**
| Karta | Qiymat | Ton qoidasi | Bosilganda |
|---|---|---|---|
| "Oxirgi to'liq sinxron" | sana vaqt + nisbiy | > 48 soat warning, > 7 kun danger (`stale_sync`) | `?tab=history&status=success` |
| "Bugungi runlar" | muvaffaqiyatli / qisman / xato (split) | xato > 0 → danger | `?tab=history&from=bugun` |
| "Ochiq anomaliyalar" | jami + high soni | high > 0 → danger | `?tab=anomalies&astatus=open` |
| "HEMIS yuklamasi" | joriy rps / limit, oxirgi 429 nisbiy | ≥ 70% warning, ≥ 90% yoki circuit ochiq danger | `?tab=hemis` |
Circuit ochiq bo'lsa kartalar ustida danger `Banner`: "HEMIS so'rovlari {HH:mm:ss} gacha to'xtatilgan (429). Hech narsa qilish shart emas — sinxron avtomatik davom etadi." + taymer.

**Tab "Resurslar"** — jadval:
| Ustun | Format | Sort | Kenglik |
|---|---|---|---|
| Resurs (o'zbekcha nom + `kod` mono) | matn | ✓ | min 200, sticky |
| Rejim | To'liq / Inkremental | — | 110 |
| Jadval | odam tilida "har kuni 02:00", "har 2 soatda 07:00–21:00", "yakshanba 04:00 (to'liq)" | — | min 200 |
| Oxirgi run | sana vaqt + nisbiy | ✓ | 160 |
| Holat | `StatusPill` sync + ishlayotganda "sahifa 12/40" progress bar | ✓ | 160 |
| Ko'rilgan / yangilangan / o'chirilgan | `1 234 / 56 / 0` | — | 200 |
| Xatolar | son (danger agar > 0, bosilsa run drawer) | ✓ | 80 |
| Keyingi run | "bugun 21:00" | ✓ | 130 |
| Amal | [Ishga tushirish] (rejim tanlash: Inkremental / To'liq) | — | 140 |
Jadval ustida: [Hammasini ishga tushirish (`sync:all`)] — tartib: departments → groups → employees → students → tutor_links → metrikalar (ARCH §10.2).

**Tab "Jadval"** [TAKLIF — hozir yo'q]: har resurs uchun cron qatori (vizual tanlagich: "Har kuni [02]:[00]" / "Har [2] soatda [07]–[21]" / "Hafta kuni"), rejim, yoqilgan switch. Server validatsiyasi: `full` rejim faqat 02:00–05:00 oralig'ida (D-49) — aks holda saqlanmaydi: "To'liq sinxron faqat 02:00–05:00 oralig'ida rejalashtiriladi (HEMIS limiti)". Inkremental oralig'i ≥ 60 daq. "Standartga qaytarish".

**Tab "Tarix"** — filtrlar: resurs, holat, trigger (jadval/qo'lda/qayta), davr (sana oralig'i). Jadval: Boshlanish · Resurs · Rejim · Trigger ("Qo'lda · F.I.O") · Davomiylik · Sahifalar · Ko'rilgan/yangilangan/o'chirilgan · Xatolar · Holat. Qator → drawer (720): xulosa, cursor (from → to), sahifa bo'yicha vaqt chizig'i, `sync_errors` jadvali (sahifa, HEMIS ID, kod, xabar, payload parchasi — PII'siz), [Qayta ishga tushirish].

**Tab "Konfliktlar"** — jadval: Resurs · HEMIS ID · Muammo ("0 ta moslik" / "2 ta moslik: …") · Aniqlangan · Holat; drawer: nomzodlar ro'yxati → [Shu bilan bog'lash] / [E'tiborsiz qoldirish (sabab)].

**Tab "Anomaliyalar"** (ARCH §11.1, D-43) — chip filtrlar: jiddiylik (Yuqori/O'rta/Past), holat (Ochiq/Ko'rildi/Hal qilindi), qoida (select). Jadval: Qoida (o'zbekcha nom) · Jiddiylik · Obyekt (havola: tyutor → `/tutors/:id`, talaba → `/students/:id`) · Tafsilot (masalan "Yuklama 260 / me'yor 150, 57 guruh") · Aniqlangan · Holat · ⋯. Bulk: "Ko'rildi", "Hal qilindi (izoh)". Eksport CSV.

**Tab "HEMIS so'rovlari"** — oyna tanlagich `60 daq / 3 soat / 24 soat` (`SegmentedControl`):
1. Mini-kartalar: So'rovlar/daq (oxirgi) · Joriy tezlik (limit bilan) · Oxirgi 429 · Circuit breaker.
2. **Grafik: daqiqa bo'yicha ustun (bar) grafik** + limit chizig'i (shtrix). *Nega bar:* daqiqa — diskret oyna, qiymat — sanoq; har ustunni limit bilan solishtirish oson; 429 ustunlari danger rang **va** ustida ▲ belgi (rang yagona belgi emas), 5xx — warning. 24 soat rejimida 5 daqiqalik bucket.
3. Jadval "Eng ko'p chaqirilgan endpointlar (top-10)": Endpoint (query'siz, mono) · So'rovlar · O'rtacha ms · p95 ms · 429 · 5xx · Manba (web/worker).
4. Screen reader uchun grafik ostida yashirin jadval.
**390:** KPI kartalar 2×2; tablar gorizontal skroll; jadvallar karta ro'yxati (Resurs, holat, oxirgi run, [Ishga tushirish]); grafik to'liq kenglik, 24 soat rejimi o'chiriladi (60/180).

### 7.4 Interaksiyalar
- **Qo'lda ishga tushirish:** inkremental — darhol; to'liq kunduzi → modal (hozirgi matn) + **[TAKLIF] taxminiy yuk**: "Taxminan {sahifalar} sahifa · {so'rov} so'rov · ~{daqiqa} daqiqa (2 so'rov/s)" (oxirgi full run'dan). Circuit ochiq → hamma tugmalar o'chiq + tooltip. Resurs bo'yicha run bor → tugma o'chiq "Joriy run tugashini kuting".
- Drill-down: KPI karta → tab+filtr → qator → drawer → xato qatori → HEMIS ID (nusxalash).
- Bulk: anomaliyalar holati; konfliktlarda yo'q (har biri inson qarori).
- Eksport: Tarix CSV, Anomaliyalar CSV/Excel, HEMIS so'rovlari CSV (agregat, PII yo'q).
- Klaviatura: `1…6` — tablar [TAKLIF], `J/K`, `Enter`, `Esc`.

### 7.5 Holatlar
| Holat | Ko'rinish |
|---|---|
| Loading | kartalar + jadval skeleton |
| Birinchi marta (hech bir run yo'q) | "Hali birorta sinxron bo'lmagan. Avval Integratsiyalar sahifasida "API User" tokenini kiriting, keyin [Hammasini ishga tushirish]." (token yo'q bo'lsa tugma o'chiq + havola) |
| `integration.hemis` o'chiq | warning banner "HEMIS integratsiyasi o'chirilgan — sinxron jadvali to'xtatilgan. [Funksiya kalitlari]" ; tugmalar o'chiq |
| Token `invalid` | danger banner "Backend API tokeni noto'g'ri (401). Sinxron to'xtatildi. [Integratsiyalar]" |
| Run ketmoqda | progress, 10 s poll, "Bitta resursga bitta run" |
| Konflikt/anomaliya yo'q | success EmptyState "Konflikt yo'q — barcha HEMIS yozuvlari bir ma'noli bog'langan." / "Ochiq anomaliya yo'q." |
| Filtr natijasiz | standart |
| Eskirgan | kartada ton + topbar banner (UX §1.1) |
| Xato | `state.error` (tab ichida, boshqa tablar ishlaydi) |
| Mock | `state.mock` (Q1) — **hozir majburiy** |

### 7.6 Mikro-matnlar
- Sarlavha "Sinxronlash va ma'lumot sifati"; tavsif "HEMIS'dan ma'lumot yuklash holati, tarix, konfliktlar, anomaliyalar va so'rovlar limiti."
- Resurs nomlari: departments "Bo'limlar va fakultetlar", groups "Guruhlar", classifiers "Ma'lumotnomalar", employees "Xodimlar", students "Talabalar", tutor_links "Tyutor ↔ talaba biriktirish", gpa "GPA", attendance "Davomat", debts "Akademik qarzlar", certificates "Til sertifikatlari", contracts "Kontrakt to'lovlari", stats "Statistika".
- Tugmalar: "Ishga tushirish", "Hammasini ishga tushirish", "Qayta ishga tushirish", "Shu bilan bog'lash", "E'tiborsiz qoldirish", "Ko'rildi", "Hal qilindi", "Standartga qaytarish".
- Dialog (to'liq kunduzi): sarlavha "{Resurs} — to'liq sinxron kunduzi"; matn "To'liq sinxron tunda (02:00–05:00) tavsiya etiladi. Kunduzi so'rovlar limitator (≤ 2/s) orqali sekin ketadi va 429 bo'lsa barcha HEMIS chaqiruvlari kamida 60 s to'xtaydi. Taxminan {N} daqiqa."; [Bekor qilish] [Baribir ishga tushirish].
- Toast: "{Resurs}: navbatga qo'yildi", 409: "Bu resurs bo'yicha run allaqachon ketmoqda".
- Anomaliya nomlari: `tutor_overload` "Tyutor yuklamasi me'yordan yuqori", `tutor_underload` "Yuklama me'yordan past", `sum_mismatch` "Bo'linmalar yig'indisi jamiga teng emas", `attendance_gap` "Kunlik va oylik davomat farqi katta", `orphan_students` "Tyutorsiz talabalar", `visit_burst` "Qisqa vaqtda ko'p tashrif", `visit_outside_period` "Davrdan tashqari tashrif", `stale_sync` "Sinxron eskirgan", `demo_data` "Namuna/yetarsiz ma'lumot", `evidence_duplicate_file` "Takroriy dalil fayli".

### 7.7 Qabul mezonlari va e2e
1. **Given** students resursi bo'yicha run `running`, **When** admin yana "Ishga tushirish" bosadi, **Then** tugma o'chiq; API → 409 `SYNC_BUSY`; `jobs` da ikkinchi faol yozuv yo'q.
2. **Given** soat 11:00, **When** to'liq rejim tanlanadi, **Then** ogohlantirish modali taxminiy yuk bilan; tasdiqlansa 202, audit `sync.run_manual {mode:"full"}`.
3. **Given** HEMIS mock 429 (`Retry-After: 30`), **When** run ketmoqda, **Then** circuit ochiq ≥ 60 s, banner va taymer, `hemis_request_log` da 429 belgisi, HEMIS tabida shu daqiqa ustuni ▲ bilan.
4. **Given** jadval tabida students `full` 10:00 ga qo'yiladi, **When** saqlanadi, **Then** 400 va maydon xatosi (D-49).
5. **Given** tyutor 260 talaba va 57 guruh, **When** sinxron + `anomaly:check`, **Then** Anomaliyalar tabida `tutor_overload` high, tafsilotda "260 / 150 · 57 guruh", obyekt havolasi tyutor profiliga.
6. **Given** `sync_errors` da yozuv, **When** run drawer ochiladi, **Then** xato qatorida PINFL/pasport/telefon yo'q (grep test).
7. **Given** oxirgi to'liq sinxron 50 soat oldin, **When** sahifa, **Then** karta warning va topbar "HEMIS ma'lumoti 2 kundan beri yangilanmagan".
8. **Given** 60 daq oynada 50 parallel sahifa ochilishi, **When** HEMIS tab, **Then** HEMIS'ga 0 so'rov (sahifalar faqat DB o'qiydi).
- **E2E:** `sync.run-busy.spec`, `sync.full-daytime-confirm.spec`, `sync.circuit-429.spec`, `sync.schedule-validation.spec`, `sync.anomaly-overload.spec`, `sync.no-pii-errors.spec`.

### 7.8 Ilhom va yaxshilanish
| Muammo (BRIEF) | Bizda oldini olish |
|---|---|
| Shablon `sync_hemis_*` — sahifalarni kutmasdan, 429/retry yo'q | limitator, circuit, backoff ko'rinadi (HEMIS tabi), jadval validatsiyasi |
| 260 talaba / 57 guruh (me'yor 150) | `tutor_overload` anomaliyasi high + tyutor ro'yxatida ⚠ |
| Kontrakt bo'linmalari > jami | `sum_mismatch` high; hisobotda tekshiruv qatori (§13) |
| Davomat 88.5% (kunlik) vs 40.4% (oylik) | `attendance_gap` (> 25 p.p.) medium; metrika ta'rifi tooltip'da |
| KPI tabida demo ma'lumot (3 tyutor) | `demo_data` (< 20% tyutorda natija) + Q1 mock banneri |
| Ma'lumot qachon yangilangani noma'lum | har sahifada "Ma'lumot holati", `stale_sync` |

### 7.9 Hozirgi holat → kerak
| Hozirgi (kod) | Kerak |
|---|---|
| `loadSyncOverview()` va `loadHemisRequests()` — **`MOCK_SYNC`, `MOCK_HEMIS_REQUESTS`** | real B1/B2 servislari (`sync_runs`, `hemis_request_log`); Q1 banneri |
| Tablar: resources, history, conflicts, hemis — **Anomaliyalar va Jadval tablari yo'q** (D-43 Anomaliyalar shu yerda) | qo'shilsin |
| Tepada KPI kartalar, circuit banneri yo'q | qo'shilsin |
| Tarix qatori → drawer (sync_errors) yo'q; filtrlar yo'q | qo'shilsin |
| Konfliktlarni hal qilish amali yo'q | drawer + `resolve` |
| `RunSyncButton` — tun oynasi tekshiruvi, 409 toast — **yaxshi**; taxminiy yuk va circuit holati yo'q | qo'shilsin |
| `DEFAULT_SYNC_SCHEDULE` (B1) — faqat 7 yozuv (gpa, attendance, debts, certificates, contracts, stats yo'q) — ARCH §10.2 jadvalidan kam | B1: resurslar qo'shilgach jadval kengaytirilsin; UI "rejalashtirilmagan" holatini ko'rsatsin |
| HEMIS grafigi: SVG bar + limit chizig'i + `desc` — **yaxshi**; 429 faqat rang bilan | ▲ belgi, oyna tanlagich, p95 ustuni |

---

## 8. Funksiya kalitlari va texnik xizmat `/settings/features`

### 8.1 URL, maqsad, rollar
- **URL:** `/settings/features?group=export|kpi|integration|analytics|surveys|notify|contest&q=` · `#maintenance`.
- **Maqsad:** "Qaysi imkoniyat yoqilgan, nimaga ta'sir qiladi va uni yoqishga tayyormizmi (bog'liqliklar)?"
- **Rollar:** `settings.manage` — superadmin, admin. Texnik xizmat paneli — faqat `maintenance.manage` (superadmin); admin ko'rmaydi.

### 8.2 Ma'lumot manbalari
| Blok | Manba | Yangilanish |
|---|---|---|
| Flaglar | `GET /api/v1/settings/feature-flags` → `feature_flags` (key, enabled, version, updated_by/at); ARCH §14 ro'yxati (18 ta) | ochilishda; `isFeatureEnabled` 30 s kesh (B2) |
| O'zgartirish | `PUT /api/v1/settings/feature-flags/:key {enabled, version}` (409 qulf), audit `settings.flag.update` | — |
| Bog'liqliklar | integratsiya holati (`/settings/integrations`), Q-14 rozilik (AI) | ochilishda |
| Texnik xizmat | `GET/PUT /api/v1/settings/maintenance` → `app_settings.maintenance` | ochilishda |
| HEMIS | yo'q | — |

### 8.3 Layout
1440/1280: `PageHeader` ("O'zgarish darhol kuchga kiradi va audit jurnaliga yoziladi", o'ngda qidiruv) → guruh kartalari (UX §4.11.1 tartibi) → har qator: nomi + `kalit.kodi` (mono) · tavsif ("nimaga ta'sir qiladi") · **bog'liqlik chipi** (masalan "Talaba OAuth sozlanmagan") · oxirgi o'zgarish (kim, qachon) · switch. Pastda (faqat superadmin) danger karta "Texnik xizmat".
390: guruhlar akkordeon (birinchisi ochiq), switch o'ngda 44 px.
KPI kartalar/grafik — yo'q (sabab: bu ro'yxat, raqamli tahlil emas).

**Bog'liqlik qoidalari [TAKLIF] (server ham tekshiradi, `400 VALIDATION reason=dependency`):**
| Flag | Yoqish sharti | Xato matni |
|---|---|---|
| `surveys.student_oauth` | `surveys.enabled` = on **va** `hemis_oauth_student` configured+ok | "Avval talaba portali OAuth'ini sozlang (Integratsiyalar → 1b)." |
| `notify.telegram` | `telegram` kaliti `ok` | "Telegram bot kaliti sozlanmagan yoki noto'g'ri." |
| `notify.email` | `smtp` `ok` | "SMTP sozlanmagan." |
| `ai.summary` | `ai` kaliti `ok` **va** Q-14 javobi (ma'lumot tashqariga chiqishiga ruxsat) qayd etilgan | "AI provayderi kaliti va ma'lumot chiqishiga ruxsat (Q-14) kerak." |
| `visits.push_to_hemis` | `integration.hemis` on, Q-17 (tyutor JWT) hal | "HEMIS integratsiyasi yoqilmagan." |
| `kpi.tutor_edit`, `kpi.tutor_delete` | `kpi.tutor_upload` on | "Avval "Tyutor dalil yuklaydi" kalitini yoqing." |
| `contest.enabled` | joriy yil tanlovi `draft`+ mavjud (Sprint 4) | "Tanlov hali yaratilmagan." |

**Xavfli kalitlar (tasdiq modali bilan):** `integration.hemis` (o'chirish), `rating.visible_to_tutors` (yoqish — reyting tyutorlarga ochiladi), `kpi.dean_precheck` (o'zgartirish — ochiq navbatdagi dalillar marshruti), `surveys.student_oauth`.

**Texnik xizmat paneli:** switch "Texnik xizmat rejimi" · "Foydalanuvchilarga xabar" (≤ 280 belgi, standart matn bilan) · "Taxminiy tugash" (sana-vaqt, ≥ hozir) · ma'lumot: "Yoqilganda superadmin'dan boshqa hamma /maintenance ga yo'naltiriladi; API 503 qaytaradi; worker yangi ish olmaydi." · [Yoqish] (danger, `typeToConfirm="TEXNIK"`) / [O'chirish].

### 8.4 Interaksiyalar
- Switch → optimistik o'zgarish → server; xato bo'lsa qaytariladi + toast. Xavfli → modal (sabab ixtiyoriy, auditga).
- 409 → `state.conflict` (boshqa admin o'zgartirgan).
- Qidiruv nom/kod/tavsif bo'yicha (`/` fokus); `?group=` havola bilan guruhga skroll.
- Eksport/bulk — yo'q (har kalit alohida ongli qaror).

### 8.5 Holatlar
Loading (skeleton guruhlar) · bo'sh "Funksiya kalitlari topilmadi — seed bajarilmagan (`npm run db:seed`)" · bazada yo'q kalit "bazada yo'q" · bog'liqlik bajarilmagan (switch o'chiq + chip + sabab) · xato · ruxsat yo'q 404 · maintenance yoqilgan — sahifa tepasida danger banner "Texnik xizmat rejimi yoqilgan ({kim}, {qachon}dan beri)" · mock (Q1).

### 8.6 Mikro-matnlar
- Flag nomlari/tavsiflari — `labels.ts` (hozirgi) saqlanadi; qo'shimcha: har birida "Ta'sir: …" qatori (masalan `export.excel` — "Ta'sir: barcha jadvallarda "Eksport" tugmasi").
- Modal (`integration.hemis` o'chirish): "HEMIS integratsiyasi o'chirilsinmi?" · "HEMIS bilan barcha sinxronlash to'xtaydi; topbardagi "ma'lumot yangilangan" vaqti eskiradi. Kirish (OAuth) ishlashda davom etadi." · [Bekor qilish] [O'chirish].
- Modal (`rating.visible_to_tutors` yoqish): "Reyting tyutorlarga ochilsinmi?" · "Barcha tyutorlar umumiy reytingni (F.I.O va ballar) ko'radi. Oraliq natijalar "Oraliq" belgisi bilan ko'rsatiladi." · [Yoqish].
- Maintenance: "Texnik xizmat rejimini yoqish uchun TEXNIK so'zini yozing." · toast "Texnik xizmat rejimi yoqildi".

### 8.7 Qabul mezonlari va e2e
1. **Given** admin `export.excel` ni o'chiradi, **When** ≤ 30 s o'tadi, **Then** barcha jadvallarda Eksport tugmasi yo'q, `?format=csv` → 403 `feature_disabled`.
2. **Given** talaba OAuth sozlanmagan, **When** `surveys.student_oauth` yoqilmoqchi, **Then** switch o'chiq + sabab; API → 400 `dependency`.
3. **Given** ikki admin bir vaqtda bitta kalitni o'zgartiradi, **When** ikkinchisi saqlaydi, **Then** 409 va "{ism} {HH:mm} da o'zgartirdi".
4. **Given** superadmin maintenance'ni xabar va 15:00 bilan yoqadi, **When** tyutor sahifa ochadi, **Then** ≤ 30 s ichida `/maintenance` "Taxminan 15:00 gacha" + xabar; audit `maintenance.enable`.
5. **Given** admin (superadmin emas), **When** sahifa, **Then** Texnik xizmat paneli DOM'da yo'q; `PUT /settings/maintenance` → 403.
6. **Given** har o'zgarish, **When** audit, **Then** `before.enabled`, `after.enabled`, actor bor.
- **E2E:** `features.toggle-export.spec`, `features.dependency.spec`, `features.conflict-409.spec`, `features.maintenance-flow.spec`.

### 8.8 Ilhom va yaxshilanish
kpi-nsuni.uz funksiya kalitlari ro'yxati (eksport, mudir tasdiqlash, integratsiyalar, AI, anomaliya, reyting ko'rinishi, bildirishnomalar, tungi qayta hisob, texnik xizmat…) — **ilhom**. Yaxshilanish: tavsif + ta'sir, bog'liqlik tekshiruvi (yoqib qo'yib ishlamay qolish holati yo'q), xavfli kalitlarga tasdiq, versiya qulfi, audit; texnik xizmat flag emas — alohida panel (sabab/vaqt).

### 8.9 Hozirgi holat → kerak
| Hozirgi | Kerak |
|---|---|
| `FeaturesView` + `FeatureSwitch` (version, danger modal) — yaxshi asos | saqlansin |
| `loadFeatureFlags()` → **`MOCK_FLAGS`** | real `feature_flags` (B2/B3), Q1 |
| Bog'liqlik qoidalari yo'q | §8.3 jadvali (B3 + F3) |
| Texnik xizmat paneli — "Sprint 3" matni | §8.3 panel (superadmin) |
| Qidiruv, "Ta'sir" qatori yo'q | qo'shilsin |

---

## 9. KPI qatnashuvchilari `/settings/participants`

### 9.1 URL, maqsad, rollar
- **URL:** `/settings/participants?tab=rules|tutors&faculty=&position=&load=under|norm|over&included=yes|no&q=&sort=-students&page=&tutor=<id>`
- **Maqsad:** "Kim KPI baholashida qatnashadi, nima uchun, va yuklamasi me'yordami?" (davr ochilganda ro'yxat qotiriladi).
- **Rollar:** `tutors.manage` — superadmin, admin (A). Boshqalar 404. (Natijada qatnashuv — `kpi.read` orqali KPI sahifalarida ko'rinadi.)

### 9.2 Ma'lumot manbalari
| Blok | Manba | Yangilanish |
|---|---|---|
| Qoidalar | `GET/PUT /api/v1/settings/participants` → `app_settings.kpi.participants` `{positions:[code], employeeTypes:[code], norm:{min:120,max:150}, overNormThreshold:150}` | ochilishda |
| Tyutorlar | `GET /api/v1/tutors?include=participation` → `tutors` (kpi_participant, norm_min/max), `employees` (lavozim), `tutor_students` (aktiv son), `tutor_groups` (guruh soni) | ochilishda |
| O'zgartirish | `PATCH /api/v1/tutors/:id {kpiParticipant, reason, version}` ; bulk `PATCH /api/v1/tutors/bulk` [TAKLIF] | — |
| Davr holati | `GET /api/v1/kpi/periods?status=open,review` — qotirilgan bo'lsa banner | ochilishda |
| HEMIS | `employees` (lavozim, 02:20), biriktirish (03:00) — faqat sinxron | kunlik |

### 9.3 Layout
1. `PageHeader` "KPI qatnashuvchilari" · tavsif · o'ng: [Qoidalarni qo'llash].
2. Banner (davr ochiq bo'lsa): info "“{davr}” ochiq — qatnashuvchilar shu davr uchun {sana}da qotirilgan. O'zgarishlar keyingi davrdan kuchga kiradi."
3. **KPI kartalar (4):** "Qatnashadi" (son / jami tyutor) · "Me'yordan yuqori (>150)" (danger agar > 0; ⚠ "eng ko'pi: 260 talaba, 57 guruh") · "Me'yordan past (<120)" (warning) · "Biriktirilmagan talabalar" (`orphan_students`). Bosilsa → filtr.
4. **Grafik: yuklama taqsimoti — gorizontal gistogramma** (talabalar soni bucket'lari 0–59, 60–119, **120–150 (me'yor, yashil fon zonasi)**, 151–200, 200+), har ustun — tyutorlar soni. *Nega:* admin "qancha tyutor me'yordan tashqarida" degan savolga bitta qarashda javob oladi; ustun bosilsa → `?load=` filtr.
5. Tablar: **"Qoidalar"** (lavozim checkbox ro'yxati HEMIS `staff_position` ma'lumotnomasidan, xodim turi, me'yor min/max, 501 "me'yordan ortiq" chegarasi) · **"Tyutorlar"** jadvali:

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| ☐ | | | | 40 |
| Tyutor (avatar) | F.I.O | ✓ | q | min 220 sticky |
| Fakultet | matn | ✓ | faculty | 180 |
| Lavozim | matn | ✓ | position | 180 |
| Guruhlar | son | ✓ | — | 90 |
| Talabalar | `142` + mini-bar me'yorga nisbatan (ZoneValue: yashil 120–150, sariq <120, qizil >150) + ⚠ | ✓ (standart −) | load | 150 |
| Koef. (656) | `×1.00` / `×0.95` | ✓ | — | 90 |
| Qatnashadi | switch | ✓ | included | 110 |
| Sabab | matn (o'chirilganda majburiy) | — | — | min 200 |
| Oxirgi o'zgarish | kim · qachon | ✓ | — | 160 |

**390:** kartalar 2×2, gistogramma to'liq kenglik, jadval → karta (F.I.O, talabalar ZoneValue, switch).

### 9.4 Interaksiyalar
- Drill-down: karta "Me'yordan yuqori" → filtr → qator → drawer (tyutor: guruhlar ro'yxati, biriktirish manbai `hemis_pin|group|manual`, anomaliya tarixi, [Tyutor profiliga] havola).
- Bulk: "Qatnashadi" / "Qatnashmaydi (sabab)" — tanlanganlar; "Qoidalarni qo'llash" — qoidaga mos/mos emaslarni farq oynasida ko'rsatadi ("+12 qo'shiladi, −3 chiqariladi") → tasdiq.
- Eksport: CSV/Excel (filtr bilan): tyutor, fakultet, lavozim, guruhlar, talabalar, koef, qatnashadi, sabab.
- Klaviatura: `Space` — fokusdagi qator switch'i [TAKLIF], `J/K`.

### 9.5 Holatlar
Loading · birinchi marta (tyutorlar sinxronlanmagan): "Tyutorlar hali yo'q. Xodimlar va biriktirish sinxronidan keyin paydo bo'ladi. [Sinxronlash]" · filtr natijasiz · xato · 404 · davr qotirilgan (switch'lar ishlaydi, lekin banner va saqlashda "keyingi davrdan" eslatmasi) · eskirgan (biriktirish sinxroni > 48 soat) · mock (Q1).

### 9.6 Mikro-matnlar
- "KPI qatnashuvchilari" · "Qaysi tyutorlar baholanishini va yuklama me'yorini belgilang." · "Qatnashadi" · "Qatnashmaydi" · "Sabab (majburiy)" · "Qoidalarni qo'llash".
- Validatsiya: "Qatnashuvdan chiqarish sababini yozing (masalan: dekret ta'tili, 01.12.2026 dan)." · "Me'yor: minimum maksimumdan kichik bo'lishi kerak."
- Dialog: "Qoidalar qo'llansinmi?" · "+{a} tyutor qo'shiladi, −{b} tyutor chiqariladi. Ochiq davr ro'yxati o'zgarmaydi." · [Qo'llash].
- ⚠ tooltip: "Yuklama {n} / me'yor {max} ({g} guruh). Ma'lumotni tekshiring: biriktirish HEMIS'da xato bo'lishi mumkin."

### 9.7 Qabul mezonlari va e2e
1. **Given** tyutor qatnashuvdan chiqarilmoqda, **When** sabab bo'sh, **Then** saqlanmaydi; server 400.
2. **Given** davr `open`, **When** admin tyutorni chiqaradi, **Then** `kpi_participants` (shu davr) o'zgarmaydi; `tutors.kpi_participant` o'zgaradi; banner ko'rinadi.
3. **Given** tyutorda 260 talaba / 57 guruh, **When** sahifa, **Then** qator ⚠ qizil, "Me'yordan yuqori" kartasida hisoblangan, `tutor_overload` anomaliyasiga havola.
4. **Given** me'yor min=120, max=150, **When** 118 talabali tyutor (656), **Then** koef ×0.95 ko'rsatiladi (ARCH §7.4).
5. **Given** bulk 10 tyutor "Qatnashmaydi", **When** bitta sabab, **Then** 10 audit yozuvi, natija hisoboti.
6. **Given** gistogrammaning "151–200" ustuni bosiladi, **When** jadval, **Then** `?load=over` va faqat shu tyutorlar.
- **E2E:** `participants.reason-required.spec`, `participants.frozen-period.spec`, `participants.overload-flag.spec`, `participants.histogram-drill.spec`.

### 9.8 Ilhom va yaxshilanish
kpi-nsuni.uz "KPI qatnashuvchilari (xodim turi, lavozim bo'yicha yoqish)" → olindi. tyutor.hemis.uz "tyutor o'rtacha yuklamasi 91 / norma 150" kartasi va 260/57 anomaliyasi → bizda taqsimot gistogrammasi (o'rtacha emas — o'rtacha 91 ekstremallarni yashiradi), har qatorda me'yor zonasi va anomaliya.

### 9.9 Hozirgi holat → kerak
Sahifa **yo'q** (`SETTINGS_NAV` da yo'q). Kerak: butun §9 (F3), B3: `GET /tutors?include=participation`, bulk endpoint, `app_settings.kpi.participants` (B1 seed).

---

## 10. Ish kalendari `/settings/calendar`

### 10.1 URL, maqsad, rollar
- **URL:** `/settings/calendar?year=2026&month=12&view=month|year`
- **Maqsad:** "Komissiyaning 3 ish kunlik SLA'si qaysi kunlarni hisoblaydi?" (D-39: standart 6 kunlik hafta, Asia/Tashkent, kun oxiri 18:00).
- **Rollar:** `settings.manage` — superadmin, admin. Komissiya/rais — o'qish uchun SLA'ni o'z navbatida ko'radi (bu sahifaga kirmaydi).

### 10.2 Ma'lumot manbalari
`GET/PUT /api/v1/settings/calendar` → `app_settings.calendar = {workWeek: 5|6, dayEnd:"18:00", tz:"Asia/Tashkent", holidays:[{date, name}], workdayOverrides:[{date, name}]}`. SLA hisoblovchi (B3 `sla:tick`, `due_at`). HEMIS — yo'q. Yangilanish — ochilishda.

### 10.3 Layout
1. `PageHeader` "Ish kalendari" · o'ng: [Bayram qo'shish].
2. **Sozlama paneli** (chapda 1440/1280 da 320 px; mobilda tepada): Ish haftasi (radio 5 / **6**), Kun oxiri (vaqt, 18:00), Vaqt zonasi (faqat o'qish), **SLA misoli kartasi**: "Bugun ({sana} {vaqt}) yuborilgan dalil muddati: **{sana} 18:00** (3 ish kuni)" — jonli hisoblanadi.
3. **Oy kalendari** (o'ngda): kunlar katakchasi; dam olish — neutral fon, bayram — warning-soft + nom, ish kuniga aylantirilgan dam olish — info chiziq; bugun — halqa. Oy navigatsiyasi ‹ › va [Bugun]. `view=year` — 12 mini-oy.
4. **Ro'yxat** "Bayram va dam olish kunlari ({yil})": Sana · Nomi · Turi (bayram / qo'shimcha ish kuni) · ⋯ (o'chirish).
**390:** sozlama → misol → oy (kataklar 44 px) → ro'yxat.
*Grafik turi:* kalendar to'ri — sana savoli uchun yagona tabiiy ko'rinish.

### 10.4 Interaksiyalar
- Katakni bosish → popover: "Bayram deb belgilash (nomi)" / "Ish kuni deb belgilash" / "Olib tashlash".
- Saqlash → **yangi `due_at`lar uchun**; ochiq dalillarning mavjud `due_at`i o'zgarmaydi (standart) — [TAKLIF] checkbox "Ochiq dalillar muddatini qayta hisoblash ({N} ta)" (rais/admin ongli qarori, audit).
- Eksport: `.ics` [TAKLIF, ixtiyoriy] yoki CSV ro'yxat. Klaviatura: strelkalar bilan kataklar bo'ylab, `Enter` popover.

### 10.5 Holatlar
Loading · birinchi marta (bayram yo'q): "Bayram kunlari kiritilmagan. SLA faqat ish haftasi bo'yicha hisoblanadi. [Bayram qo'shish]" · xato · 404 · saqlanmagan o'zgarish (chiqishda tasdiq) · mock (Q1).

### 10.6 Mikro-matnlar
"Ish kalendari" · "Ish haftasi" · "5 kun (Du–Ju)" · "6 kun (Du–Sh)" · "Kun oxiri" · "SLA hisoblanishi: 3 ish kuni, kun oxiri {18:00}, Asia/Tashkent." · "Bayram qo'shish" · "Bayram nomi" · Dialog: "Ish haftasi 6 kundan 5 kunga o'zgartirilsinmi?" · "Yangi yuborilgan dalillar muddati shanba kunlarini hisoblamaydi. Ochiq {N} ta dalil muddati o'zgarmaydi." · [Saqlash].

### 10.7 Qabul mezonlari va e2e
1. **Given** 6 kunlik hafta, **When** juma 17:00 da dalil yuboriladi, **Then** `due_at` = **seshanba 18:00** (hisob yuborilgan kundan keyingi ish kunidan: 1 — shanba, 2 — dushanba, 3 — seshanba; yakshanba o'tkaziladi) — SLA misoli kartasi aynan shu qiymatni ko'rsatadi (bitta server funksiyasi). 5 kunlik haftada — chorshanba 18:00.
2. **Given** 31-dekabr bayram, **When** 30-dekabr yuborilgan dalil, **Then** 31 hisoblanmaydi.
3. **Given** ish haftasi o'zgartirildi, **When** saqlanadi, **Then** ochiq dalillar `due_at` o'zgarmaydi (checkbox belgilanmagan) va audit `settings.calendar.update`.
4. **Given** bir sanaga ikki marta bayram, **When** saqlash, **Then** 400 "Bu sana allaqachon belgilangan".
5. **Given** mobil 390, **When** oy ko'rinishi, **Then** kataklar ≥ 44 px, gorizontal skroll yo'q.
- **E2E:** `calendar.sla-example.spec`, `calendar.holiday-skip.spec`, `calendar.no-retro-change.spec`.

### 10.8 Ilhom va yaxshilanish
kpi-nsuni.uz "KPI davrlari" — sana teskari/ustma-ust xatosi bor edi; bu sahifa davrlar emas, lekin xuddi shu tamoyil: sana validatsiyasi serverda, takroriy sana rad etiladi. Nizom "3 ish kuni" (501 §7) — ish kuni ta'rifi aniq va ko'rinadigan (SLA misoli).

### 10.9 Hozirgi holat → kerak
Sahifa **yo'q**. Kerak: butun §10 (F3) + B3 `GET/PUT /settings/calendar`, SLA hisoblovchi bilan bitta funksiya (UI misoli serverdan: `GET /settings/calendar/preview?at=`).

---

## 11. Risk va anomaliya qoidalari `/settings/risk-rules`

### 11.1 URL, maqsad, rollar
- **URL:** `/settings/risk-rules?tab=risk|anomaly|zones`
- **Maqsad:** "Talaba qachon "yuqori xavfli", ma'lumot qachon "shubhali" deb belgilanadi va o'zgartirish natijani qanday o'zgartiradi?"
- **Rollar:** `settings.manage` (yozish) — superadmin, admin. `zones` — barcha autentifikatsiyalangan foydalanuvchiga o'qish (D-51, API orqali; sahifaning o'ziga emas).

### 11.2 Ma'lumot manbalari
`GET /api/v1/settings/risk-rules` → `{zones, rules}` (mavjud route), `PUT /api/v1/settings/risk-rules` [TAKLIF], `POST /api/v1/settings/risk-rules/preview` [TAKLIF] → yangi qoidalar bilan `student_risk_scores` va `anomalies` sonlari (DB'da hisoblanadi, saqlamasdan). Manba jadvallar: `app_settings.risk.rules`, `app_settings.monitoring.zones`, `student_risk_scores`, `anomalies`. HEMIS — yo'q. Qayta hisob — keyingi `risk:score`/`anomaly:check` (sinxrondan keyin) yoki [Hozir qayta hisoblash].

### 11.3 Layout
**Tab "Risk signallari"** (ARCH §11.1):
| Signal | Chegara (tahrir) | Vazn (tahrir) | Hozir mos talabalar |
|---|---|---|---|
| Davomat past | `< 75` % | 25 | 1 234 |
| GPA past | `< 2.4` | 20 | … |
| Akademik qarz | `≥ 1` fan | 15 | … |
| Kontrakt qarzi | `> 50` % | 15 | … |
| Intizomiy chora | bor | 15 | … |
| Ijtimoiy toifa / yetim + ijara | bor | 10 | … |
Pastda: "Jami vazn: **100** / 100" (≠ 100 → danger, saqlash o'chiq) · Daraja chegaralari: Yuqori `≥ 60`, O'rta `35–59`, Barqaror `< 35` · "Kritik = Yuqori + ≥ 2 signal".
**Oldindan ko'rish paneli (o'ngda 360 px / mobilda pastda):** "Joriy → yangi" — Yuqori 412 → 380 (−32), O'rta 1 020 → 1 060, Kritik 96 → 88. *Grafik:* **ikki ustunli taqqoslash (joriy vs yangi) gorizontal bar** — 3 daraja; *nega:* o'zgarish yo'nalishi va kattaligi bir qarashda.
**Tab "Anomaliya qoidalari":** Qoida · Parametr (masalan `tutor_overload` > **150**, `attendance_gap` > **25** p.p., `stale_sync` > **48** soat, `demo_data` < **20** %, `sum_mismatch` — parametrsiz) · Jiddiylik (select) · Yoqilgan (switch) · Ochiq soni.
**Tab "Hududlar (zone)":** qamrov ≥80/50, davomat ≥85/75, GPA ≥3.5/2.4, kontrakt 100/50, yuklama 120–150 — har biri uchun yashil/sariq chegara + jonli namunaviy `ZoneValue` (DESIGN §3).
**390:** jadval → karta (signal, chegara, vazn inputlari to'liq kenglik), preview pastda yopishqoq "Oldindan ko'rish: Yuqori −32".

### 11.4 Interaksiyalar
Inputlar o'zgarishi → 500 ms debounce → preview. [Saqlash] → tasdiq dialogi (farqlar ro'yxati) → audit `settings.risk_rules.update` (before/after). [Standartga qaytarish]. [Hozir qayta hisoblash] → `risk:score` job (202). Eksport — yo'q; Bulk — yo'q.

### 11.5 Holatlar
Loading · seed yo'q → "Qoidalar topilmadi — standart qiymatlar ishlatilmoqda (ARCHITECTURE §11.1). [Standartni saqlash]" · vazn ≠ 100 (danger inline) · preview xatosi (preview o'chadi, saqlash ishlaydi) · xato · 404 · eskirgan (oxirgi `risk:score` > 48 soat) · mock (Q1).

### 11.6 Mikro-matnlar
"Risk va anomaliya qoidalari" · "Qoidalar keyingi hisoblashda kuchga kiradi. Ballar KPI'ga ta'sir qilmaydi." · "Jami vazn 100 bo'lishi kerak (hozir {n})." · "Oldindan ko'rish" · "Hozir qayta hisoblash" · Dialog: "Qoidalar saqlansinmi?" · "Yuqori xavfli talabalar {a} → {b}. O'zgarish dashboard va Risk tabida keyingi hisoblashdan so'ng ko'rinadi." · [Saqlash].
Izoh (doim ko'rinadi): "“AI” yorlig'i faqat matnli xulosa uchun. Risk bali — shaffof qoidalar yig'indisi; har talabada sabablar ro'yxati ko'rsatiladi."

### 11.7 Qabul mezonlari va e2e
1. **Given** vaznlar yig'indisi 95, **When** saqlash, **Then** tugma o'chiq; API 400.
2. **Given** davomat chegarasi 75 → 70, **When** preview, **Then** ≤ 1 s da yangi sonlar; DB'da hech narsa o'zgarmagan.
3. **Given** saqlandi, **When** `risk:score` ishlaydi, **Then** `student_risk_scores.reasons` yangi chegaralar bilan; audit before/after.
4. **Given** `tutor_overload` 150 → 160, **When** `anomaly:check`, **Then** 155 talabali tyutor uchun yangi anomaliya ochilmaydi; mavjud ochiq anomaliya avtomatik yopilmaydi (inson qarori).
5. **Given** dekan, **When** `GET /settings/risk-rules`, **Then** `zones` qaytadi (o'qish), `PUT` → 403; sahifa 404.
- **E2E:** `risk-rules.weights-100.spec`, `risk-rules.preview.spec`, `risk-rules.audit.spec`.

### 11.8 Ilhom va yaxshilanish
tyutor.hemis.uz "Risk AI" — "AI xavf bali" qora quti, sabablari ko'rinmaydi. Bizda: shaffof vaznlar, har talabada `reasons[]`, "AI" yorlig'i faqat matnli xulosada, o'zgartirish oldindan ko'riladi. kpi-nsuni.uz "anomaliya/cheat tekshiruvi" — flag; bizda parametrli qoidalar.

### 11.9 Hozirgi holat → kerak
Sahifa **yo'q**. API: `GET /api/v1/settings/risk-rules` **bor** (B3). Kerak: `PUT`, `preview`, F3 sahifasi.

---

## 12. Audit jurnali `/settings/audit`

### 12.1 URL, maqsad, rollar
- **URL:** `/settings/audit?actor=<userId>&action=auth.*|roles.*|kpi.*|review.*|flag.*|integration.*|sync.*|export.*|student.contact.view&entity=&entityId=&faculty=&from=&to=&q=&cursor=&event=<id>`
- **Maqsad:** "Kim, qachon, nimani, qaysi asosda o'zgartirdi yoki ko'rdi?" (nizom va xavfsizlik nazorati).
- **Rollar:** `audit.read` — superadmin, admin (A). Faqat o'qish; tahrir/o'chirish **yo'q** (append-only).

### 12.2 Ma'lumot manbalari
`GET /api/v1/audit-log` (cursor sahifalash — `at DESC, id`), `GET /api/v1/audit-log/:id` [TAKLIF]. Jadval `audit_log` (redact qilingan before/after). HEMIS — yo'q. Yangilanish — ochilishda + [Yangilash].

### 12.3 Layout
1. `PageHeader` "Audit jurnali" · "Faqat o'qish. Yozuvlar o'zgartirilmaydi va o'chirilmaydi."
2. Toolbar: davr (Bugun / 7 kun / 30 kun / oraliq), foydalanuvchi (qidiruvli select), amal guruhi (chiplar: Kirish, Rollar, KPI model/davr, Baholash, Flag, Integratsiya, Sinxron, Eksport, Kontakt ko'rish), obyekt turi, fakultet, erkin qidiruv (entity ID, IP).
3. **KPI qatori (3 mini-karta, tanlangan davr uchun):** "Hodisalar" · "Muvaffaqiyatsiz kirishlar" (danger agar ko'paygan) · "Talaba kontaktini ko'rish" (PII kirish nazorati). *Grafik:* **kunlik hodisalar sparkline** (har kartada) — trend, tafsilot emas.
4. Jadval:
| Ustun | Format | Sort | Kenglik |
|---|---|---|---|
| Vaqt | `11.12.2026 09:14:05` | standart DESC (qotirilgan) | 170 |
| Foydalanuvchi | F.I.O + rollar (kichik) | — | min 220 |
| Amal | o'zbekcha nom + `kod` mono | — | min 220 |
| Obyekt | turi + havola (mavjud bo'lsa, scope tekshiruvi bilan) | — | min 200 |
| Fakultet | | — | 160 |
| IP | mono | — | 130 |
| Request ID | mono, nusxalash | — | 120 (hideable) |
5. Cursor sahifalash: "Yana yuklash" (50).
**Drawer (720, `?event=<id>`):** xulosa (kim, rol, qachon, IP, user-agent qisqa, request ID) → **diff jadvali** (maydon · oldin · keyin; redakt qilinganlar "[yashirin]") → "Shu obyekt tarixi" havolasi (`?entity=&entityId=`).
**390:** karta ro'yxati (vaqt, amal, kim), drawer to'liq ekran.

### 12.4 Interaksiyalar
Drill-down: karta → filtr → qator → drawer → "shu obyekt tarixi" / "shu foydalanuvchi faoliyati". Eksport: CSV (joriy filtr, ≤ 50 000 qator; ko'p bo'lsa asinxron hisobot), eksportning o'zi `audit.export` sifatida yoziladi. Bulk — yo'q. Klaviatura: `J/K`, `Enter`, `Esc`, `/`.

### 12.5 Holatlar
Loading · bo'sh (yangi tizim) "Hali hodisa yo'q." · filtr natijasiz · xato · 404 · katta davr (> 90 kun) — info "Katta davr — natija sekin yuklanishi mumkin" · mock (Q1).

### 12.6 Mikro-matnlar
Amal nomlari (namuna): `auth.login` "Tizimga kirdi", `auth.login_rejected` "Kirish rad etildi", `auth.login_foreign` "Boshqa OTM akkaunti", `auth.bootstrap_superadmin` "Birinchi superadmin tayinlandi", `roles.assign` "Rol berildi", `roles.revoke` "Rol olib tashlandi", `users.block` "Bloklandi", `integration.secret.update` "Integratsiya kaliti yangilandi", `settings.flag.update` "Funksiya kaliti o'zgartirildi", `sync.run_manual` "Sinxron qo'lda ishga tushirildi", `student.contact.view` "Talaba kontakti ko'rildi", `export.*` "Eksport", `maintenance.enable` "Texnik xizmat yoqildi". "[yashirin]" · "Shu obyekt tarixi" · "Yana yuklash".

### 12.7 Qabul mezonlari va e2e
1. **Given** superadmin API token'ni yangilagan, **When** audit drawer, **Then** `after` da token yo'q, "[yashirin]".
2. **Given** admin, **When** `DELETE/PATCH /api/v1/audit-log/*`, **Then** 404/405; DB'da `UPDATE/DELETE` huquqi yo'q (O1 DB roli).
3. **Given** filtr `action=student.contact.view&from=…`, **When** havola boshqa admin tomonidan ochiladi, **Then** aynan shu natija.
4. **Given** 120 000 yozuv, **When** birinchi sahifa, **Then** TTFB p95 < 300 ms (indeks `at DESC`), cursor bilan takror/tushib qolish yo'q.
5. **Given** CSV eksport, **When** yuklab olinadi, **Then** `audit.export` hodisasi paydo bo'ladi.
- **E2E:** `audit.redaction.spec`, `audit.readonly.spec`, `audit.url-filters.spec`, `audit.export-audited.spec`.

### 12.8 Ilhom va yaxshilanish
Namunalarda audit ko'rinmaydi. Bizda: append-only, redact, kontakt ko'rish nazorati (PII), diff, obyekt tarixi — nizom bo'yicha "kim baholadi" savoliga dalil.

### 12.9 Hozirgi holat → kerak
Sahifa **yo'q**; `writeAudit` (B2) bor. Kerak: `GET /audit-log` (B3), F3 sahifasi, DB roli (O1, I-33).

---

## 13. Hisobotlar `/reports`

### 13.1 URL, maqsad, rollar
- **URL:** `/reports?tab=new|mine|templates&type=<kod>&periodId=&faculty=&format=pdf|csv|xlsx&report=<id>&status=queued|ready|failed&page=`
- **Maqsad:** "Komissiya/rektor/dekanatga qog'ozda yoki faylda topshiriladigan rasmiy hujjatni bir necha bosishda, tekshirilgan va manbasi ko'rsatilgan holda olish."
- **Rollar (`reports.export`, §5.2):** superadmin/admin/leadership/chair — A; commission/prevention_inspector/dean — S (o'z doirasi); tyutor — O (faqat "Mening KPI hisobotim" va o'z talabalari MA'LUMOTI). Hisobot turi bo'yicha qo'shimcha cheklov — §13.3 jadvali "Kim".
- **Format siyosati (D-54):** v1 — **bosmaga moslangan HTML** (`@media print`, "PDF sifatida saqlash") va **CSV (UTF-8 BOM, `;` ajratgich — Excel uz/ru lokalida to'g'ri ochilishi uchun [TAKLIF])**; server PDF/XLSX (`pdfkit`/`exceljs`) — Sprint 3, faqat direktor ruxsati bilan. UI "Excel" deganda v1 da CSV beradi va buni ochiq yozadi ("Excel (CSV)").
- Flaglar: `export.excel` (CSV/XLSX), `export.pdf` (PDF/print) — o'chiq bo'lsa tegishli format ko'rinmaydi.

### 13.2 Ma'lumot manbalari
| Blok | Manba | Yangilanish |
|---|---|---|
| Katalog | statik ro'yxat (§13.3) ∩ ruxsat ∩ flag | render |
| Yaratish | `POST /api/v1/reports {type, params, format}` → 202 `{jobId, reportId}` → `report:render` job (B3) | — |
| Ro'yxat | `GET /api/v1/reports?mine=1&status&page` → `report_files` (job_id, type, format, file_id, requested_by, expires_at 30 kun) + `jobs.status` | 5 s poll faqat `queued/running` bo'lsa |
| Yuklab olish | `GET /api/v1/reports/:id/download` (scope qayta tekshiriladi, `Content-Disposition: attachment`, audit `export.download`) | — |
| Print ko'rinish | `GET /reports/:id/print` (server-rendered HTML, `@media print`) [TAKLIF yo'l] | — |
| Ma'lumot | faqat lokal DB: `kpi_results`, `rating_snapshots`, `incentives`, `monitoring_snapshots`, `visits`, `anomalies`, `students`+`student_profile_ext`, `tutor_students` | hisobot yaratilgan paytdagi holat (snapshot) |
| HEMIS | **yo'q** (faqat sinxron orqali kelgan ma'lumot); hisobot sarlavhasida oxirgi sinxron vaqti | — |

### 13.3 Hisobot katalogi (shablonlar)
| Kod | Nomi | Format v1 (v2) | Parametrlar | Kim | Manba |
|---|---|---|---|---|---|
| `commission_protocol` | Ishchi komissiya bayonnomasi | PDF/print | davr* (faqat `closed` yoki `review` — "LOYIHA" suv belgisi), fakultet (ixt.) | admin, chair, superadmin | `kpi_results` (final), `kpi_flags` confirmed, `incentives` |
| `kpi_rating` | KPI reytingi | CSV (XLSX) | davr*, doira A/B/total, fakultet | A + S | `rating_snapshots` (provisional/final) |
| `incentives` | Rag'batlantirish ro'yxati | CSV (XLSX) | davr*, guruh | admin, chair, leadership (o'qish) | `incentives`, `incentive_groups` |
| `tutor_kpi_card` | Tyutor KPI tahlili (bitta tyutor) | PDF/print | davr*, tyutor* | A + S + O (o'zi) | `kpi_results.result` |
| `my_kpi` | Mening KPI hisobotim | PDF/print | davr* | tyutor (O) | — |
| `monitoring_tab` | Monitoring tabi | CSV (XLSX) | tab*, sana, fakultet | A + S | `monitoring_snapshots` |
| `visits` | Tashriflar | CSV (XLSX) | davr (sana oralig'i)*, ko'rinish (tyutorlar kesimi / barcha), fakultet, tyutor | A + S + O | `visits` |
| `anomalies` | Anomaliyalar | CSV (XLSX) | holat, jiddiylik, qoida | admin, superadmin | `anomalies` |
| `tutor_students_brief` | **Tyutorlarga biriktirilgan talabalar bo'yicha MA'LUMOT** (BRIEF Excel namunasi) | CSV + print (XLSX aynan namuna maketida) | fakultet* (bitta), o'quv yili*, holat sanasi (standart bugun) | admin, dean (S), tyutor (O — faqat o'z qatori) | `tutor_students`, `students`, `student_profile_ext`, `tutor_groups`, `groups` |

**Shablon umumiy talablari (har hisobot):**
- Sarlavha bloki: universitet nomi, hisobot nomi, davr/sana, fakultet (bo'lsa), **"Ma'lumot holati: {sana vaqt} (HEMIS sinxroni)"**, KPI model va versiya (`vm656 v1`, `model_hash` qisqa), hisobot ID, yaratdi (F.I.O, rol), yaratilgan vaqt.
- Pastki bloki (rasmiy hujjatlar): imzo joylari (rais / kotib / a'zolar — `app_settings.reports.signatories` [TAKLIF]), sahifa raqami "{n} / {N}".
- Holat belgilari: davr yopilmagan → har sahifada diagonal "LOYIHA" (yoki "ORALIQ NATIJA"); manba mock yoki `demo_data` anomaliyasi ochiq → "NAMUNA — RASMIY EMAS" va **rasmiy turdagi hisobot (`commission_protocol`) yaratilmaydi** (409 "Ma'lumot to'liq emas").
- Fayl nomi: `{kod}_{fakultet-slug}_{davr-yoki-sana}_{YYYY-MM-DD}.{ext}` (lotin, bo'sh joysiz).
- PII: telefon/manzil hech qaysi hisobotda yo'q (faqat `read_sensitive` + alohida, Sprint 3+, audit bilan).

**13.3.1 `commission_protocol` mazmuni:** 1) Rekvizitlar (buyruq №, sana, rais, a'zolar, kvorum) 2) Davr va model 3) Toifalar bo'yicha jadval: № · Tyutor · Fakultet · Talabalar (×koef) · Blok ballari · A ball · (B ball, total) · Toifa · Ustama ≤ % · Izoh (flaglar: soxta ma'lumot −10%, g'olib +15, me'yordan ortiq +10%, "chegaraviy talab buzilgan") 4) Toifa yig'indisi (a'lo/yaxshi/qoniqarli/qoniqarsiz/baholanmagan — soni) 5) Qaror matni (shablon, tahrirlanadi) 6) Imzolar. Tartib — §13.8 qoidasi.

**13.3.2 `tutor_students_brief` — Excel namuna ustunlari (docs/reference/namuna-tyutor-talabalar.xlsx, 50 ustun A–AX, sarlavha 3–5-qatorlar, kirill → bizda lotin):**

| Ust. | Namuna sarlavhasi | Bizda (lotin) | Kesim | Manba / formula |
|---|---|---|---|---|
| A | т/р | № | — | qator raqami |
| B | Тьютор фамилияси исми шарифи | Tyutor F.I.O | — | `employees.full_name` |
| C | факультети | Fakulteti | — | `departments.name` |
| D/E | бириктирилган талабалар сони | Biriktirilgan talabalar soni | ayol/erkak | `tutor_students` (aktiv, holat sanasida) × `students.gender_code` |
| F | бириктирилган курс ва гурухлар сони | Biriktirilgan kurs va guruhlar soni | — | `"{kurslar soni} kurs / {guruhlar soni} guruh"` — namunada bitta katak; bizda **ikki son** (F1 kurs, F2 guruh) [TAKLIF] |
| G | 1-смена … 08,дан 12,20 гача | 1-smena guruhlari (08:00–12:20) | — | `student_profile_ext.shift=1` yoki guruh smenasi (guruhlar soni) |
| H | 2-смена … **01,дан** 17,20 гача | 2-smena guruhlari (**13:00**–17:20) | — | `shift=2` — namunadagi "01,дан" xatosi tuzatildi |
| I/J | Талабалар яшайдиган ИЖАРА ХОНАДОНЛАР сони | Talabalar yashaydigan ijara xonadonlari soni | qizlar yashaydigan / yigitlar yashaydigan | **HEMIS'da yo'q** → tyutor kiritadi (`[TAKLIF] student_profile_ext.rent_household_key` yoki tyutor bo'yicha qo'lda son); aralash xonadon ikkala ustunda — izoh qatori |
| K/L | ИЖАРАда яшайдиган талабалар | Ijarada yashaydigan talabalar | ayol/erkak | `housing IN (rent_contract, rent_no_contract)` |
| M/N | Шундан ИЖАРАда ШАРТНОМА асосида | Shundan shartnoma asosida | ayol/erkak | `housing = rent_contract` |
| O/P | ТТЖ яшайдиган талабалар | TTJda yashaydigan | ayol/erkak | `housing = dorm` (yoki HEMIS `_accommodation` mapping) |
| Q/R | Ўз уйида яшайдиган | O'z uyida | ayol/erkak | `own_home` |
| S/T | Қариндоши уйида | Qarindoshi uyida | ayol/erkak | `relative` |
| U/V | Танишлари уйида | Tanishlari uyida | ayol/erkak | `acquaintance` |
| W/X | Мехрибонлик уйи талабалари | Mehribonlik uyi talabalari | ayol/erkak | `orphanage` |
| Y/Z | Қаровчисини йўқотган — етим | Yetim | ayol/erkak | `orphan_status = orphan` |
| AA/AB | — ярим етим | Yarim yetim | ayol/erkak | `half_orphan` |
| AC/AD | — чин етим | Chin yetim | ayol/erkak | `full_orphan` |
| AE/AF | Ногиронлиги (I-II-III гурухи) | Nogironligi (I–III guruh) | ayol/erkak | `disability_group IS NOT NULL` |
| AG/AH | Ногиронлиги тури — кўзи ожиз | Nogironlik turi: ko'zi ojiz | ayol/erkak | `disability_type = visual` |
| AI/AJ | — оёқ ёки қўл | oyoq yoki qo'l | ayol/erkak | `musculoskeletal` |
| AK/AL | — бошқа турдаги | boshqa turdagi | ayol/erkak | `other` |
| AM/AN | Ишлайдиган талабалар — расмий | Ishlaydigan: rasmiy | ayol/erkak | `employment = official` |
| AO/AP | — норасмий | norasmiy | ayol/erkak | `unofficial` |
| AQ/AR | Бириктирилган гурухдаги иқтидорли | Iqtidorli talabalar | ayol/erkak | `gifted` |
| AS/AT | Спорт тўгаракларига жалб этилган | Sport to'garaklariga jalb etilgan | ayol/erkak | `sport_club` |
| AU/AV | Илмий тўгаракларига жалб этилган | Ilmiy to'garaklarga jalb etilgan | ayol/erkak | `science_club` |
| AW/AX | Тил сертификати олган | Til sertifikati olgan | ayol/erkak | `language_cert IS NOT NULL` (sync `certificates`) |
| **+AY/AZ** [TAKLIF] | — | **Yashash joyi kiritilmagan** | ayol/erkak | `housing IS NULL` — yig'indi tekshiruvini yopish uchun |
| **Jami** qatori [TAKLIF] | namunada yo'q | Fakultet bo'yicha jami | — | SUM; namunada yo'q edi |

**Tekshiruv qoidalari (hisobot ichida "Tekshiruv" bo'limi/varag'i; buzilish → qator ⚠ va izoh, eksport bloklanmaydi, `sum_mismatch` anomaliyasi ochiladi):**
1. Har jins uchun: `K+O+Q+S+U+W+AY = D` (ayol), `L+P+R+T+V+X+AZ = E` (erkak) — yashash toifalari to'liq va kesishmaydi.
2. `M ≤ K`, `N ≤ L` (shartnoma — ijaraning qismi).
3. `AG+AI+AK = AE`, `AH+AJ+AL = AF` (tur — nogironlik qismi).
4. `Y+AA+AC ≤ D`, `Z+AB+AD ≤ E`; `AM+AO ≤ D` (ayol) va h.k. — har kategoriya ≤ jami.
5. `D+E ≤ me'yor_max` (150), aks holda ⚠ "Yuklama {n}/150" (260/57 holati).
6. `G+H` = guruhlar soni (F2).
7. Ma'lumoti yo'q tyutor (`student_profile_ext` to'ldirilganlik < 50%) → qator kulrang + "Profil to'ldirilmagan {p}%".

### 13.4 Layout
**1440/1280:**
1. `PageHeader` "Hisobotlar" · tavsif "Hisobot yaratilgan paytdagi ma'lumot bilan tayyorlanadi va 30 kun saqlanadi." · o'ng: [Yangi hisobot].
2. Tablar: **"Yangi hisobot"** · **"Mening hisobotlarim"** (son nishoni — tayyor, ko'rilmagan) · **"Shablonlar"** (admin).
3. **"Yangi hisobot":** katalog kartalari (3 ustun 1440 / 2 ustun 1280): ikon, nom, bir qator tavsif ("Komissiya yig'ilishi uchun rasmiy bayonnoma"), formatlar chiplari, "Oxirgi: 3 kun oldin". Karta → o'ng drawer (560): parametrlar formasi (davr, fakultet, …), format (segment), **oldindan ko'rish xulosasi** ("42 tyutor · 3 tekshiruv ogohlantirishi · ma'lumot holati 11.12 09:10") → [Yaratish].
4. **"Mening hisobotlarim"** jadvali:
| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| Hisobot | nom + parametrlar qisqa ("2026 1-chorak · Fizika-mat.") | ✓ | type | min 280 |
| Format | PDF / CSV / XLSX chip | — | format | 80 |
| So'ragan | F.I.O (admin "Hammasi" ko'rinishida) | ✓ | — | 180 |
| Yaratilgan | sana vaqt | ✓ (standart −) | davr | 150 |
| Holat | Navbatda (neutral) / Tayyorlanmoqda (info + spinner) / Tayyor (success) / Xato (danger) | ✓ | status | 140 |
| Ogohlantirish | "⚠ 3" (tekshiruv buzilishlari) | — | — | 90 |
| Muddati | "28 kun qoldi" | ✓ | — | 110 |
| Amal | [Yuklab olish] · [Chop etish] · ⋯ (Qayta yaratish, O'chirish) | — | — | 180 |
5. **"Shablonlar"** (admin): imzo qo'yuvchilar (rais, kotib — F.I.O, lavozim), bayonnoma qaror matni shabloni (o'zgaruvchilar `{davr}`, `{sana}`), universitet rekvizitlari; saqlash → audit; "Oldindan ko'rish (namuna)" — **NAMUNA** suv belgisi bilan.
**390:** katalog bir ustun; drawer → to'liq ekran; ro'yxat → kartalar (nom, holat, [Yuklab olish]). Chop etish mobilda yashiriladi (faqat yuklab olish).

### 13.5 Interaksiyalar
- Drill-down: boshqa sahifalardagi "Eksport" tugmasi katta hajmda shu yerga yo'naltiradi (toast "Hisobot tayyorlanmoqda… · [Hisobotlar]"); tayyor bo'lganda bildirishnoma → `?tab=mine&report=<id>`.
- Kichik ro'yxat (≤ 2 000 qator) jadvallardan darhol CSV (UX §3.4) — bu sahifaga tushmaydi, lekin auditga yoziladi.
- Bulk (mening hisobotlarim): tanlanganlarni o'chirish. Qayta yaratish — bir xil parametrlar, yangi snapshot.
- Klaviatura: `N` — yangi hisobot [TAKLIF], `J/K`, `Enter` (yuklab olish), `Esc`.
- Rate-limit: eksport 20/soat foydalanuvchiga (ARCH §12) — oshsa "Soatiga 20 ta hisobot chegarasi. {mm} daqiqadan so'ng urining."

### 13.6 Holatlar
| Holat | Ko'rinish |
|---|---|
| Loading | katalog skeleton kartalar; ro'yxat 8 qator |
| Birinchi marta | "Hali hisobot yaratilmagan. Yuqoridagi katalogdan turini tanlang." |
| Filtr natijasiz | standart |
| Xato (yaratishda) | qator "Xato" + sabab ("Davr topilmadi", "Ma'lumot to'liq emas — 12 tyutorda natija yo'q") + [Qayta urinish] |
| Davr yopilmagan | `commission_protocol` drawer'ida warning "Davr hali yopilmagan — hisobot "LOYIHA" belgisi bilan chiqadi"; rasmiy chiqarish o'chiq |
| Flag o'chiq | format ko'rinmaydi; hammasi o'chiq → `state.featureOff` |
| Ruxsat yo'q | katalogda karta ko'rinmaydi; to'g'ridan API → 403/404 |
| Eskirgan | sinxron > 48 soat → drawer'da warning "Hisobot {N} soat oldingi ma'lumot bilan tayyorlanadi. [Sinxronlash holati]" |
| Muddati o'tgan | qator kulrang "Muddati tugagan", [Qayta yaratish] |
| Mock / demo | "NAMUNA" suv belgisi, rasmiy hisobot bloklangan |

### 13.7 Mikro-matnlar
- "Hisobotlar" · "Yangi hisobot" · "Mening hisobotlarim" · "Shablonlar" · "Yaratish" · "Yuklab olish" · "Chop etish / PDF sifatida saqlash" · "Qayta yaratish" · "O'chirish".
- Format yorliqlari: "PDF (chop etish)", "Excel (CSV)", "Excel (XLSX)" (v2).
- Toast: "Hisobot navbatga qo'yildi", "Hisobot tayyor: {nom} · [Yuklab olish]".
- Dialog (o'chirish): "{N} ta hisobot o'chirilsinmi?" · "Fayllar darhol o'chiriladi. Audit yozuvi saqlanadi." · [O'chirish].
- Tekshiruv izohi: "⚠ Yashash toifalari yig'indisi (118) biriktirilgan talabalar soniga (124) teng emas — 6 talabada yashash joyi kiritilmagan."
- CSV haqida: "Fayl UTF-8 kodlashida. Excel'da to'g'ri ochilmasa: Ma'lumotlar → Matndan/CSV'dan → UTF-8."

### 13.8 Qabul mezonlari va e2e
1. **Given** davr `closed`, **When** chair `commission_protocol` yaratadi, **Then** ≤ 30 s tayyor; tartib `total DESC, score_a DESC, raw_a DESC, full_name` (ARCH §6 #50); "LOYIHA" belgisi yo'q; audit `export.create`.
2. **Given** davr `open`, **When** bayonnoma, **Then** har sahifada "LOYIHA"; [Rasmiy] varianti yo'q.
3. **Given** dekan (F1), **When** `kpi_rating` fakultet tanlovisiz, **Then** faqat F1 tyutorlari; boshqa fakultetni API orqali so'rasa 404.
4. **Given** `tutor_students_brief` va bitta tyutorda 6 talabaning `housing` bo'sh, **When** hisobot, **Then** AY/AZ ustunlarida 6, tekshiruv 1 o'tadi, ⚠ izoh ko'rsatiladi; telefon/manzil faylda yo'q.
5. **Given** CSV, **When** Excel (uz lokal) da ochiladi, **Then** kirill/lotin harflar va `o'`, `g'` buzilmaydi (BOM), ustunlar to'g'ri ajratiladi.
6. **Given** tyutorda 260 talaba, **When** `tutor_students_brief`, **Then** qator ⚠ "Yuklama 260/150" va `tutor_overload` anomaliyasi bilan bog'langan.
7. **Given** hisobot 30 kun oldin yaratilgan, **When** `cleanup` ishlaydi, **Then** fayl o'chadi, qator "Muddati tugagan".
8. **Given** foydalanuvchi soatiga 21-hisobotni so'raydi, **When** yuboradi, **Then** 429 + matn.
- **E2E:** `reports.protocol-closed.spec`, `reports.protocol-draft-watermark.spec`, `reports.dean-scope.spec`, `reports.brief-sum-check.spec`, `reports.csv-bom.spec`, `reports.rating-order.spec`.

### 13.9 Ilhom va yaxshilanish
| Namuna muammosi | Bizda |
|---|---|
| kpi-nsuni.uz: reyting JAMI bo'yicha saralanmagan | barcha reyting hisobotlarida qat'iy tartib + tie-breaker; saralash parametri yo'q |
| tyutor.hemis.uz "Excel (CSV)" — sarlavhasiz, ma'lumot yoshi yo'q | har faylda sarlavha bloki: ma'lumot holati, davr, model versiyasi, hisobot ID |
| Kontrakt bo'linmalari yig'indisi > jami | `monitoring_tab` (contract) va `tutor_students_brief` da yig'indi tekshiruvi + `sum_mismatch` |
| Davomat 88.5% (kunlik) vs 40.4% (oylik) | ustun sarlavhasida ta'rif va davr ("Davomat, oylik, % — dars soatlari bo'yicha, 01.11–30.11"); ikki ko'rsatkich bitta faylda bo'lsa farq > 25 p.p. → ⚠ |
| KPI tabida demo ma'lumot | mock/`demo_data` → "NAMUNA", rasmiy hisobot bloklanadi |
| 260 talaba / 57 guruh | ⚠ qator + izoh |
| Excel namuna: sarlavha kirillda, "01,дан" xatosi, jami qatori va "kiritilmagan" ustuni yo'q, ijara xonadoni jins bo'yicha (noaniq) | lotin, 13:00, jami + AY/AZ, xonadon ta'rifi aniq (qizlar/yigitlar yashaydigan) |

### 13.10 Hozirgi holat → kerak
| Hozirgi | Kerak |
|---|---|
| `/reports` sahifasi **yo'q**; `/api/v1/reports` route **yo'q** | butun §13 (F3 UI, B3 servis + `report:render`) |
| `report_files` jadvali bor (`REPORT_FORMATS = pdf, xlsx, csv`) | saqlansin |
| Excel namuna mapping — `student_profile_ext` maydonlari bor (shift, housing, orphan_status, disability_*, employment, gifted, sport/science_club, language_cert); **ijara xonadoni** uchun maydon yo'q | B1: `rent_household_key` yoki tyutor kiritadigan son (Q) |
| `disability_type`, `orphan_status`, `employment` qiymatlar ro'yxati (enum) aniqlanmagan | B1: CHECK ro'yxati (`visual, musculoskeletal, other`; `orphan, half_orphan, full_orphan`; `official, unofficial`) |

---

## 14. Yordam va yo'riqnoma `/help`

### 14.1 URL, maqsad, rollar
- **URL:** `/help` · `#<bo'lim>` · `?q=` (qidiruv) · `?role=<kod>` (admin boshqa rol yo'riqnomasini ko'rishi uchun).
- **Maqsad:** "Bu ekranda nima qilaman, xato nimani anglatadi, kimga murojaat qilaman?" — har ekrandan kontekstli havola bilan kiriladi.
- **Rollar:** hamma autentifikatsiyalangan; bo'limlar rol bo'yicha **tartiblanadi** (yashirilmaydi — umumiy bilim), "Siz uchun" bloki rolga mos.

### 14.2 Ma'lumot manbalari
Statik kontent (`src/content/help/*.ts` — TSX/TS, yangi paket yo'q; MDX ishlatilmaydi), versiya va "Oxirgi yangilangan" sana. Dinamik: `[TAKLIF]` admin uchun **"Sozlash ro'yxati"** — `GET /api/v1/settings/readiness` (faqat holatlar: OAuth sozlanganmi, API token ok, oxirgi sinxron, pending foydalanuvchilar soni, qatnashuvchilar, ochiq davr, kalendar) — sir/PII yo'q. HEMIS — yo'q.

### 14.3 Layout
1440/1280: chap — mundarija (sticky, 240 px, faol bo'lim belgilanadi) · markaz — maqola (max 760 px, o'qish kengligi) · tepada qidiruv (`/`).
Bo'limlar (anchor'lar barqaror — boshqa sahifalar havola beradi):
1. `#boshlash` — "Siz uchun" (rolga mos 3–5 qadam) + admin uchun **Sozlash ro'yxati** (✓/✗ + havola): 1) HEMIS OAuth client va callback 2) "API User" token 3) Birinchi sinxron 4) Rollarni berish 5) KPI qatnashuvchilari 6) Ish kalendari 7) KPI model va davr.
2. `#kirish` — HEMIS orqali kirish, tyutor parol bilan (zaxira), CAPTCHA nima, `127.0.0.1` (lokal).
3. `#hemis-ulash` (admin) — callback'ni qanday kiritish, ikki kalit farqi (jadval UX §0), tekshirish limiti.
4. `#rollar` — rollar va doiralar jadvali (§5.1 qisqa), "Nega men buni ko'rmayapman?".
5. `#sinxron` — ma'lumot qayerdan va qachon keladi (jadval), "Ma'lumot holati" yozuvi, eskirgan bo'lsa nima qilish.
6. `#kpi`, `#dalil`, `#baholash`, `#reyting` — qisqa yo'riqnomalar (F3 sahifalari bilan birga to'ldiriladi).
7. `#hisobot` — hisobot turlari, CSV'ni Excel'da ochish, "LOYIHA"/"NAMUNA" belgilari.
8. `#xatolar` — **xato kodlari lug'ati**: har `/login?error=` va API kodi (VALIDATION … MAINTENANCE) → foydalanuvchi tilida ma'nosi va keyingi qadam; "ID: a1b2c3" ni adminga yuborish.
9. `#klaviatura` — UX §3.6 to'liq jadvali.
10. `#maxfiylik` — qaysi shaxsiy ma'lumot saqlanmaydi (PINFL, pasport), kontakt ko'rish audit qilinadi, so'rovnoma anonimligi.
11. `#aloqa` — Yoshlar bilan ishlash bo'limi (matn `app_settings.help.contact` [TAKLIF]).
390: mundarija → tepada "Bo'limlar ▾" select; maqola to'liq kenglik.
KPI kartalar/grafik — yo'q.

### 14.4 Interaksiyalar
Qidiruv (client, sarlavha + matn bo'yicha, highlight); har bo'limda "Havolani nusxalash"; boshqa sahifalarning `EmptyState`/xato/forma maydonlarida `HelpLink` (`?` ikon) → `/help#…`; `?` klaviatura modali "Batafsil" → `#klaviatura`. Chop etish (print CSS). Eksport/bulk — yo'q.

### 14.5 Holatlar
Statik — loading yo'q; qidiruv natijasiz "“{q}” bo'yicha hech narsa topilmadi. [Qidiruvni tozalash]"; readiness API xatosi — ro'yxat o'rniga "Holatni olib bo'lmadi" (sahifaning qolgani ishlaydi); ruxsat yo'q — qo'llanmaydi (hamma ko'radi; admin bloki faqat admin'ga).

### 14.6 Mikro-matnlar
"Yordam va yo'riqnoma" · "Bo'limlar" · "Qidirish…" · "Siz uchun" · "Sozlash ro'yxati" · "Bajarilgan" / "Bajarilmagan — [O'tish]" · "Havolani nusxalash" · "Oxirgi yangilangan: {sana} · Tyutor ERP v{versiya}" · "Topa olmadingizmi? Administratorga murojaat qiling va xato ID'sini ayting."

### 14.7 Qabul mezonlari va e2e
1. **Given** login sahifasida xato `foreign`, **When** "Yordam" bosiladi, **Then** `/help#xatolar` va `foreign` izohi ko'rinadi (sessiyasiz ham ochiq — `[TAKLIF]` `/help` faqat `#kirish` va `#xatolar` qismi bilan public).
2. **Given** admin va API token sozlanmagan, **When** `/help#boshlash`, **Then** "2) API User token — Bajarilmagan → [O'tish]" `/settings/integrations` ga.
3. **Given** tyutor, **When** `/help`, **Then** "Siz uchun" bloki: kirish, Dalillarim, tashrif yozish; admin bloki DOM'da yo'q.
4. **Given** `?q=callback`, **When** qidiruv, **Then** `#hemis-ulash` bo'limi highlight bilan.
5. **Given** har `/login?error=` enum va API xato kodi, **When** `#xatolar`, **Then** har biri uchun yozuv bor (vitest: enum ↔ lug'at to'liqligi).
- **E2E:** `help.anchor-links.spec`, `help.readiness-admin.spec`, `help.error-glossary-complete.spec` (unit).

### 14.8 Ilhom va yaxshilanish
tyutor.hemis.uz sidebar'ida "Yordam va yo'riqnoma" bor (statik). Yaxshilanish: kontekstli havolalar, xato kodlari lug'ati, admin uchun jonli sozlash ro'yxati (local'da birinchi ishga tushirishni minutlarga qisqartiradi), rolga mos tartib.

### 14.9 Hozirgi holat → kerak
| Hozirgi | Kerak |
|---|---|
| `src/app/(app)/help/page.tsx` — 3 karta (kirish, ma'lumot manbai, 3 ta tugma) | §14.3 bo'limlari, anchor'lar, qidiruv, xato lug'ati, sozlash ro'yxati |
| Faqat sessiya bilan ochiladi | `#kirish`/`#xatolar` — public variant [TAKLIF] (`/help/login` yoki middleware ochiq yo'l) |
| `HelpLink` komponenti yo'q | F1 `components/ui` |

---

## 15. Ochiq savollar va egalar

### 15.1 Bu hujjatdagi [TAKLIF]lar — Q qarori kerak
| # | Taklif | Egasi | Standart (qarorgacha) |
|---|---|---|---|
| T-01 | `error=config` login kodi | B2 + F1 | `oauth` (hozirgi) |
| T-02 | Dev kanonik host 308 `localhost → 127.0.0.1` | B2 | yo'q — `/help#kirish` va `state` xato matnida eslatma |
| T-03 | `te_login_hint` (not_participant HEMIS ID) | B2 + F1 | ID ko'rsatilmaydi |
| T-04 | Maintenance'da `/api/auth/hemis/**` ozod, DB rejimi, `Retry-After` | B2 | faqat env rejimi |
| T-05 | `Loaded.source = live\|mock` + prod build'da mock taqiqi (Q1) | F3 + B1 (ESLint) | **qabul qilinishi tavsiya etiladi — bloklovchi** |
| T-06 | Integratsiya tekshiruvi ≤ 1/15 daq (UI + server) | B2 + F3 | BRIEF qoida 6 — aslida majburiy |
| T-07 | `PUBLIC_PROD_ORIGIN` (faqat ko'rsatish uchun) | B2 | prod qatori "tasdiqlanmagan" |
| T-08 | Flag bog'liqlik qoidalari | B3 + F3 | yo'q |
| T-09 | Sinxron "Jadval" tabi (tahrir + D-49 validatsiya) | B1 + F3 | faqat `app_settings` qo'lda |
| T-10 | `/settings/sync` taxminiy yuk (full run) | B1 + F3 | ogohlantirish taxminsiz |
| T-11 | Risk qoidalari `PUT` + `preview` | B3 | o'qish |
| T-12 | Hisobot CSV ajratgichi `;` | B3 | `,` |
| T-13 | Excel namuna: F ni ikki songa bo'lish, AY/AZ "kiritilmagan", jami qatori, ijara xonadoni maydoni | B1 + B3 + N1 | namuna maketi |
| T-14 | `/help` public qismi, sozlash ro'yxati (`/settings/readiness`) | F1 + B3 | sessiya talab |
| T-15 | Sozlamalar menyusi tartibi (Foydalanuvchilar birinchi) | F3 | UX §1.3 tartibi |
| T-16 | Kalendar o'zgarishida ochiq dalillar `due_at` ni qayta hisoblash (ixtiyoriy checkbox) | B3 | qayta hisoblanmaydi |

### 15.2 Foydalanuvchi savollari (QUESTIONS) — bu sahifalarga ta'siri
- **Q-01** (prod domen) — kutilmoqda; UI prod callback'ni nusxalatmaydi (§6). Local `127.0.0.1:3200` — yagona ishchi muhit.
- **Q-10** (5/6 kun) — standart 6 (§10).
- **Q-14** (AI) — `ai.summary` bog'liqligi (§8).
- **Q-17** (tyutor JWT) — `visits.push_to_hemis` bog'liqligi (§8); hisobotlarda "Tyutor tokeni yo'q" ustunlar `—`.

### 15.3 Ustuvorlik (bajarish tartibi, local)
1. **P0 (bloklovchi):** typecheck toza (§5.9); Q1 mock banneri (§6.9, §7.9, §8.9); fakultetlar real ro'yxati (§5.9); integratsiya tekshiruvi throttle (§6.9).
2. **P1:** maintenance DB + OAuth ozod (§3.9); `error=config`, kanonik host (§1.9); integratsiyalar/sync/flaglar real servislar; Anomaliyalar tabi (§7).
3. **P2:** participants, calendar, risk-rules, audit sahifalari (§9–§12); `/reports` v1 (HTML print + CSV) (§13).
4. **P3:** help to'liq (§14), XLSX (direktor ruxsati bilan), kirill.
