# A2 — Auth, xavfsizlik va HEMIS integratsiyasi

> Muallif: A2 (senior arxitektor) · Sana: 2026-12-10 · Holat: **taklif (review kutilmoqda)**
> Manbalar: `docs/reference/BRIEF.md`, `docs/reference/hemis-openapi.json`, karvon-admin
> `src/server/auth/session.ts`, `src/server/auth/constants.ts`, `src/server/security/{secret-box,rate-limit,audit,scanner,ip}.ts`,
> `src/server/rbac.ts`, `src/middleware.ts` (faqat o'qildi).

---

## 0. Qisqa javob: callback URL va kalitlar

**HEMIS'ga ro'yxatdan o'tkaziladigan redirect (callback) URI — bitta:**

| Muhit | Redirect URI (HEMIS OAuth client sozlamasiga aynan shunday yoziladi) |
|---|---|
| Production | `https://<APP_ORIGIN>/api/auth/hemis/callback` — masalan `https://tyutor.nspi.uz/api/auth/hemis/callback` (domen hali tasdiqlanmagan) |
| Staging | `https://<staging-domen>/api/auth/hemis/callback` |
| Lokal dev | `http://localhost:3200/api/auth/hemis/callback` |

- Xodim portali (`https://hemis.nspi.uz`) va talaba portali (`https://student.nspi.uz`) — **ikki alohida OAuth client**
  (har birida o'z `client_id`/`client_secret`), lekin ikkalasida ham **bir xil** redirect URI ro'yxatdan o'tkaziladi.
  Qaysi portaldan qaytgani URL'dan emas, **state cookie** ichidagi `portal` maydonidan aniqlanadi.
- URI belgima-belgi mos bo'lishi shart: sxema (`https`), domen, port, yo'l; oxirida `/` yo'q; query yo'q.
  Kod uni `APP_ORIGIN` + qat'iy yo'ldan yig'adi — so'rov `Host` sarlavhasidan **olinmaydi** (host header injection).

**Kalitlar ajratilgan (foydalanuvchi talabi):**

| Maqsad | Kalit | Qayerda ishlatiladi |
|---|---|---|
| Login (OAuth, xodim) | `HEMIS_OAUTH_EMPLOYEE_CLIENT_ID` + `HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET` | faqat `/oauth/authorize`, `/oauth/access-token` |
| Login (OAuth, talaba) | `HEMIS_OAUTH_STUDENT_CLIENT_ID` + `HEMIS_OAUTH_STUDENT_CLIENT_SECRET` | faqat talaba OAuth (anonim so'rovnoma uchun ixtiyoriy) |
| **Ma'lumot yuklash** (Backend API, `/v1/data/*`) | `HEMIS_API_TOKEN` (admin "API User" Bearer token) — **alohida kalit** | faqat server sync job'lari va admin "Sinxronlash" amallari |
| Tyutor API (`/ver1/tutor/*`) | tyutorning shaxsiy JWT'i (login/parol orqali olinadi, env'da emas) | tyutor nomidan amallar (tashriflar, guruhlar) |

OAuth kaliti bilan ma'lumot yuklanmaydi, Backend token bilan login qilinmaydi — kodda ikki xil client (`hemisOAuth`, `hemisData`)
va ikki xil config obyekti; bir-birining kalitini import qila olmaydi (§5.1).

---

## 1. Maqsad va chegaralar

| # | Talab | Yechim bo'limi |
|---|---|---|
| 1 | HEMIS OAuth2 (xodim/talaba) + tyutor login/parol | §2 |
| 2 | DB sessiya, httpOnly Secure SameSite=Lax cookie, token URL/localStorage'da yo'q | §3 |
| 3 | RBAC: 7 rol, resurs × amal, fakultet scope; rol HEMIS'dan avtomatik berilmaydi | §4 |
| 4 | Server-only HEMIS client: timeout, retry, rate-limit, zod, ikki javob formati | §5 |
| 5 | Kalitlar: env ro'yxati + admin paneldan shifrlangan saqlash | §6 |
| 6 | Xavfsizlik bazasi: CSRF, rate-limit, audit, fayl, PII, middleware, maintenance | §7 |

Shablondagi (`hemis-auth-shablon`) xatolar **takrorlanmaydi**: token URL query'da; localStorage'da token; `items[0]` fallback;
OAuth'dagi har xodimga avtomatik "teacher"; `resp.json()` status tekshirmasdan.

---

## 2. HEMIS autentifikatsiya

### 2.1 Endpointlar

| Metod | Yo'l | Auth | Vazifa | Javob |
|---|---|---|---|---|
| GET | `/api/auth/hemis/login?portal=employee\|student&next=/yo'l` | ochiq | state+PKCE yaratadi, cookie'ga yozadi, HEMIS `/oauth/authorize` ga 302 | 302 |
| GET | `/api/auth/hemis/callback?code&state` | ochiq (state cookie bilan) | **yagona redirect URI**. state tekshiradi, code → token, userinfo, foydalanuvchini bog'laydi, sessiya ochadi | 302 → `next` yoki `/login?error=…` |
| POST | `/api/auth/hemis/tutor` | ochiq, Origin + rate-limit | `{login, password}` → HEMIS Tutor API login, profil, sessiya | `200 {data:{user}}` yoki xato |
| GET | `/api/auth/me` | sessiya | joriy foydalanuvchi, rollar, scope, ruxsatlar ro'yxati | `200 {data:{…}}` / 401 |
| POST | `/api/auth/logout` | sessiya, Origin | DB sessiyani o'chiradi, cookie tozalaydi; tyutor HEMIS tokenini `/ver1/tutor/auth/logout` bilan bekor qiladi (best-effort) | 204 |
| POST | `/api/auth/login` (ixtiyoriy) | ochiq, Origin, qattiq rate-limit, ixtiyoriy IP allowlist | **faqat lokal superadmin favqulodda kirishi** (HEMIS ishlamay qolsa). scrypt parol, lockout | 200 / 401 / 429 |

Qoidalar:
- `next` parametri faqat **ichki nisbiy yo'l** (`/` bilan boshlanadi, `//` va `\` emas, sxema yo'q) — open redirect yo'q
  (karvon-admin `auth/redirect.ts` uslubi). U ham state cookie ichida saqlanadi, callback URL'da emas.
- `portal` faqat `employee | student` (zod enum); boshqasi → 400.
- Login sahifasi (`/login`): "HEMIS (xodim) orqali kirish" (asosiy), "Tyutor login/parol" (zaxira), "Talaba" (faqat so'rovnoma oqimida),
  "Favqulodda kirish" — yashirin havola, faqat `EMERGENCY_LOGIN_ENABLED=1` bo'lsa.

### 2.2 OAuth ketma-ketligi (xodim/talaba)

```
Brauzer                      Tyutor ERP (Next.js)                         HEMIS portal (hemis.nspi.uz | student.nspi.uz)
   |  GET /api/auth/hemis/login?portal=employee&next=/dashboard
   |------------------------------>|
   |                               | state = rnd(32B b64url); verifier = rnd(32B); challenge = b64url(sha256(verifier))
   |                               | cookie te_oauth = seal({state, verifier, portal, next, iat})   (httpOnly, Secure, Lax, Path=/api/auth/hemis, Max-Age=600)
   |  302 Location: {portal}/oauth/authorize?response_type=code&client_id=…&redirect_uri=<REDIRECT_URI>
   |            &state=…&code_challenge=…&code_challenge_method=S256
   |<------------------------------|
   |------------------------------------------------------------------------------>| login (HEMIS'da)
   |  302 Location: <REDIRECT_URI>?code=…&state=…                                  |
   |<------------------------------------------------------------------------------|
   |  GET /api/auth/hemis/callback?code&state   (Cookie: te_oauth — Lax, top-level GET bo'lgani uchun yuboriladi)
   |------------------------------>|
   |                               | 1. te_oauth ni ochish (secret-box), iat+600s tekshiruvi; cookie DARHOL o'chiriladi (bir martalik)
   |                               | 2. timingSafeEqual(query.state, cookie.state); error=… query bo'lsa → /login?error=oauth_denied
   |                               | 3. POST {portal}/oauth/access-token  (Content-Type: application/x-www-form-urlencoded)
   |                               |      grant_type=authorization_code&client_id&client_secret&code&redirect_uri&code_verifier
   |                               |-------------------------------------------------------------->|
   |                               |<-------------- 200 {access_token,…} yoki {data:{access_token}} -|
   |                               | 4. GET {portal}/oauth/api/user   Authorization: Bearer <access_token>
   |                               |-------------------------------------------------------------->|
   |                               |<-------------- 200 {id,uuid,type,name,login,…} yoki {data:{…}} -|
   |                               | 5. normalize + zod; type portalga mosmi (employee↔employee) tekshiruvi
   |                               | 6. bog'lash (§2.5); status != active → /login?error=pending_approval
   |                               | 7. createSession → cookie te_session; eski sessiya cookie bo'lsa revoke (rotatsiya)
   |                               | 8. audit auth.login (method=oauth, portal); OAuth access_token SAQLANMAYDI (faqat xotirada)
   |  302 Location: next (default /dashboard)   Set-Cookie: te_session=…; te_oauth=; Max-Age=0
   |<------------------------------|
```

Izohlar:
- **PKCE**: HEMIS (Yii2 OAuth server) PKCE'ni qo'llamasa ham parametrlar zararsiz e'tiborsiz qoldiriladi; state baribir majburiy.
  Integratsiya testida HEMIS `code_verifier`ni tekshirishi aniqlanadi (ochiq savol Q1).
- **State cookie** — bitta cookie, shifrlangan (`seal`, AES-256-GCM), `Path=/api/auth/hemis`, `Max-Age=600` (10 daqiqa),
  `SameSite=Lax` (Strict bo'lsa HEMIS'dan qaytishda cookie kelmaydi). Bir vaqtda ikki tabda login — oxirgisi g'olib (qabul qilinadi).
- Access token URL'ga, sahifaga, logga **chiqmaydi**; userinfo olingach tashlanadi (bizga HEMIS nomidan xodim API kerak emas).
- Talaba portali: sessiya ochilmaydi, faqat so'rovnoma uchun qisqa muddatli `te_survey` imzoli cookie (talaba ID hash + guruh),
  ya'ni talaba admin panelga kira olmaydi. Batafsil — so'rovnoma moduli muallifiga (A? — board orqali).

### 2.3 Token almashish va userinfo normalizatsiyasi

```ts
// server-only. HEMIS ba'zan {data:{...}} ichida qaytaradi — bitta joyda yechiladi.
const unwrap = (j: unknown) =>
  j && typeof j === "object" && "data" in j && j.data && typeof j.data === "object" && !Array.isArray(j.data) ? j.data : j;

const TokenSchema = z.object({ access_token: z.string().min(10), token_type: z.string().optional(), expires_in: z.coerce.number().optional() });
const HemisUserSchema = z.object({
  id: z.coerce.number().int().positive(),
  uuid: z.string().optional(),
  type: z.enum(["employee", "student"]),
  name: z.string().optional(),
  login: z.string().optional(),
  picture: z.string().url().optional().or(z.literal("")),
  email: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  employee_id_number: z.string().optional().nullable(),
  university_id: z.coerce.number().optional(),
}).passthrough(); // passport_pin/passport_number kelsa ham — darhol tashlanadi (§7.5)
```

Ketma-ketlik: `res.ok` tekshiruvi → `content-type` JSON ekanini tekshirish → `json()` → `unwrap` → `safeParse` → xato bo'lsa
`HemisError("BAD_RESPONSE")`. `university_id` sozlangan `HEMIS_UNIVERSITY_ID` ga teng bo'lmasa — rad (boshqa OTM akkaunti).

### 2.4 Tyutor login/parol ketma-ketligi

```
Brauzer (forma)                    Tyutor ERP                                    HEMIS API (student.nspi.uz/rest)
   | POST /api/auth/hemis/tutor {login,password}  (Origin tekshiruvi; JSON; ≤4KB)
   |----------------------------->|
   |                              | rate-limit: IP 10/15min, login 5/15min (scrypt/HEMIS chaqiruvidan OLDIN)
   |                              | POST /ver1/tutor/auth/login {login,password} --------------------------->|
   |                              |<-------------- {ok:true, data:{token, refresh_token}} | 401 | 429 | CAPTCHA_REQUIRED
   |                              | GET /ver1/tutor/profile/index (Bearer token) ---------------------------->|
   |                              |<-------------- {ok, result|data:{tutor:{id,full_name,…}, groups:[…]}}
   |                              | bog'lash: (hemis_type='employee', hemis_id=tutor.id) (§2.5)
   |                              | tyutor rolini guruhlardan sinxronlash (§4.3)
   |                              | hemis_tutor_tokens ga seal(token), seal(refresh_token), expires_at (≈2 kun) yozish
   |                              | createSession; audit auth.login(method=tutor)
   |  200 {data:{user}}  Set-Cookie: te_session                                                               |
   |<-----------------------------|
```

- Parol **hech qayerda saqlanmaydi** va logga tushmaydi (audit redact: `pass*`).
- HEMIS tyutor tokeni — server DB'da shifrlangan (§6.2 secret-box), brauzerga hech qachon berilmaydi.
  Muddati tugashiga <6 soat qolsa `refresh-token` bilan yangilanadi; refresh muvaffaqiyatsiz bo'lsa token o'chiriladi va
  tyutor nomidan ishlaydigan amallar "HEMIS bilan qayta ulaning" deb so'raydi (bizning sessiya davom etadi).
- Profil javobi OpenAPI'da `result` kalitida, BRIEF'da `data` — normalizator ikkalasini qabul qiladi (§5.4).

### 2.5 Foydalanuvchini bog'lash (identity linking)

Kalit: **`(hemis_type, hemis_id)`** — unikal indeks. `login`, ism yoki email bo'yicha bog'lanmaydi.

| Holat | Harakat |
|---|---|
| `(type,id)` bazada bor, `status=active` | sessiya ochiladi; `name/picture/email/phone` yangilanadi (audit `user.profile_sync`, faqat farqlar) |
| bor, `status=blocked` | rad: `/login?error=blocked`; audit `auth.login.failed reason=blocked` |
| yo'q, xodim | yangi `users` qatori `status=pending`, **rollarsiz** yaratiladi; "Admin tasdiqlashi kutilmoqda" sahifasi; adminlarga bildirishnoma |
| yo'q, tyutor login orqali | `status=active`, rol `tyutor` faqat profil `groups` bo'sh bo'lmasa (§4.3); aks holda `pending` |
| Admin xodimni oldindan qo'shgan (HEMIS `employee-list`dan tanlab) | `hemis_id` aynan tanlangan yozuvdan olinadi; birinchi kirishda to'g'ridan-to'g'ri `active` |

**`items[0]` taqiqi:** `employee-list?search=` natijasidan avtomatik tanlanmaydi. Qidiruv natijasi admin UI'da ro'yxat sifatida
ko'rsatiladi, admin aniq qatorni tanlaydi. Avtomatik moslashtirish kerak bo'lgan yagona joyda (sync) shart: **aniq 1 ta** yozuv va
`id` qat'iy teng; 0 yoki >1 bo'lsa — `sync_conflicts` jadvaliga yoziladi, hech narsa bog'lanmaydi.

OAuth `employee` va tyutor API `tutor.id` bir xil identifikator ekanligi (ikkalasi ham `employee.id`?) integratsiya testida
tekshiriladi (ochiq savol Q2). Agar farq qilsa — `user_identities` jadvali bilan bir foydalanuvchiga bir nechta identity
(`oauth_employee`, `tutor_api`) bog'lanadi va ikkinchisi faqat admin tasdig'i bilan qo'shiladi.

### 2.6 Xatolar va foydalanuvchiga xabar

| Holat | Aniqlash | HTTP / redirect | UI xabari (o'zb.) | Audit |
|---|---|---|---|---|
| state yo'q/mos emas/eskirgan | cookie, timingSafeEqual, iat | 302 `/login?error=state` | "Sessiya muddati o'tdi, qaytadan kiring" | `auth.login.failed reason=state` |
| Foydalanuvchi HEMIS'da rad etdi | `?error=access_denied` | 302 `/login?error=denied` | "Kirish bekor qilindi" | — |
| Token almashish 4xx | status | 302 `/login?error=oauth` | "HEMIS kirishni tasdiqlamadi" | `reason=token_exchange` |
| HEMIS 5xx / timeout | status / AbortError | 302 `/login?error=hemis_down` | "HEMIS vaqtincha ishlamayapti. Keyinroq urining" (favqulodda kirish havolasi bu yerda ko'rsatilmaydi) | `reason=upstream` |
| Javob sxemaga mos emas | zod | 302 `/login?error=oauth` | umumiy | `reason=bad_response` (sample logga, PII'siz) |
| Tyutor login 401 | status / `ok:false` | 401 `INVALID_CREDENTIALS` | "Login yoki parol noto'g'ri" | `auth.login.failed` |
| **429** yoki **`CAPTCHA_REQUIRED`** | status 429 yoki `description/error` matnida `CAPTCHA` | 429 `HEMIS_CAPTCHA` (+`Retry-After`) | "HEMIS qo'shimcha tekshiruv so'ramoqda. **HEMIS (OAuth) orqali kiring**" + tugma | `reason=captcha` |
| Bizning rate-limit | limiter | 429 `RATE_LIMITED` + `Retry-After` | "Ko'p urinish. N daqiqadan so'ng" | `auth.rate_limited` |
| Akkaunt `pending` | DB | 302 `/pending` | "Hisobingiz administrator tasdig'ini kutmoqda" | `auth.login.pending` |
| Boshqa OTM (`university_id`) | zod/config | 302 `/login?error=foreign` | "Bu tizim faqat NDPI xodimlari uchun" | `reason=foreign_university` |

Xato kodlari URL'da faqat qisqa enum sifatida; HEMIS xom xabari foydalanuvchiga ko'rsatilmaydi.

---

## 3. Sessiya (karvon-admin `session.ts` moslashtirilgan)

### 3.1 Saqlash modeli

| Jihat | karvon-admin | Tyutor ERP (qaror) |
|---|---|---|
| Token | 32 bayt `base64url`, faqat cookie'da | **o'zgarishsiz** |
| DB | `sessions.id = sha256(token)` hex | o'zgarishsiz + `auth_method` (`oauth_employee`/`tutor`/`local`), `hemis_identity_id` |
| Cookie nomi | `mk_admin` (`SESSION_COOKIE_NAME`) | `te_session` (`SESSION_COOKIE_NAME`, regex `^[A-Za-z0-9_-]{1,64}$`) |
| Atributlar | httpOnly, Secure (`COOKIE_SECURE=0` faqat o'chiradi), SameSite=Lax, Path=/ | o'zgarishsiz; production'da `__Host-te_session` prefiksi (Domain yo'q, Path=/, Secure majburiy) |
| Harakatsizlik | 12 soat | **8 soat** (ish kuni) |
| Mutlaq muddat | 7 kun | **7 kun**; `local` (favqulodda) usul uchun **2 soat** |
| Touch | 5 daqiqa | o'zgarishsiz |
| Foydalanuvchi holati | `status !== active` → sessiya o'chadi | o'zgarishsiz + rol/scope o'zgarsa `sessions_version` oshadi → eski sessiyalar qayta yuklanadi |

### 3.2 Rotatsiya va bekor qilish

- **Login'da rotatsiya**: callback/tyutor login so'roviga eski `te_session` kelgan bo'lsa — u `revokeSessionToken` bilan o'chiriladi,
  yangisi yaratiladi (session fixation yo'q).
- **Imtiyoz o'zgarishida**: rol berilganda/olinganda, foydalanuvchi bloklanganda — `revokeAllUserSessions(userId)`;
  o'z rolini o'zgartirgan admin uchun joriy sessiyadan tashqari hammasi.
- **Logout**: DB qatori o'chiriladi + `clearedSessionCookie()` + tyutor HEMIS tokeni bekor qilinadi.
- **Tozalash**: `purgeExpiredSessions()` — har login'da (ehtimollik 1/50) va kunlik cron.
- Foydalanuvchi "Faol sessiyalar" ro'yxatini ko'radi (`listUserSessions`: IP, UA, oxirgi faollik) va istalganini yopadi.

### 3.3 Qat'iy qoidalar

- Token **hech qachon**: URL query/fragment, `localStorage`/`sessionStorage`, JS'ga ochiq cookie, log, audit, xato javobi.
- `/api/auth/me` javobida token yo'q; faqat `{user, roles, scopes, permissions[]}`.
- Barcha auth javoblari `Cache-Control: no-store`.

---

## 4. RBAC

### 4.1 Rollar

| Rol | Kim | Qamrov (scope) | Qanday beriladi |
|---|---|---|---|
| `superadmin` | Tizim egasi (IT) | global | seed/CLI (`pnpm user:create-superadmin`), UI'dan faqat boshqa superadmin |
| `admin` | Yoshlar bo'yicha 1-prorektor / Yoshlar bilan ishlash bo'limi | global | superadmin |
| `rahbariyat` | Rektor, prorektorlar | global, faqat o'qish | admin |
| `komissiya` | Ishchi komissiya a'zosi (rais — 1-prorektor) | global yoki fakultet ro'yxati | admin (buyruq raqami/sanasi bilan) |
| `profilaktika_inspektori` | Profilaktika inspektori | global yoki fakultet | admin |
| `dekan` | Dekan / fakultet mas'uli | **o'z fakulteti(lari)** | admin |
| `tyutor` | Tyutor | **o'z guruhlari va talabalari** | avtomatik — HEMIS Tutor API guruh biriktirilishi (§4.3) yoki admin qo'lda |

Bir foydalanuvchida bir nechta rol bo'lishi mumkin (masalan dekan + komissiya). Ruxsatlar birlashadi (union), scope har rol uchun alohida.

### 4.2 Ruxsatlar matritsasi (resurs × amal)

Belgilar: **A** — hamma narsa; **R** — o'qish; **S** — scope ichida; **O** — faqat o'ziga tegishli; **—** — yo'q.

| Resurs \ Rol | superadmin | admin | rahbariyat | komissiya | profilaktika | dekan | tyutor |
|---|---|---|---|---|---|---|---|
| `dashboard.read` | A | A | A | A | A | S | O |
| `tutors.read` | A | A | R | R(S) | R(S) | S | O |
| `tutors.update` (yuklama, holat) | A | A | — | — | — | — | — |
| `students.read` | A | A | R | R(S) | R(S) | S | O (o'z guruhlari) |
| `students.read_sensitive` (ijtimoiy toifa, nogironlik, manzil) | A | A | — | — | S | S | O |
| `visits.read` | A | A | R | R(S) | R(S) | S | O |
| `visits.create` | — | — | — | — | — | — | O |
| `evidence.read` (dalillar) | A | A | R | S | S (IV blok) | S | O |
| `evidence.create/update/delete` | — | — | — | — | — | — | O (davr ochiq, holat "qoralama"/"qaytarilgan") |
| `evaluations.score` (qo'lda baho) | — | A | — | S (A-blok) | S (4-blok/IV) | — | — |
| `evaluations.approve` | — | A | — | S (rais) | — | — | — |
| `evaluations.return` (qaytarish) | — | A | — | S | S | — | — |
| `ratings.read` | A | A | R | R | R | S | O (+ umumiy reyting agar `ratings.public` yoqilgan) |
| `ratings.recalculate` | A | A | — | — | — | — | — |
| `incentives.read/manage` | A | A | R / — | R / — | — | S / — | O / — |
| `kpi_models.read` | A | A | R | R | R | R | R |
| `kpi_models.manage` (versiya, B-blok og'irliklari) | A | A | — | — | — | — | — |
| `kpi_periods.manage` | A | A | — | — | — | — | — |
| `surveys.manage` | A | A | — | — | — | S | — |
| `reports.read/export` | A | A | A | S | S | S | O |
| `users.read` | A | A | — | — | — | S | — |
| `users.manage` / `roles.assign` | A | A (superadmin'dan tashqari) | — | — | — | — | — |
| `integrations.read` (holat) | A | A | — | — | — | — | — |
| `integrations.manage` (kalitlar) | A | — | — | — | — | — | — |
| `sync.run` (HEMIS'dan yuklash) | A | A | — | — | — | — | — |
| `settings.manage` (funksiya kalitlari, maintenance) | A | A (maintenance — yo'q) | — | — | — | — | — |
| `audit.read` | A | A | — | — | — | — | — |
| `security.read/manage` | A | R / — | — | — | — | — | — |

Implementatsiya karvon-admin `rbac.ts` uslubida: `RESOURCES` statik xaritasi → `Permission` union tipi
(`"evidence.create"`), `ROLE_PERMISSIONS: Record<Role, Permission[]>`, toza modul (DB importsiz).
Server tomonda: `requirePermission(ctx, "evaluations.score")` + `scopeWhere(ctx, table)` — scope Drizzle `where` sharti sifatida
**har so'rovda** qo'llanadi (UI yashirish — faqat qulaylik).

### 4.3 Scope modeli va rol manbai

```
user_roles(id, user_id, role, scope_kind: 'global'|'faculty'|'self', faculty_id NULL,
           granted_by, granted_at, valid_from, valid_to NULL, basis_doc (buyruq № va sana), source: 'admin'|'hemis_tutor')
tutor_groups(user_id, hemis_group_id, hemis_department_id, source: 'tutor_api'|'admin', synced_at)
```

- **Rol HEMIS'dan avtomatik berilmaydi.** OAuth bilan kirgan xodim `pending` holatda rollarsiz qoladi.
- **Yagona istisno — `tyutor`**: tyutor login paytida `/ver1/tutor/profile/index` (yoki `/ver1/tutor/profile/groups`) javobidagi
  guruhlar `tutor_groups` ga yoziladi; ro'yxat bo'sh bo'lmasa `user_roles(role='tyutor', scope='self', source='hemis_tutor')`.
  Guruhlar bo'shab qolsa (keyingi sync) — rol `valid_to=now` bilan yopiladi, audit yoziladi. Admin `source='admin'`
  bilan qo'lda tyutor qila oladi (HEMIS'da biriktirilmagan, lekin buyruq bilan tayinlangan holat).
- Backend API `student-list?tutor_pin=` tyutorning PINFL'ini talab qiladi; biz PINFL saqlamaymiz (§7.5), shuning uchun
  tyutor↔talaba bog'lanishi **guruh orqali** (`tutor_groups` × `student-list?_group=`) hisoblanadi (ochiq savol Q3).
- `dekan`: `faculty_id` = HEMIS `department.id` (structureType = fakultet). Bir nechta fakultet — bir nechta qator.
- `scopeWhere`: global → shartsiz; faculty → `department_id IN (...)`; self → `group_id IN (tutor_groups)` yoki `tutor_user_id = me`.

---

## 5. HEMIS client (server-only)

### 5.1 Tuzilma

```
src/server/hemis/
  config.ts        # env + DB (secret-box) dan sozlamalarni yig'adi; zod bilan tekshiradi; "server-only"
  http.ts          # umumiy fetch: timeout, retry, rate-limit, status, JSON, zod, log (PII'siz)
  envelope.ts      # {ok,status_code,data|result|description} va {success,data,error,code} → Result<T>
  oauth.ts         # hemisOAuth: authorizeUrl(), exchangeCode(), fetchUser()   — FAQAT OAuth kalitlari
  data.ts          # hemisData: studentList(), employeeList(), groupList(), departmentList(), attendance… — FAQAT HEMIS_API_TOKEN
  tutor.ts         # hemisTutor(userId): login(), refresh(), profile(), groups(), visitCreate()… — tyutor JWT (DB'dan)
  schemas/*.ts     # zod sxemalari (Student, Employee, Group, Department, Pagination, TutorProfile…)
  errors.ts        # HemisError(code, status, retryable)
```

Har fayl boshida `import "server-only"`. `data.ts` `oauth` config'ni, `oauth.ts` `HEMIS_API_TOKEN`ni ko'rmaydi
(config alohida getter'lar bilan: `getOAuthConfig(portal)`, `getDataConfig()`).

### 5.2 Base URL'lar

| Nom | Qiymat (NDPI) | Ishlatilishi |
|---|---|---|
| `HEMIS_EMPLOYEE_PORTAL_URL` | `https://hemis.nspi.uz` | xodim OAuth (`/oauth/authorize`, `/oauth/access-token`, `/oauth/api/user`) |
| `HEMIS_STUDENT_PORTAL_URL` | `https://student.nspi.uz` | talaba OAuth |
| `HEMIS_API_BASE_URL` | `https://student.nspi.uz/rest` | Backend `/v1/data/*` va Tutor `/ver1/tutor/*` (OpenAPI `servers`) |

URL'lar `https://` bo'lishi shart (dev'da `HEMIS_ALLOW_HTTP=1` bilan mock server). Oxiridagi `/` normalizatsiya qilinadi.

### 5.3 So'rov siyosati

| Parametr | Qiymat | Izoh |
|---|---|---|
| Timeout | 10 s (`HEMIS_TIMEOUT_MS`), OAuth token almashish 8 s | `AbortSignal.timeout` |
| Retry | maks. 3 urinish, exponential backoff `400ms·2^n` + jitter ±20%, ≤ 5 s | faqat **idempotent GET** va tarmoq xatosi/408/502/503/504. POST (login, token almashish, visit-create) **retry qilinmaydi** |
| 429 | `Retry-After` hurmat qilinadi (≤ 30 s bo'lsa kutadi, aks holda `HemisError("RATE_LIMITED")`) | |
| Chiquvchi rate-limit | Backend: 5 so'rov/s, 2 parallel (`HEMIS_MAX_RPS`, `HEMIS_MAX_CONCURRENCY`); Tutor API: tyutor bo'yicha 2/s | token bucket, jarayon ichida (karvon `rate-limit.ts` interfeysi) |
| Pagination | `limit ≤ 200` (qat'iy clamp), `page` 1.. `pageCount` gacha | |
| Status tekshiruv | `res.ok` bo'lmasa body faqat `text()` (≤ 2KB) o'qiladi, JSON parse qilinmaydi | |
| Content-type | `application/json` bo'lmasa → `BAD_RESPONSE` (HEMIS HTML xato sahifasi) | |
| Hajm | javob ≤ 20 MB | |
| Log | metod, yo'l (query'siz yoki `passport_*` olib tashlangan), status, ms, urinish № | token/sarlavhalar yo'q |
| Circuit breaker | 1 daqiqada 10 ta 5xx/timeout → 60 s davomida "HEMIS ishlamayapti" (so'rov yuborilmaydi) | admin panel "Integratsiyalar"da holat |

### 5.4 Ikki javob formati (envelope)

```ts
type HemisResult<T> = { ok: true; data: T; pagination?: Pagination } | { ok: false; code: HemisErrorCode; status: number; message: string };

function parseEnvelope<T>(json: unknown, schema: z.ZodType<T>): HemisResult<T> {
  // Tutor API:   { ok: boolean, status_code: number, data?: T, result?: T, description?: string }
  // Backend/Std: { success: boolean, code?: number, data: T | null, error: string | null }
  // OAuth:       xom obyekt yoki { data: {...} }  — oauth.ts o'zi unwrap qiladi
}
```

| Format | Muvaffaqiyat sharti | Ma'lumot | Xato matni |
|---|---|---|---|
| Tutor `{ok,…}` | `ok === true` | `data ?? result` | `description` |
| Backend `{success,…}` | `success === true` | `data` (ro'yxatlarda `data.items` + `data.pagination`) | `error` |
| Ikkalasi ham yo'q | — | — | `BAD_RESPONSE` |

`CAPTCHA_REQUIRED` — `description`/`error` matnida yoki `status_code`da qidiriladi → `HemisErrorCode = "CAPTCHA_REQUIRED"`.
HTTP 200 + `ok:false` holati ham xato hisoblanadi (HEMIS ba'zan shunday qaytaradi).

### 5.5 Zod validatsiya siyosati

- Sxemalar **kerakli maydonlar uchun qat'iy**, qolganlari `passthrough` emas, `strip` (keraksiz va PII maydonlar tushib qoladi).
- Ro'yxatlarda bitta noto'g'ri element butun sync'ni to'xtatmaydi: element `sync_rejects` ga (id + zod xato yo'li, qiymatsiz) yoziladi.
- `passport_pin`, `passport_number` sxemalarda **umuman yo'q** → avtomatik olib tashlanadi.

### 5.6 Sinxronlash (Backend token bilan)

| Job | Manba | Davriylik | Eslatma |
|---|---|---|---|
| `sync:departments` | `/v1/data/department-list` | kunlik 02:00 | fakultet scope uchun |
| `sync:groups` | `/v1/data/group-list` | kunlik | |
| `sync:employees` | `/v1/data/employee-list?type=…` | kunlik | `hemis_id`, F.I.O, bo'lim, lavozim; PINFL yo'q |
| `sync:students` | `/v1/data/student-list?updated_at_from=` | har 6 soat (inkremental) | |
| `sync:attendance/gpa` | `attendance-*`, `student-gpa-list` | kunlik / chorak yakunida | KPI uchun |

Har job: `sync_runs(id, job, started_at, finished_at, status, counts, error)`; bir vaqtda bitta (DB advisory lock).
Admin "Hozir sinxronlash" — `sync.run` ruxsati, audit.

---

## 6. Kalitlar va konfiguratsiya

### 6.1 `.env.example` uchun nomlar (qiymatsiz)

| Env | Majburiy | Izoh |
|---|---|---|
| `APP_ORIGIN` | ha | masalan `https://tyutor.nspi.uz`; redirect URI va Origin tekshiruvi shundan |
| `DATABASE_URL` | prod'da ha | dev'da PGlite |
| `SESSION_COOKIE_NAME` | yo'q | standart `te_session` |
| `COOKIE_SECURE` | yo'q | faqat `0` o'chiradi (dev http) |
| `SECRET_BOX_KEY` | ha | admin paneldan saqlangan sirlarni shifrlash kaliti (≥32 belgi). Almashtirish — §6.3 |
| `SECRET_BOX_KEY_PREVIOUS` | yo'q | kalit rotatsiyasi davrida eski kalit |
| `HEMIS_EMPLOYEE_PORTAL_URL` | ha | |
| `HEMIS_STUDENT_PORTAL_URL` | ha | |
| `HEMIS_API_BASE_URL` | ha | |
| `HEMIS_UNIVERSITY_ID` | ha | boshqa OTM akkauntlarini rad etish |
| `HEMIS_OAUTH_EMPLOYEE_CLIENT_ID` | ha* | *yoki admin paneldan |
| `HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET` | ha* | |
| `HEMIS_OAUTH_STUDENT_CLIENT_ID` | yo'q | talaba so'rovnomasi uchun |
| `HEMIS_OAUTH_STUDENT_CLIENT_SECRET` | yo'q | |
| `HEMIS_API_TOKEN` | ha* | **ma'lumot yuklash uchun alohida kalit** (Backend "API User") |
| `HEMIS_TIMEOUT_MS` | yo'q | 10000 |
| `HEMIS_MAX_RPS` / `HEMIS_MAX_CONCURRENCY` | yo'q | 5 / 2 |
| `HEMIS_ALLOW_HTTP` | yo'q | faqat dev mock |
| `EMERGENCY_LOGIN_ENABLED` | yo'q | `1` — `/api/auth/login` yoqiladi |
| `ADMIN_IP_ALLOWLIST` | yo'q | favqulodda login va `security.*` uchun IP/CIDR |
| `TRUST_PROXY` | yo'q | `X-Forwarded-For` ishonchliligi (nginx orqasida `1`) |
| `MAINTENANCE_MODE` | yo'q | `1` — env darajasida majburiy maintenance (DB'dan ustun) |
| `UPLOAD_DIR` | ha | fayllar `public/` dan tashqarida |
| `UPLOAD_MAX_BYTES` | yo'q | standart 10 MB |
| `CLAMAV_HOST` / `CLAMAV_PORT` | yo'q | antivirus skan (bo'lmasa — fayl "tekshirilmagan" belgisi bilan) |
| `CRON_SECRET` | ha | ichki cron endpointlari uchun |

Callback URI env'da alohida saqlanmaydi: `REDIRECT_URI = APP_ORIGIN + "/api/auth/hemis/callback"` (bitta haqiqat manbai).

### 6.2 Admin panelda shifrlangan saqlash

Sahifa: **Sozlamalar → Integratsiyalar → HEMIS** (`integrations.manage`, faqat superadmin).

| Maydon | Turi | Ko'rinish |
|---|---|---|
| Xodim OAuth Client ID | oddiy (sir emas) | to'liq ko'rinadi |
| Xodim OAuth Client Secret | sir | `•••• (oxirgi yangilanish: sana, kim)` |
| Talaba OAuth Client ID / Secret | oddiy / sir | yuqoridagidek |
| Backend API token (ma'lumot yuklash) | sir | `•••• …a1f3` (oxirgi 4 belgi — saqlash paytida alohida yozilgan `hint`) |
| Redirect URI | faqat o'qish | `APP_ORIGIN/api/auth/hemis/callback` + "Nusxalash" tugmasi |
| "Ulanishni tekshirish" | tugma | Backend: `department-list?limit=1`; OAuth: authorize URL mavjudligi (HEAD). Natija: OK / xato kodi |

Saqlash: `integration_secrets(key, sealed, hint, updated_by, updated_at, key_version)`. `seal()`/`open()` — karvon-admin
`secret-box.ts` uslubi (AES-256-GCM, 12 bayt IV, `v1:iv:tag:data`), quyidagi farqlar bilan:
- kalit `SECRET_BOX_KEY` (umumiy nom), **`plain:` rejimi production'da taqiqlangan** — kalit yo'q bo'lsa saqlash rad etiladi
  (dev'da ogohlantirish bilan ruxsat);
- `aad` = maydon nomi (`hemis.api_token`) — shifrlangan qiymatni boshqa maydonga ko'chirib bo'lmaydi;
- `v2:` versiyasi kalit rotatsiyasi uchun (`SECRET_BOX_KEY_PREVIOUS` bilan ochib, yangi kalit bilan qayta yozish — CLI).

Qoidalar: qiymat **qayta ko'rsatilmaydi** (API javobida, HTML'da, server action natijasida yo'q); faqat "Yangilash" (yangi qiymat
kiritiladi) va "O'chirish". Audit: `integration.secret.update` — `before/after` = `[redacted]`, faqat `hint` va kim/qachon.
Ustuvorlik: **DB qiymati > env**. UI har maydon yonida manbani ko'rsatadi ("env'dan" / "panel'dan").
Tyutor HEMIS JWT'lari ham shu `seal()` bilan `hemis_tutor_tokens` jadvalida (aad = `tutor_token:<userId>`).

### 6.3 Kalit hayotiy sikli

| Hodisa | Harakat |
|---|---|
| Backend token sizib chiqdi | HEMIS admin panelida yangi API User token → bizda "Yangilash" → eski token HEMIS'da o'chiriladi |
| OAuth secret almashdi | panelda yangilash; jarayondagi loginlar (≤10 daq) xato bilan qaytadi — qabul qilinadi |
| `SECRET_BOX_KEY` almashtirish | `SECRET_BOX_KEY_PREVIOUS`=eski, `SECRET_BOX_KEY`=yangi → `pnpm secrets:rewrap` → eski olib tashlanadi |
| Kalit yo'qoldi | barcha sirlar va tyutor tokenlari qayta kiritiladi (tyutorlar qayta ulanadi) |

---

## 7. Xavfsizlik bazasi

### 7.1 CSRF

| Qatlam | Mexanizm |
|---|---|
| Sessiya cookie | `SameSite=Lax` — boshqa saytdan POST'da yuborilmaydi |
| Server Actions | Next.js 15 o'rnatilgan Origin↔Host tekshiruvi; `serverActions.allowedOrigins` = faqat `APP_ORIGIN` hosti |
| Route Handlers (`/api/**`, o'zgartiruvchi metodlar) | middleware: `Origin` (yo'q bo'lsa `Referer`) `APP_ORIGIN` ga teng bo'lishi shart, aks holda 403 (karvon `adminOriginAllowed`) |
| GET | hech qachon holat o'zgartirmaydi (logout ham POST) |
| OAuth | `state` + PKCE (login CSRF'dan himoya) |
| Body | faqat `application/json` (formalar server action orqali); `text/plain` POST rad |

### 7.2 Rate-limit (kiruvchi)

| Kalit | Limit | Javob |
|---|---|---|
| `/api/auth/hemis/login` IP bo'yicha | 30 / 5 daq | 429 |
| `/api/auth/hemis/callback` IP | 30 / 5 daq | 302 `/login?error=rate` |
| `/api/auth/hemis/tutor` IP | 10 / 15 daq | 429 + `Retry-After` |
| `/api/auth/hemis/tutor` login (lowercase) | 5 / 15 daq | 429 |
| `/api/auth/login` (favqulodda) | IP 5 / 15 daq; login lockout 5 xato → 15 daq | 429 / 423 |
| Fayl yuklash, foydalanuvchi | 60 / soat, 500 MB / kun | 429 |
| Eksport (CSV/Excel), foydalanuvchi | 20 / soat | 429 |
| Umumiy API, sessiya | 600 / daq | 429 |

Implementatsiya: karvon `createRateLimiter` (sirpanuvchi oyna, jarayon ichida); ko'p instansga o'tilsa — Postgres jadvaliga
(interfeys o'zgarmaydi). IP — `TRUST_PROXY=1` bo'lsagina `X-Forwarded-For`ning oxirgi ishonchli hop'idan.

### 7.3 Audit

Jadval `audit_log(id, at, actor_user_id, actor_label, actor_roles, action, entity, entity_id, faculty_id, before, after, ip, user_agent, request_id)`.
karvon `audit.ts` dan: `before/after` faqat o'zgargan kalitlar (`diffForAudit`), maxfiy kalitlar redact
(`pass|secret|token|hash|salt|otp|api_key` + **`passport_|pinfl|pin$`**), 32 KB chegarasi, iloji bo'lsa o'sha tranzaksiyada.
Audit — faqat qo'shiladi (append-only): ilova DB foydalanuvchisiga `UPDATE/DELETE` grant berilmaydi (prod).

Majburiy audit hodisalari:

| Guruh | Harakatlar |
|---|---|
| Auth | `auth.login`, `auth.login.failed` (sabab), `auth.logout`, `auth.session.revoke`, `auth.emergency_login` (+ adminlarga bildirishnoma) |
| Foydalanuvchi/rol | `user.create/approve/block`, `role.grant/revoke` (rol, scope, asos hujjati) |
| KPI | `kpi_model.version.create/activate`, `weights.update`, `period.open/close` |
| Baholash | `evidence.submit/withdraw`, `evaluation.score` (mezon, eski/yangi ball, izoh), `evaluation.return/approve`, `modifier.apply` (−10% soxta ma'lumot va h.k.) |
| Integratsiya | `integration.secret.update`, `sync.run` (natija soni), `sync.conflict.resolve` |
| Tizim | `settings.update`, `maintenance.on/off`, eksport (`report.export` — nima, qaysi filtr, nechta qator) |

`audit.read` — faqat superadmin/admin; ko'rish ham audit qilinmaydi (shovqin), lekin eksport qilinadi.

### 7.4 Fayl yuklash (dalillar)

| Tekshiruv | Qoida |
|---|---|
| Ruxsat etilgan turlar | PDF, JPEG, PNG, WebP, DOCX, XLSX (allowlist). Tur **magic bytes** bo'yicha aniqlanadi; kengaytma va `Content-Type` faqat mos kelishi tekshiriladi |
| Hajm | fayl ≤ `UPLOAD_MAX_BYTES` (10 MB), bitta dalil ≤ 10 fayl, so'rov tanasi streaming bilan chegaralanadi |
| Nom | asl nom faqat metadata (sanitize, ≤ 200 belgi); diskda `uuid` nom; yo'l `UPLOAD_DIR/<yil>/<oy>/<uuid>` |
| Saqlash | `public/` dan tashqarida; berish faqat `GET /api/files/:id` orqali — ruxsat + scope tekshiruvi; `Content-Disposition: attachment` (rasm/PDF uchun `inline` + `Content-Security-Policy: sandbox`), `X-Content-Type-Options: nosniff` |
| Tozalash | rasmlarda EXIF (GPS) olib tashlanadi; DOCX/XLSX makroslar (`.docm`, `vbaProject.bin`) rad etiladi; PDF ichida JavaScript (`/JS`, `/JavaScript`) bo'lsa rad yoki karantin |
| Antivirus | `CLAMAV_HOST` bo'lsa — yuklashdan keyin skan; natija `scan_status: pending|clean|infected|skipped`. `infected` → karantin + audit + admin bildirishnomasi; komissiya `pending/skipped` faylni ogohlantirish bilan ko'radi |
| Hash | `sha256` saqlanadi — bir xil fayl turli tyutorlarda takrorlansa "soxta dalil?" anomaliya signali (KPI −10% modifikatori uchun dalil, avtomatik jazo emas) |
| O'chirish | soft-delete; fizik o'chirish davr yopilgandan keyin saqlash muddati (ochiq savol Q5) tugagach |

### 7.5 PII

| Ma'lumot | Qaror |
|---|---|
| `passport_pin` (PINFL), `passport_number` | **saqlanmaydi**. zod sxemalarida yo'q; HEMIS so'rov query'sida ishlatilsa ham logga yozilmaydi; audit redact |
| Telefon, ota-ona telefoni, manzil, geo-lokatsiya | saqlanadi (ish uchun zarur), `students.read_sensitive` ruxsati bilan ko'rinadi; eksportda alohida belgi bilan |
| Ijtimoiy toifa, nogironlik, yetimlik | sezgir — `read_sensitive`; rahbariyat dashboardida faqat agregat (son) |
| Anonim so'rovnoma | javob jadvalida talaba identifikatori **yo'q**; faqat guruh/tyutor + "bir marta" uchun `HMAC(student_id, survey_salt)` alohida jadvalda (javob bilan bog'lanmaydi). Kichik guruhlarda (< 5 javob) natija ko'rsatilmaydi |
| Loglar | foydalanuvchi ID va request ID; ism/telefon/token yo'q |
| HEMIS rasmlari | URL saqlanadi, fayl proksi qilinmaydi |

### 7.6 Middleware himoyasi (Edge, DB'siz) — karvon `middleware.ts` asosida

Tartib:
1. Skaner yo'llari (`/.env`, `/wp-admin`, `*.php`…) → probe rewrite (404 + hisoblagich).
2. `X-Request-Id` biriktirish.
3. Maintenance (§7.7).
4. Ochiq yo'llar: `/login`, `/pending`, `/api/auth/hemis/login`, `/api/auth/hemis/callback`, `/api/auth/hemis/tutor`,
   `/api/auth/login` (faqat `EMERGENCY_LOGIN_ENABLED=1`), `/survey/*` (o'z tokeni bilan), `/api/health`, `/_next/*`, statik.
5. `/api/**` o'zgartiruvchi metodlar: Origin tekshiruvi → 403 (ochiq auth POST'lari uchun ham).
6. Sessiya cookie yo'q/formati noto'g'ri: API → 401 JSON; sahifa → 302 `/login?next=`.
7. Xavfsizlik sarlavhalari (har javob): `Content-Security-Policy` (nonce, `frame-ancestors 'none'`, `form-action 'self' https://hemis.nspi.uz https://student.nspi.uz`),
   `Strict-Transport-Security` (prod), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`
   (callback URL'dagi `code` boshqa saytga Referer bilan ketmasligi uchun callback javobi `Referrer-Policy: no-referrer`),
   `Permissions-Policy` (geolocation faqat `self` — tashrif uchun).

Haqiqiy tekshiruv (sessiya DB'da, rol, scope) — faqat serverda: `requireUser()`, `requirePermission()`, `scopeWhere()`.

### 7.7 Maintenance mode

| Jihat | Qoida |
|---|---|
| Yoqish | `settings.maintenance` (DB, superadmin) yoki `MAINTENANCE_MODE=1` (env, ustun) |
| Middleware | Edge DB'ni o'qimaydi → DB holati 30 s keshlangan ichki endpoint (`/api/internal/maintenance`) orqali yoki env; tanlov B-arxitektorga (Q6) |
| Kim kiradi | superadmin (sessiyasi bor) — ishlaydi; boshqalar → 503 sahifa (`Retry-After`), API → 503 JSON `MAINTENANCE` |
| Login | faqat favqulodda/superadmin; OAuth callback superadmin bo'lmaganlar uchun `/maintenance`ga |
| Cron/sync | to'xtatiladi |
| Audit | `maintenance.on/off` |

### 7.8 Favqulodda lokal kirish (`POST /api/auth/login`)

- Faqat `superadmin` roli bor va `local_password_hash` o'rnatilgan akkauntlar (scrypt, karvon `password.ts`).
- `EMERGENCY_LOGIN_ENABLED=1` bo'lmasa endpoint 404.
- Ixtiyoriy `ADMIN_IP_ALLOWLIST`; lockout 5/15 daq; sessiya mutlaq muddati 2 soat; har kirish — audit + barcha superadminlarga bildirishnoma.
- Parol ≥ 14 belgi; birinchi kirishda almashtirish majburiy (`mustChangePassword`).

---

## 8. DB jadvallari (auth/xavfsizlik qismi, eskiz)

| Jadval | Asosiy ustunlar |
|---|---|
| `users` | id (uuid), hemis_type, hemis_id, name, login, email, phone, picture_url, department_id, status (`pending/active/blocked`), local_password_hash NULL, must_change_password, sessions_version, created_at |
| `user_identities` (Q2 ga bog'liq) | user_id, provider (`oauth_employee/oauth_student/tutor_api`), external_id, unique(provider, external_id) |
| `sessions` | id (sha256), user_id, auth_method, created_at, expires_at, last_seen_at, ip, user_agent |
| `user_roles` | §4.3 |
| `tutor_groups` | §4.3 |
| `hemis_tutor_tokens` | user_id PK, token_sealed, refresh_sealed, expires_at, updated_at |
| `integration_secrets` | key PK, sealed, hint, key_version, updated_by, updated_at |
| `audit_log` | §7.3 |
| `sync_runs`, `sync_conflicts`, `sync_rejects` | §5.5–5.6 |
| `files` | id, owner_user_id, evidence_id, original_name, mime, size, sha256, storage_path, scan_status, created_at, deleted_at |
| `security_incidents`, `ip_blocks` | karvon `incidents.ts`/`blocklist.ts` dan |

Unikal: `users(hemis_type, hemis_id)`; `user_roles(user_id, role, coalesce(faculty_id,0))` aktivlar uchun.

---

## 9. Test rejasi (minimal)

| Test | Turi |
|---|---|
| state mos emas / eskirgan / qayta ishlatilgan → rad | vitest (handler) |
| `{data:{access_token}}` va xom format ikkalasi ham ishlaydi | vitest |
| `{ok:false,description:"CAPTCHA_REQUIRED"}` → 429 `HEMIS_CAPTCHA` | vitest |
| `res.ok=false` + HTML body → `BAD_RESPONSE`, `json()` chaqirilmaydi | vitest |
| employee-list 2 ta natija → bog'lanmaydi, conflict yoziladi | vitest |
| POST retry qilinmaydi; GET 503 → 3 urinish | vitest (fake timers) |
| Yangi OAuth xodim → `pending`, rolsiz | vitest + Playwright |
| Tyutor scope: boshqa guruh talabasini ko'ra olmaydi (API 404) | vitest |
| Cookie atributlari (httpOnly, Secure, Lax), token URL'da yo'q | Playwright |
| Sir qiymati admin API javobida yo'q | vitest |
| Origin'siz POST → 403 | Playwright |
| HEMIS mock server (`HEMIS_ALLOW_HTTP=1`, port 3299) | dev/test infra |

---

## 10. Ochiq savollar

| # | Savol | Kimga |
|---|---|---|
| Q1 | NDPI HEMIS OAuth server PKCE'ni tekshiradimi? (tekshirmasa ham ishlaymiz) | integratsiya testi / direktor |
| Q2 | OAuth `/oauth/api/user.id` va Tutor API `tutor.id` bir xil identifikatormi? | integratsiya testi |
| Q3 | Tyutor↔talaba bog'lanishi: guruh orqali yetarlimi yoki `tutor_pin` kerakmi (PINFL saqlamaslik qarori bilan) | direktor / A1 (domen) |
| Q4 | Production domen (`tyutor.nspi.uz`?) — redirect URI shu asosda HEMIS'ga yoziladi | direktor / foydalanuvchi |
| Q5 | Dalil fayllarini saqlash muddati (yil? davr+N?) | direktor |
| Q6 | Maintenance holatini Edge'da qanday o'qish (env vs keshlangan endpoint) | B (backend) arxitektor |
| Q7 | Talaba OAuth clienti kerakmi yoki so'rovnoma faqat bir martalik havola/QR orqali | direktor / so'rovnoma muallifi |
