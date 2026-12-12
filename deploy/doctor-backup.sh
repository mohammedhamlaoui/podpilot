#!/bin/bash
set -euo pipefail
umask 077
dir=/var/backups/podpilot-doctor
install -d -m 700 "$dir"
file="$dir/doctor-$(date -u +%Y%m%d-%H%M%S).dump"
docker exec podpilot-doctor-db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -Fc -U postgres postgres' > "$file.partial"
docker exec -i podpilot-doctor-db pg_restore -l < "$file.partial" >/dev/null
mv "$file.partial" "$file"
find "$dir" -maxdepth 1 -type f -name 'doctor-*.dump' -mtime +13 -delete
