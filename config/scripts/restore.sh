#!/usr/bin/env bash
# config/scripts/restore.sh
set -euo pipefail

BACKUP_DIR="${1:?Usage: ./restore.sh /opt/clearledger/backups/<TIMESTAMP>}"
source /opt/clearledger/.env

# 1. 체크섬 무결성 검증
(cd "${BACKUP_DIR}" && sha256sum -c SHA256SUMS)

# 2. MariaDB 복구
gunzip -c "${BACKUP_DIR}/clearledger_db.sql.gz" | \
  docker exec -i clearledger-db mariadb -u"${DB_USER}" -p"${DB_PASSWORD}" "${DB_NAME}"

# 3. MinIO 영수증 볼륨 복구
docker run --rm \
  -v data01_minio_data:/target \
  -v "${BACKUP_DIR}:/backup:ro" \
  alpine:3.20 sh -c "rm -rf /target/* && tar xzf /backup/minio_receipts.tar.gz -C /target"

docker restart clearledger-minio
echo "[OK] Restore completed from: ${BACKUP_DIR}"
