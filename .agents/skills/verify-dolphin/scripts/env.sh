# Shared by the other scripts. One run at a time on one PORT.
SKILL="$(cd "$(dirname "$0")/.." && pwd -P)"
REPO="$(cd "$SKILL/../../.." && pwd -P)"
PORT="${PORT:-3111}"
WEB_PORT="${WEB_PORT:-8099}"
RUN="${TMPDIR:-/tmp}/verify-dolphin-$PORT"
EVIDENCE="${EVIDENCE:-${TMPDIR:-/tmp}/verify-dolphin-evidence}"
DATABASE="dolphin_verify_$PORT"
POSTGRES="${POSTGRES:-postgresql://localhost:5432}"
export PORT WEB_PORT EVIDENCE
