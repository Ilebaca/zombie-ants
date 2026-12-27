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
# `main` by name: it is what the game is built from, whatever branch GitHub shows first.
if [[ ! -d $home/.git ]]; then git clone -q --depth 1 --branch main "$repo" "$home"; fi
git -C "$home" fetch -q --depth 1 origin main
git -C "$home" checkout -q --detach FETCH_HEAD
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
# Whether the world reaches the game server through this address, sockets included.
answers() { [[ $(curl -s -o /dev/null -m 6 -w '%{http_code}' --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: YW50cyBhbnRzIGFudHMgYQ==' "https://$domain/") == 101 ]]; }
if ! getent hosts "$domain" >/dev/null; then stop "$domain does not lead anywhere yet. Add its DNS record, wait a little, and run this again"; fi
if command -v clpctl >/dev/null; then
  # CloudPanel makes the site and looks after the certificate. The user it wants is never logged in as.
  if [[ ! -f /etc/nginx/sites-enabled/$domain.conf ]]; then
    clpctl site:add:reverse-proxy --domainName="$domain" --reverseProxyUrl="http://127.0.0.1:$port" \
      --siteUser=zombieants --siteUserPassword="$(openssl rand -hex 16)"
  fi
  answers || clpctl lets-encrypt:install:certificate --domainName="$domain" || stop "no certificate yet. See what CloudPanel says above"
elif [[ -d /usr/local/psa || -d /usr/local/cpanel || -d /usr/local/hestia || -d /www/server/panel ]]; then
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

# A web server that has just been told takes a moment.
for _ in 1 2 3 4 5; do answers && break; sleep 3; done
if ! answers; then stop "the game server runs, but https://$domain does not pass sockets to it yet"; fi
say "Done. The game's address for it:  wss://$domain"
say "The numbers:  https://$domain/stats   any name, and the password in $home/server/deploy/.env (STATS_KEY)"
