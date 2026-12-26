#!/bin/bash
# Stops what up.sh started and drops its database. The evidence stays.
set -uo pipefail
. "$(dirname "$0")/env.sh"

stop_tree() { for child in $(pgrep -P "$1"); do stop_tree "$child"; done; kill "$1" 2>/dev/null; }
[ -d "$RUN" ] || { echo "Nothing was started on $PORT."; exit 0; }
if [ -f "$RUN/pids" ]; then
  while read -r pid started; do
    [ "$(ps -o lstart= -p "$pid" | xargs)" = "$(echo "$started" | xargs)" ] && stop_tree "$pid"
  done <"$RUN/pids"
fi
[ -f "$RUN/server.log" ] && mkdir -p "$EVIDENCE" && cp "$RUN/server.log" "$EVIDENCE/server.log"
sleep 1
# Only one that up.sh made.
[ -f "$RUN/database" ] && psql "$POSTGRES/postgres" -qc "drop database if exists $(cat "$RUN/database") with (force)"
rm -rf "$RUN"
echo "Stopped. Evidence: $EVIDENCE"
