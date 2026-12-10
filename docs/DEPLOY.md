# Tyutor ERP — production'ga joylashtirish (DEPLOY)

> Muallif: **O1 (DevOps/SRE)** · Sana: 2026-12-10 · Manba: `docs/ARCHITECTURE.md` §2, §11, §12, §13, `docs/reference/BRIEF.md`.
> Local kompyuterda Docker YO'Q (local = PGlite + `npm run dev`, :3200). Production serverda Docker BOR — quyidagi hammasi server uchun.

## 0. Umumiy ko'rinish

```
Internet ──443──▶ nginx/Caddy (host, deploy/)  ──▶ 127.0.0.1:3200 ──▶ app  (Next.js standalone, N replika mumkin)
                    HTTPS, HSTS, X-Forwarded-*,                          │
                    upload ≤ 12 MB                                       ├── backend (internal) ──▶ postgres:16 (volume pgdata)
                                                                         │                          ▲
                                                 worker (1 replika) ─────┘──────────────────────────┘
                                                 app + worker ── egress ──▶ HEMIS (hemis.nspi.uz, student.nspi.uz)
                                                 migrate (bir martalik) — app/worker'dan oldin
                                                 app + worker ── volume uploads (/data/uploads = UPLOAD_DIR)
```

| Fayl | Vazifa |
|---|---|
| `Dockerfile` | multi-stage; `--target app` (standalone, non-root, HEALTHCHECK), `--target tools` (worker/migrate/seed, tsx) |
| `.dockerignore` | `.env*`, `node_modules`, `.data`, `uploads`, `docs`, `tests` image'ga kirmaydi |
| `docker-compose.yml` | postgres, migrate, app, worker; tarmoqlar, limitlar, restart, loglar |
| `docker-compose.override.example.yml` | registrdan image, admin DB porti, compose ichida Caddy |
| `deploy/nginx/tyutor.conf`, `deploy/caddy/Caddyfile` | reverse proxy namunalari |
| `deploy/backup.sh`, `deploy/restore.sh`, `deploy/RESTORE.md`, `deploy/systemd/*` | zaxira va tiklash |
| `.github/workflows/ci.yml` | typecheck, lint, db:check, test, build, Docker image (app, tools) |

**Fayllar saqlash:** ARCHITECTURE §12 bo'yicha dalillar `UPLOAD_DIR` (lokal fayl tizimi) ga yoziladi — S3/MinIO **yo'q**.
Docker'da bu `uploads` nomli volume (`/data/uploads`), app va worker ikkalasiga ulangan; backup uni ham oladi.
Kelajakda S3 kerak bo'lsa — avval ARCHITECTURE/DECISIONS (B3 `src/server/upload`), keyin compose'ga MinIO qo'shiladi.

## 1. Talablar (server)

- Linux x86_64 (Ubuntu 22.04/24.04), 4 vCPU, 8 GB RAM, 80+ GB SSD (DB + fayllar + 14 kunlik backup).
- Docker Engine 24+ va **Docker Compose v2.24+** (`docker compose version`).
- nginx (yoki Caddy), certbot; `timedatectl set-timezone Asia/Tashkent`.
- Chiquvchi HTTPS: `hemis.nspi.uz`, `student.nspi.uz` (443). Kiruvchi: faqat 80/443 (+ SSH).
- DNS: `tyutor.nsuni.uz` → server IP (A yozuv). *Domen QUESTIONS Q-01 da hali rasman tasdiqlanmagan — boshqa bo'lsa
  hamma joyda (nginx, `APP_ORIGIN`, HEMIS client) bir xil almashtiriladi.*

## 2. Birinchi o'rnatish — qadamma-qadam

```bash
# 2.1 Docker (rasmiy repo) — o'rnatilmagan bo'lsa
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"          # qayta kiring

# 2.2 Kod
sudo mkdir -p /opt/tyutor-erp && sudo chown "$USER": /opt/tyutor-erp
git clone <REPO_URL> /opt/tyutor-erp
cd /opt/tyutor-erp
git checkout <RELIZ_TEG_yoki_COMMIT>

# 2.3 Muhit fayli (§3) — sirlar FAQAT shu faylda, repoga kirmaydi (.gitignore: .env.*)
install -m 600 /dev/null .env.production
nano .env.production
ln -sf .env.production .env              # compose ${POSTGRES_*} interpolatsiyasi uchun

# 2.4 Konfiguratsiyani tekshirish (sirlarni ekranga chiqarmaydi: --quiet)
docker compose config --quiet && echo OK

# 2.5 Image'larni yig'ish (serverda) — yoki override (A) bilan registrdan olish
docker compose build

# 2.6 Ishga tushirish: postgres → migrate (bir martalik) → app + worker
docker compose up -d
docker compose ps                        # migrate: exited (0); app: healthy; worker: running; postgres: healthy
docker compose logs migrate              # "[migrate] OK (pg)"

# 2.7 Boshlang'ich ma'lumot (seed) — bir marta (B1 skripti `db:seed`, idempotent)
docker compose run --rm --no-deps worker node_modules/.bin/tsx --conditions=react-server src/db/seed.ts
#   (worker servisi — chunki unga .env.production beriladi; migrate'ga faqat DATABASE_URL)
#   Superadmin paroli seed'da tasodifiy yaratiladi va KONSOLGA BIR MARTA chiqadi — darhol xavfsiz joyga oling,
#   birinchi kirishda almashtiriladi. Terminal tarixini/loglarni boshqalarga ulashmang.

# 2.8 Reverse proxy (§4) va HTTPS
# 2.9 HEMIS OAuth client callback'lari (§5)
# 2.10 Backup taymeri (§8)
```

**`.env` symlink haqida:** compose `.env` faylni faqat `${...}` interpolatsiyasi uchun o'qiydi (POSTGRES_PASSWORD,
IMAGE_TAG); konteynerlarga o'zgaruvchilar `env_file: .env.production` orqali beriladi. `migrate` konteyneriga faqat
`DATABASE_URL` beriladi (eng kam imtiyoz).

## 3. `.env.production` — faqat NOMLAR (qiymatlar bu yerda YO'Q)

Manba: ARCHITECTURE §13. Sir generatsiyasi: `openssl rand -hex 32` (hex — URL va shell uchun xavfsiz).

```dotenv
# --- Compose / PostgreSQL (interpolatsiya) ---
POSTGRES_USER=
POSTGRES_DB=
POSTGRES_PASSWORD=                 # openssl rand -hex 32 (faqat [0-9a-f] — DATABASE_URL ichida kodlash shart emas)
IMAGE_TAG=                         # ixtiyoriy: git SHA yoki reliz (rollback uchun, §6)
APP_HOST_PORT=                     # ixtiyoriy, standart 3200 (faqat 127.0.0.1 ga)

# --- Ilova (majburiy) ---
APP_ORIGIN=                        # https://tyutor.nsuni.uz  (oxirida / yo'q; redirect_uri shundan yasaladi)
SECRET_BOX_KEY=                    # ≥ 32 belgi; YO'QOTILSA shifrlangan sirlar o'qilmaydi — alohida xavfsiz joyda saqlang
PII_HASH_KEY=
SURVEY_HMAC_KEY=
HEMIS_UNIVERSITY_ID=
HEMIS_EMPLOYEE_PORTAL_URL=         # https://hemis.nspi.uz
HEMIS_STUDENT_PORTAL_URL=          # https://student.nspi.uz
HEMIS_API_BASE_URL=                # https://student.nspi.uz/rest
HEMIS_OAUTH_EMPLOYEE_CLIENT_ID=    # yoki Sozlamalar → Integratsiyalar (DB ustun)
HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET=
HEMIS_API_TOKEN=                   # ma'lumot yuklash kaliti ("API User") — yoki Integratsiyalar sahifasi
SUPERADMIN_LOGIN=                  # seed uchun

# --- Ixtiyoriy ---
SECRET_BOX_KEY_PREVIOUS=           # faqat kalit rotatsiyasi paytida
HEMIS_OAUTH_STUDENT_CLIENT_ID=
HEMIS_OAUTH_STUDENT_CLIENT_SECRET=
HEMIS_TIMEOUT_MS=                  # 15000
HEMIS_MAX_RPS=                     # 2   (HEMIS limiti 10 rps/IP ning 20%i — OSHIRMANG, §7)
HEMIS_MAX_CONCURRENCY=             # 1
SESSION_COOKIE_NAME=               # te_session
EMERGENCY_LOGIN_ENABLED=
ADMIN_IP_ALLOWLIST=
MAINTENANCE_MODE=                  # 1 — texnik xizmat rejimi
UPLOAD_MAX_BYTES=                  # 10485760 (oshirilsa — nginx client_max_body_size ham)
CLAMAV_HOST=
CLAMAV_PORT=
```

Compose o'zi qo'yadi (`.env.production` da yozmang): `DATABASE_URL` (postgres servisiga), `UPLOAD_DIR=/data/uploads`,
`TRUST_PROXY=1`, `TRUST_PROXY_HOPS=1`, `NODE_ENV=production`, `TZ=Asia/Tashkent`, `PORT=3200`.
**Prod'da yozilmaydi:** `COOKIE_SECURE=0`, `HEMIS_ALLOW_HTTP`, `PGLITE_DIR`, `ALLOW_PLAIN_SECRETS` (faqat dev/test, D-66).

## 4. Reverse proxy, HTTPS

**nginx (tavsiya, host'da):**
```bash
sudo cp deploy/nginx/tyutor.conf /etc/nginx/sites-available/tyutor.conf
sudo ln -s /etc/nginx/sites-available/tyutor.conf /etc/nginx/sites-enabled/
sudo mkdir -p /var/www/certbot
sudo certbot certonly --webroot -w /var/www/certbot -d tyutor.nsuni.uz   # (birinchi marta 443 blokini vaqtincha o'chirib)
sudo nginx -t && sudo systemctl reload nginx
```
Namuna nima qiladi: HTTP→HTTPS, TLS 1.2/1.3, **HSTS** (`max-age=31536000; includeSubDomains`, app'dagi takroriy sarlavha
yashiriladi), `X-Forwarded-For/Proto/Host/Port`, `X-Real-IP`, `X-Request-Id`, **`client_max_body_size 12m`**
(`UPLOAD_MAX_BYTES` 10 MB + multipart), `/api/auth/` ga qo'shimcha rate-limit, `/_next/static` uzoq kesh.

**IP ishonchi:** app `TRUST_PROXY=1`, `TRUST_PROXY_HOPS=1` — `X-Forwarded-For` ning eng o'ng qiymatini mijoz IP deb oladi
(`src/server/security/ip.ts`). nginx sarlavhani `$remote_addr` bilan **qayta yozadi** — mijoz soxtalashtira olmaydi.
App porti faqat `127.0.0.1` da — proksini chetlab o'tib bo'lmaydi. Nginx oldida yana proksi/CDN bo'lsa — HOPS va
`real_ip` sozlamasi o'zgaradi (O1 bilan kelishing).

**Caddy (muqobil):** `deploy/caddy/Caddyfile` — sertifikatni avtomatik oladi; host'da yoki compose ichida
(override (D)).

## 5. HEMIS OAuth callback (redirect_uri)

HEMIS OAuth client sozlamasiga **belgima-belgi** shunday yoziladi (oxirida `/` yo'q, query yo'q):

| Portal | Callback |
|---|---|
| Xodim (`hemis.nspi.uz`) — majburiy | `https://tyutor.nsuni.uz/api/auth/hemis/employee/callback` |
| Talaba (`student.nspi.uz`) — ixtiyoriy (so'rovnoma) | `https://tyutor.nsuni.uz/api/auth/hemis/student/callback` |

Umumiy shakl: `https://tyutor.nsuni.uz/api/auth/hemis/{employee|student}/callback`. Kod uni faqat `APP_ORIGIN` dan
yasaydi (ARCHITECTURE §0) — shuning uchun `APP_ORIGIN=https://tyutor.nsuni.uz` aynan mos bo'lishi shart.
Dev callback (`http://127.0.0.1:3200/...`) xuddi shu client'da vergul bilan qolishi mumkin.
Tekshiruv: Sozlamalar → Integratsiyalar sahifasida ko'rsatilgan callback bilan HEMIS'dagi qiymatni solishtiring.

## 6. Yangilash va rollback

**Yangilash (serverda build):**
```bash
cd /opt/tyutor-erp
deploy/backup.sh                                   # yangilashdan oldin har doim
git fetch --tags && git checkout <YANGI_TEG>
export IMAGE_TAG=$(git rev-parse --short HEAD)     # yoki .env da IMAGE_TAG=...
docker compose build
docker compose up -d                                # migrate avval ishlaydi, keyin app/worker qayta yaratiladi
docker compose ps && curl -fsS http://127.0.0.1:3200/api/health
```
`IMAGE_TAG` har relizda yangi bo'lgani uchun eski image'lar lokal qoladi → rollback tez.

**Yangilash (CI registridan):** `docker-compose.override.yml` (A) → `.env` da `IMAGE_TAG=<sha>` → `docker compose pull && docker compose up -d`.

**Rollback:**
```bash
IMAGE_TAG=<OLDINGI_TEG> docker compose up -d --no-build app worker
```
- Migratsiyalar **orqaga mos** (ENGINEERING-STANDARDS §5: expand → migrate → contract) — eski kod yangi sxemada ishlaydi,
  shuning uchun odatda DB'ni qaytarish kerak emas. Drizzle "down" migratsiya qilmaydi.
- Migratsiya ma'lumotni buzgan bo'lsa (kamdan-kam) — yangilashdan oldingi backup'dan tiklash: `deploy/RESTORE.md`.
- Eski tegni ko'rish: `docker image ls tyutor-erp-app`.

**Downtime:** bitta app replikada `up -d` ~10–20 s uzilish beradi. Muhim paytda `MAINTENANCE_MODE=1` bilan oldindan e'lon qiling.

## 7. HEMIS rate-limit va replikalar (MUHIM)

Server IP manzili **bitta** — HEMIS limitlari IP bo'yicha (Backend API ≤ 10 so'rov/s; `auth/login` 10 xato / 10 daq).
- **Barcha jarayonlar (har bir app replika + worker) bitta chiquvchi limitatorni bo'lishadi** — u Postgres'da
  (`hemis_rate_state`, `hemis_rate_leases`; `src/server/hemis/limiter.ts`), xotirada emas. Shuning uchun
  app replikalari qancha bo'lmasin (bir nechta konteyner yoki bir nechta server), umumiy tezlik `HEMIS_MAX_RPS` (2) dan oshmaydi.
  **Shart:** hamma replikalar AYNAN BITTA Postgres'ga ulangan bo'lishi (boshqa DB = boshqa hisoblagich = limit buziladi).
- `HEMIS_MAX_RPS` / `HEMIS_MAX_CONCURRENCY` ni oshirmang (10 ning 20%i — HEMIS'dan foydalanadigan boshqa tizimlar uchun zaxira).
  Bir xil IP'dan chiqadigan boshqa universitet tizimlari ham bu limitni yeydi.
- **Worker — FAQAT 1 replika.** `--scale worker=N` QILMANG. Scheduler har daqiqada cron'larni tekshiradi; jobs
  `SKIP LOCKED` + `dedupe_key` bilan himoyalangan bo'lsa ham, bitta worker — kelishilgan model (ARCHITECTURE §11).
- `429` / `CAPTCHA_REQUIRED` loglarda ko'rinsa: limitator barcha jarayonlarda pauza qiladi (≥ 60 s) — qo'lda restart
  QILMANG (restart pauzani tezlashtirmaydi, faqat yangi so'rovlar keltiradi).
- Bir nechta app replika uchun proksi upstream'ida ularni ko'rsatish kerak (compose `--scale` bilan bitta port
  ishlamaydi) — hozircha 1 replika yetarli; kerak bo'lsa O1 Caddy/nginx'ni compose ichiga ko'chiradi (override (D)).

## 8. Backup / restore

- Skript: `deploy/backup.sh` — `pg_dump -Fc` + `uploads` volume `tar.gz` + `SHA256SUMS`, yaxlitlik tekshiruvi.
- Joy: `/var/backups/tyutor/{daily,monthly}` (700/600 — dump'da PII bor).
- Siyosat: **14 kunlik + 12 oylik** (`KEEP_DAILY`, `KEEP_MONTHLY`); `BACKUP_REMOTE` bilan tashqi serverga rsync (tavsiya).
- Jadval (har kuni 01:30, HEMIS tungi sync'dan oldin):
  ```bash
  sudo cp deploy/systemd/tyutor-backup.{service,timer} /etc/systemd/system/
  sudo systemctl daemon-reload && sudo systemctl enable --now tyutor-backup.timer
  systemctl list-timers tyutor-backup.timer
  sudo systemctl start tyutor-backup.service && journalctl -u tyutor-backup -n 50   # birinchi sinov
  ```
- Tiklash: `deploy/RESTORE.md` (`deploy/restore.sh <nusxa>` → dry-run; `--yes` → tiklash).
- **Kalitlar:** `.env.production` (ayniqsa `SECRET_BOX_KEY`, `PII_HASH_KEY`, `SURVEY_HMAC_KEY`) backup'ga KIRMAYDI —
  ularni alohida, xavfsiz joyda (parol menejeri/seyf) saqlang. Kalitsiz DB tiklansa shifrlangan sirlar yo'qoladi.

## 9. Sog'liq tekshiruvi va monitoring

| Nima | Qanday |
|---|---|
| App liveness | `GET /api/health` → 200 (Docker HEALTHCHECK 30 s; `docker compose ps` da `healthy`) |
| Postgres | `pg_isready` healthcheck (10 s) |
| Worker | `docker compose ps worker` (`running`, restart soni); loglarda `[worker]`; Sozlamalar → Sinxronlash: oxirgi run |
| Eskirgan sync | anomaliya `stale_sync` (> 48 soat, high) — dashboardda |
| Tashqi monitoring | UptimeRobot/Uptime Kuma: `https://tyutor.nsuni.uz/api/health` har 1 daq, 2 marta xato → xabar |
| Resurslar | `docker stats`; disk: `df -h /var/lib/docker /var/backups` (80% dan oshsa ogohlantirish) |
| Sertifikat | certbot avtomatik yangilaydi (`systemctl list-timers certbot*`); muddati < 14 kun → ogohlantirish |
| Backup | `systemctl status tyutor-backup.timer`; eng yangi `daily/` papka 26 soatdan eski bo'lmasin |

Tezkor tekshiruv:
```bash
docker compose ps
curl -fsS -o /dev/null -w '%{http_code} %{time_total}s\n' http://127.0.0.1:3200/api/health
curl -fsSI https://tyutor.nsuni.uz/api/health | grep -i strict-transport
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select status, count(*) from jobs group by 1"'
```

## 10. Loglar

- Docker `json-file`, har konteyner 5 × 20 MB aylanadi (compose `x-logging`).
- ```bash
  docker compose logs -f --tail=200 app
  docker compose logs -f worker
  docker compose logs --since=1h postgres          # sekin so'rovlar (> 1 s) shu yerda
  sudo tail -f /var/log/nginx/tyutor.access.log /var/log/nginx/tyutor.error.log
  ```
- Ilova loglari strukturali (JSON), PII/token yo'q (ENGINEERING-STANDARDS §5). So'rovni kuzatish: nginx `X-Request-Id`
  → app loglarida `request_id`.
- Loglarni ulashishdan oldin ko'zdan kechiring; `.env.production` mazmunini hech qachon logga/chatga chiqarmang
  (`docker compose config` ni `--quiet` siz ishlatmang — u sirlarni ochiq chiqaradi).

## 11. Xavfsizlik ro'yxati (deploy)

- [ ] `.env.production` — `chmod 600`, egasi deploy foydalanuvchi; repoda yo'q.
- [ ] App porti faqat `127.0.0.1`; ufw: 22, 80, 443.
- [ ] app/worker/migrate: non-root (uid 1000), `read_only`, `cap_drop: ALL`, `no-new-privileges`; postgres: `no-new-privileges`.
- [ ] Postgres faqat `backend` (internal) tarmoqda, tashqariga porti yo'q.
- [ ] HSTS ishlayapti; `COOKIE_SECURE` prod'da o'chirilmagan.
- [ ] Backup taymeri yoqilgan va tiklash bir marta sinalgan.

## 12. package.json skriptlari — kutilayotgan holat (B1 ga so'rov, QUESTIONS)

Container'lar npm'siz to'g'ridan-to'g'ri ishlaydi (signal to'g'ri yetib borishi uchun):

| Vazifa | Container buyrug'i | Mos skript |
|---|---|---|
| Web | `node server.js` (standalone) | — (`next start` standalone'da ishlatilmaydi) |
| Worker | `node_modules/.bin/tsx --conditions=react-server src/worker.ts` | `worker` (bor) |
| Migratsiya | `node_modules/.bin/tsx src/db/migrate.ts` | `db:migrate` (bor) |
| Seed | `node_modules/.bin/tsx --conditions=react-server src/db/seed.ts` | `db:seed` (bor; `src/db/seed.ts` B1 da kutilmoqda) |

Hozir `tsx` devDependency → `tools` image to'liq `node_modules` bilan (kattaroq). So'rov @B1: `tsx` ni `dependencies`
ga o'tkazish (keyin `tools` = `npm ci --omit=dev`). Kelajakda kutilgan nomlar (agar B1 qo'shsa): `worker:prod`,
`db:migrate:prod` — compose buyruqlari shunga almashtiriladi.

## 13. Ochiq masalalar
- `GET /api/health` (B3) — liveness bor (`src/app/api/health/route.ts`, DB'siz). Taklif: DB bilan readiness (`/api/health?ready=1`) — B3, Sprint 1.
- Worker heartbeat (B3) — masalan `app_settings`/`jobs` da oxirgi tick vaqti; shunda worker healthcheck qo'shiladi.
- Domen (Q-01): `tyutor.nsuni.uz` taklif (ARCHITECTURE §0, D-48) — foydalanuvchi tasdig'ini kutmoqda.
- DB foydalanuvchi: hozir app va migratsiya bitta (egasi) rolida. Keyingi bosqich: alohida `tyutor_app` roli (DDL'siz) — ISSUES I-33.
- Zaxira shifrlash (I-32), OAuth callback query'sini access log'dan olib tashlash (I-31), ta'minot zanjiri (I-34), uploads `noexec` (I-35).
- Serverdagi birinchi sinov (D-67 sharti): `docker compose config --quiet`, `docker compose build` (konteynerda `next build` env'siz o'tishi),
  `migrate` → `[migrate] OK (pg)`, app `healthy`, `deploy/backup.sh` + `deploy/restore.sh <nusxa>` (dry-run) — natija `docs/board/O1.md` ga.
