#!/usr/bin/env bash
# Puts the game server on a Debian or Ubuntu machine, or brings it up to date:
#   sudo bash install.sh game.example.com
# It adds one container and one nginx site, and changes nothing that is already there.
set -euo pipefail

domain=${1:-}
repo=https://github.com/Ilebaca/zombie-ants.git
home=/opt/zombie-ants
port=${PORT:-8791}

say() { printf '\n%s\n' "$*"; }
stop() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || stop "run it with sudo"
[[ $domain =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || stop "say which address, like: sudo bash install.sh game.example.com"
command -v apt-get >/dev/null || stop "this is for Debian and Ubuntu"

say "1. What it needs"
apt-get update -qq
for tool in git curl openssl; do command -v "$tool" >/dev/null || apt-get install -y -qq "$tool"; done
command -v docker >/dev/null || apt-get install -y -qq docker.io
docker compose version >/dev/null 2>&1 || apt-get install -y -qq docker-compose-v2 || apt-get install -y -qq docker-compose-plugin \
  || stop "Docker is here without 'docker compose'. Install its compose plugin and run this again"

say "2. The game server"
if [[ -d $home/.git ]]; then git -C "$home" pull --ff-only -q; else git clone -q --depth 1 "$repo" "$home"; fi
cd "$home/server/deploy"
if [[ ! -f .env ]]; then
  if ss -ltn "sport = :$port" | grep -q LISTEN; then stop "port $port is taken. Run it again as: sudo PORT=8792 bash install.sh $domain"; fi
  (umask 077; printf 'PORT=%s\nSTATS_KEY=%s\n' "$port" "$(openssl rand -hex 16)" > .env)
fi
port=$(sed -n 's/^PORT=//p' .env)
docker compose up -d --build
for _ in $(seq 30); do curl -fsS "http://127.0.0.1:$port/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "http://127.0.0.1:$port/health" || stop "it did not start. See: cd $PWD && docker compose logs"

say "3. The address"
if [[ -d /usr/local/psa || -d /usr/local/cpanel || -d /usr/local/hestia || -d /www/server/panel ]]; then
  say "This machine has a control panel, so its web server is left alone. In the panel, add $domain with a certificate and pass it, with WebSockets, to http://127.0.0.1:$port"
elif command -v nginx >/dev/null; then
  site=/etc/nginx/conf.d/zombie-ants.conf
  if [[ ! -f $site ]]; then
    sed "s/DOMAIN/$domain/; s/PORT/$port/" nginx.conf > "$site"
    if ! nginx -t; then rm -f /etc/nginx/conf.d/zombie-ants.conf; stop "nginx did not accept the new site, so it was taken out again"; fi
    systemctl reload nginx
  fi
  command -v certbot >/dev/null || apt-get install -y -qq certbot python3-certbot-nginx
  certbot --nginx -d "$domain" --redirect || stop "no certificate yet. Point $domain at this machine, then run this again"
else
  say "There is no nginx here. Whatever answers port 443 has to pass $domain, with WebSockets, to http://127.0.0.1:$port"
fi

say "Done. The game's address for it:  wss://$domain"
say "The numbers:  https://$domain/stats   any name, and the password in $home/server/deploy/.env (STATS_KEY)"
