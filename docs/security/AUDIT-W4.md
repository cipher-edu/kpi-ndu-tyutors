# Xavfsizlik auditi — W4 (QA/security)

Sana: 2026-12-11. Usul: kodni o'qish (OWASP Top 10 2021) + ishlayotgan dev serverga qarshi E2E (`tests/e2e/**`).
Qamrov: `src/middleware.ts`, `src/server/auth/**`, `src/server/http/**`, `src/app/api/v1/**`, `src/app/api/dev/**`,
Server Actions (`src/app/(app)/**/actions.ts`, `src/app/s/[token]/actions.ts`), `next.config.ts`.

## Xulosa

Kritik yoki yuqori jiddiylikdagi topilma **yo'q**. Arxitektura to'g'ri qurilgan: har bir mutatsiyada ruxsat servis
qatlamida (`requirePermission` / `need`), scope — `getStudent`/`getTutor`/`loadVisit` va hokazolarda (begona obyekt → 404),
Origin tekshiruvi ikki qatlamda, sessiya tokeni DB'da faqat sha256, PII (PINFL) faqat HMAC.
Bitta kichik kamchilik tuzatildi (S-W4-03). Qolganlari — past/o'rta, hujjatlashtirildi.
**Yangilanish (2026-12-11, yopish):** S-W4-01, S-W4-02, S-W4-04, S-W4-05 tuzatildi — har biri pastda "Tuzatish" bandi bilan; ochiq topilma qolmadi.

| ID | Jiddiylik | OWASP | Joy | Holat |
|---|---|---|---|---|
| S-W4-01 | O'rta | A05 | `src/middleware.ts`, `src/server/security/headers.ts`, `next.config.ts` | **tuzatildi** — nonce'li CSP (I-W402) |
| S-W4-02 | Past | A01/A05 | `src/app/(app)/students/[id]/layout.tsx`, `src/app/(app)/tutors/[id]/layout.tsx` | **tuzatildi** — HTTP 404 (I-W401) |
| S-W4-03 | Past | A05 | `src/middleware.ts:69-76` | **tuzatildi** |
| S-W4-04 | Past | A04 | `src/app/api/v1/kpi/submissions/[id]/files/route.ts`, `src/server/http/validation.ts` | **tuzatildi** — 413 formData'dan oldin (I-W403) |
| S-W4-05 | Past | A05 | `src/instrumentation.ts`, `src/server/security/startup.ts` | **tuzatildi** — prod fail-fast (I-W404) |
| S-W4-06 | Info | A07 | `src/app/api/dev/**`, `src/server/auth/dev-login.ts:31-37` | tasdiqlandi (prod'da 404) |
| S-W4-07 | Info | A01 | Server Actions | tasdiqlandi |

## Topilmalar

### S-W4-01 · O'rta · Content-Security-Policy yo'q
`src/middleware.ts:12` da `TODO(B2, Sprint 3): CSP nonce` qolgan; `next.config.ts` va middleware CSP bermaydi.
XSS bo'lsa (React avtomatik ekranlaydi, `dangerouslySetInnerHTML` yo'q bo'lsa xavf kam) uni cheklovchi ikkinchi qatlam yo'q.
**Tavsiya:** middleware'da nonce'li CSP: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline';
img-src 'self' data: https://hemis.nspi.uz; form-action 'self' https://hemis.nspi.uz https://student.nspi.uz; frame-ancestors 'none';
base-uri 'self'; object-src 'none'`. Avval `Content-Security-Policy-Report-Only` bilan bir hafta. Katta o'zgarish (Next nonce integratsiyasi) — B2 egasi.
**Tuzatish (2026-12-11):** `src/server/security/headers.ts` — `generateNonce()` (16 bayt CSPRNG, base64), `buildCsp(nonce, { dev })`:
`default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:;
connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`. Faqat `NODE_ENV=development` da
`script-src` ga `'unsafe-eval'` va `connect-src` ga `ws:` (HMR). Middleware har so'rovga nonce yaratadi: javobda `Content-Security-Policy`,
so'rovda `x-nonce` + `Content-Security-Policy` (Next freymvork skriptlariga nonce'ni shundan qo'yadi; mijoz yuborgan qiymat almashtiriladi).
Root layout `cspNonce()` (`src/server/security/nonce.ts`) o'qiydi — butun ilova dinamik render (statik HTML nonce'siz bo'lardi).
HEMIS rasmlari `img-src` ga qo'shilmadi: `Avatar` faqat ichki yo'lni ko'rsatadi; HEMIS OAuth — `<a href>` navigatsiya (form-action ta'sir qilmaydi).
`next.config.ts` endi `staticSecurityHeaders()` ni import qiladi (S-W4-03 qoldig'i yopildi; CSP u yerda yo'q — ikki CSP kesishib nonce'ni buzardi).
Darhol enforce (Report-Only bosqichisiz): Playwright `tests/e2e/csp.spec.ts` — superadmin/dekan/tyutor/rahbariyat/komissiya raisi sahifalari,
`/login`, `/s/[token]`, OAuth start: `securitypolicyviolation` va konsol "Content Security Policy" — 0; server HTML'idagi barcha `<script>` nonce'li.
Detektor tekshirildi: inline `onclick` → `script-src-attr` buzilishi qayd etiladi va bloklanadi. Unit: `tests/unit/security/w4-closure.test.ts`.

### S-W4-02 · Past · Scope 404 sahifasi HTTP 200 bilan qaytadi
`/students/[id]` va `/tutors/[id]` da `loading.tsx` bor — Next oqim (streaming) boshlab yuborgani uchun `notFound()` HTTP status'ni
o'zgartira olmaydi: begona fakultet talabasi/tyutori uchun **status 200**, kontent — "topilmadi" (RSC'da `NEXT_HTTP_ERROR_FALLBACK;404`,
`<meta name="robots" content="noindex">`). Ma'lumot oqmaydi (tekshirildi: talaba F.I.O. HTML'da yo'q). API (`/api/v1/students/:id`) to'g'ri 404.
Xavf: monitoring/WAF va avtomatik testlar 404'ni ko'rmaydi; ID mavjudligini status bo'yicha aniqlab bo'lmaydi (bu ijobiy).
**Tavsiya:** scope tekshiruvini `loading.tsx` dan oldin bajarish (masalan, `layout.tsx` yoki oqimsiz `page` qismiga ko'chirish) yoki
qabul qilish va hujjatlash. E2E `expectNotFound()` ikkala holatni ham qabul qiladi. ISSUES: I-W401.
**Tuzatish (2026-12-11):** scope tekshiruvi `loading.tsx` Suspense'idan YUQORIDAGI segment layout'iga ko'chirildi:
`students/[id]/layout.tsx` → `studentVisible()` (`src/server/students/registry.ts`), `tutors/[id]/layout.tsx` → `tutorVisible()`
(`src/server/org/tutors.ts`) — yengil `select 1` + scope sharti; yo'q/begona → `notFound()` oqim boshlanmasdan. `tutors/loading.tsx`
`tutors/(list)/` route guruhiga ko'chirildi (aks holda u `[id]` ni ham o'rab, oqimni layout'dan oldin boshlardi). Sahifalar o'z tekshiruvini
saqlaydi (chuqur himoya), skeleton (`[id]/loading.tsx`) qoladi. curl (dev): dekan — begona tyutor/talaba **404**, o'z fakulteti tyutori 200,
`/students/not-a-uuid` va nol-UUID 404; tyutor — begona talaba 404. Boshqa `[id]` sahifalar (`/kpi/periods|models|surveys/[id]`) — allaqachon 404.
E2E `expectNotFound()` endi faqat 404 qabul qiladi; yangi `scope.spec.ts` testi (talaba kartochkasini ochmaydi — HEMIS so'rovi yo'q).

### S-W4-03 · Past · Middleware Permissions-Policy next.config bilan mos emas edi — TUZATILDI
Middleware `Permissions-Policy: geolocation=(self), camera=(), microphone=()` qo'yar, `next.config.ts` esa `payment=(), usb=()` ham
qo'shardi; middleware o'tgan javoblarda (barcha sahifa/API) ustun turgani uchun `payment`/`usb` cheklovi tushib qolardi.
**Tuzatish:** `src/server/security/headers.ts` (yagona manba: X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy,
`Cross-Origin-Opener-Policy: same-origin`, HSTS qiymati); middleware shundan foydalanadi. Test: `tests/unit/security/w4-hardening.test.ts`.
Jonli tekshiruv: `/login` javobida `permissions-policy: camera=(), microphone=(), geolocation=(self), payment=(), usb=()`, `cross-origin-opener-policy: same-origin`.
Eslatma: `next.config.ts` ham shu modulni import qilsin (dev server qayta ishga tushadi — keyingi deployda, B2).

### S-W4-04 · Past · Dalil yuklash: hajm tekshiruvidan oldin butun tana xotiraga o'qiladi
`files/route.ts:11` `await req.formData()` — butun multipart tana buferlanadi, 10 MB chegarasi (`uploadEvidenceFile`, `src/server/kpi/files.ts:69`)
keyin tekshiriladi. Prod'da `deploy/nginx/tyutor.conf:65` `client_max_body_size 12m` cheklaydi, Node to'g'ridan ochiq bo'lsa — xotira DoS.
**Tavsiya:** `formData()` dan oldin `Content-Length` > `uploadMaxBytes() + 64 KB` → 413.
**Tuzatish (2026-12-11):** `readFormDataLimited(req, uploadMaxBytes() + MULTIPART_OVERHEAD)` (`src/server/http/validation.ts`): multipart emas → 415;
`Content-Length` chegaradan katta → 413 (tana o'qilmaydi); sarlavhasiz/chunked — `TransformStream` sanagichi chegarada oqimni uzadi → 413;
buzuq multipart → 400. Qo'shimcha topilma: middleware borligida Next so'rov tanasini `middlewareClientMaxBodySize` (standart 10 MiB) gacha
buferlaydi va ortig'ini **jim kesadi** — 10 MiB fayl + multipart sarlavhasi kesilib 400 berardi; `next.config.ts`
`experimental.middlewareClientMaxBodySize = 11 MiB`. curl (dev, soxta submission id, yozuv yo'q): 11 MB → 413 (CL ham, chunked ham),
30 MB chunked → 413, 10 MiB → servisga yetadi (403 — ruxsat), JSON → 415.

### S-W4-05 · Past · `APP_ORIGIN` bo'lmasa Origin tekshiruvi so'rov URL'iga qaytadi
`expectedOrigin()` / `appOrigin()` `APP_ORIGIN` yo'q bo'lsa so'rovning o'z origin'ini kutadi (Host sarlavhasidan). Brauzer CSRF'iga qarshi
baribir ishlaydi (Origin ≠ Host), lekin prod'da noto'g'ri konfiguratsiya jim o'tadi.
**Tavsiya:** `NODE_ENV=production` da `APP_ORIGIN` yo'q bo'lsa start'da xato (instrumentation) — fail-closed.
**Tuzatish (2026-12-11):** `src/server/security/startup.ts` — `checkStartupConfig(env)` (sof) + `enforceStartupConfig()`; `src/instrumentation.ts`
(Node runtime) start'da chaqiradi. Production: `APP_ORIGIN` yo'q / URL emas / http(s) emas / yo'l-query bor → `{"level":"fatal","event":"startup.config"}`
log va `process.exit(1)`; http (https emas) → ogohlantirish. Development/test → faqat `warn`. Unit testlar: `w4-closure.test.ts`.

### S-W4-06 · Info · Dev route'lar — tasdiqlandi
- `/api/dev/login-as`: `devLoginAllowed` — `NODE_ENV=development` **va** `DEV_LOGIN=true` **va** `x-dev-token` = `DEV_SYNC_TOKEN` (≥24, `timingSafeEqual`), aks holda 404.
- `/api/dev/sync`: `NODE_ENV=development` + `DEV_INPROC_SYNC=true` + token, aks holda 404.
- Middleware ularni ochiq yo'l deb faqat development'da hisoblaydi (`src/middleware.ts:48`); prod'da sessiyasiz → 401, sessiya bilan → route 404.
- `dev:` loginli sessiyalar prod'da bekor (`session.ts:143`). `/dev/ui` prod'da `notFound()`.
- Yangi unit testlar prod'da 404/401 ni tasdiqlaydi.

### S-W4-07 · Info · RBAC/scope, CSRF, validatsiya, SQL, sirlar, PII — tasdiqlandi
- **RBAC:** barcha `/api/v1` mutatsiyalari va Server Actions servisda ruxsat tekshiradi (users/roles: `assertManageable`; visits: `assertEditable` — faqat o'z, 24 soat; KPI flags: ikki kishi qoidasi; contest/periods/models/surveys/incentives: `need()`). `requirePageUser()` (ruxsatsiz) ishlatilgan action'larda (`transitionPeriodAction`, `saveScoreAction`) tekshiruv servisda.
- **Scope (E2E bilan tasdiqlandi):** dekan begona fakultet talabasi/tyutori — API 404, sahifa "topilmadi"; tyutor begona talaba — API 404.
- **CSRF:** `/api/**` mutatsiyalarida middleware + `route()` Origin/Referer tekshiruvi; Server Actions — Next o'rnatilgan Origin↔Host tekshiruvi; dev-login — GET + maxsus sarlavha. E2E: begona Origin bilan POST → 403.
- **Validatsiya:** body — `parseBody(zod, maxBytes)`, ro'yxat — `parseListQuery` whitelist sort; Server Actions — zod/servis `unknown` kirishlari.
- **SQL injection:** `sql.raw` faqat konstantalar bilan (jadval aliaslari, sxema ustun nomlari, enum qiymatlari); foydalanuvchi qiymatlari doim parametr.
- **Sirlar:** sessiya tokeni faqat cookie'da (DB'da sha256); xato loglari `redactSecrets`, yo'l loglari `safePath`; integratsiya sirlari `secret-box`.
- **PII:** PINFL faqat HMAC (`pinfl_hash`), `passport_*` ustunlari yo'q, sync sxemasi PII'ni `strip` qiladi; telefon/manzil shifrlangan, alohida `contact` endpoint (`students.read_sensitive`, audit).
- **Rate-limit:** OAuth (IP), tyutor login (IP/login/global), emergency login (IP + hisob qulfi + IP allowlist + flag), eksport (20/soat), ommaviy so'rovnoma (IP).
- **Cookie:** `httpOnly`, `SameSite=Lax`, `Secure` (faqat `COOKIE_SECURE=0` o'chiradi), prod'da `__Host-` prefiksi, idle 8 soat / mutlaq 7 kun, login'da rotatsiya.
- **Open redirect:** `safeNextPath` — `//`, sxema, backslash, boshqaruv belgilari, `/api`, `/login` rad.
- **CSV injection:** E2E eksport tekshiruvida formula bilan boshlanadigan katak topilmadi.
