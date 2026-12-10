# Tyutor ERP — loyiha brifi (direktor yozgan, 2026-12-10)

Bu hujjat jamoa uchun yagona kirish nuqtasi. Barcha faktlar direktor tomonidan tekshirilgan.
**Majburiy:** `docs/ENGINEERING-STANDARDS.md` — barcha agentlar uchun "senior bar" (Google darajasi) muhandislik standarti.
**Joylashtirish:** local kompyuterda Docker YO'Q (local = PGlite + `npm run dev`, http://127.0.0.1:3200); production serverda Docker BOR — konteyner fayllari server uchun tayyorlanadi.

## Maqsad
Oliy ta'lim tashkiloti (Navoiy davlat universiteti, HEMIS: `student.nspi.uz` / `hemis.nspi.uz`) uchun
**tyutorlar faoliyatini boshqarish ERP tizimi**: monitoring, KPI baholash, dalil yuklash va tasdiqlash,
reyting, rag'batlantirish, hisobotlar. `tyutor.hemis.uz` platformasidan ilhom olinadi, lekin arxitektura
o'zimizniki.

## Texnologiya (qat'iy — `~/Desktop/karvon-admin` bilan bir xil stek)
Next.js 15 (App Router, fullstack, Route Handlers + Server Actions), TypeScript, Drizzle ORM + PostgreSQL
(dev: PGlite), Tailwind 4 + CSS tokenlar, zod, vitest, Playwright. Dev port: **3200**.
`~/Desktop/karvon-admin` — foydalanuvchining tayyor, sinalgan loyihasi: tuzilma, `src/server/*`
(auth, security, http, rbac), `src/styles/tokens.css`, `docs/DESIGN.md`, `docs/UX.md`, `docs/TEAM.md` —
namuna sifatida O'QILADI. Unga YOZILMAYDI. Uning `.env*` fayllarini OCHMANG.

## Normativ asos (docs/reference/*.pdf)
1. **501-son buyruq (OTFIV, 10.12.2025)** — 1-ilova chora-tadbirlar, 2-ilova KPI namunaviy nizomi, 3-ilova "Eng yaxshi tyutor" tanlovi.
2. **2-ilova KPI (A-blok, vazirlik, 100 ball, o'zgarmas):** 7 yo'nalish / 19 mezon:
   I. Normativ hujjatlardan xabardorlik 10 (a5,b5); II. Darsdan tashqari vaqt 20 (a5,b4,c5,d6);
   III. Ma'naviy-ma'rifiy tadbirlar 16 (a5,b6,c5); IV. Profilaktika 15 (a5,b5,c5);
   V. Turar joy va holidan xabar 20 (a4,b4,c12); VI. Mahalla/ota-ona/ijtimoiy himoya 14 (a5,b5,c4);
   VII. Talabalar anonim so'rovnomasi 5.
   Toifa: a'lo 86–100 (ustama ≤100%), yaxshi 71–85 (≤50%), qoniqarli 56–70 (≤25%), qoniqarsiz 1–55 (intizomiy taklif).
   Modifikatorlar: soxta ma'lumot −10% umumiy baldan; talaba respublika/xalqaro g'olib +15 ball; me'yordan ortiq talaba +10%.
   Tartib: har chorak yakunida tyutor dalil topshiradi; Ishchi komissiya (rais — yoshlar bo'yicha 1-prorektor) 3 ish kunida baholaydi; yil yakunida Ilmiy kengash muhokamasi.
   Ochiq masalalar (nizomda yo'q): 100 dan oshish chegarasi; 0 ball toifasi.
3. **VM 656-son qarori (17.10.2025)** asosidagi model — `tyutor.hemis.uz` "Tyutor KPI" tabida: **5 blok / 13 mezon / 100 ball**:
   1) Qamrov, ma'naviyat darslari, talabalar bahosi 25 (1.1 tashrif qamrovi 12, 1.2 ma'naviyat darslari 7, 1.3 talabalar so'rovi 6) — avtomatik;
   2) Talabalar natijalari dinamikasi 25 (2.1 davomat 9, 2.2 o'zlashtirish 9, 2.3 ijtimoiy faollik 7) — avtomatik;
   3) Ijtimoiy-psixologik muhit 20 (3.1 muhit 8, 3.2 tadbir/tashriflar 7, 3.3 yillik hisobot 5) — Rahbariyat bo'limi qo'lda;
   4) Profilaktika 15 (4.1 oldini olish 9, 4.2 hamkorlik tadbirlari 6) — Profilaktika inspektori qo'lda;
   5) Malaka oshirish va tizim faolligi 15 (5.1 malaka 8, 5.2 tizimdan foydalanish 7) — avtomatik.
   Shkala: <50 qoniqarsiz, 50–69 qoniqarli, 70–84 samarali, 85–100 yuqori. **Chegaraviy talablar** (buzilsa natija "qoniqarsiz"):
   og'ir huquqbuzarlik yo'q; tashrif qamrovi >10%. **Yuklama koeffitsienti** (me'yor 120–150 talaba; kam bo'lsa ×0.95).
   Har mezonda "Hisob:" izohi (masalan "Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball").
4. **Qaror (foydalanuvchi bilan kelishilgan):** KPI modeli — **versiyalanadigan shablon**. 501-ilova va 656-qaror ikkalasi seed qilinadi; faol modelni admin tanlaydi. **A-blok** (normativ, o'zgarmas, ustama/toifa faqat shundan) + **B-blok** (ish beruvchi ichki mezonlari va Excel ko'rsatkichlari; og'irliklarni mas'ul shaxs ichki tartib-qoida hujjati raqami/sanasi bilan belgilaydi; o'zgarish keyingi davrdan kuchga kiradi). Umumiy reyting = A·wA + B·wB (wA, wB sozlanadi).
5. **Excel namuna** (docs/reference/namuna-tyutor-talabalar.xlsx): tyutorga biriktirilgan talabalar — jins bo'yicha: smena, ijara xonadonlari, ijarada (shartnoma bilan), TTJ, o'z uyi, qarindosh, tanish, mehribonlik uyi, yetim/yarim yetim/chin yetim, nogironlik (guruh, turi), ishlaydigan (rasmiy/norasmiy), iqtidorli, sport/ilmiy to'garak, til sertifikati.

## HEMIS API (docs/reference/hemis-openapi.json, OpenAPI 3.0, 197 endpoint)
- Backend API (`/v1/data/*`, Bearer admin "API User" token, CORS — faqat serverdan, limit ≤200, IP rate-limit): student-list (`tutor_pin`, gender, level, `_department`…), employee-list, group-list, department-list, attendance-*, student-gpa-list, student-certificate-list, poll-list, student-count-by-shift, student-stats.
- Tutor API (`/ver1/tutor/*`, tyutor JWT): auth/login|refresh-token|logout, profile/index|groups, student/list|view|visit-list|visit-create (geolokatsiya+izoh), group/*, attendance/*, grade/*, contract/*, task/*, statistics/dashboard|rating|leaderboard, reference/* (living statuses, accommodations…), `/v1/tutor/social-activity/*` (arizalarni tasdiqlash/rad).
  Javob formati: Tutor API `{ok, status_code, data|description}`; Student/Backend `{success, data, error}`.
- Talaba anketasi maydonlari: `_student_living_status`, `_accommodation`, `_social_category`, `current_*` manzil, `geo_location`, `parent_phone`, `roommate_count`.
- Shaxsiy ma'lumot: `passport_pin`, `passport_number` — SAQLANMAYDI yoki shifrlanadi.
- `tutor/statistics/rating` — bu HEMIS'dan foydalanish reytingi (tashrif 30/vazifa 25/qamrov 20/login 15/muntazamlik 10), vazirlik KPI'si EMAS.

## HEMIS autentifikatsiya (`cipher-edu/hemis-auth-shablon` dan o'rganilgan, sinalgan)
- **OAuth2 Authorization Code**, 2 portal: xodim `https://hemis.nspi.uz`, talaba `https://student.nspi.uz`.
  `/oauth/authorize?response_type=code&client_id&redirect_uri&state` → `POST /oauth/access-token` (**form-urlencoded**: grant_type, client_id, client_secret, code, redirect_uri; javob ba'zan `{data:{access_token}}` ichida) → `GET /oauth/api/user` (id, uuid, type student|employee, name, login, picture, email, phone, university_id; javob ba'zan `{data:{…}}`).
- **Tyutor login/parol:** `POST {HEMIS_API}/ver1/tutor/auth/login {login,password}` → `{ok, data:{token, refresh_token}}`; profil `GET /ver1/tutor/profile/index` → `{tutor:{id,full_name,email,telephone}, groups:[…department]}`. Token 2 kun.
- Rate-limit: 429 yoki `CAPTCHA_REQUIRED` → foydalanuvchiga "OAuth orqali kiring" deyiladi.
- Shablondagi xatolar — TAKRORLANMAYDI: tokenlarni URL query'da frontga uzatish; localStorage'da token; `employee-list` mos kelmasa `items[0]` qaytarish; OAuth orqali kirgan har xodimga avtomatik "teacher" roli; `resp.json()`ni status tekshirmay chaqirish.
- Bizda: sessiya **httpOnly, Secure, SameSite=Lax cookie** (karvon-admin `src/server/auth/session.ts` uslubi), state + PKCE cookie'da, rollar bazada (RBAC).

## Namuna 1: tyutor.hemis.uz (rahbariyat ko'rinishi) — ilhom manbai
Sidebar: Universitet dashboard · Tyutorlar · Tyutor monitoringi · Tashriflar · Arizalar monitoringi · Yordam va yo'riqnoma · Sozlamalar · til (O'zb/Ўзб) · Chiqish. Qorong'i mavzu, yorug'/qorong'i almashtirgich. Yuqorida bildirishnoma banneri.
- **Universitet dashboard** tablari: *Umumiy* (kartalar: jami talabalar qiz/o'g'il, o'rtacha GPA, chetlatilgan, past davomat, uyga tashrif X/Y bajarilmagan; donut: yashash joyi, ijtimoiy toifa, GPA, jins; bar: kontrakt to'lov darajasi, hududlar, davomat, yashash holati (yashil/sariq/qizil hudud), shartnoma turi, grant↔kontrakt dinamikasi va o'tishlar jadvali kurslar kesimida; tyutor o'rtacha yuklamasi 91 / norma 150; ijtimoiy faollik qamrovi; tumanlar kesimi; ijtimoiy faollik 11 yo'nalish max/to'plangan; fakultetlar bo'yicha talaba soni; eng faol talabalar; xarita) · *Risk AI* (kartalar: yuqori/o'rta xavfli, jinoyat, ijtimoiy faol bo'lmagan; talabalar ro'yxati AI xavf bali bo'yicha, chip filtrlari: yuqori xavf, o'rta, barqaror, davomat<75, GPA<2.4, kontrakt; selectlar: kurs, yashash toifasi, fakultet, tyutor, ta'lim shakli, grant/kontrakt; har qatorda ball + "Kritik" nishoni) · *Ijtimoiy faollik* (kartalar + reyting ro'yxati + talaba profili kartasi, "Talaba pasporti" tugmasi, 0–100 indeks doirasi) · *Reyting AI* (o'rtacha ball, a'lo/yaxshi/qoniqarli/past; filtrlar: o'quv yili, daraja, kurs, ta'lim shakli, til sertifikati, sport razryadi; talaba kartasi: telefon, ota-ona raqami, turar joy toifasi, yashash joyi turi, manzil) · *Tyutor KPI* (o'rtacha KPI, eng yuqori, biriktirilgan talabalar va me'yor, chegaraviy buzilishlar; baholash shkalasi chizig'i; reyting jadvali: tyutor, talabalar (×koef), 1–5 blok ballari, KPI, baho; qatorni bosganda o'ng tomondan **"Tyutor KPI tahlili" panel**: avatar, nishonlar (lavozim, staj, talabalar, koef, reyting #), aylana KPI, har blok kartasi: baholovchi, ball/max, mezonlar progress bar + "Hisob:" izohi; chegaraviy talablar ro'yxati).
- **Tyutorlar**: kartalar (jami tyutorlar/fakultetlar, biriktirilgan talabalar, qizil guruh, yuklama); jadval: tyutor (avatar), fakultet, guruhlar, talabalar, risk qizil/sariq/yashil; qidiruv, fakultet filtri, saralash, sahifalash 50.
- **Tyutor monitoringi** (`/dashboard/vuz-monitoring`): tepada **AI xulosa** kartasi (rahbariyatga matnli tahlil, "Yangilash"); 9 tab, hammasi tyutor kesimida jadval (F.I.O, bo'lim, sana + ko'rsatkichlar), qidiruv, saralash:
  Talabalar (jami, o'g'il, qiz, uyda, yotoqxonada, ijarada) · Tizimga kirish (oxirgi kirish, oylik, semestr) · System Task (jami/bajarilgan/bajarilmagan vazifalar) · O'zlashtirish (o'zlashtirganlar, akademik qarz, o'rtacha GPA) · Davomat (kunlik %, oylik %, past davomat) · Talaba holati (intizomiy chora, chetlatilgan/qoldirilgan, akademik ta'til, akademik mobillik) · Ijtimoiy himoya (yetim, nogiron, ota-ona qaramog'isiz, harbiy xizmatchi farzandi, ijtimoiy himoya reyestri) · Kontrakt to'lovi (kontraktdagilar, to'lamagan, <25/25/50/75/100%) · Home Visit (oylik tashrif, talabaga o'rtacha, %, tashrif etilmagan).
- **Tashriflar**: tablar "Tyutorlar kesimida" / "Barcha tashriflar"; jadval: tyutor ID, F.I.O, talabalar, tashriflar, tashrif etilgan, etilmagan, qamrov yashil/sariq/qizil; Excel (CSV); qatorni bosib tashrif etilmaganlar.
- **Arizalar monitoringi**: kartalar (biriktirilgan, yuborilgan, baholangan, tasdiqlangan); jadval tyutor bo'yicha + baholash %; fakultet va yil filtri; CSV.
- Kuzatilgan ma'lumot muammolari (bizda validatsiya qoidasi bo'lsin): bitta tyutorga 260 talaba/57 guruh (me'yor 150); kontrakt bo'linmalari yig'indisi umumiy sondan katta; kunlik 88.5% vs oylik 40.4% davomat; KPI tabida demo ma'lumot (3 tyutor).

## Namuna 2: kpi-nsuni.uz (professor-o'qituvchilar KPI, foydalanuvchining boshqa loyihasi)
- 3 KPI modeli (o'qituvchi 30/40/20/10; kafedra mudiri 40/20/40; dekan 50/30/20). **Mezon kartasi maydonlari:** nomi, amal qilish mexanizmi, amal qilish muddati, ball qoidasi (oraliq: "0–1 → 6 ball, 1 dan katta → 6"), hisoblash usuli (Oraliq / Raqobatlashish), ma'lumot manbai, tasdiqlovchi rol, **qo'shimcha maydonlar** (dinamik forma), ko'rinish. KPI hujjatlari bo'limi.
- Tasdiqlash: Yangi → Mudir tasdiqladi → Bo'lim tasdiqladi; Mudir rad / Admin rad; filtrlar: KPI davri, mezon, fakultet, kafedra.
- Sozlamalar: KPI davrlari (nomi, boshlanish, tugash); **funksiya kalitlari** (Excel/PDF eksport, mudir tasdiqlash/kiritish/tahrir/rad, integratsiyalar HEMIS/Scholar/ORCID/Scopus/WoS, AI tahlil, anomaliya/cheat tekshiruvi, reyting ko'rinishi, bildirishnomalar email/telegram, tungi qayta hisob, rollar bo'yicha kirish, texnik xizmat rejimi, o'qituvchi kiritish/tahrir/o'chirish/fayl yuklash); KPI qatnashuvchilari (xodim turi, lavozim bo'yicha yoqish); integratsiya tokenlari (qiymat ko'rsatilmaydi, faqat yangilanadi).
- Rag'batlantirish: ball oraliqlari statistikasi, rag'bat guruhlari (o'rin yoki ball bo'yicha), Excel.
- Xatolar (takrorlamaslik): reyting JAMI bo'yicha saralanmagan; davr sanalari teskari/ustma-ust.

## "Eng yaxshi tyutor" tanlovi (501-buyruq 3-ilova, direktor o'qigan mazmun)
- Tashkiliy ishchi guruh (rais — rektor), Hakamlar hay'ati (soha mutaxassislari). Raislar adolatli baholash uchun shaxsan javobgar.
- 2 bosqich: **fakultet** — har yili oktabrning 2-o'n kunligi, 1–3-o'rin keyingi bosqichga yo'llanma oladi; **OTM (yakuniy)** — noyabrning 3-o'n kunligi, natija ballar bo'yicha kamayish tartibida.
- 3 nominatsiya: "Eng faol targ'ibotchi tyutor" (targ'ibot, tadbirlar, tashabbus — kompleks baho); "Eng faol kitobxon tyutor" (komissiya bergan asarlar, o'zbek adabiyoti va jadidlar bo'yicha savol-javob va test); "Eng faol tashabbuskor tyutor" (tashabbuslar, amaliyotga joriy etilgan takliflar).
- Har nominatsiya uchun maxsus **baholash varaqasi** (admin sozlaydi).
- Hujjatlar: professional portfolio, nominatsiya hujjatlari, foto/video dalillar; elektron PDF yoki ZIP; ishtirokchi haqqoniylik uchun javobgar.
- Taqdirlash: fakultet 1–3 — dekan diplomi va esdalik sovg'asi; yakuniy 1–3 har nominatsiyada — rektor diplomi, sovg'a, budjetdan tashqari pul mukofoti (miqdor nizomda ko'rsatilmagan — sozlanadigan); qolganlarga sertifikat. Barcha bosqichlar OAV va ijtimoiy tarmoqlarda yoritiladi.
- Nizomdagi kamchilik: 9–10-bandlarda "Ishchi komissiya" deyilgan, lekin tuzilgan organlar "Tashkiliy ishchi guruh" va "Hakamlar hay'ati".

## Domen va HEMIS OAuth (foydalanuvchi bilan kelishilgan, YANGILANGAN)
- HEMIS OAuth client bir nechta redirect URI'ni vergul bilan qabul qiladi; `localhost` rad etiladi, **`http://127.0.0.1:<port>` qabul qilinadi** (universitetning boshqa loyihalari: `teacher.nsuni.uz/login`, `lms.nsuni.uz/redirect`, `http://127.0.0.1:8000/api/v1/auth/oauth/callback/`).
- Dev: `http://127.0.0.1:3200`, callback `http://127.0.0.1:3200/api/auth/hemis/employee/callback` (talaba portali: `.../student/callback`), `npm run dev` (`next dev -H 127.0.0.1 -p 3200`), `COOKIE_SECURE=false` faqat dev'da. Brauzerda `localhost` EMAS, `127.0.0.1` ochiladi (cookie domeni mos bo'lishi uchun).
- Prod: domen hali tasdiqlanmagan (taklif: `https://tyutor.nsuni.uz`, universitet loyihalari `*.nsuni.uz` da), callback `https://<domen>/api/auth/hemis/employee/callback` va `.../student/callback`.
- Redirect URI kodda qattiq yozilmaydi: `${APP_ORIGIN}/api/auth/hemis/{employee|student}/callback` (ARCHITECTURE.md §0 bilan bir xil). Callback yo'li oxirida `/` YO'Q, query yo'q.
- Tavsiya: tyutor ERP uchun HEMIS'da ALOHIDA OAuth client (boshqa loyihalar bilan secret ulashilmaydi). Auth kalitlari (client_id/secret) va ma'lumot yuklash kaliti (Backend token) — alohida.

## FOYDALANUVCHI QARORI — FAQAT REAL MA'LUMOT (2026-12-11, qat'iy, buzilsa QA bloklaydi)
- Ilovada **birorta demo/mock/sintetik ma'lumot qolmaydi.** Barcha sahifalar faqat lokal bazadagi HEMIS'dan sinxronlangan REAL ma'lumotni ko'rsatadi (hozir bazada: 106 bo'lim, 1913 guruh, 1384 xodim, 58 tyutor, 17070 talaba).
- `src/components/**/mock.ts`, `__fixtures__/synthetic.ts`, `src/db/seed/demo.ts` va ularga bog'liq import'lar ilovadan olib tashlanadi. Sintetik ma'lumot FAQAT `tests/**` ichida (unit/e2e fiksturalar) qolishi mumkin.
- `/dev/*` ko'rgazma sahifalari prod build'ga kirmaydi; ularda ham real komponent + real ma'lumot yoki umuman olib tashlanadi.
- Ma'lumot yo'q bo'lsa — mock EMAS, to'g'ri bo'sh holat ("Ma'lumot hali sinxronlanmagan — Sinxronlash sahifasiga o'tish") ko'rsatiladi.
- **Sinxronlash frontendda ko'rinadi:** `/settings/sync` — har resurs (departments, groups, classifiers, employees, students, tutor_links): oxirgi run holati, vaqti, davomiyligi, yozuvlar soni (qo'shildi/yangilandi/xato), keyingi rejali vaqt, xatolar ro'yxati (sync_errors), HEMIS so'rovlari/daq, oxirgi 429; "Hozir sinxronlash" tugmasi (admin/superadmin, tasdiqlash dialogi, busy holati, progress polling). Topbar/sidebar'da "Oxirgi sinxron: HH:MM" indikatori, har ro'yxat sahifasida "ma'lumot holati" belgisi.
- Local'da worker alohida ishlay olmaydi (PGlite bitta jarayon, D-61): `POST /api/v1/sync/run` (RBAC `sync:run`, Origin, audit) development'da sinxronni server ichida fon vazifasi sifatida boshlaydi (limitator orqali), prod'da navbatga qo'yadi. `GET /api/v1/sync/status` — yuqoridagi ma'lumotlar.
- Tyutor↔talaba bog'lanishi (`tutor_links: no_tutor_pin`, Q-02): HEMIS `employee-list` PINFL bermaydi → guruh orqali (tyutor–guruh biriktirish HEMIS'da qayerda bo'lsa) yoki admin UI orqali bog'lash; demo bog'lash YO'Q.

## HEMIS rate-limit — DIREKTOR QOIDALARI (qat'iy, buzilsa QA bloklaydi)
Manba (hemis-openapi.json `info.description`): **Backend API — IP bo'yicha maksimum 10 so'rov/soniya**;
**`auth/login` — IP bo'yicha 10 daqiqada 10 ta xato, login bo'yicha 60 daqiqada 10 ta xato**; oshsa `429` / `CAPTCHA_REQUIRED`.
Shablondagi xato: `sync_hemis_*` buyruqlari sahifalarni kutmasdan ketma-ket so'raydi, 429 va retry yo'q — takrorlanmaydi.
1. **Yagona chiquvchi limitator** — barcha HEMIS chaqiruvlari (web + worker, hamma jarayonlar) bitta `hemisFetch` orqali o'tadi. Limit IP bo'yicha bo'lgani uchun hisoblagich **jarayonlararo** (Postgres jadvali/advisory lock), xotiradagi emas. Standart `HEMIS_MAX_RPS=2`, `HEMIS_MAX_CONCURRENCY=1` (10 ning 20%i — HEMIS'dan foydalanadigan boshqa tizimlar uchun zaxira).
2. **Sahifalar HEMIS'ni chaqirmaydi.** Dashboard/monitoring/KPI faqat lokal bazadan o'qiydi. HEMIS'ga faqat: worker sinxronlashi, login, tyutorning aniq amali (masalan tashrif yozish) — so'rov ichida bo'lsa ham limitator orqali.
3. **Inkremental sinxron:** `updated_at_from`, `limit=200`, sahifalar orasida limitator; to'liq sinxron faqat tunda (02:00–05:00) va admin qo'lda boshlaganda; bitta vaqtda bitta sinxron (lock).
4. **429 = to'xtash (circuit breaker):** `Retry-After` yoki kamida 60 s davomida BARCHA HEMIS chaqiruvlari pauza; keyin exponential backoff (1→2→4→8→16 s, max 5 urinish, jitter). 5xx uchun ham backoff. 4xx (401/403/422) qayta urinilmaydi.
5. **Login himoyasi — HEMIS limitidan qattiqroq o'zimizda:** tyutor login: login bo'yicha 5 xato/15 daq, IP bo'yicha 8 xato/10 daq → HEMIS'ga umuman yuborilmaydi; xato login hech qachon avtomatik qayta yuborilmaydi; `CAPTCHA_REQUIRED` → foydalanuvchiga "HEMIS orqali kirish (OAuth)" taklifi. Asosiy kirish usuli — OAuth (u parol limitiga tushmaydi).
6. **Kesh:** `profile/index`, `oauth/api/user` faqat login paytida; ma'lumotnomalar (`reference/*`, department, specialty) 24 soat kesh; token holatini tekshirish (health) 15 daqiqada ko'pi bilan 1 marta.
7. **Tutor API** (tyutor tokeni bilan): tyutor bo'yicha 1 so'rov/s navbat; token muddati (2 kun) yaqinlashsa `refresh-token` — lekin faqat tyutor faol bo'lsa.
8. **Kuzatuv:** har HEMIS chaqiruvi `hemis_request_log` ga (endpoint, status, davomiylik, 429 belgisi; token/PII yo'q); admin panelda "HEMIS so'rovlari/daq" va oxirgi 429 vaqti ko'rinadi; 429 bo'lsa Telegram ogohlantirish.
9. **Testlar:** limitator (parallel 50 chaqiruvda soniyasiga ≤ MAX_RPS), 429 → pauza, login lockout — vitest bilan majburiy.

## Rollar (boshlang'ich)
superadmin · admin (yoshlar bo'yicha 1-prorektor / bo'lim) · rahbariyat (ko'rish) · komissiya a'zosi · profilaktika inspektori · dekan/fakultet mas'uli · tyutor · (talaba — faqat anonim so'rovnoma, login shart emas: guruhga bir martalik havola/QR yoki student OAuth).
