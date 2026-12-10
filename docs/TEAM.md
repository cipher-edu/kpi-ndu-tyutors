# Jamoa va ish tartibi (Tyutor ERP)

Yagona haqiqat: `docs/ARCHITECTURE.md` (talablar manbai — `docs/reference/BRIEF.md`). `docs/architecture/A1-A3` — tarix, faqat o'qish.

## Rollar
| Kod | Rol | Vazifa | Holat |
|---|---|---|---|
| A1 | Arxitektor — tizim va ma'lumotlar | papka tuzilmasi, ma'lumot modeli, sync strategiyasi | yakunlangan (hujjat tarixda) |
| A2 | Arxitektor — auth, xavfsizlik, HEMIS integratsiya | OAuth, sessiya, RBAC, HEMIS client siyosati | yakunlangan |
| A3 | Arxitektor — domen, KPI dvigateli, API | modullar, KPI formulalari, holat mashinasi, `/api/v1` | yakunlangan |
| B1 | Backend senior — ma'lumot | sxema, migratsiya, seed (656/501/demo), HEMIS → DB sinxronlash, monitoring snapshotlari, KPI kirish snapshotlari | faol |
| B2 | Backend senior — auth va xavfsizlik | sessiya, HEMIS OAuth (2 portal), tyutor login, RBAC/scope, secret-box, rate-limit, audit, upload-guard, middleware, **HEMIS client** (OAuth/Data/Tutor API) + mock server, feature flags, integratsiya sirlari | faol |
| B3 | Backend senior — xizmatlar va API | KPI dvigateli (sof), domen servislari, `/api/v1`, dalil holat mashinasi, SLA, navbat/worker/fon ishlari, hisobotlar, anomaliya/risk | faol |
| F1 | Frontend — dizayn tizimi komponentlari va qobiq | `components/ui`, `components/shell`, `(app)/layout`, login/pending/maintenance, bildirishnomalar | faol |
| F2 | Frontend — dashboard, monitoring, tyutorlar, tashriflar | `/dashboard/*`, `/monitoring/*`, `/tutors`, `/students`, `/visits`, `/applications`, `/me` | faol |
| F3 | Frontend — KPI, tasdiqlash, sozlamalar, hisobot | `/kpi/*`, `/reports`, `/settings/*`, `/s/[token]`, "Tyutor KPI tahlili" paneli | faol |
| D1 | Dizayner — dizayn tizimi | `docs/DESIGN.md`, `src/styles/tokens.css` (yorug'/qorong'i), komponent spesifikatsiyalari | faol |
| D2 | Dizayner — UX | `docs/UX.md`, ekran oqimlari, holatlar, KPI paneli va tasdiqlash UX | faol |
| O1 | DevOps / SRE | prod konteynerlar (Docker **faqat serverda**; local — PGlite + `npm run dev`), deploy/backup/restore, CI — `Dockerfile`, `docker-compose*.yml`, `deploy/**`, `.github/**`, `docs/DEPLOY.md` | faol (D-53, D-67) |
| N1 | Normativ ekspert / KPI auditori | 501/656 band → tizim qoidasi, golden fiksturalar, huquqiy savollar — `docs/kpi/**`, `tests/fixtures/kpi/**` | faol (D-56, D-68) |
| S1 | AppSec — xavfsizlik arxitektori | tahdid modeli, `SR-*` talablar, audit ro'yxati, kod ko'rigi → ISSUES `I-S*` (kodni tahrirlamaydi) — `docs/security/**` | faol (D-68) |
| S2 | Xavfsizlik — pentest / sprint auditi | AUDIT-CHECKLIST bo'yicha mustaqil tekshiruv (S1 ishini 2-ko'z) | keyinroq |
| E1 | E2E tester | Playwright stsenariylari (login → dalil → baholash → reyting), `tests/e2e/**` (Q bilan) | keyinroq |
| P1–P3 | Personalar (P1 tyutor, P2 komissiya a'zosi/raisi, P3 rahbariyat/prorektor) | foydalanuvchi sifatida ekranlarni sinash, UX topilmalari → ISSUES | keyinroq |
| W1 | Hujjat yozuvchi | foydalanuvchi qo'llanmasi, `/help` matnlari, admin yo'riqnomasi | keyinroq |
| Q | QA lead | ziddiyatlarni hal qilish, ARCHITECTURE/TEAM/board, DoD tekshiruvi, e2e | faol |

Aniq papka egaligi — `docs/ARCHITECTURE.md` §3.1. "Keyinroq" rollarning egaligi ishga tushganda Q tomonidan belgilanadi (D-68).

## Board (doimiy muloqot)
- Har agent `docs/board/<KOD>.md` ga **qisqa** yozadi: sana, nima qildi, qanday tekshirdi, kimdan nima kutyapti. Faqat o'z faylini.
- Savol/so'rov: `docs/board/QUESTIONS.md` — jamoa ichida `- [ ] @B3 (F3 dan): …`; foydalanuvchiga — `Q-NN` jadvalida. Javob bergan `[x]` qiladi va javobni yozadi.
- Qarorlar: `docs/board/DECISIONS.md` (sana, qaror, sabab, kim). **Faqat Q yozadi** (boshqalar taklifni QUESTIONS'ga yozadi).
- Xatolar/topilmalar: `docs/board/ISSUES.md` — `ID | jiddiylik | qayerda | tavsif | egasi | holat`. Har kim qo'shishi mumkin; yopishni egasi qiladi, Q tasdiqlaydi.

## Qoidalar
1. **Faqat o'z papkangizdagi fayllarni tahrirlang** (ARCHITECTURE §3.1). Boshqaga kerak bo'lsa — QUESTIONS'ga so'rov.
2. **Barcha ziddiyatlarni Q hal qiladi.** Ikki agent kelisha olmasa yoki ARCHITECTURE bilan farq bo'lsa — ISSUES'ga yozing, @Q belgilang, qaror kelguncha ARCHITECTURE'dagi variant bo'yicha ishlang.
3. Jadval/ustun/endpoint/rol/env nomlari — ARCHITECTURE'dagidek. O'zgartirish faqat DECISIONS yozuvi bilan.
4. `~/Desktop/karvon-admin` va `~/Desktop/kpi_tyutor` — FAQAT O'QISH. Hech qanday `.env`, `.env.local`, `.env.*` faylni OCHMANG (o'zimiznikini ham — faqat `.env.example` nomlar bilan).
5. Hech qanday sir (token, parol, client_secret, PINFL) faylga, logga, board'ga, testga yozilmaydi. Testlarda — soxta qiymatlar.
6. Tarmoqqa chiqmang (npm install faqat direktor ruxsati bilan); HEMIS'ga haqiqiy so'rov yo'q — mock server (:3299).
7. Dev server porti **3200**; `next build` faqat `npm run build` orqali va kerak bo'lganda.
8. Hujjatlar o'zbek tilida (lotin), texnik atamalar inglizcha bo'lishi mumkin; kod identifikatorlari inglizcha.
9. Tugatish mezoni — ARCHITECTURE §15 (Definition of Done).
10. Git commit qilmang — buni direktor qiladi.
