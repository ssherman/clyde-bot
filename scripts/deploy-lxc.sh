#!/bin/sh
# Build clyde-bot locally and install or update it in an Alpine LXC container on a Proxmox host.
#
# Usage: scripts/deploy-lxc.sh <ssh-target-of-proxmox-host> <container-id>
# Example: scripts/deploy-lxc.sh root@proxmox.example 100
#
# The container must already exist and be running (see docs/deployment.md, section 8).
# The script never touches /opt/clyde-bot/.env or the data in /var/lib/clyde-bot.
set -eu

[ $# -eq 2 ] || { echo "usage: $0 <ssh-target-of-proxmox-host> <container-id>" >&2; exit 2; }
host=$1
ctid=$2
case $ctid in *[!0-9]* | '') echo "container id must be a number" >&2; exit 2 ;; esac

cd "$(dirname "$0")/.."

in_ct() { ssh "$host" "pct exec $ctid -- $*"; }

echo "==> building"
npm run build

echo "==> preparing container $ctid"
in_ct sh -s <<'EOF'
set -e
apk add -q --no-cache nodejs npm
addgroup -S clyde 2>/dev/null || true
adduser -S -D -H -G clyde -s /sbin/nologin clyde 2>/dev/null || true
mkdir -p /opt/clyde-bot /var/lib/clyde-bot
chown clyde:clyde /var/lib/clyde-bot
chmod 750 /var/lib/clyde-bot
rm -rf /opt/clyde-bot/dist
EOF

echo "==> copying build"
tar czf - dist package.json package-lock.json | in_ct tar xzf - -C /opt/clyde-bot
in_ct sh -c "'cat > /etc/init.d/clyde-bot && chmod 755 /etc/init.d/clyde-bot'" < deploy/lxc/clyde-bot.initd

echo "==> installing runtime dependencies and restarting"
in_ct sh -s <<'EOF'
set -e
cd /opt/clyde-bot
# better-sqlite3 ships prebuilt binaries, so no install scripts or compiler are needed.
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm cache clean --force >/dev/null 2>&1
chown -R root:clyde /opt/clyde-bot
rc-update add syslog boot >/dev/null 2>&1 || true
rc-service syslog start >/dev/null 2>&1 || true
rc-update add clyde-bot default >/dev/null
if [ ! -f /opt/clyde-bot/.env ]; then
	echo "No /opt/clyde-bot/.env yet: create it (see docs/deployment.md), then run: rc-service clyde-bot start"
	exit 0
fi
rc-service clyde-bot restart
EOF

echo "==> done. Follow the log with: ssh $host \"pct exec $ctid -- tail -f /var/log/messages\""
