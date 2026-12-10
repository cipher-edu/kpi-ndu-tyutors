# Tyutor ERP — KOD AUDITI RO'YXATI (bandma-band, grep naqshlari bilan)

> Muallif: **S1** · Sana: 2026-12-10. Talablar: `SECURITY-REQUIREMENTS.md` (`SR-*`), tahdidlar: `THREAT-MODEL.md` (`T-*`).
> Ishlatish: loyiha ildizida (`/Users/oybek/Desktop/tyutor-erp`) buyruqlarni ishga tushiring. Har band: **naqsh → kutilgan natija → qo'lda tekshirish**.
> "Bo'sh bo'lishi kerak" — har qanday chiqish = topilma (ISSUES.md ga `I-S*`). "Ro'yxat" — har bir qatorni qo'lda ko'rib chiqing.
> Barcha naqshlar macOS/BSD va GNU `grep -E` bilan ishlaydi (Docker yo'q, lokal). `node_modules`, `.next`, `.data` chiqarib tashlanadi.

```bash
# Yordamchi (har sessiyada bir marta)
G() { grep -rnE --include='*.ts' --include='*.tsx' --include='*.mts' --include='*.mjs' --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.data "$@"; }
```

Audit tartibi: (1) sirlar → (2) auth/OAuth/sessiya → (3) RBAC/IDOR → (4) KPI yaxlitligi → (5) kirish/inyeksiya/XSS → (6) fayl → (7) HEMIS limit
→ (8) PII/log/audit → (9) so'rovnoma/AI/eksport → (10) konfiguratsiya/supply chain/Docker.

---

## 1. Sirlar va server/klient chegarasi

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-SK-01 | Qattiq yozilgan sirlar | `G -i "(client_secret|api_token|password|secret|bearer)\s*[:=]\s*['\"][A-Za-z0-9_\-\.]{12,}" src tests` | bo'sh (testlarda faqat aniq soxta: `test-…`, `fake-…`) | SR-SK-01 |
| AC-SK-01b | Repoda `.env` fayllar | `git ls-files 2>/dev/null \| grep -E '(^|/)\.env' \| grep -v '\.env\.example$'` | bo'sh | SR-SK-01 |
| AC-SK-02 | Server modullarida `server-only` yo'q | `for f in $(G -L 'server-only' src/server src/db \| grep -vE '(rbac\|constants\|redirect\|ip\|scanner\|redact\|errors\|engine/)'); do echo $f; done` | ro'yxat — Edge/toza modullardan tashqari bo'sh | SR-CF-03 |
| AC-SK-03 | Klientga sir | `G "NEXT_PUBLIC_" src` · `G -l '"use client"' src \| xargs grep -nE "process\.env\|server/(auth\|security\|hemis\|db)"` | `NEXT_PUBLIC_` da sir yo'q; client komponent server modul import qilmaydi | SR-CF-03 |
| AC-SK-04 | Integratsiya API sir qaytaradi | `G -n "sealed\|open\(" src/server/settings src/app/api` | `open()` natijasi javob obyektiga tushmaydi; faqat `hint`, `configured` | SR-SK-02 |
| AC-SK-05 | Xavfsizlikda `Math.random` | `G "Math\.random" src/server src/app/api src/middleware.ts` | faqat backoff jitter (`hemis/backoff.ts`, `jobs/queue.ts`) — token/state/ID uchun bo'sh | SR-SK-05 |
| AC-SK-06 | `plain:` fallback prod'da | `G -n "plain:" src` | faqat `secret-box.ts`; prod/worker shartiga qarang (SR-CF-02) | SR-CF-02 |

## 2. Autentifikatsiya, OAuth, sessiya

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-OA-01 | state/PKCE generatsiyasi | `G -n "state\|code_verifier\|code_challenge" src/server/auth src/app/api/auth` | `randomBytes(32)`; `S256`; `timingSafeEqual`; cookie o'chirish callback boshida | SR-OA-01,02,05 |
| AC-OA-02 | Callback'da portal mosligi | `G -n "portal" src/app/api/auth/hemis` | yo'ldagi portal === cookie portal; zod enum | SR-OA-04 |
| AC-OA-03 | redirect_uri `Host`dan | `G -n "headers\.get\(['\"](host\|x-forwarded-host)['\"]\)\|nextUrl\.(host\|origin)\|req\.url" src/server/auth src/app/api/auth` | redirect_uri yasashda bo'sh; faqat `APP_ORIGIN` + `hemisCallbackPath` | SR-OA-03 |
| AC-OA-04 | Open redirect | `G -n "redirect\(\|NextResponse\.redirect\|Location" src/app src/server` | har birida manzil — konstanta yoki `safeNextPath(...)` natijasi | SR-OA-07 |
| AC-OA-05 | Token/parol logga | `G -n "console\.(log\|info\|warn\|error)\|process\.std(out\|err)\.write" src/server/auth src/server/hemis src/app/api/auth` | ro'yxat: argumentlarda `token`, `password`, `code`, `body`, `json` yo'q | SR-OA-06, SR-AU-01 |
| AC-OA-06 | `resp.json()` status tekshiruvisiz | `G -n "\.json\(\)" src/server/hemis src/server/auth` | har biridan oldin `res.ok` va content-type tekshiruvi | SR-HM-07 |
| AC-ID-01 | Email/login bo'yicha bog'lash, `items[0]` | `G -n "items\[0\]\|\[0\]\b.*employee\|eq\(users\.(email\|login)" src/server/auth` | bo'sh (lokal login'dan tashqari) | SR-ID-01, SR-ID-06 |
| AC-ID-02 | university_id/type tekshiruvi | `G -n "university_id\|HEMIS_UNIVERSITY_ID\|universityId" src/server/auth` | bor | SR-ID-02 |
| AC-SE-01 | Token URL'da | `G -n "searchParams\.(set\|append)\(['\"](token\|access_token\|session)" src` | bo'sh | SR-SE-07 |
| AC-SE-02 | localStorage/sessionStorage | `G -n "localStorage\|sessionStorage" src` | bo'sh (yoki faqat mavzu/til, sirsiz) | SR-SE-07 |
| AC-SE-03 | Cookie bayroqlari | `G -n "cookies\(\)\.set\|\.cookies\.set\|Set-Cookie" src` | har birida `httpOnly: true`, `secure: cookieSecure()`, `sameSite`; sessiya — `sessionCookie()` orqali | SR-SE-03 |
| AC-SE-04 | Login'da rotatsiya | `G -n "createSession\(" src` | har chaqiruvda `replaceToken` (joriy cookie) beriladi | SR-SE-02 |
| AC-SE-05 | Rol/status o'zgarishida revoke | `G -n "update\(users\)\|insert\(userRoles\)\|update\(userRoles\)\|delete\(userRoles\)" src/server` | har joyda keyin `revokeAllUserSessions` | SR-SE-06 |
| AC-AU-01 | Emergency login flag | `G -n "EMERGENCY_LOGIN_ENABLED" src` | flag yo'q → 404 (route boshida) | SR-AU-05 |

## 3. RBAC, scope, IDOR

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-AZ-01 | Servis eksportlarida ruxsat | `for f in $(G -l "export async function" src/server/*/service.ts src/server/kpi/*/service.ts 2>/dev/null); do echo "== $f"; grep -nE "export async function\|requirePermission\|requireUser\|scopeWhere\|assertInScope" $f; done` | har `export async function` dan keyin `requirePermission`/`requireUser` (+ ma'lumot o'qishda `scopeWhere`/`assertInScope`) | SR-AZ-01 |
| AC-AZ-02 | Route handler sessiyasiz | `G -n "export const (GET\|POST\|PUT\|PATCH\|DELETE)" src/app/api/v1 \| grep -v "apiRoute\|publicRoute"` | bo'sh; `publicRoute` faqat `public/**` va `health` | SR-AZ-09 |
| AC-AZ-03 | `publicRoute` noto'g'ri joyda | `G -ln "publicRoute" src/app/api \| grep -vE "/api/(v1/public\|health)/"` | bo'sh | SR-AZ-09 |
| AC-AZ-04 | ID bo'yicha o'qish scope'siz | `G -n "where\(eq\([a-zA-Z]+\.id, " src/server` | ro'yxat — har birida `and(..., scopeWhere(...))` yoki keyin `assertInScope(obj)` (obj DB'dan) | SR-AZ-02,03 |
| AC-AZ-05 | Scope so'rovdan olinadi | `G -n "assertInScope\(.*(body\|params\|input\|query)\." src/server` | bo'sh — scope ustunlari DB obyektidan | SR-AZ-02 |
| AC-AZ-06 | 403 o'rniga 404 | `G -n "ForbiddenError\(" src/server \| grep -iv "feature\|period\|permission"` | ro'yxat: obyekt mavjudligi oshkor bo'lmasin | SR-AZ-03 |
| AC-AZ-07 | Fayl berish | `G -n "files" src/app/api/v1/files` | fayl → evidence → submission → `assertInScope`; `attachment`, `nosniff`, `sandbox` | SR-AZ-04, SR-UP-08 |
| AC-AZ-08 | Rol berish SoD | `G -n "canAssignRole\|canManageUser" src/server` | self-grant taqiqi (`targetUserId !== ctx.userId`), admin/chair — superadmin | SR-AZ-06 |
| AC-AZ-09 | Grant validatsiyasi | `G -n "isValidGrant\|ROLE_SCOPES" src/server/auth src/server/rbac.ts` | `loadGrants` natijasi `isValidGrant` bilan filtrlanadi | SR-AZ-07 |
| AC-AZ-10 | Middleware'ga tayanish | `G -n "x-middleware\|matcher" src` | himoya middleware'ga bog'liq emas (servisda takror) | SR-AZ-09 |

## 4. KPI yaxlitligi

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-KPI-01 | Natija jadvallariga yozish | `G -n "(insert\|update\|delete)\((kpiResults\|kpiScores\|ratingSnapshots\|ratingSnapshotRows)\)" src` | faqat `src/server/kpi/results/**` (dvigatel job'i) | SR-KPI-05 |
| AC-KPI-02 | O'zgarmas jadvallar | `G -n "(update\|delete)\((kpiReviews\|kpiSubmissionEvents\|auditLog)\)" src` | bo'sh | SR-KPI-07, SR-AL-04 |
| AC-KPI-03 | Self-review | `G -n "canReviewSubmission\|reviewer.*userId\|employeeId" src/server/kpi src/server/rbac.ts` | employee_id bo'yicha solishtirish | SR-KPI-02 |
| AC-KPI-04 | Holat o'zgarishi mashinasiz | `G -n "status: ['\"](approved\|rejected\|in_review\|returned\|submitted)['\"]" src/server` | faqat holat mashinasi moduli ichida | SR-KPI-09 |
| AC-KPI-05 | Optimistik qulf | `G -n "update\(kpi[A-Z][a-zA-Z]+\)" src/server` | har birida `eq(x.version, input.version)` + 0 qator → 409 | SR-KPI-08 |
| AC-KPI-06 | Score chegarasi | `G -n "score" src/server/kpi/**/schema*.ts src/server/kpi/**/service.ts 2>/dev/null` | zod `min(0)` + servisda `≤ criterion.max_score` | SR-KPI-06 |
| AC-KPI-07 | Ustama cap | `G -n "percent\|bonusCap" src/server/kpi/incentives` | `percent ≤ bonusCapPct`, `approvedBy ≠ tutor user` | SR-KPI-04,15 |
| AC-KPI-08 | Nashr qilingan versiya | `G -n "published" src/server/kpi/models` | published → tahrir rad | SR-KPI-12 |
| AC-KPI-09 | Dvigatel sofligi | `G -n "^import" src/server/kpi/engine \| grep -vE "from ['\"](zod\|\./\|\.\./)"` | bo'sh (`Date.now`, `Math.random`, db yo'q) · `G -n "Date\.now\|new Date\(\)\|Math\.random" src/server/kpi/engine` → bo'sh | ARCH §7.1 |

## 5. Kirish validatsiyasi, inyeksiya, XSS, CSRF

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-IN-01 | Raw SQL | `G -n "sql\.raw\|\.execute\(['\"\`]\|sql\`[^\`]*\\$\{[^}]*\+" src` | `sql\`` faqat `${}` parametrlari bilan; yagona ma'lum istisno — `db/schema/_shared.ts` `inList` (sxema konstantalari, `'` ekranlangan, foydalanuvchi kirishi emas) | SR-IN-01 |
| AC-IN-02 | Dinamik ustun/sort | `G -n "orderBy\(sql\|asc\(sql\|desc\(sql\|\[.*sort.*\]" src/server` | whitelist xaritasi orqali | SR-IN-02 |
| AC-IN-03 | zod strict / passthrough | `G -n "\.passthrough\(\)\|z\.any\(\)\|z\.unknown\(\)" src/server src/app/api` · `G -n "z\.object\(" src/server/*/schema*.ts \| grep -v strict` | `passthrough` yo'q; API kirish sxemalari `.strict()` | SR-IN-03 |
| AC-IN-04 | `any` | `G -n ":\s*any\b\|as any\b\|<any>" src` | bo'sh (ENG-STANDARDS §2) | — |
| AC-IN-05 | Body hajmi | `G -n "req\.(json\|text\|formData\|arrayBuffer)\(\)" src/app/api src/server` | bo'sh — faqat `readJson`/`parseBody`/`readBytesLimited`/upload-guard oqimi | SR-IN-04, SR-UP-02 |
| AC-XS-01 | `dangerouslySetInnerHTML` | `G -n "dangerouslySetInnerHTML" src` | bo'sh (CSP nonce'li tema skripti — yagona istisno, R) | SR-XS-01 |
| AC-XS-02 | eval/innerHTML | `G -n "\beval\(\|new Function\(\|\.innerHTML\s*=\|outerHTML\s*=\|insertAdjacentHTML" src` | bo'sh | SR-XS-04 |
| AC-XS-03 | Foydalanuvchi URL `href` | `G -n "href=\{" src/components src/app \| grep -v "href=\{['\"\`]/"` | ro'yxat: `https?:` tekshiruvi (`safeHref`) | SR-XS-02 |
| AC-CS-01 | Origin tekshiruvini o'chirish | `G -n "checkOrigin:\s*false" src` | bo'sh (yoki asoslangan izoh + Q tasdig'i) | SR-CS-01 |
| AC-CS-02 | Server Actions allowedOrigins | `grep -nE "serverActions\|allowedOrigins" next.config.ts` | `allowedOrigins` bor | SR-CS-02 |
| AC-CS-03 | GET'da mutatsiya | `for f in $(G -l "export const GET" src/app/api); do grep -nE "insert\(\|update\(\|delete\(\|enqueue" $f && echo "^^ $f"; done` | bo'sh | SR-CS-03 |
| AC-HD-01 | CORS | `G -n "Access-Control-Allow-Origin" src next.config.ts` | bo'sh yoki aniq origin, `*` yo'q | SR-HD-04 |
| AC-HD-02 | CSP | `G -n "Content-Security-Policy" src next.config.ts` | middleware'da nonce bilan; `unsafe-inline`/`unsafe-eval` script-src'da yo'q | SR-HD-01 |

## 6. Fayl yuklash

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-UP-01 | MIME klientdan | `G -n "file\.type\|\.mimetype\|content-type" src/server/upload src/server/security/upload* src/app/api/v1/kpi 2>/dev/null` | klient MIME'iga ishonilmaydi; magic bytes | SR-UP-01 |
| AC-UP-02 | Asl nom yo'lda | `G -n "path\.join\(.*(originalName\|filename\|name)\|writeFile\(.*name" src/server` | bo'sh — faqat uuid | SR-UP-07 |
| AC-UP-03 | Path traversal | `G -n "\.\./\|path\.resolve\(.*(params\|body\|input)" src/server` | bo'sh; `UPLOAD_DIR` ostida ekanligi `startsWith` bilan tekshiriladi | SR-UP-07 |
| AC-UP-04 | `public/` ga yozish | `G -n "['\"]public/\|/public/uploads" src` | bo'sh | SR-UP-07 |
| AC-UP-05 | EXIF/qayta kodlash | `G -n -i "exif\|gps\|reencode\|stripMetadata" src/server` | rasm oqimida bor | SR-UP-05 |
| AC-UP-06 | ZIP chegaralari | `G -n -i "zip\|centralDirectory\|vbaProject\|uncompressed" src/server` | yozuvlar soni, jami hajm, nisbat, `..` tekshiruvi | SR-UP-03,06 |
| AC-UP-07 | PDF aktiv kontent | `G -n "/JavaScript\|/JS\b\|/Launch\|/EmbeddedFile" src/server` | rad qoidasi bor | SR-UP-06 |
| AC-UP-08 | Berish sarlavhalari | `G -n "Content-Disposition" src` | `attachment` + `filename*=` (RFC 5987), `nosniff`, `sandbox` | SR-UP-08 |

## 7. HEMIS limit va integratsiya

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-HM-01 | HEMIS'ga to'g'ridan-to'g'ri `fetch` | `G -n "fetch\(" src \| grep -v "src/server/hemis/"` · `G -n "nspi\.uz\|hemis\.uz\|HEMIS_.*URL" src \| grep -v "src/server/hemis/\|constants\|middleware"` | bo'sh (tashqi `fetch` faqat `hemis/http.ts`, AI/Telegram — o'z modulida) | SR-CF-05 |
| AC-HM-02 | Sahifa/servis HEMIS chaqiradi | `G -ln "from ['\"].*server/hemis" src \| grep -vE "src/server/(auth\|sync\|settings\|visits\|hemis)/\|src/app/api/auth/"` | bo'sh (ARCH §3.1 import qoidasi) | SR-HM-05 |
| AC-HM-03 | Limitatorsiz chaqiruv | `G -n "export async function" src/server/hemis/*.ts` | har biri `hemisFetch` orqali | SR-HM-02 |
| AC-HM-04 | Retry siyosati | `G -n -i "retry\|attempt\|backoff" src/server/hemis` | POST retry yo'q; 4xx retry yo'q; jitter; max 5 | SR-HM-03 |
| AC-HM-05 | Redirect kuzatish | `G -n "redirect:" src/server/hemis` | `redirect: "manual"` (yoki `error`) | SR-HM-01 |
| AC-HM-06 | Base URL DB'dan | `G -n "base_url\|baseUrl" src/server/hemis src/server/settings` | host env allowlist bilan tekshiriladi | SR-HM-01, SR-SK-06 |
| AC-HM-07 | Rate-limit atomarligi | `sed -n '1,80p' src/server/security/rate-limit.ts` | tekshirish+yozish bitta tranzaksiya/lock | SR-RL-01 |
| AC-HM-08 | Global login byudjeti | `G -n -i "global.*fail\|tutor_login_fail:global\|loginBudget" src/server` | bor | SR-RL-04 |
| AC-HM-09 | Ichki limit xotirada (jarayonlararo emas) | `G -n "new Map\(\|setTimeout\(\|setInterval\(" src/server/hemis src/server/security` | ro'yxat: limit/counter xotirada saqlanmaydi | SR-HM-02 |

## 8. PII, log, audit

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-PII-01 | passport/PINFL saqlash | `G -n -i "passport_(pin\|number)\|passportPin\|pinfl[^_H]" src/db src/server \| grep -viE "hash\|redact\|sanitize\|normalize\|matches"` | bo'sh | SR-PII-01 |
| AC-PII-02 | Shifrlanmagan sezgir ustun | `G -n "text\(['\"](phone\|parent_phone\|address\|current_address)['\"]\)\|geo\(['\"]geo_" src/db/schema` | talabalar uchun faqat `*_enc`; geo — qaror bo'yicha (I-S08) | SR-PII-02 |
| AC-PII-03 | DTO'da sezgir maydon ruxsatsiz | `G -n "phoneEnc\|parentPhoneEnc\|currentAddressEnc\|geoLat\|disability\|orphan" src/server/students src/server/monitoring src/server/reports` | har biri `students.read_sensitive` shartida va audit bilan | SR-PII-03,04 |
| AC-LG-01 | Log'da obyekt to'liq | `G -n "console\.(log\|error)\((.*(req\|body\|user\|student\|json\|err)\b)" src/server src/app/api` | bo'sh — faqat `logServerError` (redact) | SR-LG-01 |
| AC-LG-02 | Xato matnida qiymat | `G -n "throw new .*Error\(\`[^\`]*\\$\{" src/server` | ro'yxat: interpolyatsiyada sir/PII yo'q | SR-ER-03 |
| AC-AL-01 | Majburiy audit hodisalari | `G -n "audit\(\|writeAudit\|logAudit" src/server \| awk -F: '{print $1}' \| sort \| uniq -c` | SR-AL-01 ro'yxatidagi har domen servisida bor | SR-AL-01 |
| AC-AL-02 | Server Action servisni chetlab | `G -l "\"use server\"" src/app src/components \| xargs grep -nE "from ['\"].*db/(client\|schema)"` | bo'sh — Server Action faqat `server/<domain>` servisini chaqiradi | SR-AL-05 |
| AC-AL-03 | `app/**` → `db/*` | `G -n "from ['\"](@/\|\.\./)+db/" src/app src/components` | bo'sh | ARCH §3.1 |
| AC-AL-04 | Redact PII kalitlari | `grep -nE "SENSITIVE" src/server/security/redact.ts` | `phone\|address\|geo\|parent\|disab\|orphan\|social` qo'shilgan | SR-AL-08 |

## 9. So'rovnoma, AI, eksport

| ID | Tekshiruv | Naqsh | Kutilgan | SR |
|---|---|---|---|---|
| AC-SV-01 | Response'da bog'lovchi ustun | `grep -nE "ballot\|created_at\|createdAt\|ip\b\|user_?agent\|user_?id" src/db/schema/surveys.ts` | `survey_responses` ta'rifida bo'sh | SR-SV-08 |
| AC-SV-02 | Javoblar audit/log/AI'ga | `G -n "answers" src/server \| grep -iE "audit\|log\|ai/"` | bo'sh | SR-SV-12 |
| AC-SV-03 | Ballot va response bitta tranzaksiyada | `G -n "insert\(surveyBallots\)\|insert\(surveyResponses\)" src/server/surveys` | ajratilgan yozish (SR-SV-10) | SR-SV-10 |
| AC-SV-04 | min_responses | `G -n "minResponses\|min_responses\|minShare" src/server/surveys src/server/kpi` | natija/ball berishdan oldin tekshiriladi | SR-SV-07 |
| AC-AI-01 | AI promptga PII | `G -n "fullName\|full_name\|phone\|address\|studentIdNumber\|hemisId" src/server/ai` | bo'sh | SR-AI-02 |
| AC-AI-02 | AI matni HTML sifatida | `G -n "ai.*(markdown\|html)\|remark\|marked\(" src` | bo'sh | SR-AI-05 |
| AC-EX-01 | CSV formula injection | `G -n "csv\|xlsx" src/server/reports src/server/http \| head -50` | qiymatlar `= + - @ \t \r` bilan boshlansa `'` qo'shiladi | SR-EX-02 |

## 10. Konfiguratsiya, supply chain, Docker (prod server — O1)

| ID | Tekshiruv | Buyruq | Kutilgan | SR |
|---|---|---|---|---|
| AC-CF-01 | Env sxemasi | `G -n "APP_ORIGIN\|SECRET_BOX_KEY\|PII_HASH_KEY\|SURVEY_HMAC_KEY" src/server` | start'da zod bilan majburiy (prod) | SR-CF-01 |
| AC-CF-02 | `TRUST_PROXY` | `G -n "TRUST_PROXY" src` | prod'da majburiy tekshiruv | SR-RL-06 |
| AC-SC-01 | Lockfile va skriptlar | `test -f package-lock.json && grep -n '"allowScripts"' -A6 package.json` | lockfile bor; allowScripts minimal | SR-SC-01,02 |
| AC-SC-02 | Yangi bog'liqliklar | `git diff --stat HEAD -- package.json package-lock.json` (direktor commit'lari orasida) | har yangi paket — DECISIONS/ruxsat | SR-SC-03 |
| AC-SC-03 | Zaifliklar | `npm audit --omit=dev --audit-level=high` (tarmoq kerak — direktor/O1 ishga tushiradi) | 0 high/critical | SR-SC-04 |
| AC-OPS-01 | Dockerfile | `grep -nE "^FROM\|^USER\|npm (ci\|install)\|COPY \.env\|ARG .*(SECRET\|TOKEN\|KEY)" Dockerfile*` | `FROM …@sha256:`, `USER node`, `npm ci`, `.env` COPY yo'q, sir ARG yo'q | SR-SC-05, SR-OPS-01, SR-SK-08 |
| AC-OPS-02 | compose | `grep -nE "privileged\|docker\.sock\|ports:\|read_only\|cap_drop\|user:\|5432" docker-compose*.y*ml` | privileged/sock yo'q; ports faqat `127.0.0.1:`/nginx; 5432 tashqariga yo'q | SR-OPS-01..04 |
| AC-OPS-03 | `.dockerignore` | `cat .dockerignore` | `.env*`, `.data`, `.git`, `uploads`, `tests` | SR-SC-06 |
| AC-OPS-04 | Prod konteyner (serverda) | `docker inspect <app> --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.Privileged}} {{.HostConfig.CapDrop}}'` | `node true false [ALL]` | SR-OPS-01 |
| AC-OPS-05 | XFF soxtalash (serverda) | `curl -s -H 'X-Forwarded-For: 6.6.6.6' https://<domen>/api/health` → audit/log IP | haqiqiy mijoz IP | SR-RL-06 |
| AC-OPS-06 | Sarlavhalar (serverda) | `curl -sI https://<domen>/login \| grep -iE "strict-transport\|content-security\|x-frame\|nosniff\|set-cookie\|server:"` | HSTS, CSP, DENY, nosniff, `__Host-`, versiyasiz `server` | SR-HD-01..03 |

---

## Audit hisoboti shabloni (S1 har auditda ISSUES.md ga)
`| I-Snn | jiddiylik | fayl:qator | tavsif (+AC/SR ID) | egasi | ochiq |` — jiddiylik: **blocker** (M talab buzilgan, PII/sir/ball manipulyatsiyasi ochiq),
**high** (ekspluatatsiya qilinadigan, lekin cheklangan), **medium** (chuqur himoya yetishmaydi), **low** (gigiyena).
