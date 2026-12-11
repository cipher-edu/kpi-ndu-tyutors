# Tyutor ERP — NDU tyutorlar KPI va monitoring tizimi

Universitet **tyutorlari faoliyatini** (talabalar bilan ishlash, tashriflar, davomat, o'zlashtirish, kontrakt) kuzatish va
**KPI** (vazirlik nizomi bo'yicha A-blok — 100 ball, universitet B-bloki) hisoblash uchun ERP.
Barcha ma'lumot **HEMIS**'dan real vaqtda sinxronlanadi — demo/mock ma'lumot yo'q.

| | |
|---|---|
| Lokal manzil | http://127.0.0.1:3200 |
| Arxitektura | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| API | [`docs/API.md`](docs/API.md) |
| KPI normativ spetsifikatsiya | [`docs/kpi/NORMATIVE-SPEC.md`](docs/kpi/NORMATIVE-SPEC.md) |
| Deploy | [`docs/DEPLOY.md`](docs/DEPLOY.md) |
| Qarorlar jurnali | [`docs/board/DECISIONS.md`](docs/board/DECISIONS.md) |
| Ochiq masalalar | [`docs/board/ISSUES.md`](docs/board/ISSUES.md) |

> Bu repozitoriyda parol, token va sirlar **yo'q**. `.env*` (faqat `.env.example` dan tashqari) va `.data/` git'ga kirmaydi.
> Integratsiya sirlari admin panelda shifrlangan holda (secret-box, AES-GCM) saqlanadi.

---

## 1. Umumiy arxitektura

```mermaid
flowchart LR
  subgraph Foydalanuvchilar
    T[Tyutor]
    D[Dekan / fakultet]
    L[Rahbariyat]
    SA[Superadmin]
  end
  subgraph App["Tyutor ERP · Next.js 15"]
    UI["Sahifalar (App Router, RSC)"]
    API["/api/v1/* REST"]
    SRV["src/server: rbac, kpi, sync,<br/>students, visits, reports"]
    W{{"worker · sync:all<br/>har kuni 00:00"}}
  end
  DB[("PostgreSQL<br/>(lokalda PGlite)")]
  H[["HEMIS API<br/>(limitator: 2 rps, 1 parallel)"]]
  O[["HEMIS OAuth<br/>xodim kirishi"]]

  T & D & L & SA --> UI
  UI --> SRV
  API --> SRV
  SRV --> DB
  W -->|"to'liq sinxron"| H
  W --> DB
  UI -->|kirish| O
  SRV -->|"bitta talaba/tyutor<br/>'HEMIS'dan yangilash'"| H
```

### Sinxronlash (HEMIS → ERP)

```mermaid
sequenceDiagram
  participant C as Cron 00:00 (Asia/Tashkent)
  participant N as runNightly
  participant L as Limitator
  participant H as HEMIS
  participant D as DB

  C->>N: sync:all (full)
  loop classifiers → departments → groups → employees → students → student_status → tutor_links → status_events → student_gpa → attendance → contracts
    N->>L: resurs so'rovlari (sahifalab)
    L->>H: ko'pi bilan 2 so'rov/s, 429 bo'lsa pauza
    H-->>L: JSON
    N->>D: upsert + sync_runs jurnali
  end
  Note over N: bitta resurs xatosi qolganini to'xtatmaydi<br/>401/403/429 bo'lsa zanjir to'xtaydi (ban xavfi yo'q)
```

Asosiy manbalar: `student-list`, `group-list`, `employee-list?type=tutor` (`tutorGroups` → tyutor↔guruh↔talaba),
`student-gpa-list`, `student-absence-count-list`, `attendance-stat`, `attendance-list` (dars bo'yicha), `contract-list`.

---

## 2. Texnologiyalar

| Qatlam | Paket | Vazifasi |
|---|---|---|
| Framework | `next` 15.5, `react` 19, TypeScript 5 (strict) | App Router, Server Components, Server Actions |
| Ma'lumotlar bazasi | `drizzle-orm`, `pg`; lokalda `@electric-sql/pglite` | Sxema va migratsiyalar `drizzle/` |
| Validatsiya | `zod` 4 | API kirishlari, HEMIS javoblari |
| Stil | Tailwind 4 + dizayn tokenlari (`src/styles/tokens.css`) | DESIGN-V2 |
| Test | `vitest` (unit, in-memory PGlite), `playwright` (e2e) | |
| Fon ishlari | `src/worker.ts` (tsx) | sinxron, bildirishnomalar |

---

## 3. Repozitoriy tuzilmasi

```
tyutor-erp/
├── src/
│   ├── app/(app)/          sahifalar: dashboard, students, tutors, visits, monitoring, kpi, reports, settings, me
│   ├── app/api/v1/         REST API
│   ├── components/         UI kit, shell (menyu), sahifa komponentlari
│   ├── server/             auth, rbac, hemis (klient+limitator), sync, kpi, students, visits, reports, security
│   ├── db/schema/          Drizzle jadvallari
│   ├── instrumentation.ts  lokal tungi sinxron rejalashtiruvchisi
│   └── worker.ts           prod fon jarayoni
├── drizzle/                SQL migratsiyalar
├── tests/                  unit, api, e2e
├── deploy/                 nginx/caddy, systemd, backup/restore
└── docs/                   arxitektura, API, KPI, dizayn, UX, sahifa spetsifikatsiyalari, board (qarorlar/masalalar)
```

---

## 4. Asosiy imkoniyatlar

| Bo'lim | Yo'l | Holat |
|---|---|---|
| Dashboard (universitet, fakultet, reyting) | `/dashboard/*` | ✅ real ma'lumot |
| Talabalar reyestri: GPA, davomat, qoldirilgan soat, qarzdor fan, kontrakt qarzi, tashrif, tyutor | `/students` | ✅ |
| Talaba profili: eng ko'p qoldirilgan fanlar (o'qituvchi bilan), har bir qoldirilgan dars kuni bilan, kontrakt, tashriflar | `/students/[id]` | ✅ |
| Tyutorlar va tyutor kartochkasi: guruhlar, talabalar, kontrakt qarzi, qo'lda biriktirish | `/tutors`, `/tutors/[id]` | ✅ |
| Tashriflar: filtrlar, kiritish, 24 soat ichida tahrir/o'chirish, foto/akt | `/visits`, `/visits/new`, `/visits/[id]` | ✅ |
| Monitoring | `/monitoring` | ✅ |
| Foydalanuvchilar va rollar (HEMIS xodimini topib huquq berish) | `/settings/users` | ✅ |
| Sinxronlash holati | `/settings/sync` | ✅ |
| KPI (501-son nizom A-blok faol, 2026/2027 davrlari): dalil, tekshiruv, flaglar (−10%/+15/+10%), e'tiroz, natijalar matritsasi, reyting, modellar, davrlar, so'rovnomalar, rag'batlantirish, tanlov | `/kpi/*` | ✅ |
| Hisobotlar (6 tur, XLSX/CSV) | `/reports` | ✅ |
| Arizalar | `/applications` | ✅ |
| Talaba/tyutor sahifasida "HEMIS'dan yangilash" | | ✅ |

Rollar: `superadmin`, `admin`, `leadership`, `dean`, `commission_chair`, `tutor` — ruxsatlar `src/server/rbac.ts`.

---

## 5. Lokal ishga tushirish

```bash
npm ci
cp .env.example .env.local      # qiymatlarni to'ldiring (HEMIS URL, token, OAuth, SESSION/SECRET kalitlari)
npm run db:migrate
npm run dev                     # http://127.0.0.1:3200
```

| Buyruq | Vazifasi |
|---|---|
| `npm run typecheck` | TypeScript tekshiruvi |
| `npm run lint` | ESLint |
| `npm test` | Vitest (unit + api) |
| `npm run test:e2e` | Playwright |
| `npm run worker` | Fon jarayoni (prod sinxron) |

Muhim muhit o'zgaruvchilari (qiymatlarsiz): `DATABASE_URL`, `HEMIS_BASE_URL`, `HEMIS_API_TOKEN`,
`HEMIS_OAUTH_EMPLOYEE_CLIENT_ID/SECRET`, `SECRET_BOX_KEY`, `SURVEY_HMAC_KEY`, `DEV_INPROC_SYNC` (faqat dev),
`DEV_AUTO_APPROVE` (faqat dev, vaqtinchalik). To'liq ro'yxat — `.env.example`.

---

## 6. Xavfsizlik va ma'lumot siyosati

- Faqat real HEMIS ma'lumoti; yo'q bo'lsa — aniq sabab ("Sinxronlanmagan", "HEMIS'da tayinlanmagan"), soxta 0 emas.
- Passport ma'lumotlari saqlanmaydi; PINFL faqat HMAC-hash ko'rinishida.
- HEMIS'ga barcha so'rovlar yagona limitator orqali (2 rps, concurrency 1, 429 da pauza).
- Har bir mutatsiya audit jurnaliga yoziladi; RBAC scope (fakultet/tyutor) server tomonda.

---

## 7. Bosqichlar (yo'l xaritasi)

| Bosqich | Mazmuni | Holat |
|---|---|---|
| W0 | Real HEMIS ma'lumoti, demo olib tashlash, tyutor↔talaba bog'lanishi | ✅ |
| W1 | Dizayn v2, talaba/tyutor individual sahifalari | ✅ |
| W2 | KPI moduli (A/B blok), hisobotlar, arizalar | ✅ |
| W3 | Reyting, so'rovnomalar, flaglar, e'tiroz, rag'batlantirish | ✅ |
| W4 | E2E (22 test), xavfsizlik auditi va CSP | ✅ · deploy ⏳ |

Har bir bosqich alohida commit bilan `main` ga push qilinadi. Batafsil tarix — `docs/board/`.
