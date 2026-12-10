# KPI — normativ spetsifikatsiya (N1)

> Muallif: **N1** (senior normativ ekspert, KPI auditori) · 2026-12-10 · holat: **Q qabul qildi (2026-12-10, D-56…D-59: talqinlar, 501 hammasi `commission`, `over_norm` davr yopishda tasdiq); [?] savollar — foydalanuvchiga Q-18**.
> Maqsad: KPI dvigateli (`src/server/kpi/engine`, B3), seed (`src/db/seed/kpi-*.ts`, B1) va UI (F3) normativ hujjatlarga **band-ba-band**
> mos bo'lishi. Golden fiksturalar: `tests/fixtures/kpi/golden-501.json` (18 holat), `golden-656.json` (19 holat).
> ARCHITECTURE.md §7 bilan farq bo'lsa — bu hujjat **taklif**, yakuniy qarorni Q (DECISIONS.md) qabul qiladi.

**Belgilar:** **[N]** — normativ matnda bevosita bor. **[T]** — N1 tavsiya etgan talqin: OTMning **ichki tartib-qoida hujjati**
(Ishchi komissiya qarori / rektor buyrug'i, raqami va sanasi bilan) orqali tasdiqlanishi **shart**. **[?]** — ochiq huquqiy savol (§11).

---

## 0. Manbalar va ishonchlilik

| Manba | Holat | Izoh |
|---|---|---|
| `docs/reference/501-ilova2-kpi-nizom.pdf` (2-ilova, KPI namunaviy nizomi, 3 bet, 14 band) | **To'liq o'qildi** (Read, matn qatlami) | Asosiy manba: §3 (7 yo'nalish / 19 mezon), §4–§9 (tartib, toifa, ustama), §10–§12 (jarima/imtiyoz) |
| `docs/reference/501-ilova1-chora-tadbir.pdf` (1-ilova, chora-tadbirlar rejasi, 13 band) | **To'liq o'qildi** | KPI uchun ahamiyatli: 8-band (KPI, reyting, jazo/rag'bat), 9-band (ustama, tanlov), 10.3 (har chorak onlayn hisobot), 13.2 (guruhda anonim fikr-mulohaza) |
| `docs/reference/501-ilova3-tanlov.pdf` (3-ilova, "Eng yaxshi tyutor") | KPI hisobiga ta'sir qilmaydi — **BRIEF.md dagi direktor xulosasiga tayanildi** (alohida tekshirilmadi) | KPI dan alohida jarayon (Sprint 4) |
| **VM 656-son qarori (17.10.2025)** | **Matn repoda YO'Q** | 656 modeli faqat BRIEF.md §3 (tyutor.hemis.uz "Tyutor KPI" tabi kuzatuvi) va A3 §3.11 dan. **656 bo'yicha barcha oraliq chegaralari, formulalar va metrikalar — [T], rasmiy matn bilan solishtirilmagan** (Q-07). |
| `docs/reference/hemis-openapi.json` | Endpoint/parametrlar tekshirildi | Ko'p endpointlarda javob sxemasi yo'q → maydon nomlari B2 mock / integratsiya testida tasdiqlanadi |
| ARCHITECTURE.md §6–§7, A3 §3, DECISIONS D-16…D-24, D-40 | O'qildi | Dvigatel shartnomasi, `types.ts` (B3) — o'qildi, tahrirlanmadi |

---

## 1. 501-son buyruq 2-ilova — umumiy qoidalar (band → tizim qoidasi)

| Band | Normativ matn (qisqa) | Tizimdagi qoida |
|---|---|---|
| §3 | 100 ballik shkala, 7 yo'nalish | `otfiv501` A-modeli: Σ blok max = 100, 19 mezon (§2). **[N]** |
| §4 | Har o'quv yili boshida rektor Ishchi komissiya tarkibini tasdiqlaydi | `user_roles` (`commission_member`, `commission_chair`) `basis_doc` = buyruq №/sana, `valid_from/to` = o'quv yili. **[N]** |
| §5 | Komissiya raisi — yoshlar masalalari bo'yicha 1-prorektor | `commission_chair` roli bitta faol shaxsda. **[N]** |
| §6 | Tyutor **har chorak yakunida har bir mezon bo'yicha** dalil (bayonnoma, video, foto, hisobot) topshiradi, **komissiya belgilagan tartibda** | Davr turi `quarter`; dalil `kpi_submissions` (mezon kesimida). Fayl turlari/hajmi — komissiya tartibi **[T]**. |
| §7 | Komissiya **3 ish kunida** ko'rib chiqadi, **ballarni belgilaydi**, toifalar bo'yicha ro'yxatni bayonnoma bilan rektorga beradi | SLA 3 ish kuni (Q-10: 5/6 kunlik hafta). Ballarni **komissiya** belgilaydi → avtomatik metrika faqat **taklif** bo'lishi mumkin (§2.3). Davr yopilganda bayonnoma eksporti (PDF). |
| §7 | Toifalar: a'lo 86–100; yaxshi 71–85; qoniqarli 56–70; qoniqarsiz 1–55 | §4 jadvali. Butun son oraliqlari → kasr uchun `≥` semantikasi (D-20) **[T]** |
| §8 | Ustama bazaviy oylik maoshiga: ≤100% / ≤50% / ≤25%, "moliyaviy imkoniyatdan kelib chiqqan holda"; 1–55 — intizomiy chora bo'yicha ish beruvchiga **taklif** | Dvigatel faqat `bonusCapPercent`; aniq foiz — `incentives` (inson qarori, ≤ cap). Qoniqarsiz — avtomatik jazo **emas**, faqat "taklif" belgisi. **[N]** |
| §9 | Har o'quv yili yakunida Ilmiy kengashda muhokama | Yillik davr (`kind=year`) — hisobot + Ilmiy kengash qarori № (Q-16). Yillik ball formulasi nizomda yo'q **[?] L-07** |
| §10 | O'rganish jarayonida **asossiz yoki soxta** ma'lumot → **umumiy olgan ballarining 10%** jarima | `false_data` ×0.90, cap'dan keyin (D-17). Flag — komissiya qarori + dalil havolasi (`kpi_flags`). §5.2 |
| §11 | Hisobot davrida biriktirilgan talabalar **respublika yoki xalqaro** tanlov/musobaqa/olimpiadada **g'olib** → **15 ball imtiyoz** | `student_winner` +15 (standart bir marta, Q-05). §5.3 |
| §12 | Tyutorlik Nizomida belgilangan **me'yordan ortiq** talaba biriktirilgan tyutorga **Ishchi komissiya qaroriga asosan** umumiy balining **10%** imtiyoz | `over_norm` ×1.10. **Diqqat:** "komissiya qaroriga asosan" — avtomatik emas; me'yor 501 da emas, boshqa Nizomda. §5.1 |
| §13 | Eng samarali tyutorlar xorijga tajriba almashishga | Reyting hisobotida "tavsiya" belgisi (ixtiyoriy). |
| §14 | Nizolar qonunchilikda belgilangan tartibda | `kpi_submissions.type = dispute` → komissiya `override` (A3 §4). Sudgacha tartib — ichki hujjat **[T]**. |

---

## 2. 501 — 19 mezon (A-blok, `otfiv501`)

**Umumiy normativ xulosa.** 2-ilova mezon ichidagi ball taqsimotini (qancha tadbir = necha ball) **belgilamaydi**: faqat maksimal ball
va "ballarni Ishchi komissiya belgilaydi" (§7). Shuning uchun:
- **[N]** Har mezon bo'yicha yakuniy ball — **komissiya** qarori. Avtomatik HEMIS metrikasi bilan hisoblangan ball faqat **taklif** (komissiya
  `override` bilan o'zgartira oladi, izoh majburiy).
- **[T]** Standart tur — `manual_scale` (qadam 0.5, `levels` — komissiya rubrikasi). Ob'ektiv o'lchanadigan mezonlar uchun `boolean` /
  `quantity_capped` / `auto_metric` — **faqat ichki tartib-qoida (rubrika) tasdiqlangandan keyin** va o'sha hujjat raqami
  `kpi_model_versions.approval_doc_number` ga yoziladi.
- **[T]** Baholovchi — barcha 7 yo'nalish uchun **`commission`**. Profilaktika inspektori (IV) va dekan — faqat `precheck_note`
  (xulosa), ball qo'ymaydi (ARCH §7.10 dagi `IV evaluator prevention_inspector` 501 §7 ga zid — L-08).
- Davriylik: **chorak** (§6). "O'quv yili davomida" deyilgan mezonlar (V.b) — §2.2 izohiga qarang.

### 2.1 Jadval

Ustunlar: **Tur** — tavsiya etilgan `kind` (golden fiksturadagi bilan bir xil); **HEMIS** — avtomatlashtirish/qo'llab-quvvatlash manbasi
(`/ver1/tutor/*` — Tutor API, tyutor JWT; `/v1/data/*` — Backend API, admin token; sinxron B1, sahifalar HEMIS'ni chaqirmaydi).

| Kod | Band | Max | Tur [T] | Talab qilinadigan dalil | Baholaydi | HEMIS / ERP manbasi (avtomatlashtirish) | Noaniqlik → tavsiya etilgan talqin |
|---|---|---|---|---|---|---|---|
| I.a | §3 I a | 5 | `manual_scale` (0.5) | Komissiya o'tkazgan test/suhbat bayonnomasi yoki test natijasi (%) | commission | Yo'q (HEMIS'da tyutor bilimi yo'q). ERP'da ichki test bo'lsa — `range` (masalan ≥90%→5) | "Xabardorlik" qanday o'lchanadi — aniqlanmagan. **[T]** chorakda 1 marta test, natija % → komissiya rubrikasi |
| I.b | §3 I b | 5 | `manual_scale` (0.5) | Tanishtirish bayonnomasi + talabalar imzo varag'i (sana, mavzu) | commission | Yordamchi metrika: imzolagan / biriktirilgan talabalar % (ERP, `tutor_students`) | Ulush talab qilinadimi — yo'q. **[T]** 100% → 5, rubrika komissiyada |
| II.a | §3 II a | 5 | `manual_scale` (0.5) | To'garak/ARM ma'lumot berish bayonnomasi, jalb qilinganlar ro'yxati | commission | `student_profile_ext.sport_club/science_club` (Excel), `/v1/tutor/social-activity/applications` (yo'nalish kodi) | "Jalb qilinganligi" ulush bilanmi — aniqlanmagan |
| II.b | §3 II b | 4 | `manual_scale` (0.5) | Maslahatlar jurnali (sana, talaba, mavzu; yakka/jamoaviy) | commission | Yo'q | Miqdor me'yori yo'q. **[T]** jurnal mavjudligi + muntazamlik rubrikasi |
| II.c | §3 II c | 5 | `manual_scale` (0.5) | Jalb qilingan talabalar ro'yxati, to'garak ma'lumotnomasi | commission | `student_profile_ext.*_club` qamrovi % | "OTM yaqinida" — hudud chegarasi yo'q |
| II.d | §3 II d | 6 | `quantity_capped` (perUnit 2, cap 6) | Har tashrif: buyruq/ro'yxat, foto, chipta/ma'lumotnoma | commission (dalilni tasdiqlaydi, miqdor = `approved_quantity`) | Yo'q | 2 ball/tashrif — **[T]** (nizomda yo'q). Bir tashrifga kamida N talaba — ichki qoida |
| III.a | §3 III a | 5 | `manual_scale` (0.5) | Tadbir dasturi, foto/video, ishtirokchilar ro'yxati, tashabbus dalili | commission | `/v1/tutor/social-activity/applications` (tasdiqlangan arizalar soni) — yordamchi | "Faollik va tashabbus" — sifat bahosi, rubrika kerak |
| III.b | §3 III b | 6 | `manual_scale` (0.5) | Bayram tadbirlari dalillari (sana — rasmiy sana bilan mos) | commission | Yo'q | — |
| III.c | §3 III c | 5 | `manual_scale` (0.5) | Targ'ibot dalili, ishtirokchi talabalar ro'yxati, ariza/sertifikat | commission | `/v1/data/student-certificate-list` (ishtirok sertifikatlari) — yordamchi | §11 (+15 g'olib) bilan **ikki marta hisoblamaslik**: g'oliblik faqat §11 da, III.c — targ'ibot/jalb |
| IV.a | §3 IV a | 5 | `manual_scale` (0.5) | Targ'ibot tadbirlari bayonnomasi, foto | commission (inspektor xulosasi bilan) | Yo'q | — |
| IV.b | §3 IV b | 5 | `manual_scale` (0.5) | Profilaktik tadbirlarda ishtirok etgan talabalar ro'yxati | commission | Yo'q | — |
| IV.c | §3 IV c | 5 | `manual_scale` (0.5) | Moyil talabalar bilan ishlash jurnali (shaxsiy ma'lumot — cheklangan ko'rish) | commission | Moyil talabalar ro'yxati: `student_risk_scores` (ERP), HEMIS `studentStatus` — yordamchi | "Moyil talaba" ta'rifi yo'q **[?] L-12**; PII — faqat `students.read_sensitive` |
| V.a | §3 V a | 4 | `manual_scale` (0.5) (keyin `auto_metric` mumkin) | ERP/HEMIS anketasi to'liqligi hisobotining skrini | commission | **Kuchli avtomatlashtirish:** `/ver1/tutor/student/view` / `/v1/data/student-list`: `_student_living_status` (`studentLivingStatus`), `_accommodation`, `current_*` manzil, `geo_location`, `roommate_count`; "yangilab borilganligi" — `/ver1/tutor/student/history` yoki `updated_at` davr ichida. Metrika `students.living_profile_complete_pct` | **[T]** to'liqlik ≥95% → 4 (chiziqli). Ichki qoida bilan |
| V.b | §3 V b | 4 | `boolean` | Ijara xonadonlari bazasi (ERP reyestri yoki fayl): manzil, sig'im, egasining roziligi | commission | ERP ichki reyestri (HEMIS'da yo'q) | "O'quv yili davomida" — chorakda qanday? **[T]** baza o'quv yilida bir marta yaratiladi va har chorakda **yangilangan** bo'lsa `approved=true` |
| V.c | §3 V c | 12 | `auto_metric` `visits.coverage_pct`, linear, threshold 80% → **taklif**; komissiya `override` | Tashriflar (geolokatsiya, izoh), muammo bo'yicha mas'ullarga yuborilgan axborot nusxasi | commission | `/ver1/tutor/student/visit-list` → `tutorVisits[].created_at`, `geolocation`, `comment`; ERP `visits` (`kind`, `geo_*`, `result`) | **Muhim [N]:** maxraj — **TTJ, ijara, xususiy yoki qarindosh uyida yashovchi** talabalar (o'z uyida yashovchilar EMAS). Nizom 2 qismli: "xabar olinganligi" + "muammolar bartaraf etilganligi / axborot kiritilganligi" — qamrov faqat 1-qism. **[T]** 80% chegara va chiziqli formula — ichki qoida |
| VI.a | §3 VI a | 5 | `manual_scale` (0.5) | Ota-onalar yig'ilishi bayonnomasi (onlayn/oflayn), aloqa jurnali | commission | `parent_phone` mavjudligi % (`students.parent_phone_enc`) — yordamchi | — |
| VI.b | §3 VI b | 5 | `manual_scale` (0.5) | Mahalla/inspektor bilan hamkorlik dalili (xat, bayonnoma, foto) | commission | Yo'q | — |
| VI.c | §3 VI c | 4 | `manual_scale` (0.5) | Muhtoj talabalar bilan ishlash dalili (ariza, yordam, yo'naltirish) | commission | `socialCategory` (`/v1/data/student-list`), `povertyLevel`, `student_profile_ext.orphan_status/disability_*` → maxraj | "Ehtiyojmand" ta'rifi — HEMIS `socialCategory` + ijtimoiy himoya reyestri **[T]** |
| VII | §3 VII | 5 | `survey` (1–5, ≥5 respondent, ≥30% ulush) | — (anonim so'rovnoma) | tizim (anonim) | ERP so'rovnomasi `/s/[token]` (D-37). HEMIS `/v1/data/poll-list` — muqobil, lekin anonimlik kafolati yo'q | Shkala, savollar, minimal ishtirok — nizomda yo'q **[T]**. Savollar mazmuni **[N]**: odob-axloq, madaniyat, do'stona munosabat, shaxsiy sifatlar |

### 2.2 501 bo'yicha qo'shimcha talqinlar

1. **Dalil talabi [N]** (§6): har mezon bo'yicha dalil (bayonnoma, video, foto, hisobot). `evidenceRequired=true` — VII dan tashqari hammasi.
   V.c avtomatik bo'lsa ham "muammo/axborot" qismi uchun dalil talab qilinadi.
2. **Chorak ichida 0 ball [T]**: dalil topshirilmagan mezon — `policy.missing = zero` (0, "ma'lumot yo'q"). Komissiya "qaytarish" (returned)
   holatida SLA tugasa — 0. Bu ichki qoidada yozilishi kerak.
3. **Ikki marta hisoblash taqiqi [T]**: bitta tadbir bitta mezonda hisoblanadi (masalan profilaktik tadbir IV.b yoki III.a — tyutor
   tanlaydi, komissiya tekshiradi). `files.sha256` bir xil fayl turli mezonlarda — anomaliya `evidence_duplicate`.
4. **Avtomatik ball = taklif [N §7]**: `auto_metric` mezonida komissiya `override` qilsa, `kpi_scores.source = override`, izoh majburiy.

---

## 3. VM 656 modeli — 5 blok / 13 mezon (`vm656`)

> **Ogohlantirish:** 656-qaror matni repoda yo'q. Quyidagi max ballar, bloklar, baholovchilar, shkala, chegaraviy talablar va yuklama
> koeffitsienti — BRIEF.md (direktor tasdiqlagan kuzatuv) **[N*]**. Mezon ichidagi formulalar/oraliqlar — A3 misol qiymatlari **[T]**, Q-07.

| Kod | Max | Tur [T] | Dalil | Baholaydi [N*] | HEMIS manbasi / metrika | Noaniqlik → talqin |
|---|---|---|---|---|---|---|
| 1.1 Tashrif qamrovi | 12 | `auto_metric` `visits.coverage_pct`, linear, threshold 80% | — (geolokatsiyali tashrif) | avtomatik | `/ver1/tutor/student/visit-list` (`tutorVisits[]`), ERP `visits`. Num = davrda ≥1 tashrif qilingan **noyob** talabalar; den = davr boshida qotirilgan `kpi_participants.student_count` | Maxraj: barcha biriktirilganmi yoki faqat TTJ/ijaradagilar? tyutor.hemis.uz misoli "111/132" — **barcha biriktirilgan** **[T]**. Onlayn tashrif (`kind=online`) hisoblanmaydi **[T]** |
| 1.2 Ma'naviyat darslari | 7 | `auto_metric` `spirit.lessons_pct`, linear, threshold 100% | Dars jurnali | avtomatik | `/ver1/tutor/schedule/lessons` + `/ver1/tutor/attendance/by-subject` ("Ma'naviyat soati" fani kodi) — **tasdiqlanmagan**; bo'lmasa ERP dars jurnali | Reja (maxraj) qayerdan — o'quv reja/jadval **[?]** |
| 1.3 Talabalar so'rovi | 6 | `survey` (1–5; ≥5; ≥30%) | — | avtomatik (anonim) | ERP `/s/[token]` | 501 VII bilan bir xil so'rovnoma ishlatilishi mumkin |
| 2.1 Davomat | 9 | `auto_metric` ranges: ≥95→9; [90;95)→7; [80;90)→5; <80→2 | — | avtomatik | `/v1/data/attendance-stat` (`_group`, `date_from/to`) yoki `/ver1/tutor/attendance/statistic`. Metrika: davr bo'yicha **dars soatlari** ulushi (kunlik emas) | BRIEF: kunlik 88.5% vs oylik 40.4% — formula bir xil bo'lishi shart. "Dinamika" (o'sish) ma'nosi **[?] L-14**. `<80 → 2` (0% da ham 2) — shubhali **[T]** Q-07 |
| 2.2 O'zlashtirish | 9 | `auto_metric` ranges: ≥90→9; [80;90)→7; [70;80)→4; <70→1 | — | avtomatik | `/ver1/tutor/grade/debtors`, `/v1/data/student-gpa-list` (`avg_gpa`). Metrika `academic.no_debt_pct` = akademik qarzsizlar / biriktirilganlar | "Dinamika" — oldingi davrga nisbatan o'zgarishmi? **[?] L-14** |
| 2.3 Ijtimoiy faollik | 7 | `auto_metric` `social.activity_index` (0–100), linear, threshold 100 | — | avtomatik | `/v1/tutor/social-activity/applications` (tasdiqlangan), `/v1/tutor/social-activity/directions` (11 yo'nalish max) | Indeks formulasi tyutor.hemis.uz da yopiq **[?]** |
| 3.1 Ijtimoiy-psixologik muhit | 8 | `manual_scale` (0.5) | Rubrika varag'i | Rahbariyat bo'limi (`leadership`) | — | — |
| 3.2 Tadbir/tashriflar | 7 | `manual_scale` (0.5) | Tadbir dalillari | `leadership` | — | — |
| 3.3 Yillik hisobot | 5 | `boolean` (`frequency=year`) | Yillik hisobot fayli | `leadership` | — | Choraklik davrda — hisoblanmaydi yoki yil oxirida **[T]**: faqat `kind=year` davrda; chorakda `pending` emas, mezon chiqarilmaydi — B3 bilan kelishiladi |
| 4.1 Huquqbuzarlikning oldini olish | 9 | `manual_scale` (0.5) | Profilaktika ishlari dalili | Profilaktika inspektori (`prevention_inspector`) | — | — |
| 4.2 Hamkorlik tadbirlari | 6 | `quantity_capped` (3/tadbir, cap 6) | Har tadbir dalili | `prevention_inspector` | — | 3 ball/tadbir — **[T]** |
| 5.1 Malaka oshirish | 8 | `auto_metric` `training.hours`, linear, threshold 72 soat | Sertifikat (soat ko'rsatilgan) | avtomatik (aslida dalil asosida) | HEMIS'da tyutor malaka oshirish soati **topilmadi** → ERP dalil (`kpi_evidence_items.number_value`) | **[T]** `range`/`quantity` + dalil tasdig'i to'g'riroq; 72 soat — yillik me'yor |
| 5.2 Tizimdan foydalanish | 7 | `auto_metric` `system.usage_score` (0–100), linear, threshold 100 | — | avtomatik | `/ver1/tutor/statistics/rating` → `overall_score` (tashrif 30/vazifa 25/qamrov 20/login 15/muntazamlik 10) | Bu HEMIS foydalanish reytingi — **faqat 5.2 uchun** mos; vazirlik KPI'si emas (BRIEF) |

---

## 4. Toifa va ustama (faqat A bo'yicha)

| Model | Kod | Shart (`≥` pastki chegara, D-20) | Ustama chegarasi | Normativ |
|---|---|---|---|---|
| 501 | `excellent` (a'lo) | A ≥ 86 | ≤ 100% bazaviy oylik | §7, §8 **[N]** |
| 501 | `good` (yaxshi) | 71 ≤ A < 86 | ≤ 50% | **[N]** |
| 501 | `satisfactory` (qoniqarli) | 56 ≤ A < 71 | ≤ 25% | **[N]** |
| 501 | `unsatisfactory` (qoniqarsiz) | 0 < A < 56 | 0; intizomiy chora bo'yicha **taklif** | **[N]** |
| 656 | `high` / `effective` / `satisfactory` / `unsatisfactory` | ≥85 / ≥70 / ≥50 / <50 | ichki qaror (`null`) | **[N*]** |
| ikkalasi | `not_evaluated` | A = 0 (`policy.zero = not_evaluated`, D-19) | yo'q | **[T]** — 501 "1–55" 0 ni qamramaydi (L-05) |

- **Ustama "moliyaviy imkoniyatdan kelib chiqqan holda"** [N §8] — `bonusCapPercent` yuqori chegara, foizni komissiya/rektor qo'yadi
  (`incentives.percent ≤ cap`). Ustama bazasi — **bazaviy oylik maosh** (tarif stavka), ERP faqat foizni saqlaydi.
- **Qoniqarsiz → avtomatik jazo yo'q** [N]: tizim "intizomiy taklif" belgisini ko'rsatadi; qaror ish beruvchida (ichki tartib-qoida).
- Chegaraviy talab buzilsa (656) — toifa `unsatisfactory`, `forced=true`, A ko'rsatiladi (§6).

---

## 5. Modifikatorlar, cap, yaxlitlash

Tartib (D-17): **501:** `over_norm → student_winner → cap → false_data`; **656:** `load_coef → cap`. Har `mul` dan keyin ROUND_HALF_UP 2 xona.
`A = max(A, 0)`.

### 5.1 `over_norm` — me'yordan ortiq talaba (501 §12), ×1.10
- **[N]** "Tyutorlik faoliyatini tartibga soluvchi **Nizomda** belgilangan me'yordan ortiq" — me'yor 501 da **yo'q**, alohida Nizomda.
  Joriy standart `norm_max = 150` (BRIEF/tyutor.hemis.uz) — manba hujjati raqami `app_settings.students.norm` ga yozilishi kerak **[?] L-01**.
- **[N]** "**Ishchi komissiya qaroriga asosan**" — imtiyoz avtomatik huquq emas. **[T]** Dvigatel sharti `studentCount > norm_max`
  (qat'iy `>`; 150 — me'yorda, 151 — ortiq), lekin qo'llash uchun komissiya tasdig'i: tavsiya — `kpi_participants` da
  `over_norm_confirmed` yoki `kpi_flags.over_norm` (yangi flag, Q qarori). Fiksturalar hozircha ARCH bo'yicha avtomatik.
- `studentCount` — davr **ochilganda qotirilgan** `kpi_participants.student_count` (davr ichida o'zgarsa — o'rtacha emas) **[T]**.
- "Umumiy olgan balining 10%" — rawA (mezonlar yig'indisi) ning 10% i: ×1.10.

### 5.2 `false_data` — asossiz yoki soxta ma'lumot (501 §10), ×0.90
- **[N]** "**asossiz yoki soxta**" — faqat soxta emas, asossiz (dalilsiz da'vo) ham. **[T]** Oddiy rad etish (`rejected`) jarima EMAS;
  jarima faqat komissiya **alohida qarori** bilan (`kpi_flags.false_data`, `proposed → confirmed`, dalil havolasi majburiy).
- **[N]** "umumiy olgan ballarining 10%" → **[T]** yakuniy (cap'dan keyingi) ball × 0.90 (D-17): 100 → 90, 60 → 54.
- Bir davrda bir marta (bir necha holat — baribir 10%) **[T]**; takroriy holat — intizomiy masala (ichki qoida).
- Davr yopilgandan keyin aniqlansa — davrni qayta ochish (superadmin, sabab, audit) **[?] L-03**.

### 5.3 `student_winner` — g'olib talaba (501 §11), +15
- **[N]** Shartlar: (a) **hisobot davrida**; (b) talaba **tyutorga biriktirilgan** (g'oliblik sanasida `tutor_students` faol);
  (c) **respublika yoki xalqaro** daraja (viloyat/OTM ichki — yo'q); (d) **g'oliblik** (ishtirok emas).
- **[T]** "G'olib" = 1–3-o'rin yoki rasmiy "g'olib/sovrindor" diplomi; dalil — diplom + tashkilotchi buyrug'i/ro'yxati.
- **[T]** +15 davrda **bir marta** (talabalar soniga bog'liq emas; Q-05). `perUnit=true` muqobili — yangi model versiyasi.
- Qo'shilgandan keyin 100 dan oshishi mumkin → cap (§5.4).

### 5.4 Cap va 100 dan oshish
- **[N]** Shkala 100 ballik, a'lo 86–**100**. Imtiyozlar bilan oshish chegarasi nizomda yo'q **[?] L-04**.
- **[T]** Standart `clamp 100`, kesilgan qism `overflow` (UI: "+10.70 chegaradan ortiq") — ustama hisobiga ta'sir qilmaydi (a'lo baribir ≤100%),
  lekin reyting teng bo'lsa `rawA` bilan ajratiladi. `allow_over` — muqobil (golden `501-15`).
- **Kasr ball [T]**: nizom toifalari butun son (55/56). Dvigatel yaxlitlamaydi: 85.50 → yaxshi (golden `501-08`). Muqobil — toifadan
  oldin butungacha yaxlitlash (85.50 → 86 → a'lo) — **ichki qoida bilan tanlanishi kerak** (L-06).

### 5.5 `load_coef` — yuklama koeffitsienti (656), ×0.95
- **[N*]** Me'yor 120–150 talaba; kam bo'lsa ×0.95. Shart qat'iy `<120` (120 — me'yorda; golden `656-12/13`).
- 150 dan ortiq bo'lsa 656 da bonus **yo'q** (501 `over_norm` 656 ga ko'chirilmaydi) **[T]**.
- Koeffitsient A ga (toifa A dan) — D-17. Pasayish toifani o'zgartirishi mumkin (88.00 → 83.60, yuqori → samarali).

### 5.6 Yaxlitlash (ARCH §7.1)
Mezon: ROUND_HALF_UP 2 xona (ratsional oraliq qiymatdan); blok = min(Σ, blok max); rawA = Σ blok; har `mul` dan keyin ROUND_HALF_UP;
B = round2(100·Σw·s/Σw); total = round2(A·wA + B·wB). Golden: 79.72×0.95 = 75.734 → 75.73; 68.92×0.95 = 65.474 → 65.47.

---

## 6. Chegaraviy talablar (faqat 656)

| Kod | Shart (o'tish) | Manba | Talqin |
|---|---|---|---|
| `no_serious_offense` | tasdiqlangan `seriousOffense` flag yo'q | **[N*]** | "Og'ir huquqbuzarlik" ta'rifi **[?] L-11**: **[T]** biriktirilgan talaba tomonidan davr ichida sodir etilgan, vakolatli organ (IIV) hujjati bilan tasdiqlangan jinoyat yoki og'ir ma'muriy huquqbuzarlik; flag inspektor taklifi → rais tasdig'i |
| `min_visit_coverage` | `visits.coverage_pct > 10` (qat'iy) | **[N*]** | 10.00% — **buzilgan** (golden `656-04`), 10.77% — o'tgan (`656-05`). Metrika `null` → buzilgan (`actual=null`) |

- Buzilsa: toifa majburan `unsatisfactory` (`forced=true`), A **o'zgarmaydi** va ko'rsatiladi; izoh: "Chegaraviy talab buzildi: …".
- **501 da chegaraviy talab yo'q [N]**: `seriousOffense` flag 501 natijasiga ta'sir qilmaydi (golden `501-06`).
- **A = 0 va `not_evaluated`** — chegaraviy talabdan **ustun** **[T]** (`656-18`): baholanmagan tyutor "qoniqarsiz (majburiy)" deb ko'rsatilmaydi.

---

## 7. So'rovnoma (501 VII, 656 1.3)

- Formula: `p = max·(mean − 1)/4` (1–5 shkala). **[T]** `minRespondents = 5`, `minShare = 0.30` (`≥`, golden `501-18`: 42/140 = 30% → hisoblanadi).
  Yetmasa — `missing`, 0 ball (`policy.missing=zero`), izoh "kamida 30% kerak".
- **[N]** (501 §3 VII; 1-ilova 13.2) — anonim. Shaxsga doir ma'lumotlar bo'yicha qonunchilik talablari: ballot ⟂ response (D-37),
  javob vaqti saqlanmaydi, kichik guruhda (<5) natija ko'rsatilmaydi.
- `eligible` — davr ochilgandagi biriktirilgan talabalar soni (`studentCount` bilan bir xil bo'lishi tavsiya etiladi).

---

## 8. B-blok va umumiy reyting (BRIEF §4, ARCH §7.8, D-21)

- `B = round2(100·Σ(w_j·s_j)/Σw_j)`, `s_j = p_j / max_j`; `total = round2(A·wA + B·wB)`, `wA + wB = 1`.
- **[N]** B **toifa va ustamaga ta'sir qilmaydi** (ustama 501 §8 faqat A toifasi bo'yicha) — golden `656-15`: A 85 (yuqori), B 20 → total 65.50, toifa yuqori.
- **[T]** B-mezon xom qiymati `input.bBlock[<mezon kodi>]` dan olinadi (`config.metric` — faqat manba yorlig'i); fiksturalar shunday.
- **[N — mehnat huquqi]** B og'irliklari ish beruvchining ichki hujjati bilan (raqam/sana majburiy) va **keyingi davrdan** kuchga kiradi —
  xodimni oldindan tanishtirish talabi bilan mos. Tanishtirish dalili (`kpi_weight_sets.doc_file_id`) tavsiya etiladi.

---

## 9. Davr (chorak / yil)

- **[N]** 501 §6: chorak yakunida dalil; §7: komissiya ballari va toifa ro'yxati; §9: yil yakunida Ilmiy kengash muhokamasi.
- **[T]** Toifa va ustama — **har chorak** (keyingi chorak oylik ustamasi uchun). Yillik natija = 4 chorak A ning o'rtachasi
  (ROUND_HALF_UP), toifa o'rtacha bo'yicha — **ichki qoida** bilan tasdiqlanadi **[?] L-07**.
- 656: `3.3 yillik hisobot` va `5.1 malaka (72 soat)` — yillik mezonlar; choraklik davrda qo'llanish tartibi **[?] L-15**.

---

## 10. Golden fiksturalar

Fayllar: `tests/fixtures/kpi/golden-501.json` (18), `tests/fixtures/kpi/golden-656.json` (19). Format `tyutor-erp/kpi-golden@1`:

```
{ format, owner, spec, units, matching, arithmetic, verifiedBy, title, sources,
  model: KpiModelVersionDef, bModel?: KpiModelVersionDef, defaultPolicy: KpiPolicy,
  cases: [{ id, title, tags[], normRefs[], useBModel, policy: KpiPolicy, input: KpiInput,
            expected: Partial<KpiResult> (centi), calc: "Hisob: …" }] }
```

- Birlik: `model/policy/input` — **ball** (`types.ts` kelishuvi), `expected` — **centi** (`KpiResult`).
- Test: `computeKpi(case.input, file.model, case.policy, { bModel: case.useBModel ? file.bModel : null })` →
  `expect(result).toMatchObject(case.expected)`. Massivlar to'liq, model tartibida.
- `model` — fikstura uchun **tavsiya etilgan seed** (§2, §3). B1 seed farq qilsa ham golden test fikstura modelida ishlaydi.
- Tekshirildi: fikstura `model/bModel/input/policy` `types.ts` ga `tsc --strict` bilan mos; barcha `expected` mustaqil Python hisobchida
  (Fraction, ROUND_HALF_UP) qayta hisoblangan; ARCH §7.9 golden raqamlari (79.72, 75.73, 100/10.70, 90.00, 54.00, 76.20) mos.

| Holat | Nima tekshiriladi | Kutilgan |
|---|---|---|
| 501-01 | oddiy | 87.00 a'lo (100%) |
| 501-02 / 03 | 55/56 | 55.00 qoniqarsiz (0%) / 56.00 qoniqarli (25%) |
| 501-04 / 05 | 70/71; 150 talaba (`>150` emas) | 70.00 qoniqarli / 71.00 yaxshi, over_norm qo'llanmagan |
| 501-06 / 07 | 85/86; seriousOffense 501 da ta'sirsiz | 85.00 yaxshi / 86.00 a'lo |
| 501-08 | kasr 85.50 | yaxshi (yaxlitlanmaydi) |
| 501-09 | me'yordan ortiq 151 | 80 → 88.00 a'lo |
| 501-10 | +15 g'olib + over_norm + cap | 87 → 95.70 → 110.70 → 100, overflow 10.70 |
| 501-11 | 100+modifikator + soxta | 90.00 a'lo |
| 501-12 / 13 | soxta ma'lumot jarimasi | 60 → 54.00 qoniqarsiz; 90 → 81.00 yaxshi |
| 501-14 | 3 g'olib → +15 bir marta | 70 → 85.00 yaxshi |
| 501-15 | `allow_over` | 110.70 a'lo |
| 501-16 | 0 ball | `not_evaluated` |
| 501-17 / 18 | so'rovnoma <30% / aynan 30% | VII missing / 3.25 |
| 656-01 / 02 / 03 | A3 misol 1, ×0.95, og'ir huquqbuzarlik | 79.72 samarali / 75.73 / 79.72 qoniqarsiz (forced) |
| 656-04 / 05 | qamrov 10% / 10.77% | forced qoniqarsiz / qoniqarli |
| 656-06…11 | 85/84.99, 70/69.99, 50/49.99 | yuqori/samarali, samarali/qoniqarli, qoniqarli/qoniqarsiz |
| 656-12 / 13 | yuklama 120 / 119 | 88.00 yuqori / 83.60 samarali |
| 656-14 / 15 | B-blok bilan umumiy reyting | total 76.20 / 65.50 (toifa A bo'yicha) |
| 656-16 | ×0.95 + chegaraviy buzilish | 65.47, forced qoniqarsiz |
| 656-17 / 18 / 19 | so'rov yetmaydi; 0 ball; oraliq chegaralari | 74.77; `not_evaluated`; 95→9, 89.99→7 |

**Fiksturalardagi B3 bilan kelishilishi kerak bo'lgan talqinlar** (QUESTIONS.md @B3): (1) `cap` modifikatori `applied=true` faqat kesganda;
qo'llanmagan modifikatorlar ham `applied=false, before=after` bilan ro'yxatda; (2) `not_evaluated` chegaraviy talabdan ustun;
(3) metrika `null` bo'lgan chegaraviy talab — `passed=false, actual=null`; (4) `boolean`/`quantity_capped` dalili bor, lekin `approved=false`
→ `points=0, status=ok`; dalil umuman yo'q → `missing`; (5) B-mezon qiymati `bBlock[code]`; (6) `completeness="complete"` (`missing=zero`).

---

## 11. Ochiq huquqiy savollar (direktor / yuridik bo'lim)

| ID | Savol | Standart (javobgacha) | Ta'sir |
|---|---|---|---|
| L-01 | 501 §12 "me'yor" qaysi Nizom va bandda? 150 tasdiqlanganmi? | 150 (`app_settings.students.norm`), manba hujjati maydoni | over_norm, load_coef |
| L-02 | over_norm "komissiya qaroriga asosan" — har tyutor uchun alohida qaror kerakmi yoki umumiy qaror yetarli? | avtomatik + komissiya tasdig'i belgisi (taklif) | dvigatel sharti, UI |
| L-03 | Soxta ma'lumot davr yopilgandan keyin aniqlansa — o'tgan davr qayta hisoblanadimi, ustama qaytariladimi? | davrni qayta ochish (superadmin, audit) | B3 holat mashinasi |
| L-04 | Imtiyozlar bilan 100 dan oshish (Q-04) | clamp 100 + overflow | cap |
| L-05 | 0 ball toifasi (Q-06) | `not_evaluated` | toifa |
| L-06 | Kasr ball toifada yaxlitlanadimi (85.50 → 86)? | yo'q (`≥`, D-20) | toifa chegarasi |
| L-07 | Yillik natija (Ilmiy kengash) formulasi: choraklar o'rtachasimi, oxirgi chorakmi? Ustama choraklikmi? | chorak bo'yicha ustama; yillik = o'rtacha | davrlar, hisobot |
| L-08 | 501 IV blokda profilaktika inspektori ball qo'yadimi (501 §7: "ballarni Ishchi komissiya belgilaydi")? | komissiya; inspektor — xulosa | RBAC, seed |
| L-09 | +15 g'olib: "g'olib" ta'rifi (1–3-o'rin? sovrindor?), bir marta yoki har talaba (Q-05) | 1–3-o'rin, bir marta | modifikator |
| L-10 | V.c maxraji: faqat TTJ/ijara/xususiy/qarindosh uyidagilar (nizom matni) — tasdiqlansinmi? | ha (N1 talqini) | B1 metrika |
| L-11 | 656 "og'ir huquqbuzarlik" ta'rifi va tasdiqlovchi hujjat | IIV hujjati bilan jinoyat/og'ir ma'muriy | flag |
| L-12 | 501 IV.c "moyil talaba" ro'yxatini kim yuritadi, tyutor ko'ra oladimi (shaxsiy ma'lumot)? | inspektor + `read_sensitive` | RBAC |
| L-13 | 656-qaror rasmiy matni (mezon ichidagi oraliqlar, Q-07) | A3 misol oraliqlari, "tasdiqlanmagan" | seed |
| L-14 | 656 2-blok "dinamika" — daraja (88%) yoki o'zgarish (+5 p.p.)? | daraja | metrika |
| L-15 | 656 yillik mezonlar (3.3, 5.1) choraklik davrda qanday? | faqat yillik davrda | dvigatel/seed |
| L-16 | 501 va 656 bir vaqtda (A faqat bitta faol) — vazirlik hisobotiga qaysi biri? | admin tanlaydi (Q-09) | hisobot |

---

## 12. Ichki tartib-qoida hujjatiga (Ishchi komissiya qarori) kiritilishi kerak

1. Har 501 mezoni uchun **rubrika** (`levels`: 0 / qisman / to'liq va tavsif) va dalil turlari ro'yxati (§2.1).
2. II.d (2 ball/tashrif), V.c (80% chiziqli, maxraj), VII/1.3 (≥5, ≥30%), V.a (to'liqlik ≥95%) — miqdoriy qoidalar.
3. Cap (100), kasr ball, 0 ball, yillik natija, ustama davriyligi (L-04…L-07).
4. `false_data` tartibi: kim taklif qiladi, tyutorning tushuntirish huquqi (3 ish kuni), qaror bayonnomasi.
5. `over_norm` va `student_winner` tasdiqlash tartibi va dalillari.
6. B-blok mezonlari, og'irliklari va wA/wB — raqam, sana, kuchga kirish davri; tyutorlarni tanishtirish.
7. Nizolar (§14): e'tiroz muddati, ko'rib chiqish muddati, komissiya override izohi.
