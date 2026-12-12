#!/usr/bin/env bash
# config/scripts/backup.sh
set -euo pipefail

BACKUP_ROOT="/opt/clearledger/backups"
TS="$(date +%Y%m%d_%H%M%S)"
TARGET_DIR="${BACKUP_ROOT}/${TS}"
mkdir -p "${TARGET_DIR}"

source /opt/clearledger/.env

# 1. MariaDB 논리 백업 (단일 트랜잭션 일관성 보장)
docker exec clearledger-db mariadb-dump \
  -u"${DB_USER}" -p"${DB_PASSWORD}" \
  --single-transaction --routines --triggers "${DB_NAME}" \
  | gzip > "${TARGET_DIR}/clearledger_db.sql.gz"

# 2. MinIO 영수증 이미지 데이터 볼륨 아카이브
docker run --rm \
  -v $(docker volume ls -qf name=minio_data | head -n 1):/source:ro \
  -v "${TARGET_DIR}:/backup" \
  alpine:3.20 tar czf /backup/minio_receipts.tar.gz -C /source .

# 3. 무결성 체크섬 생성 및 7일 초과 백업 정리
sha256sum "${TARGET_DIR}"/* > "${TARGET_DIR}/SHA256SUMS"
find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf {} +

echo "[OK] Backup completed: ${TARGET_DIR}"
ls -lh "${TARGET_DIR}"
