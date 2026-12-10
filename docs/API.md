# Tyutor ERP — REST API `/api/v1` (B3)

> Asos: ARCHITECTURE §9. Bu hujjat Sprint 1 da **amalga oshirilgan** endpointlarning javob shakllarini e'lon qiladi (F2/F3 mock fixture'lari shu asosda).
> Qolgan endpointlar (§9.2) — tegishli sprintda shu yerga qo'shiladi. Yangilangan: 2026-12-10 (B3).

## 0. Konventsiyalar (§9.1)
- Sessiya cookie (`te_session`). Sessiya yo'q → `401 UNAUTHORIZED`; `pending` → `403 FORBIDDEN` (`reason: "PENDING"`).
- Muvaffaqiyat: `{ "data": T }`; ro'yxat: `{ "data": T[], "meta": { page, size, total, asOf? } }`; yaratish `201`; o'chirish `204`.
- Xato: `{ "error": { code, message, fields?, requestId, ...details } }`. Har javobda `X-Request-Id`, `Cache-Control: no-store, private`.
- Ro'yxat parametrlari: `page` (1..), `size` (standart 50, ≤ 200), `sort=-a,b` (whitelist), `q`, `filter[key]=a,b`. Noto'g'ri → `400 VALIDATION`.
- Mutatsiyalar: `Origin` (yo'q bo'lsa `Referer`) `=== APP_ORIGIN`, aks holda `403`. Body JSON ≤ 64 KB (`413`/`415`).
- Scope tashqarisidagi yoki noto'g'ri id'li obyekt → `404 NOT_FOUND`. Ruxsat yo'q → `403 FORBIDDEN`.
- Optimistik qulf: `visits` — `version` (int); `tutors`, `users`, `student_profile_ext` jadvallarida `version` ustuni yo'q → **`updatedAt`** (oxirgi o'qilgan ISO qiymat) yuboriladi. Mos kelmasa `409 CONFLICT` (`currentVersion` / `currentUpdatedAt`).
- Sana `YYYY-MM-DD`, vaqt ISO (`+05:00` yoki `Z`), ballar `number` (2 xona). Kodlar (jins, yashash, to'lov shakli…) — HEMIS klassifikator kodlari.
- **Monitoring/dashboard faqat lokal bazadan** (HEMIS'ga so'rov yubormaydi — BRIEF qoida 2).

## 1. Tyutorlar
### `GET /tutors` — `tutors.read`
sort: `fullName` (standart), `facultyName`, `studentCount`, `groupCount`; filter: `facultyId`, `active` (`true|false`), `kpiParticipant`, `load` (`under|ok|over`); `q` — F.I.O.
```ts
type TutorDto = {
  id: string; employeeId: string; userId: string | null; hemisTutorId: number | null;
  fullName: string; imageUrl: string | null; staffPositionName: string | null; hiredAt: string | null;
  facultyId: string | null; facultyName: string | null;
  normMin: number; normMax: number; kpiParticipant: boolean; active: boolean;
  studentCount: number;   // faol tutor_students
  groupCount: number;     // faol tutor_groups
  load: "under" | "ok" | "over";
  updatedAt: string;      // PATCH uchun qulf
};
```
### `GET /tutors/:id` → `{ data: TutorDto }`
### `PATCH /tutors/:id` — `tutors.manage`
Body: `{ updatedAt, normMin?, normMax?, kpiParticipant?, active? }` → `{ data: TutorDto }`. Audit `tutor.update`.
### `GET /tutors/:id/students` → `StudentListItem[]` + meta (parametrlar `GET /students` bilan bir xil).
### `GET /tutors/:id/groups` → `{ data: [{ id, groupId, name, specialtyName, levelCode, educationYear, source, validFrom, studentCount }] }`
### `POST /tutors/:id/groups` — `tutors.manage`
Body `{ groupId, educationYear: "2026-2027", validFrom? }` → `201 { data: { id, groupId, educationYear, source: "manual", validFrom } }`; takror → `409`.
### `GET /tutors/:id/monitoring?days=30` (1..366)
```ts
{ tutorId, days, since: "YYYY-MM-DD",
  series: [{ metric, tab, name: {uz,ru?,en?}, unit, points: [{ date, value, numerator, denominator }] }] }
```

## 2. Talabalar
### `GET /students` — `students.read` (tyutor — faqat o'z faol talabalari)
sort: `fullName`, `gpa`, `riskScore`, `lastVisitAt`, `groupName`; filter: `facultyId`, `groupId`, `tutorId`, `living`, `risk` (`high|medium|stable|critical`), `notVisited=true` (joriy o'quv yili — 1-sentabrdan — tashrif yo'q), `status`, `gender`; `q` — F.I.O.
```ts
type StudentListItem = {
  id: string; hemisId: number; fullName: string; studentIdNumber: string | null; imageUrl: string | null;
  genderCode: string | null; groupId: string | null; groupName: string | null;
  facultyId: string | null; facultyName: string | null; levelCode: string | null;
  livingStatusCode: string | null; studentStatusCode: string | null; paymentFormCode: string | null;
  gpa: number | null; tutorId: string | null;
  risk: { score: number; level: "high" | "medium" | "stable"; critical: boolean } | null;
  lastVisitAt: string | null; hemisActive: boolean;
};
```
### `GET /students/:id` (kontaktlarsiz)
`StudentListItem & { birthYear, semesterCode, educationFormCode, educationTypeCode, accommodationCode, socialCategoryCode, provinceCode, districtCode, currentDistrictCode, roommateCount, syncedAt, tutor: {id, fullName} | null, visitsCount, risk: {score, level, critical, reasons: string[], computedAt} | null, profileExt: ProfileExt | null }`
### `GET /students/:id/contact` — `students.read_sensitive`, audit `student.contact.view`
`{ data: { phone: string | null, parentPhone: string | null, address: string | null, geo: { lat, lng } | null } }`
### `PUT /students/:id/profile-ext` — `students.profile_ext.edit`
Body: `{ updatedAt: string | null (yangi — null), shift?: 1..3, housing?: rent_contract|rent_no_contract|dorm|own_home|relative|acquaintance|orphanage, orphanStatus?: orphan|half_orphan|full_orphan, disabilityGroup?: "1"|"2"|"3", disabilityType?, employment?: official|unofficial, gifted?, sportClub?, scienceClub? }`
→ `{ data: ProfileExt }` (`ProfileExt` = shu maydonlar + `languageCert` (HEMIS) + `updatedAt`). Audit `student.profile_ext.update`.

## 3. Tashriflar
### `GET /visits?view=all|by-tutor&from=YYYY-MM-DD&to=YYYY-MM-DD` — `visits.read`
Oyna standarti: joriy o'quv yili boshi (1-sentabr, Toshkent) → hozir.
- `view=all` — sort `visitedAt` (standart `-visitedAt`), `studentName`, `tutorName`; filter `tutorId`, `studentId`, `kind`, `source`, `facultyId`.
```ts
type VisitDto = {
  id: string; tutorId: string; tutorName: string; studentId: string; studentName: string; facultyId: string | null;
  visitedAt: string; kind: "home" | "dorm" | "rent" | "online" | "other";
  geo: { lat: number; lng: number; accuracyM: number | null } | null;
  note: string | null; result: string | null; source: "erp" | "hemis"; hemisPushStatus: string | null;
  canEdit: boolean; version: number; createdAt: string;
};
```
- `view=by-tutor` — sort `fullName`, `students`, `visits`, `visitedStudents`, `notVisited`, `coveragePct`; filter `facultyId`; `q`.
```ts
type VisitsByTutorRow = { tutorId; fullName; facultyId; facultyName; students: number; visits: number;
  visitedStudents: number; notVisited: number; coveragePct: number | null /* 0–100, 1 xona */ };
```
### `GET /visits/by-tutor/:tutorId/not-visited?from&to` → `{ data: [{ id, fullName, groupId, livingStatusCode, lastVisitAt }] }`
### `POST /visits` — faqat tyutor (`visits.create`), faqat o'ziga faol biriktirilgan talaba (aks holda `404`)
Body `{ studentId, visitedAt (kelajak emas, ≤ 30 kun oldin), kind, geo?: {lat, lng, accuracyM?}, note?, result? }` → `201 { data: VisitDto }`. Audit `visit.create`.
### `PATCH /visits/:id` — muallif, `source=erp`, `editable`, yaratilgandan 24 soat ichida (aks holda `403`)
Body `{ version, visitedAt?, kind?, note?, result? }` → `{ data: VisitDto }` (`version + 1`).
### `DELETE /visits/:id?version=N` (yoki `If-Match: "N"`) → `204` (yumshoq o'chirish).

## 4. Dashboard va monitoring
### `GET /dashboard/overview` — `dashboard.read` (fakultet scope'i bilan)
```ts
{ asOf: string | null,                    // max(students.synced_at)
  students: { total, avgGpa: number | null, lowGpa /* < 2.4 */,
    byGender, byLivingStatus, bySocialCategory, byPaymentForm, byLevel, byStatus: Array<{ code: string | null; count: number }>,
    byFaculty: Array<{ facultyId: string | null; name: string | null; count: number }> },
  risk: { high, medium, stable, critical },
  tutors: { total, avgLoad: number | null, avgNormMax: number | null, overloaded, underloaded },
  visits: { since, assignedStudents, visitedStudents, notVisited, coveragePct: number | null } }
```
### `GET /monitoring/:tab` — `monitoring.read`; tab: `students|logins|tasks|academic|attendance|status|social|contract|visits`
Ustunlar = `metric_defs` (`tab` maydoni shu tab id'si), qiymatlar = oxirgi `monitoring_snapshots` sanasi (`scope_type='tutor'`).
sort: `fullName`, `facultyName` yoki istalgan metrika kaliti (masalan `-visits.coverage_pct`; `null` oxirida); filter `facultyId`; `q`.
```ts
{ data: Array<{ tutorId; fullName; facultyId; facultyName; metrics: Record<metricKey, { value: number | null; numerator: number | null; denominator: number | null }> }>,
  meta: { page, size, total, asOf?: "YYYY-MM-DD", tab,
          columns: Array<{ key; name: {uz,ru?,en?}; unit: string | null; higherIsBetter: boolean }>,
          totals: Record<metricKey, cell> /* universitet jami — faqat global scope'ga, aks holda {} */ } }
```
Snapshot yo'q bo'lsa: `asOf` yo'q, katakchalar `null` (UI "ma'lumot hali yig'ilmagan").
### `GET /settings/risk-rules`
`{ data: { zones: { coverage:{green,yellow}, attendance:{green,yellow}, gpa:{green,yellow}, contract:{green,yellow}, load:{min,max} }, rules? } }` —
`zones` hammaga (D-51, manba `app_settings['risk.rules'].zones`, standart DESIGN §3), `rules` faqat `settings.manage`.

### `GET /settings/hemis-requests?minutes=60` (sinonim: `GET /settings/integrations/hemis-requests`) — `integrations.read` (superadmin/admin)
Faqat lokal `hemis_request_log` + `hemis_rate_state` agregati (HEMIS chaqirilmaydi; BRIEF 8). `minutes` 5..1440 (standart 60), aks holda `400`.
`{ data: { windowMinutes, perMinute: [{ at /* daqiqa boshi, ISO */, total, rate429, errors5xx /* status ≥ 500 yoki tarmoq/timeout */ }] /* eski → yangi, bo'sh daqiqa = 0 */, currentRps /* oxirgi 60 s / 60 */, peakRps /* oynadagi eng ko'p so'rov/soniya */, limitRps, maxConcurrency, last429At, circuit: "closed"|"open", pausedUntil, pauseReason, top: [{ path /* query'siz */, count, avgMs, rate429 }] /* ≤ 10 */ } }`

## 4.1 Sinxronlash
### `POST /sync/run` — `sync.run` (superadmin/admin). Body `{ resource: "departments"|"groups"|"classifiers"|"employees"|"students"|"tutor_links"|"all", mode?: "incremental"|"full" }`
→ `202 { data: { jobId, deduped } }`. So'rov ichida sinxron BAJARILMAYDI — faqat `jobs` ga `sync:<resource>` (`payload {mode, trigger:"manual", triggeredBy}`), worker B1 handleri bilan limitator orqali bajaradi.
Dedupe kaliti `sync:<resource>` (scheduler bilan bir xil): faol ish bo'lsa yangisi qo'shilmaydi, o'sha `jobId` + `deduped:true`. `integration.hemis` o'chiq → `403 { reason: "feature_disabled" }`. Audit `sync.run.manual`.

## 5. Foydalanuvchilar va rollar
### `GET /users` — `users.read` (dekan: o'z fakultetidagi rol egalari va tyutorlar)
sort `name` (standart), `login`, `createdAt`, `lastLoginAt`; filter `status`, `role`; `q` (ism/login).
```ts
type UserDto = { id; login; name; email; phone; pictureUrl; status: "pending" | "active" | "blocked"; employeeId;
  lastLoginAt; createdAt; updatedAt; roles: RoleDto[] /* faqat amaldagi */ };
type RoleDto = { id; role; label /* o'zbekcha */; scopeKind: "global" | "faculty" | "self"; facultyId; source; basisDoc; validFrom; validTo };
```
Parol xeshi, lockout maydonlari hech qachon qaytmaydi.
### `GET /users/:id` → `UserDto & { roleHistory: RoleDto[] /* yopilganlar */, identities: [{ id, provider, externalId, lastSeenAt, createdAt }] }`
### `POST /users` — `users.manage`. Body `{ login, name, email?, phone?, employeeId?, status?: "pending"|"active" }` → `201 UserDto`; login/xodim takror → `409`.
### `PATCH /users/:id` — `users.manage`. Body `{ updatedAt, name?, email?, phone?, status? }`. Status o'zgarsa sessiyalar bekor. O'z statusini o'zgartirish → `403`; admin superadmin'ga tegmaydi → `403`.
### `POST /users/:id/roles` — `roles.assign`. Body `{ role, scopeKind, facultyId?, basisDoc? }` (komissiya/rais — `basisDoc` majburiy; scope §5.1 bo'yicha) → `201 UserDto`. O'ziga rol → `403`; takror → `409`. Sessiyalar bekor.
### `DELETE /users/:id/roles/:roleId` → `{ data: UserDto }` (`valid_to = now`, tarix saqlanadi).

## 6. Tizim
### `GET /api/health` → `{ data: { status: "ok", time } }`; `?ready=1` — DB tekshiruvi: `200 { status:"ok", db:"ok" }` yoki `503 { status:"unavailable", db:"down" }`.

## 7. KPI natijasi shakli (Sprint 2 endpointlari uchun oldindan)
`GET /kpi/results/:tutorId?periodId` → `KpiResultDto` (`@/server/kpi/engine` → `types.ts`; namuna `toKpiResultDto(SAMPLE_RESULT_656)`).
