#!/bin/bash
# Puts a version of Dolphin on the server and starts it. Run it as root: dolphin-deploy [branch, tag or commit]
# When the new one is not well, the one before it comes back. Changes to the database stay, so it is saved before them.
set -euo pipefail
REPO=https://github.com/ashish200729/dolphin.git
ROOT=/srv/dolphin
SETTINGS=dolphin-server-env # in AWS Systems Manager, Parameter Store
export AWS_DEFAULT_REGION=ap-south-1 PATH="$PATH:/snap/bin"

exec 9>/run/dolphin-deploy.lock
flock -n 9 || { echo "Another deploy is under way." >&2; exit 1; }
id dolphin-build >/dev/null 2>&1 || { echo "This server is not ready for it. Run deploy/setup.sh, see deploy/README.md." >&2; exit 1; }

ref="${1:-main}"
release="$ROOT/releases/$(date -u +%Y%m%d-%H%M%S)"
log="$(mktemp)"
trap 'rm -f "$log"; [ "$(readlink -f "$ROOT/current")" = "$release" ] || rm -rf "$release"' EXIT

# Packages can bring code that runs while they are installed. It must not see the settings of the server, which another
# process of the same user could.
as_builder() { runuser -u dolphin-build -- env HOME=/var/lib/dolphin-build PATH=/usr/local/bin:/usr/bin:/bin "$@"; }
# With the settings of the server, and none of them in a command that others can read.
with_settings() {
  systemd-run --quiet --pipe --wait --collect -p EnvironmentFile=/etc/dolphin/server.env -p WorkingDirectory="$release/server" \
    -E PATH=/usr/local/bin:/usr/bin:/bin:/snap/bin -E AWS_DEFAULT_REGION="$AWS_DEFAULT_REGION" "$@"
}
# Whoever waits for a lock on a table holds up everybody after it, so a migration does not wait for long.
prisma() { with_settings -p User=dolphin -E HOME="$ROOT" -E PGOPTIONS="-c lock_timeout=5s" /usr/local/bin/npx prisma "$@"; }

install -d -o dolphin-build -g dolphin-build "$release"
cd "$release"
as_builder git init -q
as_builder git fetch -q --depth 1 "$REPO" "$ref"
as_builder git checkout -q FETCH_HEAD
echo "Building $(as_builder git log -1 --format='%h %s')"
cd server
as_builder npm ci --no-audit --no-fund --loglevel=error
as_builder npm run build --silent >"$log" 2>&1 || { tail -40 "$log" >&2; exit 1; }
# From here on nobody but root can change it, and the server cannot change itself.
chown -R root:root "$release"

umask 077
# Through a pipe, because the aws of Ubuntu's snap leaves a file there empty.
aws ssm get-parameter --name "$SETTINGS" --with-decryption --query Parameter.Value --output text | cat >/etc/dolphin/server.env.new
grep -q ^DATABASE_URL= /etc/dolphin/server.env.new || { echo "$SETTINGS has no DATABASE_URL" >&2; exit 1; }
mv /etc/dolphin/server.env.new /etc/dolphin/server.env
umask 022

migrate() {
  for try in 1 2 3; do
    if prisma db migrate --no-advance-ref --yes; then return 0; fi
    [ "$try" = 3 ] || sleep 5
  done
  return 1
}

status="$(prisma migration status --json)"
case "$status" in
  *'"state":"up-to-date"'*) ;;
  *'"state":"pending"'*)
    with_settings /usr/local/bin/node "$release/deploy/backup.mjs" before-migration
    migrate
    ;;
  *'"state":"no-path"'*) echo "The database is newer than this version, and stays as it is." >&2 ;;
  *) echo "It is not known what the database needs: $status" >&2; exit 1 ;;
esac

# A version from before there was /health says that there is no such page.
is_well() { [[ "$(curl -s -o /dev/null -m 4 -w '%{http_code}' http://127.0.0.1:3000/health)" =~ ^(200|404)$ ]]; }

start() {
  ln -sfn "$1" "$ROOT/current.new" && mv -T "$ROOT/current.new" "$ROOT/current"
  systemctl restart dolphin
  for _ in $(seq 1 30); do
    is_well && return 0
    sleep 1
  done
  return 1
}

before=""
if [ -L "$ROOT/current" ]; then before="$(readlink -f "$ROOT/current")"; fi
if ! start "$release"; then
  journalctl -u dolphin -n 40 --no-pager >&2
  if [ -n "$before" ] && [ -d "$before/server" ]; then
    if start "$before"; then echo "The new version was not well. The one before it is back." >&2
    else echo "The new version was not well, and neither is the one before it. Look at: journalctl -u dolphin" >&2; fi
  fi
  exit 1
fi
# Keeps this one and the two before it.
find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +4 | xargs -r rm -rf
echo "Dolphin is running: $release"
# The next deploy is done as this version says. An old version, from before there was this file, cannot do it on this server.
if [ -f "$release/deploy/Caddyfile" ]; then
  install -m 755 "$release/deploy/deploy.sh" "$(command -v dolphin-deploy || echo /usr/local/bin/dolphin-deploy)"
  cat "$release/deploy/setup.sh" "$release/deploy/Caddyfile" | sha256sum --status -c /etc/dolphin/setup.sum 2>/dev/null ||
    echo "The setup of the server has changed. Run: sudo bash $ROOT/current/deploy/setup.sh, and then deploy again."
fi
