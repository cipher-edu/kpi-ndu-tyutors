# A3 — Domen, KPI dvigateli va API (`/api/v1`)

Muallif: A3 (senior arxitektor). Holat: **taklif v1** (2026-12-10). Manba: `docs/reference/BRIEF.md` (yagona haqiqat manbai),
`docs/reference/hemis-openapi.json`, `~/Desktop/karvon-admin/docs/API.md` (uslub namunasi).

Mazmun:
0. [HEMIS ulanishi: callback URL va kalitlar (foydalanuvchi savoliga javob)](#0-hemis-ulanishi-callback-url-va-kalitlar)
1. [Domen lug'ati va asosiy obyektlar](#1-domen-lugati-va-asosiy-obyektlar)
2. [ERP modullari va funksionallik](#2-erp-modullari-va-funksionallik)
3. [KPI dvigateli spetsifikatsiyasi](#3-kpi-dvigateli-spetsifikatsiyasi)
4. [Dalil va tasdiqlash holat mashinasi](#4-dalil-va-tasdiqlash-holat-mashinasi)
5. [REST API kontrakti `/api/v1`](#5-rest-api-kontrakti-apiv1)
6. [Fon ishlari](#6-fon-ishlari)
7. [Ochiq masalalar va boshqa arxitektorlarga bog'liqliklar](#7-ochiq-masalalar)

---

## 0. HEMIS ulanishi: callback URL va kalitlar

> Foydalanuvchi savoli: *"callback URL qanday bo'lsin — HEMIS'ga ulanish (auth) uchun; ma'lumot yuklash uchun boshqa kalit beriladi."*

HEMIS bilan **ikki xil, bir-biridan mustaqil** ulanish bor va ular **ikki xil kalit** bilan ishlaydi:

| | 1) Kirish (auth, OAuth2) | 2) Ma'lumot yuklash (sync) |
|---|---|---|
| Maqsad | Foydalanuvchini HEMIS akkaunti orqali ERP'ga kiritish | Talaba, xodim, guruh, davomat, GPA, kontrakt va h.k. ni ERP bazasiga tortish |
| HEMIS tomoni | `https://hemis.nspi.uz/oauth/*` (xodim), `https://student.nspi.uz/oauth/*` (talaba) | `https://student.nspi.uz/rest/v1/data/*` (Backend API) |
| Kalit | **OAuth client**: `client_id` + `client_secret` (har portalga alohida) | **API User Bearer token** (HEMIS admin panelida "API User" uchun yaratiladi) |
| Callback kerakmi | **Ha** — `redirect_uri` HEMIS'da ro'yxatdan o'tkaziladi | **Yo'q** — server → HEMIS so'rov, callback yo'q |
| Kim ishlatadi | Faqat `/api/v1/auth/hemis/*` route handlerlari | Faqat fon ishlari (`jobs/hemis-sync`), hech qachon brauzer |
| Huquq doirasi | Faqat `oauth/api/user` (kim kirdi) | Butun universitet ma'lumoti (o'qish) — **yuqori xavfli kalit** |

### 0.1 Callback URL (HEMIS'da ro'yxatdan o'tkaziladigan `redirect_uri`)

Har portal uchun **alohida** OAuth client va alohida callback (client'lar aralashmasin, `type` tekshiruvi oson bo'lsin):

| Muhit | Xodim (tyutor, komissiya, rahbariyat) | Talaba (faqat anonim so'rovnoma, ixtiyoriy) |
|---|---|---|
| Prod | `https://<ERP_DOMENI>/api/v1/auth/hemis/employee/callback` | `https://<ERP_DOMENI>/api/v1/auth/hemis/student/callback` |
| Dev | `http://localhost:3200/api/v1/auth/hemis/employee/callback` | `http://localhost:3200/api/v1/auth/hemis/student/callback` |

- `<ERP_DOMENI>` — masalan `tyutor.nspi.uz` (yakuniy domen DevOps/infra arxitektori bilan tasdiqlanadi). HEMIS'da **aniq** (to'liq, belgi-belgi) mos URL ro'yxatga olinadi; wildcard yo'q, oxirida `/` yo'q, prod'da faqat `https`.
- Agar HEMIS dev uchun `localhost` qabul qilmasa — alohida "dev" client so'raladi yoki dev'da tyutor login/parol (`/ver1/tutor/auth/login`) ishlatiladi.
- Oqim: `GET /api/v1/auth/hemis/employee/start?next=/kpi` → server `state` + PKCE `code_verifier` ni **httpOnly, Secure, SameSite=Lax** qisqa muddatli (10 daqiqa) cookie'ga yozadi → 302 `https://hemis.nspi.uz/oauth/authorize?response_type=code&client_id=…&redirect_uri=<callback>&state=…` → HEMIS callback'ga `?code&state` bilan qaytaradi → server `state` ni cookie bilan solishtiradi → `POST /oauth/access-token` (**form-urlencoded**) → `GET /oauth/api/user` (javob `{data:{…}}` ichida bo'lishi mumkin — ikkalasi ham qo'llab-quvvatlanadi, HTTP status avval tekshiriladi) → foydalanuvchi **bazadagi** xodim/tyutor bilan `employee_id_number`/`uuid` bo'yicha bog'lanadi → ERP sessiya cookie'si beriladi → 302 `next` (faqat ichki yo'l, `safeNextPath`).
- HEMIS access tokeni **frontga, URL'ga, localStorage'ga chiqmaydi**; kerak bo'lmasa saqlanmaydi (bizga faqat "kim kirdi" kerak).
- Bazada mos xodim topilmasa — kirish **rad etiladi** ("Siz ERP qatnashuvchisi emassiz, admin bilan bog'laning"); avtomatik rol berilmaydi; `items[0]` kabi taxminiy moslash yo'q.

### 0.2 Kalitlarni saqlash

| Kalit | Qayerda | Eslatma |
|---|---|---|
| `HEMIS_OAUTH_EMPLOYEE_CLIENT_ID` / `_SECRET` | server env | faqat auth modul o'qiydi |
| `HEMIS_OAUTH_STUDENT_CLIENT_ID` / `_SECRET` | server env (ixtiyoriy) | so'rovnoma student OAuth bilan bo'lsa |
| `HEMIS_API_BASE_URL` | server env | `https://student.nspi.uz/rest` |
| `HEMIS_API_TOKEN` (ma'lumot yuklash kaliti) | server env **yoki** Sozlamalar → Integratsiyalar (`integration_secrets`, `secret-box` bilan shifrlangan) | UI'da **faqat yoziladi** (qiymat hech qachon qaytarilmaydi: `{ configured: true, updatedAt, last4: null }`), har almashtirish audit'ga yoziladi |

Qoidalar: auth kaliti va sync kaliti **hech qachon bir-birining o'rnida ishlatilmaydi**; sync token faqat `src/server/hemis/backend-client.ts` ichida o'qiladi; loglarda `Authorization` sarlavhasi maskalanadi; `.env*` fayllar repoga kirmaydi (`.env.example` faqat nomlar bilan).

---

## 1. Domen lug'ati va asosiy obyektlar

| Obyekt | Ma'nosi | Asosiy maydonlar | Manba |
|---|---|---|---|
| `University` | OTM (bitta, lekin `universityId` hamma joyda — kelajakda ko'p OTM) | code, name, hemisUrl | seed |
| `Faculty` / `Department` | Fakultet / bo'lim | hemisId, name, type | HEMIS `department-list` |
| `Group` | Akademik guruh | hemisId, name, facultyId, level, educationForm | HEMIS `group-list` |
| `Employee` | Xodim (tyutor bo'lishi mumkin) | hemisId, uuid, fullName, position, facultyId, hiredAt (staj) | HEMIS `employee-list` |
| `Tutor` | KPI qatnashuvchisi bo'lgan xodim | employeeId, facultyId, category, isParticipant | ERP |
| `Student` | Talaba (minimal, PII cheklangan) | hemisId, fullName, gender, groupId, tutorId (`tutor_pin`), livingStatus, accommodation, socialCategory, paymentForm, gpa | HEMIS `student-list` (+Excel) |
| `StudentProfileExt` | Excel namunasidagi qo'shimcha ko'rsatkichlar | smena, ijara/shartnoma, TTJ, yetimlik, nogironlik, ishlashi, iqtidor, to'garak, til sertifikati | Excel import / tyutor kiritadi |
| `Visit` | Uyga/TTJ/ijaraga tashrif | studentId, tutorId, date, geo, note, source (hemis/erp) | HEMIS `visit-list` |
| `SocialApplication` | Ijtimoiy faollik arizasi | studentId, direction, status, evaluatedAt | HEMIS `social-activity` |
| `KpiModel` / `KpiModelVersion` | KPI shabloni va uning qotirilgan versiyasi | code (`MOE_501_A`, `VM_656`, `INTERNAL_B`), version, status (draft/published/retired), effectiveFrom | ERP |
| `KpiBlock` / `KpiCriterion` | Blok / mezon | code (`II.c`, `1.1`), maxPoints, kind, config, evaluatorRole, evidenceRequired | ERP |
| `KpiPeriod` | Baholash davri (chorak/yil) | name, startsOn, endsOn, submitDeadline, modelVersionIds, status | ERP |
| `Evidence` | Mezonga dalil | tutorId, periodId, criterionId, status, claimedValue, files[], fields{} | ERP |
| `Review` | Komissiya baholash yozuvi | evidenceId, reviewerId, decision, score, comment | ERP |
| `KpiInputSnapshot` | Hisob uchun yig'ilgan kirish ma'lumotlari | tutorId, periodId, metrics{}, hash | ERP (sync'dan) |
| `KpiResult` | Hisob natijasi | A, B, total, category, criteria[], explanation[], engineVersion, inputHash, status (provisional/final) | KPI dvigateli |
| `Incentive` | Rag'batlantirish qarori | tutorId, periodId, category, percent (≤cap), orderNo | ERP |
| `Contest` | "Eng yaxshi tyutor" tanlovi | year, stages[], candidates[], juryScores[] | ERP |
| `Anomaly` | Ma'lumot nomuvofiqligi | rule, severity, entity, details, status (open/ack/resolved) | fon ishi |
| `Notification`, `AuditLog`, `FeatureFlag`, `IntegrationSecret` | tizim | | ERP |

PII qoidasi: `passport_pin`, `passport_number` **saqlanmaydi**; telefon/ota-ona telefoni faqat tyutor va rahbariyatga ko'rinadi va `secret-box` bilan shifrlanadi (B? xavfsizlik arxitektori tasdiqlaydi).

---

## 2. ERP modullari va funksionallik

Rollar (BRIEF): `superadmin`, `admin`, `leadership` (rahbariyat), `commission` (komissiya a'zosi; `commission_chair` — rais), `prevention` (profilaktika inspektori), `dean` (dekan/fakultet mas'uli), `tutor`. Talaba — login'siz (anonim so'rovnoma).
Ko'rish doirasi (scope): `university` (admin, leadership, commission), `faculty` (dean — o'z fakulteti), `self` (tutor — o'zi va o'z talabalari).

### 2.1 Modullar xaritasi

| # | Modul | Yo'l (UI) | Asosiy funksiyalar | Kim ko'radi | Ma'lumot manbai |
|---|---|---|---|---|---|
| M1 | Universitet dashboard | `/dashboard` | 5 tab: Umumiy, Risk, Ijtimoiy faollik, Reyting, Tyutor KPI | admin, leadership, dean (fakultet), commission | sync + KPI |
| M2 | Tyutorlar | `/tutors` | kartalar, jadval (avatar, fakultet, guruhlar, talabalar, risk Q/S/Y), qidiruv, filtr, saralash, 50/sahifa; tyutor profili | admin, leadership, dean | sync |
| M3 | Tyutor monitoringi | `/monitoring` | AI xulosa kartasi + 9 tab (pastda) | admin, leadership, dean | sync |
| M4 | Tashriflar | `/visits` | "Tyutorlar kesimida" / "Barcha tashriflar", qamrov rangi, tashrif etilmaganlar, CSV/Excel | admin, leadership, dean, tutor (o'zi) | HEMIS visit-list |
| M5 | Arizalar monitoringi | `/applications` | kartalar (biriktirilgan, yuborilgan, baholangan, tasdiqlangan), tyutor bo'yicha jadval + baholash %, fakultet/yil filtri, CSV | admin, leadership, dean | HEMIS social-activity |
| M6 | KPI | `/kpi/*` | modellar va mezon konstruktori, davrlar, dalil yuklash, komissiya navbati, ballar, reyting, rag'batlantirish, tanlov | rolga qarab | ERP |
| M7 | Hisobotlar | `/reports` | PDF bayonnoma, Excel eksportlar, hisobot tarixi | admin, leadership, commission_chair, dean | ERP |
| M8 | Sozlamalar | `/settings/*` | funksiya kalitlari, integratsiyalar, qatnashuvchilar, rollar/foydalanuvchilar, ish kalendari, risk qoidalari | admin, superadmin | ERP |
| M9 | Audit | `/audit` | kim, nima, qachon, oldin/keyin; filtrlar | admin, superadmin | ERP |
| M10 | Bildirishnomalar | qo'ng'iroqcha + `/notifications` | SLA eslatmalari, qaytarilgan dalil, sync xatosi, anomaliya; banner | hamma | ERP |
| M11 | Mening kabinetim (tyutor) | `/me` | o'z KPI'si, dalillar, talabalarim, tashriflarim, vazifalar | tutor | ERP + sync |
| M12 | So'rovnoma (talaba) | `/s/:token` | anonim so'rovnoma (VII mezon / 1.3) | talaba (login'siz) | ERP |

### 2.2 M1 — Universitet dashboard tablari

| Tab | Kartalar | Grafiklar / jadvallar | Filtrlar |
|---|---|---|---|
| Umumiy | jami talabalar (qiz/o'g'il), o'rtacha GPA, chetlatilgan, past davomat, uyga tashrif X/Y (bajarilmagan) | donut: yashash joyi, ijtimoiy toifa, GPA oraliqlari, jins; bar: kontrakt to'lov darajasi, hududlar, davomat, yashash holati (yashil/sariq/qizil hudud), shartnoma turi; grant↔kontrakt dinamikasi + kurslar kesimida o'tishlar jadvali; tyutor o'rtacha yuklamasi vs norma 150; ijtimoiy faollik qamrovi va 11 yo'nalish (max/to'plangan); tumanlar, fakultetlar bo'yicha talabalar; eng faol talabalar; xarita | o'quv yili, fakultet, kurs, ta'lim shakli |
| Risk | yuqori/o'rta xavf, huquqbuzarlik, ijtimoiy faol emas | talabalar ro'yxati risk bali bo'yicha, "Kritik" nishoni | chiplar: yuqori, o'rta, barqaror, davomat<75, GPA<2.4, kontrakt qarzi; selectlar: kurs, yashash toifasi, fakultet, tyutor, ta'lim shakli, grant/kontrakt |
| Ijtimoiy faollik | qamrov, o'rtacha indeks | reyting ro'yxati, talaba profili kartasi (0–100 indeks doirasi, "Talaba pasporti") | fakultet, kurs, yo'nalish |
| Reyting | o'rtacha ball, a'lo/yaxshi/qoniqarli/past soni | talabalar reytingi, talaba kartasi (telefon, ota-ona raqami — faqat ruxsatli rol) | o'quv yili, daraja, kurs, ta'lim shakli, til sertifikati, sport razryadi |
| Tyutor KPI | o'rtacha KPI, eng yuqori, biriktirilgan talabalar/me'yor, chegaraviy buzilishlar | shkala chizig'i; reyting jadvali (tyutor, talabalar ×koef, blok ballari, KPI, baho) — **har doim `total` bo'yicha kamayish tartibida**; qator bosilsa o'ng panel "Tyutor KPI tahlili" (nishonlar, aylana KPI, blok kartalari: baholovchi, ball/max, mezon progress + "Hisob:" izohi, chegaraviy talablar) | davr, model, fakultet |

"Risk" bali — qoidaga asoslangan (6.3), "AI" yorlig'i faqat AI funksiya kaliti yoqilganda va izoh matni uchun ishlatiladi; ball formulasi shaffof va ko'rsatiladi.

### 2.3 M3 — Tyutor monitoringi (9 tab)

Har tab: tyutor kesimidagi jadval (F.I.O, bo'lim, oxirgi yangilanish sanasi + ko'rsatkichlar), qidiruv, saralash, CSV. Tepada AI xulosa kartasi ("Yangilash" — faqat `ai.summary` kaliti yoqilgan bo'lsa).

| # | Tab (`tab=`) | Ustunlar | HEMIS manbai |
|---|---|---|---|
| 1 | `students` | jami, o'g'il, qiz, uyda, yotoqxonada, ijarada | `student-list?tutor_pin` / `_student_living_status` |
| 2 | `logins` | oxirgi kirish, oylik kirishlar, semestr kirishlari | tutor statistics / ERP login log |
| 3 | `tasks` | jami, bajarilgan, bajarilmagan vazifalar | `ver1/tutor/task/list` |
| 4 | `academic` | o'zlashtirganlar, akademik qarzdorlar, o'rtacha GPA | `student-gpa-list` |
| 5 | `attendance` | kunlik %, oylik %, past davomatli talabalar | `attendance-stat`, `attendance-list` |
| 6 | `status` | intizomiy chora, chetlatilgan/qoldirilgan, akademik ta'til, akademik mobillik | `student-list` (status) |
| 7 | `social` | yetim, nogiron, ota-ona qaramog'isiz, harbiy xizmatchi farzandi, ijtimoiy himoya reyestri | `_social_category` + Excel |
| 8 | `contract` | kontraktdagilar, to'lamagan, <25/25/50/75/100% | `contract-list` |
| 9 | `visits` | oylik tashrif, talabaga o'rtacha, %, tashrif etilmagan | `visit-list` |

Har jadval qatorida anomaliya belgisi (6.3) bo'lishi mumkin — masalan "yuklama 260 / me'yor 150".

### 2.4 M6 — KPI moduli

| Bo'lim | Yo'l | Funksiya | Rol |
|---|---|---|---|
| Modellar | `/kpi/models` | modellar ro'yxati (501-A, 656, ichki B), versiyalar, faol modelni tanlash | admin |
| Mezon konstruktori | `/kpi/models/:id/versions/:v` | blok/mezon CRUD (faqat `draft` versiyada), mezon kartasi: nomi, amal qilish mexanizmi, muddati, ball qoidasi, hisoblash usuli, ma'lumot manbai, tasdiqlovchi rol, qo'shimcha maydonlar (dinamik forma), ko'rinish; "Sinov hisobi" (namuna kirish → natija + izoh); nashr qilish | admin |
| B-blok og'irliklari | `/kpi/models/:id/weights` | og'irliklar + **ichki hujjat raqami va sanasi** (majburiy), kuchga kirish: keyingi davr | admin |
| Davrlar | `/kpi/periods` | nomi, boshlanish/tugash, topshirish muddati, model versiyalari, holat; sanalar teskari/ustma-ust bo'lsa 400 | admin |
| Dalillarim | `/kpi/evidence` | tyutor: mezon bo'yicha dalil yaratish, fayl yuklash, topshirish, qaytarilganini tuzatish | tutor |
| Komissiya navbati | `/kpi/review` | SLA bo'yicha saralangan navbat, olish, baholash, qaytarish/rad etish, izoh | commission, prevention, leadership(3-blok) |
| Ballar | `/kpi/scores` | tyutor × mezon matritsasi, provisional/final, qayta hisob | admin, commission, leadership |
| Reyting | `/kpi/rating` | total bo'yicha saralangan, A/B alohida, fakultet kesimi | rolga qarab (`rating.visible` kaliti) |
| Rag'batlantirish | `/kpi/incentives` | ball oraliqlari statistikasi, toifalar, ustama % (≤ toifa chegarasi), rag'bat guruhlari (o'rin/ball bo'yicha), Excel | admin, leadership |
| Eng yaxshi tyutor | `/kpi/contest` | yil tanlovi: nomzodlar (KPI reytingidan top-N yoki fakultet tavsiyasi), bosqichlar, hakamlar bali, g'oliblar, bayonnoma | admin, jury |
| Davrni yopish | `/kpi/periods/:id/close` | rais tasdig'i, natijalar qotiriladi (snapshot), PDF bayonnoma | commission_chair |

### 2.5 M7 — Hisobotlar

| Hisobot | Format | Mazmun |
|---|---|---|
| Ishchi komissiya bayonnomasi | PDF | davr, komissiya tarkibi, har tyutor: A, B, total, toifa, ustama %, chegaraviy buzilishlar, imzo joylari |
| KPI reytingi | Excel | tyutor × blok × mezon ballari + "Hisob:" izohlari |
| Rag'batlantirish ro'yxati | Excel | toifa, foiz, buyruq raqami |
| Monitoring (har tab) | Excel/CSV | M3 tablari |
| Tashriflar | Excel/CSV | tyutor kesimi + tashrif etilmaganlar |
| Anomaliyalar | Excel | ochiq nomuvofiqliklar |

Hisobotlar **asinxron ish** sifatida yaratiladi (`report_jobs`), tayyor fayl yuklab olinadi (6.5).

### 2.6 M8 — Sozlamalar

| Bo'lim | Tarkib |
|---|---|
| Funksiya kalitlari | `export.excel`, `export.pdf`, `review.dean_precheck`, `review.allow_return`, `evidence.tutor_upload`, `evidence.tutor_edit`, `evidence.tutor_delete`, `integration.hemis`, `ai.summary`, `anomaly.check`, `rating.visible_to_tutors`, `notify.email`, `notify.telegram`, `jobs.nightly_recalc`, `survey.enabled`, `maintenance.mode`, `contest.enabled` |
| Integratsiyalar | HEMIS Backend API (URL, token — faqat yoziladi, "Ulanishni tekshirish"), HEMIS OAuth (client_id ko'rinadi, secret faqat yoziladi), Telegram bot, SMTP; oxirgi sync holati |
| KPI qatnashuvchilari | xodim turi/lavozim bo'yicha yoqish, alohida tyutorni chiqarish (sabab bilan), toifa |
| Foydalanuvchilar va rollar | rol, scope (fakultet), komissiya tarkibi, rais |
| Ish kalendari | dam olish va bayram kunlari, 5/6 kunlik hafta (SLA uchun) |
| Risk/anomaliya qoidalari | chegaralar (masalan me'yor 150, davomat<75, GPA<2.4) |
| Yuklama me'yori | 120–150 (656), me'yordan ortiq chegarasi (501) |

---

## 3. KPI dvigateli spetsifikatsiyasi

### 3.1 Tamoyillar

1. **Sof funksiya**: `computeKpi(input: KpiInput, model: KpiModelVersionDef, policy: KpiPolicy): KpiResult`. IO yo'q, `Date.now()` yo'q, tasodif yo'q, global holat yo'q. Joy: `src/server/kpi/engine/*` (Next/DB importlari taqiqlangan — ESLint qoidasi).
2. **Determinizm**: bir xil `(input, model, policy, ENGINE_VERSION)` → bayt-bayt bir xil natija. `KpiResult.inputHash = sha256(canonicalJson(input))`, `modelHash`, `engineVersion` natijaga yoziladi.
3. **Versiyaga bog'liqlik**: natija doim aniq `modelVersionId` ga bog'lanadi. Nashr qilingan versiya **o'zgarmaydi** (faqat yangi versiya). B-blok og'irliklari o'zgarsa — yangi versiya, `effectiveFrom` = keyingi davr boshi.
4. **Arifmetika**: ballar **yuzdan bir (centi-point) butun sonlarda** saqlanadi (`7.25` → `725`). Ko'paytirish/bo'lishda oraliq qiymat ratsional (`bigint` surat/maxraj), har mezon natijasi **ROUND_HALF_UP 2 xona**. Blok = mezonlar yaxlitlangan qiymatlari yig'indisi; A = bloklar yig'indisi (UI'dagi yig'indilar har doim mos keladi).
5. **Izohlanuvchanlik**: har mezon, modifikator va chegaraviy talab uchun inson o'qiy oladigan `"Hisob: …"` matni generatsiya qilinadi.
6. **Testlanuvchanlik**: `src/server/kpi/engine/__fixtures__/*.json` (kirish + kutilgan natija) — "golden" testlar; har mezon turi uchun chegaraviy qiymat testlari; property testlar (ball ∈ [0, max], monotonlik).

### 3.2 Kirish va chiqish turlari

```ts
type Centi = number; // butun, 1 ball = 100

interface KpiInput {
  tutorId: string; periodId: string;
  studentCount: number;                    // biriktirilgan talabalar (sync snapshot)
  metrics: Record<string, number | null>;  // avtomatik metrikalar: "visit.coverage", "attendance.avg"...
  manual: Record<string, { score: number; reviewerId: string } | undefined>; // tasdiqlangan qo'lda ballar
  evidence: Record<string, { approved: boolean; quantity?: number; value?: number }>;
  survey: Record<string, { respondents: number; eligible: number; mean: number | null }>;
  flags: { falseData: boolean; seriousOffense: boolean; studentWinners: number; };
  bBlock?: Record<string, number | null>;  // ichki mezonlar xom qiymatlari
}

interface KpiResult {
  engineVersion: string; modelVersionId: string; inputHash: string;
  criteria: Array<{ code: string; blockCode: string; max: Centi; points: Centi | null;
                    status: "ok" | "missing" | "pending"; explanation: string }>;
  blocks: Array<{ code: string; max: Centi; points: Centi; evaluatorRole: string }>;
  rawA: Centi;                     // modifikatorlardan oldin
  modifiers: Array<{ code: string; kind: "mul" | "add"; value: number; before: Centi; after: Centi; explanation: string }>;
  A: Centi; overflow: Centi;       // cap'dan keyingi A va kesilgan qism
  thresholds: Array<{ code: string; passed: boolean; explanation: string }>;
  category: { code: string; label: string; bonusCapPercent: number | null; forced: boolean };
  B: Centi | null; total: Centi;   // total = A·wA + B·wB
  warnings: string[];
}
```

### 3.3 Mezon turlari

| `kind` | Nomi | Konfiguratsiya (`config`) | Formula | "Hisob:" shabloni (misol) |
|---|---|---|---|---|
| `auto_metric` | Avtomatik / HEMIS metrika | `metric`, `transform: linear_to_threshold \| ranges`, `threshold`, `ranges[]` | `linear_to_threshold`: `p = max · min(1, v / threshold)`; `ranges` — `range` bilan bir xil | "Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball" |
| `manual_scale` | Qo'lda shkala | `min=0`, `max`, `step` (0.5/1), `levels?[]` (masalan 0/3/6/8 + tavsif) | `p = reviewer score` (step'ga mos, `[0,max]`) | "Komissiya bahosi: 6/8 (Rahbariyat bo'limi, 12.01.2027)" |
| `boolean` | Bor / yo'q | `evidenceRequired: true` | `p = approved ? max : 0` | "Yillik hisobot topshirilgan va tasdiqlangan — 5/5" |
| `quantity_capped` | Miqdoriy (cap bilan) | `perUnit`, `cap ≤ max`, `unit` | `p = min(cap, n · perUnit)` | "2 ta tadbir × 3 ball = 6; chegara 6" |
| `range` | Oraliq usuli | `ranges: [{from, to, fromIncl, toIncl, points \| {linearFrom, linearTo}}]` — kesishmaydi, bo'shliqsiz (validatsiya) | qiymat tushgan oraliq ballini oladi; `linear` bo'lsa oraliq ichida chiziqli | "Davomat 91% — [90; 95) oralig'i → 7 ball" |
| `survey` | So'rovnoma | `scale: 1..5`, `minRespondents`, `minShare` (masalan 30%) | `p = max · (mean − 1)/(scaleMax − 1)`; respondent kam bo'lsa → `missing` | "So'rovnoma: 4.30/5, 41/132 talaba (31%) → 4.95/6" |

Qo'shimcha: `competitive` ("Raqobatlashish", kpi-nsuni uslubi) — mezon bali tyutorlar orasidagi o'ringa qarab (`p = max · (1 − (rank−1)/(N−1))`). Bu **yagona** tyutorlararo bog'liq tur: hisob ikki bosqichli (avval barcha xom qiymatlar, keyin o'rin) — dvigatel uni `computeKpiBatch` da hal qiladi, A-blokda ishlatilmaydi.

**Yo'q ma'lumot siyosati** (`policy.missing`): `zero` (standart — 0 ball, izohda "ma'lumot yo'q"), `pending` (natija `provisional`, toifa berilmaydi), `renormalize` (faqat B-blok uchun ruxsat: mavjud mezonlar og'irligi qayta normallashtiriladi). A-blok uchun `renormalize` taqiqlangan.

### 3.4 A-blok hisobi

```
criterionPoints_i = round2(f_kind(input_i, config_i))           ∈ [0, max_i]
blockPoints_b     = min(Σ criterionPoints_i,  blockMax_b)        (blok cap — har doim)
rawA              = Σ blockPoints_b                               (model jami = 100)
```

Model versiyasi validatsiyasi (nashr qilishda): `Σ blockMax = 100`, `Σ criterionMax(blok) = blockMax`, kodlar unikal, `range` oraliqlari to'liq va kesishmaydi.

Seed qilinadigan A-modellar:

| Model | Bloklar (max) | Mezonlar |
|---|---|---|
| `MOE_501_A` (2-ilova) | I 10, II 20, III 16, IV 15, V 20, VI 14, VII 5 | I.a5 I.b5 · II.a5 II.b4 II.c5 II.d6 · III.a5 III.b6 III.c5 · IV.a5 IV.b5 IV.c5 · V.a4 V.b4 V.c12 · VI.a5 VI.b5 VI.c4 · VII 5 (survey) — 19 mezon |
| `VM_656` (5 blok) | 1) 25, 2) 25, 3) 20, 4) 15, 5) 15 | 1.1 qamrov 12 (auto), 1.2 ma'naviyat 7 (auto), 1.3 so'rov 6 (survey) · 2.1 davomat 9, 2.2 o'zlashtirish 9, 2.3 ijt. faollik 7 (auto) · 3.1 muhit 8, 3.2 tadbir/tashrif 7, 3.3 yillik hisobot 5 (leadership, qo'lda) · 4.1 oldini olish 9, 4.2 hamkorlik 6 (prevention, qo'lda) · 5.1 malaka 8, 5.2 tizim faolligi 7 (auto) |

501-A mezonlarining aniq turi (qo'lda/miqdoriy/bor-yo'q) 2-ilova matni asosida seed paytida to'ldiriladi (A? normativ tahlilchi) — dvigatel turdan qat'i nazar bir xil ishlaydi.

### 3.5 Modifikatorlar

Modifikatorlar model versiyasida **tartiblangan ro'yxat** sifatida saqlanadi (`modifiers[]`), dvigatel ularni ro'yxat tartibida qo'llaydi. Har biri natijaga `before/after` bilan yoziladi.

| Kod | Manba | Tur | Shart | Qiymat |
|---|---|---|---|---|
| `load_coef` | 656 | `mul` | `studentCount < loadNorm.min` (120) | ×0.95 (konfiguratsiya: `[{below:120, coef:0.95}]`) |
| `over_norm` | 501 | `mul` | `studentCount > loadNorm.max` (150) | ×1.10 |
| `student_winner` | 501 | `add` | `flags.studentWinners ≥ 1` | +15 (`perWinner: false` standart; `true` bo'lsa ×soni, `maxTimes`) |
| `false_data` | 501 | `mul` | `flags.falseData` (komissiya qarori bilan, dalil havolasi majburiy) | ×0.90 |
| `cap` | siyosat | `cap` | doim | 3.6 ga qarang |

Standart tartiblar:

| Model | Tartib | Asos |
|---|---|---|
| `MOE_501_A` | `over_norm → student_winner → cap → false_data` | "−10% **umumiy baldan**": jarima yakuniy (cap'dan keyingi) balldan olinadi, aks holda 100 dan oshgan tyutor jarimani sezmaydi |
| `VM_656` | `load_coef → cap` | 656 da boshqa modifikator yo'q |

### 3.6 Cap siyosati (konfiguratsiya)

| `policy.cap.mode` | Ma'nosi |
|---|---|
| `clamp` (standart, `limit: 100`) | `A = min(A, limit)`, kesilgan qism `overflow` ga yoziladi va UI'da "+10.70 (chegaradan ortiq)" ko'rsatiladi |
| `allow_over` | `A` 100 dan oshishi mumkin (toifa baribir eng yuqori) |
| `clamp_custom` | `limit` boshqa qiymat (masalan 115) |

Pastki chegara: `A = max(A, 0)` doim. 100 dan oshish chegarasi nizomda yo'q (ochiq masala) — standart `clamp 100`, admin o'zgartirsa yangi model versiyasi.

### 3.7 Chegaraviy talablar

| Kod | Model | Shart (o'tishi uchun) | Buzilsa |
|---|---|---|---|
| `no_serious_offense` | 656 | `flags.seriousOffense = false` (biriktirilgan talabalarda og'ir huquqbuzarlik yo'q) | toifa **majburan** "qoniqarsiz" (`forced: true`), ball o'zgarmaydi va ko'rsatiladi |
| `min_visit_coverage` | 656 | `metrics["visit.coverage"] > 10%` | xuddi shunday |

Konfiguratsiya: `thresholds: [{code, metric|flag, op: ">"|">="|"=", value, effect: "force_lowest_category"}]`. Izoh: "Chegaraviy talab buzildi: tashrif qamrovi 8% (≤10%) — natija 'qoniqarsiz'".

### 3.8 Toifa va ustama

Toifa **faqat A** (cap va jarimadan keyingi) bo'yicha, oraliqlar **pastki chegara `≥`** semantikasida (85.50 kabi kasr qiymatlar "teshik"ka tushmaydi):

| Model | Toifa | Shart | Ustama chegarasi |
|---|---|---|---|
| 501 | a'lo | A ≥ 86 | ≤ 100% |
| 501 | yaxshi | 71 ≤ A < 86 | ≤ 50% |
| 501 | qoniqarli | 56 ≤ A < 71 | ≤ 25% |
| 501 | qoniqarsiz | A < 56 | 0, intizomiy taklif |
| 656 | yuqori | A ≥ 85 | (ichki qaror) |
| 656 | samarali | 70 ≤ A < 85 | |
| 656 | qoniqarli | 50 ≤ A < 70 | |
| 656 | qoniqarsiz | A < 50 | |

- `A = 0` yoki dalil umuman topshirilmagan: `policy.zero = "unsatisfactory" | "not_evaluated"` (standart `not_evaluated` — "baholanmagan", ochiq masala).
- Dvigatel faqat `bonusCapPercent` ni qaytaradi; aniq ustama foizi rag'batlantirish modulida (≤ cap) inson qarori bilan qo'yiladi.

### 3.9 B-blok va umumiy reyting

```
s_j  = criterionPoints_j / max_j                      (0..1)
B    = round2( 100 · Σ (w_j · s_j) / Σ w_j )          (0..100)
total = round2( A · wA + B · wB ),   wA + wB = 1   (masalan 0.7 / 0.3)
```

- B mezonlari ham 3.3 dagi turlardan foydalanadi (Excel ko'rsatkichlari: TTJ/ijara talabalariga tashrif, ota-ona bilan aloqa, iqtidorli talabalar to'garak qamrovi va h.k.).
- `w_j`, `wA`, `wB` — model versiyasida, `approvalDoc: { number, date }` majburiy; kuchga kirish keyingi davrdan.
- B toifa/ustamaga **ta'sir qilmaydi**; faqat ichki reyting va rag'bat guruhlari uchun.
- B-model yo'q bo'lsa: `total = A` (`wA = 1`).
- Reyting har doim `total` kamayish tartibida, teng bo'lsa: `A` → `rawA` → familiya (determinizm).

### 3.10 "Hisob:" izohini generatsiya qilish

Shablonlar mezon `config.explain` da (i18n `{uz, ru}`), o'rinbosarlar `{value}`, `{num}`, `{den}`, `{pct}`, `{points}`, `{max}`, `{threshold}`, `{range}`. Formatlash: o'nlik ajratgich `.`, foiz butun yoki 1 xona, ball 2 xona (oxirgi nollar qisqartiriladi: `12`, `5.83`). Shablon bo'lmasa tur bo'yicha standart shablon. Misollar:

| Holat | Matn |
|---|---|
| auto, threshold | `Hisob: Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball → 12/12` |
| range | `Hisob: Davomat 91% — [90%; 95%) oralig'i → 7/9` |
| quantity | `Hisob: 2 ta hamkorlik tadbiri × 3 = 6; chegara 6 → 6/6` |
| survey kam | `Hisob: So'rovnomada 9/132 talaba (7%) — kamida 30% kerak; ball berilmadi` |
| modifikator | `Hisob: Yuklama 110 talaba (<120) — koeffitsient ×0.95: 79.72 → 75.73` |
| cap | `Hisob: 110.70 → 100 (chegara 100; 10.70 ortiqcha)` |

### 3.11 Ishlangan misollar

**Misol 1 — `VM_656`, 132 talaba (koef 1.0).**

| Mezon | Kirish | Qoida | Ball |
|---|---|---|---|
| 1.1 qamrov (12) | 111/132 = 84.1% | linear, threshold 80% | 12.00 |
| 1.2 ma'naviyat (7) | 5/6 dars | linear, threshold 100% | 7·5/6 = 5.83 |
| 1.3 so'rov (6) | mean 4.30, 41/132 | (4.3−1)/4·6 | 4.95 |
| **1-blok** | | | **22.78** |
| 2.1 davomat (9) | 91% | range: ≥95→9, [90,95)→7, [80,90)→5, <80→2 | 7.00 |
| 2.2 o'zlashtirish (9) | qarzsizlar 88% | range: ≥90→9, [80,90)→7, [70,80)→4, <70→1 | 7.00 |
| 2.3 ijt. faollik (7) | indeks 62/100 | linear, threshold 100 | 4.34 |
| **2-blok** | | | **18.34** |
| 3.1 / 3.2 / 3.3 | 6/8, 5/7, bor | manual, manual, boolean | 6 + 5 + 5 = **16.00** |
| 4.1 / 4.2 | 7/9, 2 tadbir | manual; quantity 3/tadbir cap 6 | 7 + 6 = **13.00** |
| 5.1 malaka (8) | 36/72 soat | linear, threshold 72 | 4.00 |
| 5.2 tizim (7) | foydalanish 80/100 | linear, threshold 100 | 5.60 |
| **5-blok** | | | **9.60** |
| **rawA** | | | **79.72** |

Modifikator: 132 ∈ [120,150] → koef 1.0. Cap: 79.72. Chegaraviy: qamrov 84% > 10% ✓, huquqbuzarlik yo'q ✓ → **A = 79.72, "samarali"**.
Variant 1a: talaba 110 → `79.72 × 0.95 = 75.734 → 75.73` "samarali". Variant 1b: og'ir huquqbuzarlik bor → A = 79.72, toifa **"qoniqarsiz" (majburiy)**.

**Misol 2 — `MOE_501_A`, 160 talaba, 1 talaba respublika g'olibi.**

| Qadam | Hisob | Natija |
|---|---|---|
| rawA | I 9 + II 17 + III 14 + IV 13 + V 18 + VI 12 + VII 4 | 87.00 |
| `over_norm` | 160 > 150 → 87 × 1.10 | 95.70 |
| `student_winner` | +15 | 110.70 |
| `cap` clamp 100 | min(110.70, 100) | 100.00 (overflow 10.70) |
| `false_data` | yo'q | 100.00 |
| Toifa | ≥86 | **a'lo, ustama ≤100%** |

Variant 2a: soxta ma'lumot aniqlangan → `100 × 0.90 = 90.00` → hali ham a'lo. Variant 2b (cap'siz, rawA 60, soxta): `60 × 0.9 = 54.00` → qoniqarsiz.

**Misol 3 — umumiy reyting.** A = 79.72 (Misol 1), B mezonlari: TTJ/ijaraga tashrif w=40, s=0.8; ota-ona aloqasi w=30, s=0.6; to'garak qamrovi w=30, s=0.6 →
`B = 100·(32+18+18)/100 = 68.00`; `wA=0.7, wB=0.3` → `total = 55.804 + 20.40 = 76.204 → 76.20`. Toifa A bo'yicha: "samarali".

### 3.12 Hisob konveyeri (dvigateldan tashqarida)

```
HEMIS sync → metrics builder (sof: snapshot → KpiInput.metrics) → KpiInputSnapshot(hash)
dalillar/review → manual/evidence/flags
            ↓
computeKpi(input, modelVersion, policy)  ← sof
            ↓
kpi_results (provisional) ── davr yopilganda → final (o'zgarmaydi, snapshot + hash)
```

- `metrics builder` ham sof funksiya (`buildMetrics(snapshot, periodRange, rules)`), alohida testlanadi.
- Natija qayta hisoblanadi faqat `inputHash` yoki `modelHash` o'zgarsa (idempotent).
- Final natijani o'zgartirish faqat superadmin "davrni qayta ochish" bilan (sabab majburiy, audit, yangi natija versiyasi; eski saqlanadi).

---

## 4. Dalil va tasdiqlash holat mashinasi

### 4.1 Dalil (`evidence.status`)

```
          submit                take                 approve
 draft ───────────▶ submitted ─────────▶ reviewing ───────────▶ approved (terminal*)
   ▲  ◀── withdraw ──┘            │  └── release ──▶ submitted
   │                              │ reject (izoh majburiy)
   │                              ├──────────────▶ rejected (terminal*)
   │   edit & resubmit            │ return (izoh majburiy)
   └──────────── returned ◀───────┘
```

| O'tish | Kim | Shart | Effekt |
|---|---|---|---|
| create → `draft` | tutor (o'zi), `evidence.tutor_upload` yoqilgan | davr `open`, mezon `evidenceRequired` | — |
| `draft` → `submitted` | tutor | davr `open` va `submitDeadline` o'tmagan, majburiy maydon/fayllar bor | `submittedAt`, SLA boshlanadi, komissiyaga bildirishnoma |
| `submitted` → `draft` (withdraw) | tutor | hali olinmagan | SLA bekor |
| `submitted` → `reviewing` (take) | mezon `evaluatorRole` egasi (commission/prevention/leadership) | o'z dalilini baholay olmaydi (`reviewer ≠ tutor`) | `reviewerId`, `takenAt` |
| `reviewing` → `submitted` (release) | o'sha reviewer yoki rais | — | boshqa a'zo olishi mumkin |
| `reviewing` → `approved` | reviewer | `manual_scale` bo'lsa `score` majburiy, `quantity` bo'lsa tasdiqlangan miqdor | KPI qayta hisob navbatga |
| `reviewing` → `returned` | reviewer, `review.allow_return` | izoh majburiy | tyutorga bildirishnoma; tuzatish muddati = max(deadline, +2 ish kuni) |
| `returned` → `submitted` | tutor | tuzatilgan | **yangi SLA** (3 ish kuni qaytadan), `attempt += 1` |
| `reviewing` → `rejected` | reviewer | izoh majburiy | mezon 0; tyutor shu mezonga davr `open` ekan yangi dalil yaratishi mumkin |
| `approved`/`rejected` → `reviewing` (reopen*) | commission_chair | davr yopilmagan, sabab majburiy | audit |

Har o'tish `evidence_events` ga yoziladi (kim, qachon, from→to, izoh) va audit log'ga tushadi. Optimistik qulf: `version` (karvon-admin uslubi, 409).

Avtomatik (`auto_metric`) mezonlarga dalil kerak emas; ammo tyutor **e'tiroz** (`dispute`) yuborishi mumkin — u `submitted` holatdagi alohida dalil turi (`type: dispute`), approve bo'lsa reviewer `override` qiymatini kiritadi (sabab bilan, natijada "qo'lda tuzatilgan" belgisi).

### 4.2 SLA — 3 ish kuni

- Hisob: `dueAt = addWorkingDays(submittedAt, 3)` — ish kalendari (Sozlamalar: hafta 5/6 kun, bayramlar), vaqt zonasi `Asia/Tashkent`, kun oxiri 18:00.
- Eslatmalar: 2-ish kuni oxirida reviewer'ga; muddat o'tganda (`overdue`) reviewer + rais + admin'ga, navbatda qizil.
- **Avtomatik tasdiqlash yo'q.** Muddat o'tgan dalil faqat ogohlantirish va KPI dashboard'dagi "SLA buzilishi" ko'rsatkichi.
- Metrikalar: o'rtacha ko'rib chiqish vaqti, overdue soni (komissiya a'zosi kesimida).

### 4.3 Davr (`period.status`)

| Holat | Ma'nosi | Ruxsat |
|---|---|---|
| `draft` | sozlanmoqda | admin tahrirlaydi |
| `open` | dalil topshirish | tyutorlar topshiradi; reviewlar boshlanishi mumkin |
| `review` | topshirish yopildi (`submitDeadline`) | faqat `returned` tuzatishlari va review |
| `closed` | rais tasdiqladi | natijalar `final`, bayonnoma PDF; hech narsa tahrirlanmaydi |
| `archived` | o'tgan yil | faqat o'qish |

`review → closed` sharti: barcha `submitted/reviewing/returned` dalillar yakunlangan yoki rais "yakunlanmaganlarni 0 deb hisoblash" ni ochiq tasdiqlagan.

### 4.4 Rol × amal matritsasi (KPI)

| Amal | tutor | dean | commission | prevention | leadership | chair | admin | superadmin |
|---|---|---|---|---|---|---|---|---|
| O'z dalilini yaratish/topshirish | ✓ | | | | | | | |
| Fakultet dalillarini ko'rish | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Dalilni baholash (o'z bloki) | | (precheck kaliti bilan izoh) | ✓ (1,2,5 / 501 barcha) | ✓ (4-blok) | ✓ (3-blok) | ✓ | | |
| Approved'ni qayta ochish | | | | | | ✓ | | ✓ |
| Soxta ma'lumot belgisi | | | taklif | taklif | taklif | ✓ | | |
| Davrni yopish | | | | | | ✓ | | ✓ |
| Model/mezon/davr sozlash | | | | | | | ✓ | ✓ |
| Ustama foizi qo'yish | | | | | ✓ | ✓ | ✓ | |
| Yopilgan davrni qayta ochish | | | | | | | | ✓ |
| Reytingni ko'rish | o'zi (+ hamma, `rating.visible_to_tutors`) | fakultet | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

(Ruxsat kodlari: `kpi.evidence.create`, `kpi.evidence.review:<blockScope>`, `kpi.period.close`, `kpi.model.manage`, `kpi.incentive.manage`, … — RBAC arxitektori `rbac.ts` ga kiritadi.)

---

## 5. REST API kontrakti `/api/v1`

### 5.1 Konventsiyalar (karvon-admin `docs/API.md` uslubi)

| | |
|---|---|
| Base | `/api/v1/*` — sessiya cookie (`te_session`, httpOnly, Secure, SameSite=Lax); `/api/v1/public/*` — faqat so'rovnoma (token) |
| Muvaffaqiyat | `{ "data": T }` · ro'yxat `{ "data": T[], "meta": { "page", "size", "total" } }` · yaratish → **201** |
| Xato | `{ "error": { "code", "message", "fields"?, "requestId", ... } }` (xabar o'zbekcha) |
| Request id | har javobda `X-Request-Id`; `error.requestId` bilan bir xil |
| Kesh | `Cache-Control: no-store, private` (shaxsiy ma'lumot) |
| Body | `application/json` (aks holda 415), 64 KB; fayl yuklash `multipart/form-data` ≤ 20 MB |
| ID | uuid; HEMIS id'lar `hemisId` (int) alohida maydon |
| Sana | `YYYY-MM-DD`, vaqt ISO-8601 `+05:00` |
| Ballar | API'da `number` 2 xona (`79.72`); ichkarida centi-point |
| CSRF | mutatsiyalar `Origin` = ERP domeni bo'lishi shart |
| Scope | server majburan qo'llaydi: dean — o'z fakulteti, tutor — o'zi; doiradan tashqari → **404** (mavjudlik oshkor qilinmaydi) |

**Xato kodlari**

| code | HTTP | qachon |
|---|---|---|
| VALIDATION | 400 | zod/query xatolari; `fields = { "path": "xabar" }` |
| INVALID_TRANSITION | 400 | holat mashinasida ruxsat yo'q; `fields.to` + `allowed[]` |
| UNAUTHORIZED | 401 | sessiya yo'q/eskirgan |
| FORBIDDEN | 403 | ruxsat yo'q, funksiya kaliti o'chiq (`reason: "feature_disabled"`), davr yopiq (`reason: "period_closed"`) |
| NOT_FOUND | 404 | yo'q yoki scope'dan tashqari |
| CONFLICT | 409 | eskirgan `version` (`currentVersion`), unikal buzilishi, nashr qilingan versiyani tahrirlash |
| PAYLOAD_TOO_LARGE | 413 | |
| UNSUPPORTED_MEDIA_TYPE | 415 | fayl turi (magic bytes: PDF, JPEG, PNG, WebP, DOCX, XLSX) |
| RATE_LIMIT | 429 | `Retry-After` |
| HEMIS_UNAVAILABLE | 502 | HEMIS javob bermadi/5xx (sync, "ulanishni tekshirish") |
| HEMIS_AUTH_REQUIRED | 401 | HEMIS 429/`CAPTCHA_REQUIRED` → "OAuth orqali kiring" |
| INTERNAL | 500 | umumiy xabar, stack faqat server logida |

**Ro'yxat so'rovi (barcha ro'yxatlar)**
`?page=1&size=50&sort=-total,fullName&q=matn&filter[facultyId]=<uuid>,<uuid>&filter[risk]=red`
- `size` ≤ 200 (standart 50). `sort` — har resurs uchun whitelist, maksimal 3, `-` = kamayish.
- `filter[x]` — whitelist; vergul = "yoki"; `null` = IS NULL; sanalar `filter[dateFrom]`, `filter[dateTo]`.
- `q` — ILIKE (F.I.O, guruh nomi), `%`/`_` ekranlanadi.
- Eksport: ro'yxat endpointlari `Accept: text/csv` yoki `?format=csv` ni qo'llaydi (`export.excel` kaliti), katta hajm → report job.

**Optimistik qulf**: tahrirlanadigan har qatorda `version`; `PATCH` va holat o'tishlarida `version` majburiy → nomuvofiq bo'lsa 409.

### 5.2 Auth va tizim

| Method | Path | Izoh |
|---|---|---|
| GET | `/auth/hemis/employee/start?next=` | state+PKCE cookie → 302 HEMIS authorize |
| GET | `/auth/hemis/employee/callback?code&state` | **HEMIS'da ro'yxatdan o'tadigan redirect_uri** (0.1) → sessiya → 302 `next` |
| GET | `/auth/hemis/student/start`, `/auth/hemis/student/callback` | faqat so'rovnoma (ixtiyoriy) |
| POST | `/auth/tutor-login` | `{login, password}` → HEMIS `ver1/tutor/auth/login` orqali tekshiruv; 429/CAPTCHA → `HEMIS_AUTH_REQUIRED` (Server Action ham bo'lishi mumkin) |
| POST | `/auth/logout` | sessiya bekor |
| GET | `/me` | `{ id, fullName, roles[], scope: {type, facultyIds[]}, permissions[], tutorId? }` |
| GET | `/feature-flags` | joriy foydalanuvchiga ta'sir qiluvchi kalitlar `{key: boolean}` |

### 5.3 Dashboard va monitoring (faqat GET)

| Method | Path | Ruxsat | Javob / izoh |
|---|---|---|---|
| GET | `/dashboard/overview?year&facultyId` | dashboard.read | `{ cards: {students:{total,female,male}, gpaAvg, expelled, lowAttendance, visits:{done,total}}, charts: {living[], social[], gpa[], gender[], contractPayment[], regions[], attendance[], livingZone[], contractType[], grantContract:{series[], transitions[]}, tutorLoad:{avg, norm}, socialActivity:{coverage, directions[]}, districts[], faculties[], topActive[]}, asOf }` |
| GET | `/dashboard/risk` | dashboard.risk | list query; `filter[level]=high,medium,stable`, `filter[attendanceLt]`, `filter[gpaLt]`, `filter[contractDebt]`, `filter[course]`, `filter[livingCategory]`, `filter[facultyId]`, `filter[tutorId]`, `filter[educationForm]`, `filter[paymentForm]`; qator `{studentId, fullName, group, riskScore, level, critical, reasons[]}` |
| GET | `/dashboard/social-activity` | dashboard.read | kartalar + reyting ro'yxati |
| GET | `/dashboard/rating` | dashboard.read | talabalar reytingi; filtrlar: year, level, course, educationForm, langCert, sportRank |
| GET | `/dashboard/tutor-kpi?periodId&modelId` | kpi.read | `{ cards:{avg, max, students, norm, thresholdViolations}, scale[], rows:[{tutorId, fullName, students, coef, blocks:[{code,points}], A, B, total, category}] }` (`-total` bo'yicha) |
| GET | `/tutors` | tutors.read | list; sort fullName, students, risk; filter facultyId, risk; `{id, fullName, avatar, faculty, groups, students, risk:{red,yellow,green}}` |
| GET | `/tutors/:id` | tutors.read | profil + guruhlar + nishonlar (lavozim, staj, koef, reyting #) |
| GET | `/tutors/:id/students` | tutors.read | biriktirilgan talabalar (PII rolga qarab maskalanadi) |
| GET | `/monitoring/:tab` | monitoring.read | `tab ∈ students\|logins\|tasks\|academic\|attendance\|status\|social\|contract\|visits`; list query; `meta.asOf` (oxirgi sync) |
| GET | `/monitoring/ai-summary` | monitoring.read + `ai.summary` | `{ text, generatedAt, inputHash }` |
| POST | `/monitoring/ai-summary/refresh` | monitoring.read + `ai.summary` | 202 `{ jobId }` |
| GET | `/visits?view=by-tutor\|all` | visits.read | by-tutor: `{tutorId, hemisTutorId, fullName, students, visits, visited, notVisited, coverage, color}`; all: tashriflar |
| GET | `/visits/by-tutor/:tutorId/not-visited` | visits.read | tashrif etilmagan talabalar |
| GET | `/applications?facultyId&year` | applications.read | `{cards:{assigned, submitted, evaluated, approved}, rows:[{tutorId, ..., evaluatedPct}]}` |
| GET | `/students/:id` | students.read | talaba kartasi (scope + PII qoidalari) |

### 5.4 KPI — modellar va mezonlar

| Method | Path | Body / izoh |
|---|---|---|
| GET | `/kpi/models` | `[{id, code, name, kind: A\|B, activeVersion, isActive}]` |
| POST | `/kpi/models/:id/activate` | `{ version }` — faol A-modelni tanlash (admin) |
| GET | `/kpi/models/:id/versions` | `[{version, status, effectiveFrom, approvalDoc, publishedAt}]` |
| POST | `/kpi/models/:id/versions` | `{ fromVersion? }` → yangi `draft` (nusxa) |
| GET | `/kpi/models/:id/versions/:v` | to'liq ta'rif: `blocks[] → criteria[]`, `modifiers[]`, `thresholds[]`, `categories[]`, `policy` |
| PATCH | `/kpi/models/:id/versions/:v` | faqat `draft`: `{ version(lock), modifiers?, thresholds?, categories?, policy?, weights?, approvalDoc? }`; `published` → 409 |
| POST/PATCH/DELETE | `/kpi/models/:id/versions/:v/blocks[/:blockId]` | `{ code, name, max, evaluatorRole, sortOrder }` |
| POST/PATCH/DELETE | `/kpi/models/:id/versions/:v/criteria[/:criterionId]` | mezon kartasi: `{ blockId, code, name, description, mechanism, validity, kind, max, config, dataSource, evaluatorRole, evidenceRequired, extraFields: [{key,label,type:text\|number\|date\|select\|file, required, options?}], visibility, explain }` |
| POST | `/kpi/models/:id/versions/:v/validate` | `{ ok, errors[] }` (Σ=100, oraliqlar, kodlar) |
| POST | `/kpi/models/:id/versions/:v/simulate` | `{ input: KpiInput }` → `KpiResult` (sof dvigatel, saqlanmaydi) |
| POST | `/kpi/models/:id/versions/:v/publish` | `{ effectiveFrom, approvalDoc:{number,date} }` (B uchun majburiy) — keyin o'zgarmaydi |

### 5.5 KPI — davrlar, dalillar, baholash

| Method | Path | Body / izoh |
|---|---|---|
| GET/POST | `/kpi/periods` | `{ name, startsOn, endsOn, submitDeadline, modelVersionIds: {A, B?}, weights?:{wA,wB} }`; teskari/ustma-ust sanalar → 400 |
| GET/PATCH | `/kpi/periods/:id` | PATCH faqat `draft` |
| POST | `/kpi/periods/:id/transition` | `{ to: open\|review\|closed\|archived, version, note? }`; `closed` faqat chair |
| POST | `/kpi/periods/:id/reopen` | superadmin, `{ reason }` |
| GET | `/kpi/evidence` | list; filter periodId, tutorId, criterionId, status, facultyId, `overdue=true`; sort `dueAt`, `submittedAt` |
| POST | `/kpi/evidence` | `{ periodId, criterionId, claimedValue?, quantity?, fields:{}, note? }` → `draft` (tutor) |
| GET | `/kpi/evidence/:id` | `+ files[], events[], reviews[], allowedTransitions[]` |
| PATCH | `/kpi/evidence/:id` | `draft`/`returned` holatda `{version, claimedValue?, quantity?, fields?, note?}` |
| POST | `/kpi/evidence/:id/files` | multipart `file` (magic bytes tekshiruvi, ≤20 MB, antivirus ixtiyoriy) → `{fileId, name, size, mime}` |
| DELETE | `/kpi/evidence/:id/files/:fileId` | faqat `draft`/`returned` |
| POST | `/kpi/evidence/:id/transition` | `{ to: submitted\|draft\|reviewing\|approved\|rejected\|returned, version, score?, approvedQuantity?, comment? }` — 4.1 qoidalari; xato → `INVALID_TRANSITION` |
| GET | `/kpi/review-queue` | reviewer navbati: `{id, tutor, criterion, submittedAt, dueAt, slaState: ok\|due_soon\|overdue, attempt}` (`dueAt` bo'yicha) |
| POST | `/kpi/flags` | `{ tutorId, periodId, flag: false_data\|serious_offense\|student_winner, value, evidenceRef, note }` (taklif → chair tasdiqlaydi) |
| POST | `/kpi/flags/:id/confirm` | chair |
| GET | `/files/:id` | himoyalangan yuklab olish (scope tekshiruvi, `Content-Disposition: attachment`, `nosniff`) |

### 5.6 KPI — natijalar, reyting, rag'bat, tanlov

| Method | Path | Izoh |
|---|---|---|
| GET | `/kpi/results?periodId` | list (`-total` standart), `{tutorId, A, B, total, category, status: provisional\|final, thresholdsFailed[]}` |
| GET | `/kpi/results/:tutorId?periodId` | to'liq `KpiResult` ("Tyutor KPI tahlili" paneli uchun) |
| POST | `/kpi/results/recalculate` | `{ periodId, tutorIds? }` → 202 `{ jobId }` (admin; `closed` davrda 403) |
| GET | `/kpi/rating?periodId&facultyId&scope=A\|B\|total` | o'rin, ball; tyutor uchun `rating.visible_to_tutors` |
| GET | `/kpi/incentives?periodId` | `{ distribution: [{from,to,count}], rows:[{tutorId, category, bonusCapPercent, percent, groupId}] }` |
| PUT | `/kpi/incentives/:tutorId` | `{ periodId, percent (≤ bonusCapPercent), orderNo?, version }` |
| POST | `/kpi/incentives/groups` | `{ periodId, mode: rank\|score, groups:[{name, from, to}] }` |
| GET/POST | `/kpi/contests` | `{ year, name, stages:[{code, name, startsOn, endsOn}], candidateRule: {topN?, minCategory?} }` |
| POST | `/kpi/contests/:id/candidates` | `{ tutorIds[] }` yoki `{ fromRating: true }` |
| POST | `/kpi/contests/:id/scores` | hakam: `{ candidateId, criteria:{code: score}, comment }` |
| POST | `/kpi/contests/:id/transition` | `{ to: nomination\|judging\|finished }` |

### 5.7 Hisobotlar, sozlamalar, audit, bildirishnomalar

| Method | Path | Izoh |
|---|---|---|
| POST | `/reports` | `{ type: commission_protocol\|kpi_rating\|incentives\|monitoring\|visits\|anomalies, format: pdf\|xlsx\|csv, params:{} }` → 202 `{ id, status: queued }` |
| GET | `/reports`, `/reports/:id` | `status: queued\|running\|ready\|failed`, `fileId` |
| GET | `/reports/:id/download` | fayl |
| GET | `/settings/feature-flags` · PUT `/settings/feature-flags/:key` | `{ enabled, version }` (audit) |
| GET | `/settings/integrations` | `[{ key: hemis_api\|hemis_oauth_employee\|telegram\|smtp, configured, updatedAt, lastCheck:{ok, at, message} }]` — **sir qiymatlari hech qachon qaytmaydi** |
| PUT | `/settings/integrations/:key` | `{ baseUrl?, clientId?, secret? }` (faqat yozish; secret-box bilan shifrlanadi) |
| POST | `/settings/integrations/:key/test` | ulanishni tekshirish → `{ ok, latencyMs, message }` |
| GET/PUT | `/settings/participants` | lavozim/xodim turi bo'yicha qoidalar + istisnolar |
| GET/PUT | `/settings/calendar` | ish kunlari, bayramlar |
| GET/PUT | `/settings/risk-rules` | 6.3 chegaralari |
| GET/POST/PATCH | `/users`, `/users/:id` | rollar, scope (fakultet), komissiya a'zoligi |
| GET | `/audit-log` | sort at; filter actorId, entity, entityId, action, dateFrom/To |
| GET | `/notifications?unread=true` · POST `/notifications/read` `{ ids[] \| all:true }` | |
| GET | `/anomalies` · POST `/anomalies/:id/transition` `{ to: ack\|resolved, note }` | |
| GET | `/jobs`, `/jobs/:id` · POST `/jobs/hemis-sync/run` | admin; ish holati, oxirgi xato |
| POST | `/internal/cron/:job` | faqat server/cron (`CRON_SECRET` sarlavhasi, IP allowlist), brauzerdan emas |

### 5.8 Public (so'rovnoma)

| Method | Path | Izoh |
|---|---|---|
| GET | `/public/surveys/:token` | bir martalik guruh havolasi/QR tokeni → savollar (tyutor ismi, F.I.O emas talaba) |
| POST | `/public/surveys/:token/answers` | `{ answers:{q: 1..5}, website:"" }` — anonim; qurilma bo'yicha takrorlanishga qarshi (imzolangan cookie + rate-limit + IP heshi, IP o'zi saqlanmaydi); student OAuth rejimida `hemis_student_id` hesh sifatida |

### 5.9 Server Action yoki Route Handler?

Qoida (karvon-admin kabi): **biznes mantiq `src/server/services/*` da**, Server Action va Route Handler — ikkalasi ham shu funksiyalarni chaqiruvchi yupqa qatlam.

| Amal | Server Action | Route Handler | Sabab |
|---|---|---|---|
| Formalar: dalil yaratish/tahrirlash, holat o'tishlari, review, mezon konstruktori, davr, sozlamalar, ustama | ✓ (asosiy) | ✓ (bir xil servis, test/integratsiya uchun) | progressive enhancement, `revalidatePath` |
| Ro'yxatlar/jadvallar, dashboard, monitoring | RSC'da to'g'ridan-to'g'ri servis | ✓ (client filtr/sahifalash, CSV) | |
| Fayl yuklash (multipart, 20 MB) | | ✓ | streaming, limitlar |
| Fayl/hisobot yuklab olish | | ✓ | sarlavhalar |
| OAuth start/callback | | ✓ | redirect, cookie |
| So'rovnoma (public) | | ✓ | login'siz, rate-limit |
| Cron/fon ishlari triggeri | | ✓ (`/internal/cron/*`) | tashqi scheduler |
| `simulate`, `recalculate` | ✓ | ✓ | |

---

## 6. Fon ishlari

Ish navbati: PostgreSQL jadvali `jobs` (`SELECT … FOR UPDATE SKIP LOCKED`, qayta urinish exponential backoff, `max_attempts=5`, idempotentlik kaliti) — alohida broker shart emas. Trigger: tizim cron'i (`/internal/cron/:job`) yoki `node scripts/worker.ts`. Har ish `job_runs` ga yoziladi (boshlanish, tugash, soni, xato), xato admin'ga bildirishnoma.

| Ish | Jadval | Kalit (feature flag) | Nima qiladi |
|---|---|---|---|
| `hemis-sync:reference` | kunda 1 (02:00) | `integration.hemis` | department-list, group-list, employee-list |
| `hemis-sync:students` | kunda 1 (02:30) + qo'lda | `integration.hemis` | student-list (`tutor_pin` bo'yicha biriktirish) |
| `hemis-sync:activity` | har 6 soatda | `integration.hemis` | attendance-stat/list, student-gpa-list, contract-list, visit-list, social-activity, poll-list, task |
| `kpi:nightly-recalc` | kunda 1 (04:00) | `jobs.nightly_recalc` | `open`/`review` davrlar uchun metrics build + `computeKpi` (faqat hash o'zgarganlar) |
| `kpi:recalc-on-event` | hodisa | — | dalil approved/flag tasdiqlandi → shu tyutor qayta hisob |
| `anomaly:check` | sync'dan keyin | `anomaly.check` | 6.3 qoidalari |
| `risk:score` | sync'dan keyin | — | talaba risk bali (6.3) |
| `sla:tick` | har soat (ish vaqti) | — | due_soon/overdue eslatmalar |
| `ai:summary` | kunda 1 + qo'lda | `ai.summary` | 6.4 |
| `report:render` | navbat | `export.*` | PDF/Excel |
| `notify:dispatch` | navbat | `notify.email`, `notify.telegram` | email/Telegram |

### 6.1 HEMIS sinxronlash

- Faqat **ma'lumot yuklash kaliti** (`HEMIS_API_TOKEN`, 0.2) bilan, faqat serverdan. `limit=200`, sahifama-sahifa, so'rovlar orasida pauza (IP rate-limit), 429 → `Retry-After`/backoff.
- Har javob: avval HTTP status, keyin `{success, data, error}` (Backend) yoki `{ok, status_code, data}` (Tutor API) — zod bilan validatsiya; noto'g'ri yozuv tashlanadi va `sync_errors` ga yoziladi (butun sync yiqilmaydi).
- **Upsert by `hemisId`**, `syncedAt`, `syncRunId`; HEMIS'da yo'qolgan yozuv `deletedAt` (soft), biriktirish tarixi saqlanadi (`tutor_assignments` — KPI davri bo'yicha "kim qachon kimning tyutori").
- PII: `passport_pin`, `passport_number` mapper darajasida **tashlanadi** (bazaga kelmaydi).
- Snapshot: davr uchun metrikalar `kpi_input_snapshots` ga hash bilan qotiriladi (keyingi HEMIS o'zgarishlari yopilgan davrni buzmaydi).

### 6.2 Tungi KPI qayta hisob

```
for period in periods(status ∈ {open, review}):
  for tutor in participants(period):
    input = buildMetrics(snapshot(tutor, period)) ⊕ manual ⊕ evidence ⊕ flags
    if hash(input, modelVersion, ENGINE_VERSION) == stored.hash: continue
    result = computeKpi(input, modelVersion, policy)   # sof
    upsert kpi_results(status=provisional, …)
  recompute ranks (determinik tie-break 3.9)
```
`closed` davrlar hech qachon qayta hisoblanmaydi. `ENGINE_VERSION` o'zgarsa — faqat ochiq davrlar qayta hisoblanadi, natija farqlari `kpi_result_diffs` ga yoziladi (regressiyani ko'rish uchun).

### 6.3 Risk va anomaliya qoidalari

**Anomaliya (ma'lumot nomuvofiqligi)** — qoidalar konfiguratsiyada, har biri `severity`, `entity`, `details`:

| Kod | Qoida | Misol (namuna saytda kuzatilgan) | Severity |
|---|---|---|---|
| `tutor_overload` | tyutor talabalari > me'yor max (150) | 260 talaba / 57 guruh | high |
| `tutor_underload` | < me'yor min (120) | koef ×0.95 qo'llanadi — ogohlantirish | low |
| `sum_mismatch` | bo'linmalar yig'indisi ≠ jami (kontrakt <25/25/50/75/100% yig'indisi > kontraktdagilar; qiz+o'g'il ≠ jami; uyda+TTJ+ijara > jami) | kontrakt bo'linmalari umumiydan katta | high |
| `attendance_gap` | |kunlik% − oylik%| > 25 p.p. | 88.5% vs 40.4% | medium |
| `orphan_students` | `tutor_pin` bo'sh yoki ERP'da yo'q xodim | | medium |
| `visit_outside_period` / `visit_geo_far` | tashrif sanasi kelajakda; geo manzildan > X km | | medium |
| `visit_burst` | bir kunda > N tashrif (soxta ma'lumot gumoni) | | medium |
| `stale_sync` | oxirgi muvaffaqiyatli sync > 48 soat | | high |
| `demo_data` | KPI natijalari < 20% tyutorlar uchun mavjud (to'liq emas) | 3 tyutor | low |
| `evidence_duplicate_file` | bir xil fayl hesh'i turli tyutorlarda | | medium |

Anomaliya UI'da: tegishli jadval qatorida belgi + `/anomalies` ro'yxati; `high` anomaliyali tyutor KPI natijasiga **warning** qo'shiladi (ballni o'zgartirmaydi; soxta ma'lumot faqat inson qarori bilan, 3.5).

**Talaba risk bali** (shaffof, 0–100): `risk = Σ w_k · signal_k`, masalan davomat<75 (25), GPA<2.4 (20), akademik qarz (15), kontrakt qarzi >50% (15), intizomiy chora (15), ijtimoiy toifa/yetim + ijara (10). `≥60` yuqori, `35–59` o'rta, `<35` barqaror; "Kritik" — yuqori + ≥2 signal. Har qatorda `reasons[]`.

### 6.4 AI xulosa (ixtiyoriy)

- Faqat `ai.summary` kaliti yoqilgan bo'lsa; model provayderi va kaliti — infra/xavfsizlik arxitektori bilan kelishiladi.
- Kirish: **faqat agregatlar** (fakultet/tyutor kesimidagi sonlar, foizlar, anomaliyalar) — talabalar F.I.O, telefon, manzil yuborilmaydi; tyutor ismlari o'rniga taxalluslar (`T-017`), javobdan keyin qayta almashtiriladi.
- Natija `ai_summaries` ga `inputHash` bilan keshlanadi; "Yangilash" — rate-limit (soatiga 1). UI'da "AI tomonidan yaratilgan, tekshiring" belgisi. KPI ballariga AI **ta'sir qilmaydi**.

### 6.5 Hisobot render

PDF bayonnoma — server tomonda HTML shablon → PDF (kutubxona tanlovi frontend/infra arxitektori bilan), Excel — `xlsx` yozuvchi. Fayllar `UPLOAD_DIR/reports/YYYY/MM/<uuid>.<ext>`, 30 kun saqlanadi, yuklab olish scope tekshiruvi bilan.

---

## 7. Ochiq masalalar

| # | Masala | Taklif (standart) | Kim hal qiladi |
|---|---|---|---|
| 1 | ERP prod domeni (callback URL uchun) | `tyutor.nspi.uz` | foydalanuvchi / infra |
| 2 | HEMIS'da OAuth client ro'yxati (xodim + talaba, dev client) | 0.1 jadvali | foydalanuvchi (HEMIS admin) |
| 3 | 100 dan oshish chegarasi (501) | `clamp 100` + `overflow` ko'rsatiladi | rahbariyat |
| 4 | 0 ball toifasi | `not_evaluated` | rahbariyat |
| 5 | `false_data` −10% tartibi (cap'dan keyin) | 3.5 | rahbariyat |
| 6 | `student_winner` +15 bir marta yoki har g'olib uchun | bir marta | rahbariyat |
| 7 | 501-A 19 mezon turlari va oraliqlari | seed paytida 2-ilova matnidan | normativ tahlilchi |
| 8 | "Eng yaxshi tyutor" (3-ilova) bosqich va mezonlari | generik model (5.6), PDF matni bo'yicha seed | normativ tahlilchi |
| 9 | Ish haftasi 5 yoki 6 kun (SLA) | sozlanadi, standart 6 kun (OTM) | admin |
| 10 | 656 dagi range chegaralari (2.1, 2.2) | 3.11 dagi misol qiymatlar — tasdiqlanishi kerak | rahbariyat |
