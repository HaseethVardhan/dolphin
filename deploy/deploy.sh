#!/bin/bash
# Puts a version of Dolphin on the server and starts it. Run it as root on the server: deploy.sh [branch, tag or commit]
# When the new one does not start, the one before it comes back. Changes to the database stay.
set -euo pipefail
REPO=https://github.com/ashish200729/dolphin.git
ROOT=/srv/dolphin
SETTINGS=dolphin-server-env # in AWS Systems Manager, Parameter Store
export AWS_DEFAULT_REGION=ap-south-1 PATH="$PATH:/snap/bin"

exec 9>/run/dolphin-deploy.lock
flock -n 9 || { echo "Another deploy is under way." >&2; exit 1; }

ref="${1:-main}"
release="$ROOT/releases/$(date -u +%Y%m%d-%H%M%S)"
as_dolphin() { runuser -u dolphin -- env HOME="$ROOT" PATH=/usr/local/bin:/usr/bin:/bin "$@"; }
trap '[ "$(readlink -f "$ROOT/current")" = "$release" ] || rm -rf "$release"' EXIT

as_dolphin git init -q "$release"
cd "$release"
as_dolphin git fetch -q --depth 1 "$REPO" "$ref"
as_dolphin git checkout -q FETCH_HEAD
echo "Building $(as_dolphin git log -1 --format='%h %s')"
cd server
as_dolphin npm ci --no-audit --no-fund --loglevel=error
as_dolphin npm run build --silent >/tmp/dolphin-build.log 2>&1 || { tail -40 /tmp/dolphin-build.log >&2; exit 1; }

umask 077
# Through a pipe, because the aws of Ubuntu's snap leaves a file there empty.
aws ssm get-parameter --name "$SETTINGS" --with-decryption --query Parameter.Value --output text | cat >/etc/dolphin/server.env.new
grep -q ^DATABASE_URL= /etc/dolphin/server.env.new || { echo "$SETTINGS has no DATABASE_URL" >&2; exit 1; }
mv /etc/dolphin/server.env.new /etc/dolphin/server.env
umask 022

# The same user and settings as the server itself.
systemd-run --quiet --pipe --wait --collect -p User=dolphin -p EnvironmentFile=/etc/dolphin/server.env \
  -p WorkingDirectory="$release/server" -p Environment="HOME=$ROOT PATH=/usr/local/bin:/usr/bin:/bin" \
  /usr/local/bin/npx prisma db migrate --no-advance-ref --yes

start() {
  ln -sfn "$1" "$ROOT/current.new" && mv -T "$ROOT/current.new" "$ROOT/current"
  systemctl restart dolphin
  for _ in $(seq 1 30); do
    curl -sf -o /dev/null -m 2 http://127.0.0.1:3000 && return 0
    sleep 1
  done
  return 1
}

before="$(readlink -f "$ROOT/current" || true)"
if ! start "$release"; then
  journalctl -u dolphin -n 40 --no-pager >&2
  if [ -d "$before/server" ]; then start "$before" && echo "The new version did not start. The one before it is back." >&2; fi
  exit 1
fi
# Keeps this one and the two before it.
find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +4 | xargs -r rm -rf
echo "Dolphin is running: $release"
