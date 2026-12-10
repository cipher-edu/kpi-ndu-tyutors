#!/usr/bin/env bash
# Tyutor ERP — zaxiradan tiklash (O1). Yo'riqnoma: deploy/RESTORE.md
#
#   deploy/restore.sh /var/backups/tyutor/daily/20261210-013000            # faqat tekshiradi (dry-run)
#   deploy/restore.sh /var/backups/tyutor/daily/20261210-013000 --yes      # TIKLAYDI (joriy ma'lumot almashtiriladi)
#   ONLY=db | ONLY=uploads                                                  # faqat bittasini tiklash
#
# Nima qiladi: checksum tekshiruvi → app/worker to'xtatiladi → DB qayta yaratiladi va pg_restore →
# uploads volume tozalanib arxivdan ochiladi → migrate (yangi migratsiyalar bo'lsa) → app/worker yoqiladi.
# Tiklashdan OLDIN joriy holatning xavfsizlik nusxasi olinadi (deploy/backup.sh) — SKIP_PRE_BACKUP=1 bilan o'chiriladi.

set -Eeuo pipefail
umask 077

SRC="${1:-}"
CONFIRM="${2:-}"
ONLY="${ONLY:-all}"
PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
COMPOSE=(docker compose --project-directory "$PROJECT_DIR")
UPLOADS_VOLUME="${UPLOADS_VOLUME:-tyutor_uploads}"
HELPER_IMAGE="${HELPER_IMAGE:-alpine:3.20}"

log() { printf '%s [restore] %s\n' "$(date -Is)" "$*"; }
fail() { log "XATO: $*"; exit 1; }

[[ -n "$SRC" && -d "$SRC" ]] || fail "foydalanish: $0 <backup-papka> [--yes]"
[[ "$ONLY" =~ ^(all|db|uploads)$ ]] || fail "ONLY = all|db|uploads"
SRC="$(cd "$SRC" && pwd)"

log "checksum tekshiruvi: $SRC"
( cd "$SRC" && sha256sum -c SHA256SUMS ) || fail "SHA256SUMS mos emas — nusxa buzilgan"
cat "$SRC/MANIFEST" || true

if [[ "$CONFIRM" != "--yes" ]]; then
  log "DRY-RUN: nusxa butun. Tiklash uchun oxiriga --yes qo'shing."
  exit 0
fi

if [[ "${SKIP_PRE_BACKUP:-0}" != "1" ]]; then
  log "joriy holat nusxasi (pre-restore)"
  "$PROJECT_DIR/deploy/backup.sh"
fi

log "app va worker to'xtatilmoqda"
"${COMPOSE[@]}" stop app worker

if [[ "$ONLY" == "all" || "$ONLY" == "db" ]]; then
  log "DB qayta yaratilmoqda"
  "${COMPOSE[@]}" up -d --wait postgres
  # shellcheck disable=SC2016  # $POSTGRES_* konteyner ichida ochiladi
  "${COMPOSE[@]}" exec -T postgres sh -c '
    set -e
    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
      -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '"'"'$POSTGRES_DB'"'"' AND pid <> pg_backend_pid();" \
      -c "DROP DATABASE IF EXISTS \"$POSTGRES_DB\";" \
      -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"$POSTGRES_USER\" ENCODING '"'"'UTF8'"'"' TEMPLATE template0;"
  '
  log "pg_restore"
  # shellcheck disable=SC2016
  "${COMPOSE[@]}" exec -T postgres sh -c \
    'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error' \
    < "$SRC/db.dump"
  log "DB tiklandi"
fi

if [[ "$ONLY" == "all" || "$ONLY" == "uploads" ]]; then
  log "uploads tiklanmoqda"
  docker run --rm -i --network none \
    -v "$UPLOADS_VOLUME":/data \
    "$HELPER_IMAGE" sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf - && chown -R 1000:1000 /data' \
    < "$SRC/uploads.tar.gz"
  log "uploads tiklandi"
fi

log "migrate + app/worker yoqilmoqda"
"${COMPOSE[@]}" up -d
log "tugadi. Tekshiruv: docker compose ps; curl -fsS http://127.0.0.1:3200/api/health"
