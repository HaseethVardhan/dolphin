#!/bin/bash
# Makes an Ubuntu 24.04 server ready for Dolphin. Run it as root, from the folder that it is in. Run it again after it has
# changed: what is there already stays, and the server goes on until the next deploy.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
NODE=v24.24.0
here="$(cd "$(dirname "$0")" && pwd)"

# Building needs more memory than the server has.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  echo "/swapfile none swap sw 0 0" >>/etc/fstab
fi
swapon -a

apt-get update -q
apt-get install -yq git curl ca-certificates gnupg xz-utils unattended-upgrades

if [ "$(/usr/local/bin/node --version 2>/dev/null)" != "$NODE" ]; then
  case "$(uname -m)" in aarch64) arch=arm64 ;; x86_64) arch=x64 ;; *) echo "No Node.js for $(uname -m)" >&2; exit 1 ;; esac
  dir="$(mktemp -d)"
  file="node-$NODE-linux-$arch.tar.xz"
  curl -fsS --retry 3 -o "$dir/$file" "https://nodejs.org/dist/$NODE/$file"
  curl -fsS --retry 3 -o "$dir/sums" "https://nodejs.org/dist/$NODE/SHASUMS256.txt"
  (cd "$dir" && grep " $file\$" sums | sha256sum -c -)
  tar -xJf "$dir/$file" -C /usr/local --strip-components=1 --no-same-owner --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md
  rm -r "$dir"
fi

if ! command -v caddy >/dev/null; then
  curl -fsS https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsS -o /etc/apt/sources.list.d/caddy-stable.list https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt
  chmod 644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -yq caddy
fi

# For backups. Ubuntu's own is older than the database, and then it refuses to read it.
if ! command -v pg_dump >/dev/null; then
  install -d /usr/share/postgresql-common/pgdg
  curl -fsS -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
  # shellcheck source=/dev/null
  codename="$(. /etc/os-release && echo "$VERSION_CODENAME")"
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $codename-pgdg main" >/etc/apt/sources.list.d/pgdg.list
  apt-get update -q
  apt-get install -yq postgresql-client
fi

command -v aws >/dev/null || snap install aws-cli --classic

# One runs the server, and the other installs packages for it, which must not see its settings.
id dolphin >/dev/null 2>&1 || useradd --system --create-home --home-dir /srv/dolphin --shell /usr/sbin/nologin dolphin
id dolphin-build >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/dolphin-build --shell /usr/sbin/nologin dolphin-build
install -d -o root -g root -m 755 /srv/dolphin/releases /etc/dolphin
# The home of a new user is closed to others, and the one who builds has to get to the releases.
chmod 755 /srv/dolphin

# Supabase signs the certificates of its databases itself.
[ -s /etc/dolphin/supabase-ca.crt ] ||
  curl -fsS --retry 3 -o /etc/dolphin/supabase-ca.crt https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

cat >/etc/systemd/system/dolphin.service <<'UNIT'
[Unit]
Description=Dolphin server
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=dolphin
WorkingDirectory=/srv/dolphin/current/server
Environment=NODE_ENV=production HOST=127.0.0.1 NO_COLOR=1
EnvironmentFile=/etc/dolphin/server.env
ExecStart=/usr/local/bin/node --max-old-space-size=1024 dist/server.mjs
Restart=always
RestartSec=2
# Replies save what they have before they end, and what a user has approved is not broken off, which takes up to a minute.
TimeoutStopSec=75
MemoryMax=1400M
# Or it would grow into the swap file, and everybody would wait for minutes before it is ended.
MemorySwapMax=0
# Files are read by a process of their own, which may run out of memory. The server goes on without it.
OOMPolicy=continue
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/systemd/system/dolphin-backup.service <<'UNIT'
[Unit]
Description=Backup of the database of Dolphin
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=AWS_DEFAULT_REGION=ap-south-1 PATH=/usr/local/bin:/usr/bin:/bin:/snap/bin
EnvironmentFile=/etc/dolphin/server.env
ExecStart=/usr/local/bin/node /srv/dolphin/current/deploy/backup.mjs nightly
TimeoutStartSec=1h
UNIT

cat >/etc/systemd/system/dolphin-backup.timer <<'UNIT'
[Unit]
Description=Every night at 2 in India

[Timer]
OnCalendar=*-*-* 20:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIT

install -d /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=500M\n' >/etc/systemd/journald.conf.d/size.conf
systemctl restart systemd-journald
systemctl daemon-reload
systemctl enable -q dolphin caddy
systemctl enable -q --now dolphin-backup.timer

if ! cmp -s "$here/Caddyfile" /etc/caddy/Caddyfile; then
  # Before it takes the place of one that works.
  caddy validate --adapter caddyfile --config "$here/Caddyfile"
  old="/etc/caddy/Caddyfile.$(date -u +%Y%m%d-%H%M%S)"
  mv /etc/caddy/Caddyfile "$old"
  install -m 644 "$here/Caddyfile" /etc/caddy/Caddyfile
  systemctl reload-or-restart caddy
  echo "Caddy has a new file. The one from before is $old."
fi

install -m 755 "$here/deploy.sh" "$(command -v dolphin-deploy || echo /usr/local/bin/dolphin-deploy)"
cat "$here/setup.sh" "$here/Caddyfile" | sha256sum >/etc/dolphin/setup.sum

echo "Ready: Node $(/usr/local/bin/node --version), $(caddy version | cut -d' ' -f1), $(pg_dump --version), $(aws --version | cut -d' ' -f1)"
