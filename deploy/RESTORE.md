# Zaxiradan tiklash yo'riqnomasi (O1)

Zaxira tuzilmasi (`deploy/backup.sh`, standart `BACKUP_DIR=/var/backups/tyutor`):

```
/var/backups/tyutor/
├─ daily/20261210-013000/   db.dump (pg_dump -Fc) · uploads.tar.gz · MANIFEST · SHA256SUMS   — oxirgi 14 ta
└─ monthly/2026-12/          har oyning 1-kunidagi nusxa                                       — oxirgi 12 ta
```

## 1. Qachon tiklanadi
- Ma'lumot buzilgan / xato o'chirilgan (masalan noto'g'ri migratsiya, qo'lda SQL).
- Server almashtirildi yoki disk ishdan chiqdi (tashqi nusxadan — `BACKUP_REMOTE`).
- **Kod rollback uchun tiklash shart EMAS** — avval `docs/DEPLOY.md` §6 (image tegini qaytarish). DB tiklash faqat
  migratsiya ma'lumotni buzgan bo'lsa.

## 2. Tez yo'l (skript)

```bash
cd /opt/tyutor-erp
# 1) Nusxani tanlang va tekshiring (hech narsa o'zgarmaydi)
ls -1 /var/backups/tyutor/daily/
deploy/restore.sh /var/backups/tyutor/daily/20261210-013000
# 2) Tiklash — avval joriy holat avtomatik zaxiralanadi, keyin app/worker to'xtaydi, DB va fayllar almashtiriladi
deploy/restore.sh /var/backups/tyutor/daily/20261210-013000 --yes
# Faqat DB yoki faqat fayllar:
ONLY=db      deploy/restore.sh /var/backups/tyutor/daily/20261210-013000 --yes
ONLY=uploads deploy/restore.sh /var/backups/tyutor/daily/20261210-013000 --yes
```

## 3. Qo'lda (skript ishlamasa)

```bash
cd /opt/tyutor-erp
B=/var/backups/tyutor/daily/20261210-013000
(cd "$B" && sha256sum -c SHA256SUMS)                       # butunlik
docker compose stop app worker                              # yozuvchilarni to'xtatish
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE \"$POSTGRES_DB\" WITH (FORCE);" -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"$POSTGRES_USER\";"'
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error' < "$B/db.dump"
docker run --rm -i -v tyutor_uploads:/data alpine:3.20 sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf - && chown -R 1000:1000 /data' < "$B/uploads.tar.gz"
docker compose up -d                                        # migrate → app, worker
```

## 4. Yangi serverga ko'chirish
1. `docs/DEPLOY.md` §2–§4 bo'yicha serverni tayyorlang (Docker, kod, `.env.production` — **o'sha** `SECRET_BOX_KEY`,
   `PII_HASH_KEY`, `SURVEY_HMAC_KEY` bilan; aks holda shifrlangan sirlar va PINFL xeshlari o'qilmaydi).
2. `docker compose up -d postgres` → `deploy/restore.sh <nusxa> --yes`.
3. HEMIS OAuth client'dagi callback domeni o'zgarmasa — boshqa sozlash kerak emas.

## 5. Tiklashdan keyin tekshiruv
- `docker compose ps` — `app` **healthy**, `worker` **running**, `migrate` **exited (0)**.
- `curl -fsS http://127.0.0.1:3200/api/health` → 200.
- Tizimga kiring: dashboard, oxirgi KPI dalillari va fayllar ochiladi (`/api/v1/files/:id`).
- Sozlamalar → Sinxronlash: oxirgi run vaqti; kerak bo'lsa qo'lda inkremental sync (to'liq sync faqat tunda).
- Tiklash faktini audit uchun `docs/board` yoki ops jurnaliga yozing (qachon, qaysi nusxa, sabab).

## 6. Muntazam sinov (majburiy)
Har oy bir marta oxirgi nusxani **alohida** muhitda (masalan staging serverda, `name:` boshqa compose loyihasi)
tiklab ko'ring. Sinab ko'rilmagan backup — backup emas.
