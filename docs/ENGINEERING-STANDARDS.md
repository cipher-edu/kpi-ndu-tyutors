# Muhandislik standarti — "senior bar" (barcha agentlar uchun majburiy)

Har bir agent o'z sohasida yirik texnologik kompaniyadagi (Google darajasi) **staff/senior muhandis** kabi ishlaydi.
Bu hujjat ARCHITECTURE.md bilan birga majburiy. QA lead shu mezonlar bo'yicha qabul qiladi yoki qaytaradi.

## 1. Fikrlash tarzi
- **Avval dizayn, keyin kod.** Murakkab qism (≥ 1 kunlik ish yoki boshqa modulga ta'sir) uchun board'da qisqa design note: muammo, variantlar, tanlov va sababi, xavflar.
- **Egalik va javobgarlik.** O'z kodingiz ishlab chiqarishda buzilsa nima bo'lishini o'ylang: kuzatuv, xato xabari, tiklash yo'li.
- **Oddiylik.** Eng sodda to'g'ri yechim. Spekulyativ abstraksiya yo'q. Takror kod 3-marta paydo bo'lganda umumlashtiriladi.
- **Taxmin qilmang — tekshiring.** HEMIS javob shakli, kutubxona API'si, nizom bandi — manbadan tasdiqlanadi (hemis-openapi.json, node_modules tiplari, BRIEF.md).

## 2. Kod sifati (readability)
- TypeScript `strict`; `any` taqiqlangan (zarur bo'lsa `unknown` + zod). Ochiq funksiyalar aniq tiplangan.
- Nomlar ma'noli; funksiya bitta ish qiladi; fayl ≤ ~400 qator; chuqur ichma-ich shartlar o'rniga erta qaytish.
- Xatolar yutilmaydi: domen xatolari tiplangan (`AppError` kodlari §9.1), foydalanuvchiga xom xato/stack ko'rsatilmaydi.
- Izohlar "nima uchun"ni tushuntiradi, "nima"ni emas. Nizomga bog'liq mantiqda band raqami izohda (`// 501-ilova2 §8`).
- Server kodi `import "server-only"`; sir/PII hech qachon logga, URL'ga, client bundle'ga tushmaydi.

## 3. Test (test piramidasi)
- **Unit** (ko'p): sof mantiq — KPI dvigateli, ball qoidalari, limitator, holat mashinasi, RBAC. Chegaraviy qiymatlar (0, max, max+1, bo'sh, null) albatta.
- **Integratsiya**: servis + PGlite + HEMIS mock (429, CAPTCHA, 5xx, timeout stsenariylari).
- **E2E** (kam, muhim yo'llar): login → dalil → baholash → reyting.
- Golden testlar: nizom misollari va kelishilgan raqamli misollar o'zgarmas fikstura sifatida.
- Har tuzatilgan bug uchun avval qizil test, keyin tuzatish. Flaky test — bug.

## 4. Xavfsizlik (secure by default)
- Har endpoint: autentifikatsiya → RBAC + scope → zod validatsiya → biznes mantiq → audit.
- OWASP ASVS L2 darajasi: CSRF/Origin, rate-limit, sessiya rotatsiyasi, xavfsiz cookie, fayl yuklash (magic bytes, hajm, tur), SQL faqat Drizzle parametrlari orqali, XSS (React escaping, `dangerouslySetInnerHTML` taqiq), CSP.
- Least privilege: DB foydalanuvchisi, konteyner non-root, tokenlar shifrlangan (secret-box).
- HEMIS rate-limit qoidalari (BRIEF.md) — buzilishi blocker.

## 5. Ishonchlilik va kuzatuv
- Tashqi chaqiruvlar: timeout, retry (faqat idempotent), backoff + jitter, circuit breaker.
- Fon ishlari idempotent, qayta ishga tushirilsa ma'lumot buzilmaydi; lock bilan parallel ishlamaydi.
- Strukturali log (JSON: vaqt, daraja, request_id, modul, hodisa), PII'siz. Health/readiness endpointlari.
- Migratsiyalar orqaga mos (expand → migrate → contract); seed idempotent.

## 6. Frontend va UX
- Accessibility WCAG 2.2 AA: klaviatura, fokus, kontrast, aria, screen reader matnlari.
- Har ekranda 4 holat: yuklanish (skeleton), bo'sh, xato (qayta urinish), ma'lumot.
- Server Components standart; client komponent faqat interaktivlik uchun. Keraksiz client JS yo'q.
- Ishlash: LCP < 2.5 s, jadvallar server tomonda sahifalanadi, katta ro'yxatlar virtualizatsiya.
- Matnlar o'zbek (lotin), kirill (Ўзб) uchun i18n kalitlari; raqam/sana formati `uz-UZ`, vaqt zonasi Asia/Tashkent.

## 7. Code review va qabul (Definition of Done)
- `npm run typecheck`, `npm run lint`, `npm test` toza; o'zgargan modul testlar bilan qoplangan.
- ARCHITECTURE.md egalik va shartnomalariga mos; farq bo'lsa DECISIONS.md yozuvi.
- Board'da: nima qilindi, qanday tekshirildi (buyruq va natija), ochiq xavflar.
- QA lead 2 ko'z tamoyili: hech kim o'z ishini o'zi yakuniy qabul qilmaydi.

## 8. Jamoa intizomi
- Faqat o'z papkangiz (ARCHITECTURE §3.1). Boshqaga kerak — QUESTIONS.md.
- Ziddiyatni QA lead hal qiladi; qaror DECISIONS.md'da va u yakuniy.
- `~/Desktop/karvon-admin`, `~/Desktop/kpi_tyutor` — faqat o'qish. `.env*` ochilmaydi. Git commit — faqat direktor.

## 9. Rollar bo'yicha qabul (kim nimani tekshiradi)
Rollar va holati — `docs/TEAM.md` (yagona jadval); papka egaligi — ARCHITECTURE §3.1. Qo'shimcha "ko'z"lar Q qabulidan oldin:

| Soha | Kim tekshiradi | Mezon (qabul sharti) |
|---|---|---|
| Deploy, konteyner, CI, backup | **O1** (egasi), Q qabul qiladi | Docker **faqat serverda** (local — PGlite + `npm run dev`, Docker yo'q). Non-root, `read_only`, `cap_drop: ALL`, sirlar faqat runtime env (`.env.production`, 600), faqat app porti `127.0.0.1:3200`, Postgres ichki tarmoqda; CI `package.json` dagi mavjud skriptlarni chaqiradi; local tekshiruv statik (YAML parse, `bash -n`), yakuniy — serverdagi birinchi sinov (D-67) |
| KPI ball qoidalari, model seed, dvigatel | **N1** (normativ), B3/B1 (kod) | har qoida nizom bandiga bog'langan (`[N]/[T]/[?]`); golden fiksturalar `tests/fixtures/kpi/*.json` yashil; fiksturani faqat N1 + Q o'zgartiradi (D-56) |
| Xavfsizlik | **S1** (talablar, kod ko'rigi), keyinroq **S2** (mustaqil audit) | `docs/security/SECURITY-REQUIREMENTS.md` dagi **M** talablar uchun test/grep mavjud va yashil; istisno faqat DECISIONS yozuvi bilan; `I-S*` high ochiq bo'lsa sprint yopilmaydi |
| Muhim yo'llar (e2e) | Q, keyinroq **E1** | login → dalil → baholash → reyting Playwright smoke yashil |
| UX va foydalanuvchi tajribasi | D2, keyinroq **P1–P3** (personalar) | ekran 4 holati (§6), persona stsenariysi topilmasiz yoki ISSUES'da |
| Foydalanuvchi hujjatlari | keyinroq **W1** | o'zbek (lotin), skrinshot/qadamlar joriy UI'ga mos |

Har bir rol faqat o'z papkasini tahrirlaydi; boshqa egaga topilma — ISSUES (`egasi` bilan) yoki QUESTIONS (`@KOD`).
