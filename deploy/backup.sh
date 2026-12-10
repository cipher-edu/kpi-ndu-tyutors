#!/usr/bin/env bash
# Tyutor ERP — zaxira nusxa (O1). PostgreSQL (pg_dump, custom format) + yuklangan fayllar (`uploads` volume).
#
# Ishlatish (serverda, loyiha papkasida yoki PROJECT_DIR berib):
#   deploy/backup.sh                      # kunlik zaxira
#   BACKUP_DIR=/srv/backups/tyutor deploy/backup.sh
# Cron/systemd: deploy/systemd/tyutor-backup.{service,timer} (har kuni 01:30, Asia/Tashkent — sync 02:00 dan oldin).
#
# Saqlash siyosati (env bilan o'zgartiriladi):
#   KEEP_DAILY=14    — oxirgi 14 kunlik
#   KEEP_MONTHLY=12  — har oyning 1-kunidagi nusxa 12 oy saqlanadi (monthly/ papkasiga ko'chiriladi)
# Ixtiyoriy tashqi nusxa: BACKUP_REMOTE="user@host:/path" → rsync (SSH kalit bilan). Zaxira serverning o'zida
# qolsa disk o'lganda hammasi yo'qoladi — tashqi nusxa QAT'IY tavsiya etiladi.
#
# Xavfsizlik: dump'da PII bor (talabalar, tyutorlar) → papka 700, fayllar 600. Parol/ulanish satri logga chiqmaydi
# (pg_dump konteyner ichida POSTGRES_USER bilan unix-socket orqali ishlaydi, parol kerak emas).

set -Eeuo pipefail
umask 077

PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/tyutor}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"
BACKUP_REMOTE="${BACKUP_REMOTE:-}"
COMPOSE=(docker compose --project-directory "$PROJECT_DIR")
UPLOADS_VOLUME="${UPLOADS_VOLUME:-tyutor_uploads}"
HELPER_IMAGE="${HELPER_IMAGE:-alpine:3.20}"

log() { printf '%s [backup] %s\n' "$(date -Is)" "$*"; }
fail() { log "XATO: $*"; exit 1; }
trap 'fail "satr $LINENO da to'\''xtadi"' ERR

command -v docker >/dev/null || fail "docker topilmadi"
[[ "$KEEP_DAILY" =~ ^[0-9]+$ && "$KEEP_MONTHLY" =~ ^[0-9]+$ ]] || fail "KEEP_DAILY/KEEP_MONTHLY butun son bo'lishi kerak"

# Bir vaqtda bitta backup
exec 9>"/tmp/tyutor-backup.lock"
command -v flock >/dev/null && { flock -n 9 || fail "boshqa backup ishlayapti"; }

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/monthly"
chmod 700 "$BACKUP_DIR"
WORK="$BACKUP_DIR/daily/.tmp-$STAMP"
DEST="$BACKUP_DIR/daily/$STAMP"
mkdir -p "$WORK"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

# 1) PostgreSQL — custom format (-Fc): siqilgan, pg_restore bilan tanlab tiklash mumkin.
log "pg_dump boshlandi"
"${COMPOSE[@]}" exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -Z 6 --no-owner --no-privileges' \
  > "$WORK/db.dump"
# Yaxlitlik: arxiv mundarijasi o'qiladimi
"${COMPOSE[@]}" exec -T postgres pg_restore --list < "$WORK/db.dump" > /dev/null \
  || fail "db.dump buzilgan (pg_restore --list)"
[[ -s "$WORK/db.dump" ]] || fail "db.dump bo'sh"
log "pg_dump OK ($(du -h "$WORK/db.dump" | cut -f1))"

# 2) Yuklangan fayllar — volume'ni faqat o'qish rejimida tar.gz qilamiz.
log "uploads arxivi boshlandi"
docker run --rm --network none \
  -v "$UPLOADS_VOLUME":/data:ro \
  "$HELPER_IMAGE" tar -C /data -czf - . > "$WORK/uploads.tar.gz"
tar -tzf "$WORK/uploads.tar.gz" > /dev/null || fail "uploads.tar.gz buzilgan"
log "uploads OK ($(du -h "$WORK/uploads.tar.gz" | cut -f1))"

# 3) Metama'lumot + checksum
{
  echo "created_at=$(date -Is)"
  echo "host=$(hostname)"
  echo "image_tag=${IMAGE_TAG:-unknown}"
  echo "git_rev=$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
} > "$WORK/MANIFEST"
( cd "$WORK" && sha256sum db.dump uploads.tar.gz MANIFEST > SHA256SUMS )

mv "$WORK" "$DEST"
trap - EXIT
log "saqlandi: $DEST"

# 4) Oylik nusxa (oyning 1-kuni) — qattiq havola/nusxa
if [[ "$(date +%d)" == "01" ]]; then
  MDEST="$BACKUP_DIR/monthly/$(date +%Y-%m)"
  if [[ ! -e "$MDEST" ]]; then
    cp -al "$DEST" "$MDEST" 2>/dev/null || cp -a "$DEST" "$MDEST"
    log "oylik nusxa: $MDEST"
  fi
fi

# 5) Saqlash siyosati (eng yangilari qoladi; nomlar vaqt bo'yicha saralanadi)
prune() {
  local dir="$1" keep="$2"
  local -a items
  mapfile -t items < <(find "$dir" -mindepth 1 -maxdepth 1 -type d ! -name '.tmp-*' -printf '%f\n' | sort -r)
  local i
  for ((i = keep; i < ${#items[@]}; i++)); do
    rm -rf -- "${dir:?}/${items[$i]}"
    log "o'chirildi (siyosat): $dir/${items[$i]}"
  done
}
prune "$BACKUP_DIR/daily" "$KEEP_DAILY"
prune "$BACKUP_DIR/monthly" "$KEEP_MONTHLY"

# 6) Tashqi nusxa (ixtiyoriy)
if [[ -n "$BACKUP_REMOTE" ]]; then
  command -v rsync >/dev/null || fail "BACKUP_REMOTE berilgan, lekin rsync yo'q"
  rsync -a --delete "$BACKUP_DIR/" "$BACKUP_REMOTE/"
  log "tashqi nusxa OK"
fi

log "tugadi"
