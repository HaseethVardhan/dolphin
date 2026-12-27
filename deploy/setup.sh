#!/bin/bash
# Makes a new Ubuntu 24.04 server ready for Dolphin. Run it as root. Running it again changes nothing.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
NODE=v24.24.0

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

command -v aws >/dev/null || snap install aws-cli --classic

id dolphin >/dev/null 2>&1 || useradd --system --create-home --home-dir /srv/dolphin --shell /usr/sbin/nologin dolphin
install -d -o dolphin -g dolphin /srv/dolphin/releases
install -d -m 755 /etc/dolphin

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
EnvironmentFile=/etc/dolphin/server.env
ExecStart=/usr/local/bin/node --max-old-space-size=1024 dist/server.mjs
Restart=always
RestartSec=2
# Replies save what they have before they end.
TimeoutStopSec=30
MemoryMax=1400M
# A file that takes too much memory ends only the process that opens it.
OOMPolicy=continue
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
UNIT

install -d /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=500M\n' >/etc/systemd/journald.conf.d/size.conf
systemctl restart systemd-journald
systemctl daemon-reload
systemctl enable -q dolphin caddy

echo "Ready: Node $(/usr/local/bin/node --version), $(caddy version | cut -d' ' -f1), $(aws --version | cut -d' ' -f1)"
