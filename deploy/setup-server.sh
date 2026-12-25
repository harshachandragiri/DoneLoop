#!/usr/bin/env bash
# Sets up or updates DoneLoop on its own Ubuntu 24.04 server. Run as root: setup-server.sh <host name>
# Expects the built app in /tmp/doneloop.tgz, and on the first run the secrets in /tmp/doneloop.env. Safe to run again.
set -euo pipefail
HOST=${1:?Give the host name, such as 203-0-113-7.sslip.io}
[ "$(id -u)" = 0 ] || { echo 'Run this with sudo'; exit 1; }
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
APP=/opt/doneloop

# A 1 GB machine needs swap while installing.
if ! swapon --show | grep -q /swapfile; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap -q /swapfile; }
  swapon /swapfile; grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

# Oracle's Ubuntu images refuse web traffic until this is opened.
for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT; done
command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true

wait_apt=(-o DPkg::Lock::Timeout=300 -qq -y)
if ! command -v caddy >/dev/null || ! node -v 2>/dev/null | grep -q '^v22' || ! ls /usr/share/postgresql/16/extension/vector.control >/dev/null 2>&1; then
  apt-get "${wait_apt[@]}" update
  apt-get "${wait_apt[@]}" install ca-certificates curl gnupg >/dev/null
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
  echo 'deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main' >/etc/apt/sources.list.d/nodesource.list
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy.gpg
  echo 'deb [signed-by=/usr/share/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main' >/etc/apt/sources.list.d/caddy.list
  apt-get "${wait_apt[@]}" update
  apt-get "${wait_apt[@]}" install nodejs caddy postgresql-16 postgresql-16-pgvector >/dev/null
fi
id doneloop >/dev/null 2>&1 || useradd --system --home $APP --shell /usr/sbin/nologin doneloop

if [ ! -f /etc/doneloop.env ]; then
  [ -f /tmp/doneloop.env ] || { echo 'First run: put the secrets in /tmp/doneloop.env'; exit 1; }
  PW=$(openssl rand -hex 24)
  sudo -u postgres psql -qc "do \$\$ begin if not exists (select from pg_roles where rolname = 'doneloop') then create role doneloop login; end if; end \$\$" -c "alter role doneloop password '$PW'"
  sudo -u postgres psql -tAc "select 1 from pg_database where datname = 'doneloop'" | grep -q 1 || sudo -u postgres createdb -O doneloop doneloop
  sudo -u postgres psql -qd doneloop -c 'create extension if not exists vector'
  umask 077
  { cat /tmp/doneloop.env; echo; echo "DATABASE_URL=postgres://doneloop:$PW@127.0.0.1:5432/doneloop"; echo NODE_ENV=production; echo API_PORT=53000; echo "WEB_ORIGIN=https://$HOST"; } >/etc/doneloop.env
  umask 022
fi
rm -f /tmp/doneloop.env

# The new version is unpacked beside the old one, and the old one comes back if the new one does not start.
rm -rf $APP.new; mkdir -p $APP.new; tar -xzf /tmp/doneloop.tgz --no-same-owner -C $APP.new; chmod -R a+rX,go-w $APP.new
(cd $APP.new && npx --yes pnpm@12.30.1 install --prod --frozen-lockfile --silent)
cat >/etc/systemd/system/doneloop.service <<EOF
[Unit]
Description=DoneLoop
After=network-online.target postgresql.service
Wants=network-online.target
[Service]
User=doneloop
WorkingDirectory=$APP/apps/api
EnvironmentFile=/etc/doneloop.env
ExecStart=/usr/bin/node --max-old-space-size=320 --import tsx src/main.ts
Restart=always
RestartSec=3
MemoryMax=600M
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload; systemctl stop doneloop 2>/dev/null || true
rm -rf $APP.old; [ -d $APP ] && mv $APP $APP.old; mv $APP.new $APP
systemctl enable -q doneloop; systemctl restart doneloop
ready() { for _ in $(seq 60); do curl -fs http://127.0.0.1:53000/health/ready >/dev/null && return 0; sleep 1; done; return 1; }
if ! ready; then
  journalctl -u doneloop -n 20 --no-pager
  if [ -d $APP.old ]; then rm -rf $APP; mv $APP.old $APP; systemctl restart doneloop; echo 'The new version did not start, so the old one is back.'; fi
  exit 1
fi

cat >/etc/caddy/Caddyfile <<EOF
$HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:53000
}
EOF
systemctl reload caddy || systemctl restart caddy

install -d -m 700 -o postgres /var/backups/doneloop
cat >/etc/cron.daily/doneloop-backup <<'EOF'
#!/bin/sh
runuser -u postgres -- sh -c 'pg_dump -Fc doneloop > /var/backups/doneloop/$(date +%F).dump' && find /var/backups/doneloop -name '*.dump' -mtime +7 -delete
EOF
chmod 755 /etc/cron.daily/doneloop-backup
rm -f /tmp/doneloop.tgz
echo "Running at https://$HOST"
