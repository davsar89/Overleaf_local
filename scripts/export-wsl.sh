#!/bin/bash
set -euo pipefail
# Run in the existing Overleaf-Local distribution. Destination is outside the app.
destination=${1:?Provide an absolute backup directory}
dump=${2:?Provide the mongodump executable}
mkdir -p "$destination"
test ! -e "$destination/database.archive.gz"
source /etc/overleaf/env.sh
for file in /etc/container_environment/*; do export "$(basename "$file")=$(cat "$file")"; done
export NODE_OPTIONS=''
export SITE_MAINTENANCE_FILE="$(cat /etc/container_environment/SITE_MAINTENANCE_FILE)"
echo closed > "$SITE_MAINTENANCE_FILE"
sv -w 60 down /etc/service/nginx /etc/service/web-overleaf /etc/service/real-time-overleaf
cd /overleaf/services/document-updater
node --require /overleaf/.pnp.cjs --import /overleaf/.pnp.register.mjs scripts/flush_all.js > "$destination/flush-documents.log" 2>&1
if grep -Eq '"failureCount":[1-9]' "$destination/flush-documents.log"; then exit 1; fi
cd /overleaf/services/project-history
node --require /overleaf/.pnp.cjs --import /overleaf/.pnp.register.mjs scripts/flush_all.js > "$destination/flush-history.log" 2>&1
if grep -Eq '"failedProjects":[1-9]' "$destination/flush-history.log"; then exit 1; fi
sv -w 60 down /etc/service/*-overleaf
"$dump" --host=127.0.0.2:27017 --archive="$destination/database.archive.gz" --gzip > "$destination/mongodump.log" 2>&1
tar -cf "$destination/files.tar" -C /var/lib/overleaf data
sha256sum "$destination/database.archive.gz" "$destination/files.tar" > "$destination/SHA256SUMS"
echo 'Consistent database and history export complete; WSL editing services remain stopped.'
