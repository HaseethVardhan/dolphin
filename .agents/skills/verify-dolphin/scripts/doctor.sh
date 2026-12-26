#!/bin/bash
# Changes nothing. Says whether the run that up.sh started can be driven.
set -uo pipefail
. "$(dirname "$0")/env.sh"
bad=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok   $1"; else echo "BAD  $1"; bad=1; fi; }

check "server answers and asks for a login on $PORT" '[ "$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PORT/chat/work")" = 401 ]'
TOKEN="$(curl -s "http://127.0.0.1:$((PORT + 1))" | sed -E 's/.*"access_token":"([^"]+)".*/\1/')"
check "a test user can read the chat, so the database has its tables" 'curl -sf -H "authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/chat/work"'
check "web app answers on $WEB_PORT" 'curl -sf -m 30 "http://127.0.0.1:$WEB_PORT/chat"'
check "database is our own ($DATABASE)" 'psql "$POSTGRES/$DATABASE" -Atc "select count(*) from jobs"'
check "Chrome is installed" '[ -d "/Applications/Google Chrome.app" ] || command -v google-chrome'
echo "logs: $RUN/server.log"
exit $bad
