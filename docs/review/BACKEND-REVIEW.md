# Backend review — Staff Backend Engineer (readability + security)

Sana: 2026-12-11 · Qamrov: `src/server/**`, `src/db/**`, `src/app/api/**`, `src/middleware.ts`, `tests/**`
Rejim: faqat o'qish (kod o'zgartirilmadi). Foydalanuvchi qarori: prod domen chetda, hamma narsa **local `http://127.0.0.1:3200`** da ishlashi kerak.
Egalar: **B1** — DB/sxema/migratsiya/sinxron/loyiha konfiglari; **B2** — auth/sessiya/RBAC/HEMIS client/middleware/security; **B3** — http qatlami, domen servislari, jobs, monitoring, KPI.

---

## 0. Xulosa (TL;DR)

**Hukm: qabul qilinmaydi.** DoD §7 bajarilmagan: typecheck qizil, vitest qizil, BRIEF qoida 5 (HEMIS login himoyasi) hali to'liq emas,
local rejimning asosiy yo'li (127.0.0.1 da kirish) buzuq. Arxitektura poydevori yaxshi (Origin/CSRF, PKCE, sessiya xeshlash,
jarayonlararo HEMIS limitatori, sync qulfi, idempotent upsert, scope'dan tashqari → 404). Muammolar tafsilotda:
xavfsizlikka oid "oxirgi 10%" (atomarlik, fail-closed, tranzaksiya + audit), vaqt mintaqasi, kontrakt ziddiyatlari va test bo'shliqlari.

| Darvoza | Natija | Talab |
|---|---|---|
| `npm run typecheck` | **QIZIL** — 34 xato (UsersView.tsx 30, settings/users page 2, dev/settings page 2) | 0 |
| `npm run lint` | yashil (0 xato, 1 ogohlantirish `postcss.config.mjs`) | 0 xato, 0 ogohlantirish |
| `npx vitest run` | **QIZIL** — 251/253; 2 ta yiqilgan (quyida BR-03) | 100%, flaky 0 |
| PGlite to'qnashuvi | testlar to'qnashmadi ("PGlite failed to initialize" chiqmadi) — testlar xotiradagi PGlite ishlatadi | himoya kodda majburiy bo'lsin (BR-14) |
| E2E | `tests/e2e/` mavjud emas | login → dalil → baholash → reyting smoke |

Topilmalar soni: **blocker 6 · major 14 · minor 13** (BR-01 va BR-04 review paytida B2 tomonidan qisman/kodda tuzatilmoqda — qabul testlari bilan yopiladi).

---

## 1. Tekshiruv buyruqlari va natijalar (2026-12-10 23:59 Toshkent)

```
$ npm run typecheck   → exit 1, 34 × error TS
  src/app/(app)/settings/users/page.tsx(16,49) TS2554 Expected 1 arguments, but got 0
  src/app/(app)/settings/users/page.tsx(28,11) TS2740 '{ items: UserDto[]; total }' is missing ... from 'UserDto[]'
  src/app/dev/settings/[page]/page.tsx(58,51), (64,9) — xuddi shunday
  src/components/settings/UsersView.tsx — fullName/department/authMethod/version/identities yo'q (UserDto),
     approveIdentity yo'q, RoleDto.faculties/validUntil yo'q, AddRoleInput.version yo'q
$ npm run lint        → exit 0, 1 warning (import/no-anonymous-default-export, postcss.config.mjs:1)
$ npx vitest run      → 24 fayl, 253 test: 251 passed, 2 failed (20.1 s)
  × tests/unit/hemis/http-mock.test.ts:88  expected 9 to be ≤ 8   (mock maxRps)
  × tests/unit/sync/sync-fake.test.ts:187  violates check constraint "tutor_students_valid_chk"
     (valid_from=2026-12-11 [Toshkent, app], valid_to=2026-12-10 [`current_date`, UTC, test])
```

PGlite: barcha DB testlari `new PGlite()` (xotira) + `vi.mock("@/db/client")` — dev server ochgan `.data/pglite` ga tegmaydi.
Lekin bu faqat **kelishuv**: yangi test `vi.mock` ni unutsa, `src/db/client.ts:25` `.data/pglite` ni ikkinchi jarayondan ochadi (BR-14).

---

## 2. Topilmalar

Format: `ID · severity · fayl:qator · muammo · aniq tuzatish · egasi`. Mavjud ISSUES ID'lari qavsda.

### 2.1 Blocker

**BR-01 · blocker · `src/middleware.ts:96`, `:99`, `:119-122` · (I-D01) · B2 — review paytida QISMAN tuzatildi**
> Holat (2026-12-11, qayta o'qildi): B2 parallel ravishda `redirectUrl(req, path)` (APP_ORIGIN asosida) qo'shdi — login/maintenance redirecti endi to'g'ri.
> Qolgan: (1) `originAllowed(req.headers, req.url)` (`:99`) — APP_ORIGIN yo'q bo'lsa hali `req.url` (localhost); (2) kanonik host 308 yo'q;
> (3) APP_ORIGIN start'da majburiy emas; (4) T1 testi yo'q. Shu 4 band yopilmaguncha blocker.

Asl muammo (review boshida): Muammo: redirect `req.nextUrl.clone()` dan yasaladi; Next dev `nextUrl` host'ini `localhost` ga normallashtiradi →
`curl -I http://127.0.0.1:3200/` → `location: http://localhost:3200/login`. Foydalanuvchi 127.0.0.1 da ochadi, `localhost` ga tushadi:
cookie (host-only) va `te_oauth` state boshqa host'da qoladi → OAuth `error=state`, sessiya "yo'qoladi". Bu local rejimning asosiy yo'lini buzadi.
Shuningdek `originAllowed(req.headers, req.url)` (`:84`) APP_ORIGIN yo'q bo'lsa `req.url` (localhost) bilan solishtiradi → 127.0.0.1 dan POST 403.
Tuzatish:
```ts
// src/middleware.ts — Edge-xavfsiz, APP_ORIGIN yagona manba
function appBase(req: NextRequest): string {
  return appOrigin() ?? `${req.nextUrl.protocol}//${req.headers.get("host")}`; // appOrigin() — server/security/ip.ts
}
const toApp = (req: NextRequest, path: string) => new URL(path, appBase(req));
// maintenance: NextResponse.redirect(toApp(req, MAINTENANCE_PATH))
// login:      const u = toApp(req, LOGIN_PATH); if (next !== "/") u.searchParams.set("next", next);
```
+ kanonik host: `Host` ≠ APP_ORIGIN host bo'lsa (masalan `localhost:3200`) → `308` APP_ORIGIN'ga (GET/HEAD), API'da 421/400.
+ `APP_ORIGIN` start'da majburiy (env zod, D-66 bilan bir joyda) — fallback faqat test.
Test (avval qizil): `APP_ORIGIN=http://127.0.0.1:3200`, so'rov `http://localhost:3200/tutors?x=1` cookie'siz →
`location === "http://127.0.0.1:3200/login?next=%2Ftutors%3Fx%3D1"`; maintenance ham; `Host: localhost:3200` → 308 `http://127.0.0.1:3200/...`.

**BR-02 · blocker · `src/server/org/users.ts:37-50,130` ↔ `src/components/settings/UsersView.tsx`, `src/app/(app)/settings/users/page.tsx:16,28`, `src/app/dev/settings/[page]/page.tsx:58,64` · B3 (kontrakt) + F3**
Muammo: B3 `listUsers` `{items,total}` qaytaradi va `ListQuery` talab qiladi; UI massiv kutadi va `UserDto` da yo'q maydonlarni
(`fullName, department, authMethod, version, identities`, `RoleDto.faculties/validUntil`, `approveIdentity` amali, `AddRoleInput.version`) ishlatadi.
Kontrakt `docs/API.md` da yagona bo'lmagani uchun ikki tomon parallel "taxmin" qilgan. DoD buzilgan (typecheck qizil).
Tuzatish: (1) `docs/API.md` da `UserDto`/`RoleDto` yagona shakli (B3 egasi) — UI faqat shundan; (2) `name` (fullName emas), `version` o'rniga
`updatedAt` (optimistik qulf servisda shunday); identities — `getUser` dan; `approveIdentity` kerak bo'lsa — B3 servis + route + test;
(3) `src/server/org/index.ts` dan DTO tiplari eksport, UI `import type` bilan (qo'lda takrorlash taqiq). Qabul: `npm run typecheck` 0.

**BR-03 · blocker · `tests/unit/sync/sync-fake.test.ts:187`, `tests/unit/hemis/http-mock.test.ts:82-89` · B1, B2**
(a) sync-fake: test `valid_to = current_date` (PGlite sessiyasi UTC) yozadi, ilova esa `tashkentDate()` (Asia/Tashkent) — har kuni
**00:00–05:00 Toshkent** (UTC 19:00–24:00) test qizil. Bu aynan tungi to'liq sinxron oynasi (02:00–05:00, D-49) — ilova kodida ham shunday
aralashma paydo bo'lsa prod'da shu oynada CHECK buziladi (BR-15).
Tuzatish (B1): testda `validTo: tashkentDate(now)` (ilova bilan bir manba), `vi.setSystemTime` bilan 3 nuqta: 23:59, 00:01, 04:59 Toshkent.
(b) http-mock: limitator ruxsatni **grant** vaqtida beradi, mock esa **kelish** vaqtini o'lchaydi; `maxConcurrency: 8` da tarmoq/log jitter
1 s oynaga 9 ta kelishni sig'diradi → flaky (Standart §3: "Flaky test — bug"). HEMIS chegarasi 10, shuning uchun prod xavfi past, lekin test noto'g'ri narsani o'lchaydi.
Tuzatish (B2): testni `maxConcurrency: 1` (prod standarti) bilan va grant vaqtlarini (`lease.startAt`) tekshiradigan qilib yozish;
agar `HEMIS_MAX_CONCURRENCY > 1` qo'llab-quvvatlansa — `intervalMs` zaxirasini `1000/maxRps * 1.15` ga ko'tarish va mock assert'ini `≤ maxRps + 1` emas, `≤ 9` (HEMIS 10 dan pastda) qilish.
Qabul: `for i in 1..20: npx vitest run tests/unit/hemis tests/unit/sync` — 20/20 yashil.

**BR-04 · blocker · `src/server/security/rate-limit.ts`, `src/server/auth/flows.ts:289-335` · (I-S01, I-S02, I-36, D-60) · B2 — review paytida kod qo'shildi, qabul kutilmoqda**
> Holat (2026-12-11, qayta o'qildi): B2 parallel ravishda advisory-lock'li `hitRateLimit`, `reserveTutorLoginAttempt`/`settleTutorLogin`,
> `tutorLoginFailGlobal {10 daq, 6}`, `pauseTutorLogin` (CAPTCHA → 15 daq) qo'shdi — yo'nalish quyidagi tuzatish bilan mos.
> Qabul sharti: pastdagi 3 parallel test yashil + `tutorLoginBlocked`/`recordTutorLoginFailure` (eski, atomar bo'lmagan API) o'chirilsin yoki faqat rezervatsiya orqali ishlasin
> (ikki yo'l — kelajakda noto'g'risini chaqirish xavfi). Testlar yashil bo'lguncha blocker.

Asl muammo (review boshida): Muammo: BRIEF qoida 5 ("buzilsa QA bloklaydi") hali bajarilmagan: (1) `checkRateLimit` (COUNT) va INSERT alohida, lock yo'q → parallel 20–50
noto'g'ri parol bir vaqtda o'tadi; (2) xato HEMIS javobidan **keyin** yoziladi — "in-flight" urinishlar hisobda yo'q; (3) global (barcha IP)
byudjet ≤ 6 xato/10 daq yo'q — HEMIS uchun barcha tyutorlar bitta server IP; (4) `CAPTCHA_REQUIRED` → ≥ 15 daq global pauza yo'q (`:305-308` faqat 429 qaytaradi).
Tuzatish:
```ts
// rate-limit.ts — atomar: bitta tranzaksiya, kalit bo'yicha advisory lock
export async function hitRateLimit(rule, subject, now = new Date(), exec: Exec = db) {
  return exec.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${keyOf(rule, subject)}))`);
    const r = await countWindow(tx, rule, subject, now);
    if (r.limited) return r;
    await tx.insert(rateLimitHits).values({ key: keyOf(rule, subject), at: now });
    return { ...r, count: r.count + 1 };
  });
}
```
Tyutor login oqimi: `reserveTutorLoginAttempt(login, ip)` — bitta tranzaksiyada login/IP/**global** hisoblagichlarga "pending xato" yozadi
(limitga yetgan bo'lsa HEMIS'ga yubormaydi); muvaffaqiyatda shu yozuvlar o'chiriladi (`releaseAttempt`). `RATE_RULES.tutorLoginFailGlobal = {windowMs: 10 daq, max: 6}`.
CAPTCHA → `app_settings`/`hemis_rate_state` da `tutor_login_paused_until = now + 15 daq` + admin ogohlantirish (I-39 bilan bir kanal).
Testlar (majburiy, BRIEF 9): `Promise.all(30 × noto'g'ri parol)` → HEMIS mock `auth/login` hisoblagichi ≤ 5 (per-login) / ≤ 6 (global);
turli 3 IP × 3 xato → 7-chisi HEMIS'ga bormaydi; CAPTCHA'dan keyin 15 daq ichida HEMIS chaqirilmaydi, OAuth yo'li ishlaydi.

**BR-05 · blocker · `src/server/rbac.ts:274-278` · (I-S04, D-61) · B2**
Muammo: D-61 ("`superadmin`, `admin`, `commission_chair` — faqat superadmin beradi") amalga oshmagan: `canAssignRole` faqat `superadmin` ni tekshiradi.
Admin boshqa (sherik) foydalanuvchiga `admin`/`commission_chair` beradi → rais vakolatlari (`kpi.flags.confirm`, `kpi.periods.close`, ustama) ajratilishi chetlab o'tiladi.
(O'ziga berish servisda yopilgan — `users.ts:279,305` — lekin RBAC moduli qoidaning yagona manbai bo'lishi kerak.)
Tuzatish:
```ts
const SUPER_ONLY: ReadonlySet<Role> = new Set(["superadmin", "admin", "commission_chair"]);
export function canAssignRole(ctx: RbacContext, role: Role, targetUserId: string): boolean {
  if (!hasPermission(ctx, "roles.assign") || targetUserId === ctx.userId) return false;
  return SUPER_ONLY.has(role) ? ctx.grants.some((g) => g.role === "superadmin") : true;
}
```
Testlar: admin → admin/commission_chair/superadmin = 403; superadmin → OK; o'ziga = 403; removeUserRole uchun ham xuddi shu jadval.

**BR-06 · blocker (prod'dan oldin) · `src/server/auth/identity.ts:185-210`, `src/server/auth/flows.ts:230-237` · (D-60d) · B2**
Muammo: `BOOTSTRAP_FIRST_SUPERADMIN=true` bo'lsa — (1) **poyga**: READ COMMITTED da ikki parallel birinchi login ikkalasi ham "superadmin yo'q" ko'radi → 2 superadmin;
(2) **kim bo'lishi chegaralanmagan**: universitetdagi istalgan xodim (employees'da bo'lmasa ham) birinchi kirsa superadmin — flag prod'da unutilsa
deploydan keyingi birinchi kirgan odam tizim egasi bo'ladi; (3) flag `NODE_ENV` va muddat bilan bog'lanmagan; (4) direktor so'ragan test yo'q.
Tuzatish: tranzaksiya boshida `pg_advisory_xact_lock(hashtext('bootstrap_superadmin'))`; qo'shimcha majburiy `BOOTSTRAP_SUPERADMIN_HEMIS_ID=<id>`
(faqat shu HEMIS user.id); prod'da flag bo'lsa start'da ogohlantirish + birinchi superadmin paydo bo'lgach audit + log "flagni o'chiring".
Testlar: flag yo'q → not_participant; flag + mos id → superadmin (global, source=seed, audit `auth.bootstrap_superadmin`); flag + boshqa id → not_participant;
`Promise.all(2 × callback)` → aynan 1 superadmin; superadmin mavjud → ishlamaydi.

### 2.2 Major

**BR-07 · major · `src/server/auth/session.ts:56-68` · (I-S05) · B2**
`loadGrants` `isValidGrant` ni qo'llamaydi; noto'g'ri qator (`dean`+`global`, `tutor`+`global`) → `resolveScope` = `all` (butun universitet). Fail-open.
Tuzatish: `return rows.filter(isValidGrant)` + yaroqsiz qator uchun `console.warn({event:"rbac.invalid_grant", role, scopeKind})`;
B1: CHECK `(role, scope_kind)` juftligi migratsiyada. Test: DB'ga `dean/global` qo'lda yozish → `/api/v1/students` faqat 0 qator.

**BR-08 · major · `src/server/sync/source.ts:64-67` · (I-37, D-69/1) · B1**
D-69 (1) bajarilmagan: sinxron token'ni faqat `process.env.HEMIS_API_TOKEN` dan oladi; panelda (`integration_secrets`) saqlangan kalit sinxronga ta'sir qilmaydi —
foydalanuvchi "kalit saqlandi, lekin ishlamaydi" holatiga tushadi. Tuzatish: `headers()` → `(await getDataConfig()).token`, `base()` → `apiBaseUrl()` (faqat env, D-62).
Test: env'da token yo'q, DB'da bor → mock `Authorization: Bearer <db>` oladi.

**BR-09 · major · `src/server/auth/audit.ts:25-44`, `src/server/org/users.ts:292-297,310-315`, `src/server/students/service.ts:290-319`, `src/server/visits/service.ts:308-325` · B2 (audit imzosi) + B3**
Muammo: mutatsiya va audit alohida, `writeAudit` xatoni **yutadi**. Rol berish/olish, status, PII ko'rish — audit yozilmasa ham amal muvaffaqiyatli
(ASVS V7, SR-AL: xavfsizlik hodisasi auditsiz bo'lmasligi kerak). Izohdagi sabab ("PGlite bitta ulanish — tx ichida boshqa ulanish kutib qoladi") —
dev cheklovi prod dizaynini belgilayapti.
Tuzatish: `writeAudit(e, exec: Exec = db)` va `audit(actor, e, meta, tx)`; xavfsizlik amallari (`role.*`, `user.status`, `student.contact.view`, `auth.*` muvaffaqiyatli login)
audit bilan **bitta tranzaksiyada**, audit xatosi → amal bekor (fail-closed). Faqat "best-effort" hodisalar (masalan `auth.login_failed`) yutishi mumkin — nomlangan ro'yxat bilan.
Test: `auditLog` insert'ini xatoga majburlash → `addUserRole` 500 va `user_roles` da yangi qator yo'q.

**BR-10 · major · `src/server/students/service.ts:186,223,253-267,315-319` · (I-S09) · B3**
`getStudent` (`students.read`: leadership, commission, inspector, dean…) `profileExt` ni qaytaradi: `orphanStatus`, `disabilityGroup`, `disabilityType` — maxsus toifadagi PII,
`students.read_sensitive` va auditsiz. `putStudentProfileExt` audit `before/after` da shu maydonlar ochiq (redact faqat sir kalitlarini yashiradi).
Tuzatish: `profileExt` ni ikki qismga ajratish — ochiq (`shift, housing, gifted, sportClub, scienceClub, languageCert, employment`) va sezgir
(`orphanStatus, disability*`) — sezgir qism faqat `hasPermission(actor,"students.read_sensitive")` + `inScope` + audit `student.sensitive.view`;
audit'da sezgir maydonlar `{changed: true}` ko'rinishida (qiymatsiz). Test: leadership `GET /students/:id` → `profileExt.disabilityGroup` yo'q.

**BR-11 · major · `src/server/visits/service.ts:298-326` · B3 (+B1 migratsiya)**
`createVisit` idempotent emas: mobil tarmoqda "Saqlash" ikki marta / retry → dublikat tashrif (KPI 1.1 qamrov `distinct student` bo'lsa ham, tashriflar soni va hisobotlar shishadi).
Tuzatish: `CreateVisitInput.clientRequestId: z.uuid()` (UI yaratadi) + `visits (tutor_id, client_request_id)` UNIQUE; `onConflictDoNothing().returning()` bo'sh bo'lsa —
mavjud yozuvni qaytarish (200, 201 emas). Alternativ: `Idempotency-Key` sarlavhasi + `idempotency_keys` jadvali (24 soat). Test: bir xil kalit bilan 2 POST → 1 qator, ikkinchi javob birinchisi bilan bir xil.

**BR-12 · major · `src/server/auth/flows.ts:398-404`, `:441-449` · B2**
Favqulodda login: (1) `ADMIN_IP_ALLOWLIST` bo'sh → **hamma IP** ga ochiq (fail-open); (2) `failedLogins` read-modify-write (`u.failed + 1`) atomar emas —
parallel urinishlar 5-xato qulfini chetlab o'tadi (IP 5/15 limiti ham BR-04 sababli atomar emas).
Tuzatish: prod'da `EMERGENCY_LOGIN_ENABLED=1` va allowlist bo'sh → start xatosi (env zod) va route 404; hisoblagich:
`update users set failed_logins = failed_logins + 1, locked_until = case when failed_logins + 1 >= 5 then now() + interval '15 min' end where id = $1 returning failed_logins`.
Test: `Promise.all(10 × noto'g'ri)` → 5-dan keyin `LOCKED`, to'g'ri parol ham qulf muddatida rad.

**BR-13 · major · `RATE_RULES.oauthIp` (`src/server/security/rate-limit.ts`), `src/server/auth/flows.ts:146,179` · B2 (+Q savol)**
Universitet kampusi odatda **bitta NAT IP** orqali chiqadi. `oauthIp 30/5 daq` start va callback'ni birga sanaydi (1 kirish = 2 hit) → dushanba 08:00 da
15 xodimdan keyin butun kampus `error=rate`. `tutorLoginFailByIp 8/10 daq` (BRIEF) — bitta tyutorning xatolari kampusdagi barcha tyutorlarni bloklaydi.
Tuzatish: OAuth: faqat `start` sanalsin, limit 300/5 daq per-IP + 10/5 daq per-`te_oauth` brauzer (cookie'siz callback baribir state'da yiqiladi);
tyutor IP limiti — Q-savol: BRIEF qiymati saqlanadi, lekin `TRUST_PROXY` to'g'ri sozlanishi va `ADMIN_IP_ALLOWLIST`-ga o'xshash `CAMPUS_NAT_IPS` uchun alohida (kattaroq) qoida taklifi.
Test: 100 ta turli brauzer bitta IP'dan OAuth start → hammasi 302 HEMIS'ga.

**BR-14 · major · `src/db/client.ts:13-27`, `src/db/migrate.ts:33-34`, `src/db/seed.ts:26-27`, `src/worker.ts` · (I-45, D-61d) · B1 (+B3 worker)**
PGlite bitta jarayonli; `npm run dev` ochiq turganda `db:migrate`, `db:seed`, `worker` xuddi shu `.data/pglite` ni ochadi — hech qanday qulf/ogohlantirish yo'q →
ma'lumot buzilishi yoki "PGlite failed to initialize". ARCHITECTURE §2 "dev: PGlite socket" deydi — kodda yo'q (hujjat ↔ kod ziddiyati).
Testlar hozir izolyatsiyalangan, lekin faqat har faylda `vi.mock` kelishuvi bilan.
Tuzatish (paket o'rnatmasdan):
1. `src/db/pglite-lock.ts`: `.data/pglite/.owner.pid` ni `fs.openSync(path, "wx")` bilan olish; egasi tirik (`process.kill(pid, 0)`) bo'lsa —
   `throw new Error("PGlite band: PID <n> (npm run dev). Migratsiya/seed'ni dev server orqali yoki PGLITE_DIR=.data/pglite-x bilan ishga tushiring")`.
2. Dev server yagona egasi: `instrumentation.ts` da migratsiya (idempotent) + `DEV_INPROC_WORKER=true` bo'lsa in-process worker (job loop) — D-61d ning doimiy yechimi;
   seed — dev-only route (`/api/dev/seed`, `/api/dev/sync` himoyasi bilan bir xil).
3. `vitest.config.mts` → `setupFiles: ["tests/setup/no-file-db.ts"]`: `process.env.PGLITE_DIR = "memory://"`; `client.ts` da `if (process.env.VITEST && !dir.startsWith("memory://")) throw`.
4. ARCHITECTURE §2 dagi "PGlite socket" — tuzatish yoki D-yozuv (B1 → Q).
Test: dev server ishlayotgan holda `npm run db:seed` → aniq xato matni, exit 1, baza buzilmaydi.

**BR-15 · major · `src/server/http/service.ts:44-54` ↔ `src/server/sync/util.ts:4-40` · B1 (yagona modul) + B3**
Vaqt mintaqasi uchun ikki xil implementatsiya (`+5h` offset va `Intl Asia/Tashkent`), DB sessiyasi esa UTC (`current_date`, `now()::date`).
BR-03(a) shuning namunasi. Tuzatish: `src/server/time.ts` (yagona: `TZ`, `tashkentDate`, `tashkentHour`, `academicYearStart`, `educationYear`, `dayRange(from,to)`);
ESLint `no-restricted-syntax` — SQL shablonlarida `current_date`/`::date`/`now()::date` taqiq (sana har doim JS'dan parametr);
migratsiyada `ALTER DATABASE … SET timezone='UTC'` aniq. Test: `vi.setSystemTime("2026-12-10T19:30:00Z")` → `tashkentDate` = `2026-12-11`, o'quv yili chegarasi 31-avgust 19:00Z/20:00Z.

**BR-16 · major · `src/server/http/query.ts:106`, `src/app/api/v1/{students,visits,tutors}/route.ts` · B3**
`allowCsv: true` va `?format=csv` parse qilinadi, lekin hech bir route CSV qaytarmaydi — JSON jim qaytadi (kontrakt yolg'oni); `reports.export` ruxsati,
`export.excel` flag, eksport auditi va `RATE_RULES.export` qo'llanmaydi. Tuzatish: `list()` yonida `csv(items, columns, filename)` (UTF-8 BOM, `;`/`,` sozlama, formula-injection himoyasi:
`=+-@` bilan boshlangan katakka `'`), route'da `if (q.format === "csv") { requirePermission(actor,"reports.export"); await hitRateLimit(RATE_RULES.export, actor.userId); audit("export.csv") }`.
Hozircha qilinmasa — `allowCsv` ni olib tashlash va `format=csv` → 400.

**BR-17 · major · `src/server/monitoring/service.ts:66-84` · B3**
`asOf` = barcha metrikalar bo'yicha **eng katta** sana; snapshot job qisman bajarilsa (bitta metrika bugungi, qolganlari kechagi) jadval bo'sh kataklar bilan ko'rsatiladi —
foydalanuvchi "0/bo'sh" ni haqiqiy qiymat deb o'qiydi. Snapshot so'rovi scope'ni hisobga olmay butun universitetni yuklaydi.
Tuzatish: metrika bo'yicha oxirgi sana (`distinct on (metric) … order by metric, snapshot_date desc`) va javobda `asOfByMetric`; yoki snapshot job'ni
"barcha metrikalar bitta tranzaksiyada + `snapshot_batches(date, status=complete)`" qilib, `asOf` = oxirgi complete batch. So'rovga `scope_id in (tutorIds)` filtri.

**BR-18 · major · `src/server/auth/flows.ts:289-390` ↔ D-76 · B2**
D-76 bajarilmagan: tyutor login'dan keyin `enqueue({kind:"sync:tutor_groups_from_profile", payload:{userId, groupHemisIds}})` yo'q (grep: 0 natija).
OAuth'siz kirgan tyutorning guruhlari keyingi tungi sinxrongacha bo'sh → `/me` va tashrif yaratish (`createVisit` biriktirish talab qiladi) ishlamaydi.
Tuzatish: login muvaffaqiyatidan keyin (sessiya yaratilgach) dedupe kalit `tutor_groups:<userId>` bilan navbatga qo'yish; B1 handler. Test: login → `jobs` da 1 qator, payload'da token/PINFL yo'q.

**BR-19 · major · `src/server/hemis/http.ts:49-59,63-70,155-165`, `src/server/hemis/limiter.ts:67` · (I-S07, I-S14, I-44) · B2**
Ochiq qolgan HEMIS client xavflari (kuzatuv uchun bitta yozuv): host allowlist yo'q (`assertUrl` faqat protokol); javob tanasi to'liq o'qilgach kesiladi
(`res.text()` — content-length'siz katta javob xotirani to'ldiradi); `HEMIS_TIMEOUT_MS` cheklanmagan, ijara 60 s — timeout > 60 s bo'lsa parallellik > 1.
Tuzatish: `HEMIS_ALLOWED_HOSTS` (env'dan hisoblangan) — `u.host` mos kelmasa `CONFIG`; `readBytesLimited(res, MAX_BODY_BYTES)` (http/validation.ts dagi uslub); `timeoutMs = clamp(…, 1_000, 30_000)`, `leaseMs = timeoutMs + 5_000`.

**BR-20 · major · `tests/**` (bo'shliq) · B1/B2/B3 + Q**
E2E yo'q; quyidagi xavfli yo'llar uchun test yo'q (§3 ga qarang): middleware host, bootstrap superadmin, OAuth userinfo yumshatilgan sxemasi (type/name/login yo'q),
parallel login, global byudjet, D-61, `isValidGrant` fail-closed, audit fail-closed, vaqt mintaqasi chegaralari, CSV, idempotentlik, `/api/dev/sync` prod'da 404.

### 2.3 Minor

| ID | Fayl:qator | Muammo | Tuzatish | Egasi |
|---|---|---|---|---|
| BR-21 | `src/server/auth/flows.ts:202` | `user.type` yo'q bo'lsa portal tekshiruvi jim o'tkaziladi (D-60d yumshatish) | `type` yo'q → `console.info({event:"auth.oauth_type_missing", portal})` metrika; test: type yo'q employee callback → kirish OK, student type employee callback'da → `oauth` | B2 |
| BR-22 | `src/server/auth/identity.ts:41-45` | `uniqueLogin` SELECT→INSERT poygasi; parallel bir xil login → UNIQUE xato → 500 | `insert … on conflict (login) do nothing returning` + suffiks bilan qayta urinish (≤ 3) | B2 |
| BR-23 | `src/server/students/service.ts:183-215` | `getStudent` 5 ta ketma-ket so'rov (ext, risk, tutor, visits count, detail) | `detail` ni `baseFrom` ga qo'shish, qolganini `Promise.all`; p95 < 50 ms (PG) maqsadi | B3 |
| BR-24 | `src/server/students/service.ts:235-242` | Kontakt deshifrlash xatosi jim `null` — kalit almashganda hamma kontaktlar "yo'q" ko'rinadi, signal yo'q | `console.warn({event:"secret_box.open_failed", field})` (qiymatsiz) + UI "ma'lumot o'qilmadi" holati | B3 |
| BR-25 | `src/db/schema/auth.ts:82-83` | `users.employee_id` FK yo'q ("Sprint 1 da") — xodim o'chsa/almashsa osilib qoladi | `references(() => employees.id, { onDelete: "set null" })` migratsiya | B1 |
| BR-26 | `src/server/hemis/limiter.ts:73,88,98` | Jarayonlararo slot jarayon soatlari (`Date.now`) bilan; web va worker turli konteyner/host bo'lsa soat og'ishi limitni buzadi | `select clock_timestamp()` ni tx ichida olish (DB yagona soat) | B2 |
| BR-27 | `src/server/visits/service.ts:76-78,121` | `visits.read` (leadership R) ro'yxatda aniq tashrif geo'si auditsiz (D-63: scope + audit) | ro'yxatda `geo` faqat `students.read_sensitive` bo'lsa; kartada ko'rish — audit | B3 |
| BR-27b | `src/server/visits/service.ts:191-240`, `monitoring/service.ts:54-118` | Barcha tyutorlar xotirada saralanadi/sahifalanadi (O(n), n≈300 — hozir OK) | Chegara hujjatlansin (`n ≤ 2000`), oshsa SQL `order by … limit` | B3 |
| BR-28 | `docs/board/DECISIONS.md:78,88` | Qaror ID to'qnashuvi takrorlandi: direktor yozuvi "D-61" (dev sync) ↔ Q D-61 (rol berish); D-70 bir marta tuzatgan edi; `src/app/api/dev/sync/route.ts:2`, `src/middleware.ts:34` ham "D-61" ga havola | Direktor yozuvlari `D-NNd` formatida; kod izohlarini `D-61d` ga | Q, B1 |
| BR-29 | `src/app/api/dev/sync/route.ts:17-23` | Dev route faqat env + token bilan; loopback tekshiruvi yo'q (dev server `-H 127.0.0.1` ga tayanadi — `next dev` boshqa host bilan ishga tushsa LAN'dan ochiq) | `APP_ORIGIN` host'i `127.0.0.1/localhost` emas bo'lsa → 404; `allowed()` ni dev-login bilan umumiy `devGuard()` ga ko'chirish (§4) | B1 |
| BR-30 | `src/server/auth/flows.ts:109-114` | Auth JSON xatolarida `requestId` yo'q (I-43) — **review paytida tuzatildi** (`notFound(req)`); qolgani: `AuthError` konvertida ham `requestId` | test: 404/401 javobda `requestId` | B2 |
| BR-31 | `src/server/hemis/http.ts:132-135` | 429 tanasidagi CAPTCHA limitatorni pauza qilmaydi (to'g'ri — IP limiti emas), lekin global login pauzasiga ham ulanmagan | BR-04 dagi `tutor_login_paused_until` ga ulash | B2 |
| BR-32 | `postcss.config.mjs:1` | lint ogohlantirish | `const config = {...}; export default config;` | B1 |

---

## 3. Test qamrovi — majburiy qo'shimchalar (avval qizil, keyin tuzatish)

| # | Fayl (taklif) | Stsenariy | Egasi |
|---|---|---|---|
| T1 | `tests/unit/auth/middleware.test.ts` | redirect APP_ORIGIN'dan; `Host: localhost` → 308 127.0.0.1; `originAllowed` APP_ORIGIN bilan | B2 |
| T2 | `tests/unit/auth/flows.test.ts` | OAuth userinfo: `type`/`name`/`login` yo'q, `type: "Employee"` (katta harf), `university_id` string — kirish ishlaydi; callback xatosi logida qiymat yo'q | B2 |
| T3 | `tests/unit/auth/bootstrap.test.ts` | BR-06 ning 5 holati, parallel 2 callback → 1 superadmin | B2 |
| T4 | `tests/unit/security/rate-limit.test.ts` | parallel 30 hit → aniq `max`; global byudjet; CAPTCHA pauzasi | B2 |
| T5 | `tests/unit/auth/rbac.test.ts` | D-61 jadvali; `loadGrants` yaroqsiz qatorni tashlaydi | B2 |
| T6 | `tests/unit/api/services.test.ts` | audit fail-closed (role.grant); leadership `getStudent` da sezgir maydon yo'q; `createVisit` idempotent | B3 |
| T7 | `tests/unit/time.test.ts` | Toshkent yarim tun, 1-sentabr chegarasi, `vi.setSystemTime` | B1 |
| T8 | `tests/unit/api/routes.test.ts` | `format=csv` → `text/csv` + BOM + formula-injection; ruxsatsiz → 403 | B3 |
| T9 | `tests/unit/dev/dev-guard.test.ts` | `NODE_ENV=production` + `DEV_LOGIN=true` + `DEV_INPROC_SYNC=true` → `/api/dev/*` 404, middleware ularni ochiq demaydi | B1/B2 |
| T10 | `tests/e2e/smoke.spec.ts` | 127.0.0.1 da dev-login (tyutor) → /me → tashrif yaratish; (komissiya) → baholash; (admin) → rol berish | Q/E1 |

Qamrov maqsadi (o'lchanadigan): `src/server/{auth,security,rbac.ts,hemis}` — statement ≥ 90%, branch ≥ 85%; `src/server/{org,students,visits,monitoring,sync,jobs}` — ≥ 80% / 70%.
(`vitest --coverage` uchun `@vitest/coverage-v8` kerak — paket o'rnatish direktor ruxsati bilan; hozircha darvoza: yuqoridagi T1–T9 yashil.)

---

## 4. Dizayn taklifi: local dev uchun rollar bo'yicha sinov kirishi (DEV_LOGIN)

Maqsad: HEMIS'siz (va HEMIS limitiga tegmasdan) har rolni **haqiqiy RBAC/scope** bilan local'da sinash; prod'da mutlaqo o'chiq va o'chirilganligi testlangan.

### 4.1 Prinsiplar
1. **Bypass yo'q, faqat haqiqiy sessiya.** Dev-login oddiy `createSession(userId, "dev")` yaratadi; `requireUser`/`scopeWhere`/servislar o'zgarmaydi.
   "Rolni sarlavha/cookie bilan almashtirish" (impersonation header) **taqiqlanadi** — aks holda RBAC testlanmaydi va prod'ga sizish xavfi bor.
2. **Uch qavatli o'chirish (defense in depth):**
   - `devGuard()` (yagona funksiya, `src/server/dev/guard.ts`): `NODE_ENV === "development"` **va** `DEV_LOGIN === "true"` **va** `APP_ORIGIN` host ∈ {`127.0.0.1`, `localhost`} **va** `COOKIE_SECURE` o'chiq. Biri bo'lmasa — `notFound()` / 404.
   - Start tekshiruvi (env zod, D-66 bilan bir joy): `NODE_ENV=production` va `DEV_LOGIN`/`DEV_INPROC_SYNC`/`DEV_SYNC_TOKEN` dan biri o'rnatilgan → jarayon **ishga tushmaydi** (exit 1, aniq xabar).
   - Prod start'da: `delete from sessions where auth_method = 'dev'` va `select count(*) from users where login like 'dev.%'` > 0 → ogohlantirish + `status='blocked'`.
3. **Ma'lumot izolyatsiyasi:** persona foydalanuvchilari faqat `npm run db:seed:demo` (manfiy `hemis_id` demo ma'lumotlari bilan) yaratiladi; `seed.ts` `--demo` ni `NODE_ENV=production` da rad etadi.

### 4.2 Komponentlar
| Qism | Joy | Egasi |
|---|---|---|
| `devGuard()`, `DEV_PERSONAS` ro'yxati | `src/server/dev/guard.ts`, `src/server/dev/personas.ts` | B2 |
| `AUTH_METHODS` += `"dev"` (CHECK migratsiyasi), TTL 8 soat, idle 2 soat | `src/db/schema/auth.ts`, `drizzle/00xx_dev_auth.sql`, `session.ts` | B1 + B2 |
| `POST /api/dev/login {persona}` → sessiya cookie, audit `auth.dev_login {persona}`; `POST /api/dev/logout` | `src/app/api/dev/login/route.ts` | B2 |
| Middleware: `/api/dev/login` ochiq faqat `NODE_ENV==="development"` (mavjud `/api/dev/sync` qoidasi bilan bir xil); Origin tekshiruvi saqlanadi | `src/middleware.ts` | B2 |
| `/login` sahifasida (faqat `devGuard()` true bo'lsa) "DEV: rol bilan kirish" bloki; har sahifada qizil "DEV LOGIN — <persona>" banner (`authMethod === "dev"`) | F1 (`src/app/login`, shell) | F1 |
| Persona seed | `src/db/seed/demo.ts` | B1 |

### 4.3 Personalar (demo seed, barchasi `status=active`, `source=seed`, identity'siz, paroli yo'q)
| persona | login | rollar / scope | Nimani sinaydi |
|---|---|---|---|
| `superadmin` | `dev.superadmin` | superadmin/global | integratsiya, xavfsizlik, D-61 |
| `admin` | `dev.admin` | admin/global | foydalanuvchilar, rol berish chegaralari |
| `leadership` | `dev.leadership` | leadership/global | faqat o'qish, PII yo'qligi (BR-10) |
| `chair` | `dev.chair` | commission_chair/global | davr yopish, flag tasdiq |
| `commission` | `dev.commission` | commission/faculty(F1) | scope bo'yicha baholash |
| `inspector` | `dev.inspector` | prevention_inspector/faculty(F1) | 656 4-blok, kontakt + audit |
| `dean` | `dev.dean` | dean/faculty(F1) | fakultet scope, F2 ma'lumoti ko'rinmasligi |
| `tutor` | `dev.tutor` | tutor/self + `tutors.user_id` bog'langan, 25 demo talaba | /me, tashrif, dalil |
| `tutor2` | `dev.tutor2` | tutor/self (F2) | IDOR: `dev.tutor` ning talabasi 404 |
| `multi` | `dev.multi` | dean(F1) + commission(F2) | UNION scope |
| `pending` | `dev.pending` | — (`pending`) | /pending oqimi |
| `blocked` | `dev.blocked` | — (`blocked`) | rad etish |

### 4.4 Qabul testlari
- T9 (yuqorida) + `devGuard` uchun 2^4 kombinatsiya jadval testi: faqat to'liq to'plamda `true`.
- `NODE_ENV=production next build` artefaktida `/api/dev/login` 404 qaytarishi (QA izolyatsiyalangan nusxada, D-73 uslubi).
- Playwright smoke (T10) faqat dev-login orqali — HEMIS'ga **0** so'rov (`hemis_request_log` bo'sh).

---

## 5. Local-first (127.0.0.1) tekshiruv ro'yxati — "bitta buyruq bilan ishlaydi"

| # | Talab | Holat | Egasi |
|---|---|---|---|
| L1 | Barcha redirectlar APP_ORIGIN'dan (middleware, flows, `requirePageUser`) | middleware ✗ (BR-01), flows ✓ (`absolute()`), next/navigation nisbiy ✓ | B2 |
| L2 | `localhost` → 308 `127.0.0.1` | ✗ | B2 |
| L3 | Bitta jarayon PGlite egasi; migratsiya dev boot'da; worker in-process (flag) | qisman (`/api/dev/sync`), migratsiya/seed/worker ✗ (BR-14) | B1, B3 |
| L4 | HEMIS'siz to'liq ishlash: dev-login + demo seed + mock (:3299) | dev-login ✗ (§4), mock ✓ | B1, B2 |
| L5 | Env zod start tekshiruvi (APP_ORIGIN majburiy, dev-flaglar prod'da taqiq) | ✗ (D-66 ham ochiq) | B2 |
| L6 | `.env.example` ARCH §13 bilan bir xil (I-30) | ✗ | B1 |
| L7 | README "Local ishga tushirish": `npm ci → npm run db:seed:demo → npm run dev → http://127.0.0.1:3200/login → DEV persona` | ✗ | B1 |

---

## 6. Kod o'qilishi va arxitektura (umumiy)

Kuchli tomonlar (saqlansin): servis imzosi `fn(actor, input, meta)` va route'lar 3–10 qator; scope'dan tashqari → 404; `assertUuid` → 404;
optimistik qulf (`version`/`updatedAt`); `parseBody` hajm + Content-Type; HEMIS limitatori Postgres'da; sync qulfi partial UNIQUE + heartbeat; deaktivatsiya guard'i (>50%);
`SKIP LOCKED` navbat; sessiya tokeni faqat xesh holida DB'da; PKCE + state cookie bir martalik.

Yaxshilash (o'lchanadigan):
1. **Tiplangan qatorlar:** `toDto(r: { [K]: unknown })` + `as string` kastlari (`users.ts:104-121`, `visits/service.ts:108-130`, `students/service.ts:121-146`, `org/tutors.ts:75-101`) —
   Drizzle `select(cols)` allaqachon tip beradi; `unknown` ga tushirish tip xavfsizligini yo'qotadi. Maqsad: `as` soni servislarda ≤ 10 (hozir 98: `org`, `students`, `visits`, `monitoring`).
2. **Takror kod (Standart §1: 3-marta → umumlashtirish):** UUID ro'yxat validatsiyasi 3 joyda (`students/service.ts:30`, `visits/service.ts:143`, `monitoring/service.ts:50`),
   ILIKE escape 3 joyda (`escapeLike` bor, lekin `visits/service.ts:196`, `monitoring/service.ts:53` qo'lda), xotirada saralash 2 joyda → `http/query.ts` yordamchilari.
3. **Fayl hajmi:** `flows.ts` 512 qator (> 400) → `oauth-flow.ts`, `tutor-login.ts`, `emergency.ts`.
4. **Yagona vaqt moduli** (BR-15) va **yagona dev guard** (§4).
5. **Strukturali log:** `console.warn(JSON.stringify(...))` va `process.stderr.write` aralash — `src/server/log.ts` (`{time, level, requestId, module, event}`) bitta funksiya.

---

## 7. Ustuvorlik (taklif qilingan tartib)

1. B2: BR-01, BR-04, BR-05, BR-06, BR-07 (+T1, T3, T4, T5) — xavfsizlik va local yo'l.
2. B3 + F3: BR-02 (typecheck yashil) — kontrakt `docs/API.md` da.
3. B1: BR-03(a), BR-14, BR-15, BR-08 — test barqarorligi va local DB.
4. B2: BR-03(b), BR-19, BR-12, BR-13, BR-18.
5. B3: BR-09, BR-10, BR-11, BR-16, BR-17.
6. Dev-login (§4) — B2/B1/F1; so'ng T10 e2e.
Darvoza: typecheck 0 · lint 0/0 · vitest 100% × 20 ketma-ket · T1–T9 yashil · BR blocker'lar yopilgan.
