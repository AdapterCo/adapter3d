#!/bin/sh
# Backup automático do MongoDB (roda no serviço mongo-backup do docker-compose).
# Gera um arquivo compactado por execução em /backups e apaga os mais antigos
# que BACKUP_RETENTION_DAYS. O arquivo só recebe o nome final depois de
# conferido. O backend vigia a pasta e avisa por e-mail (ALERT_EMAIL) se os
# backups pararem. Restaurar:
#   docker exec -i adapter3d-mongo mongorestore --archive --gzip --drop < backups/<arquivo>.archive.gz
set -u

RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
INTERVAL_SECONDS="${BACKUP_INTERVAL_SECONDS:-86400}"
RETRY_SECONDS=600
MONGO_URI="${MONGO_URI:-mongodb://mongo:27017/digitalcard}"

# Encerra na hora quando o contêiner é parado (o sh não encerra sozinho).
trap 'exit 0' TERM INT

mkdir -p /backups

while true; do
  FILE="/backups/digitalcard-$(date +%Y%m%d-%H%M%S).archive.gz"
  TMP="$FILE.tmp"
  if mongodump --uri="$MONGO_URI" --archive="$TMP" --gzip --quiet && gzip -t "$TMP" && mv "$TMP" "$FILE"; then
    echo "$(date -Iseconds) backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
    # Só apaga os antigos depois de um backup novo bom.
    find /backups -name 'digitalcard-*.archive.gz' -type f -mtime +"$RETENTION_DAYS" -delete
    WAIT="$INTERVAL_SECONDS"
  else
    echo "$(date -Iseconds) ERRO: backup falhou, nova tentativa em ${RETRY_SECONDS}s" >&2
    rm -f "$TMP"
    WAIT="$RETRY_SECONDS"
  fi
  sleep "$WAIT" &
  wait $!
done
