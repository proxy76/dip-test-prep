#!/usr/bin/env bash
# Deploy pe serverul Ubuntu: rulează din clona repo-ului (sau prin deploy/ssh-deploy.sh).
#   sudo ./deploy/deploy.sh
# Ce face:
#   1. git pull (dacă e repo git și nu se dă NO_PULL=1)
#   2. copiază DOAR public/ în $WEB_ROOT (rsync --delete) + pre-comprimă .gz
#   3. instalează vhost-ul nginx pentru $DOMAIN (nu atinge alte site-uri) și face reload
# Variabile opționale:
#   DOMAIN=dip.razvanradulescu.ro  WEB_ROOT=/var/www/dip.razvanradulescu.ro
#   SSL_CERT=/cale/cert.pem SSL_KEY=/cale/key.pem   -> activează și 443 (ex. Cloudflare Origin Certificate)
#   HTTP_PORT=80  NO_PULL=1  SKIP_NGINX=1
set -euo pipefail

DOMAIN="${DOMAIN:-dip.razvanradulescu.ro}"
WEB_ROOT="${WEB_ROOT:-/var/www/$DOMAIN}"
HTTP_PORT="${HTTP_PORT:-80}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE_AVAIL="/etc/nginx/sites-available/$DOMAIN"
SITE_ENABLED="/etc/nginx/sites-enabled/$DOMAIN"

log() { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[deploy] EROARE:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "rulează cu sudo (scrie în $WEB_ROOT și /etc/nginx)."

# 1. cod nou
if [ "${NO_PULL:-0}" != "1" ] && [ -d "$REPO_DIR/.git" ]; then
  owner="$(stat -c %U "$REPO_DIR")"
  log "git pull în $REPO_DIR (ca $owner)"
  sudo -u "$owner" git -C "$REPO_DIR" pull --ff-only
fi
[ -f "$REPO_DIR/public/index.html" ] && [ -f "$REPO_DIR/public/data/q.json" ] || die "lipsește public/index.html sau public/data/q.json"

# 2. dependențe minime (nginx + rsync), fără nimic altceva
need=()
command -v nginx >/dev/null 2>&1 || need+=(nginx)
command -v rsync >/dev/null 2>&1 || need+=(rsync)
if [ ${#need[@]} -gt 0 ]; then
  log "instalez: ${need[*]}"
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need[@]}"
fi

# 3. fișiere statice (doar public/)
log "copiez public/ -> $WEB_ROOT"
mkdir -p "$WEB_ROOT"
rsync -a --delete --exclude='*.gz' "$REPO_DIR/public/" "$WEB_ROOT/"
find "$WEB_ROOT" -type f \( -name '*.html' -o -name '*.js' -o -name '*.json' -o -name '*.css' \) -exec gzip -9 -k -f {} \;
chown -R root:root "$WEB_ROOT"
find "$WEB_ROOT" -type d -exec chmod 755 {} \; && find "$WEB_ROOT" -type f -exec chmod 644 {} \;
log "dimensiune pe disc: $(du -sh "$WEB_ROOT" | cut -f1)"

# 4. nginx vhost
if [ "${SKIP_NGINX:-0}" = "1" ]; then log "SKIP_NGINX=1: nu modific nginx"; exit 0; fi

common_block() {
cat <<EOF
    server_name $DOMAIN;
    root $WEB_ROOT;
    index index.html;
    charset utf-8;

    gzip_static on;
    gzip on;
    gzip_types application/json application/javascript text/css;
    gzip_min_length 1024;

    # fișiere mici, revalidate prin ETag la fiecare încărcare -> update-urile apar imediat
    # (header-ele stau în location: add_header din location nu le moștenește pe cele din server)
    location / {
        try_files \$uri \$uri/ /index.html;
        add_header Cache-Control "no-cache" always;
        add_header X-Content-Type-Options nosniff always;
        add_header Referrer-Policy strict-origin-when-cross-origin always;
        add_header X-Frame-Options DENY always;
        add_header Content-Security-Policy "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" always;
    }
    location ~ /\. { deny all; }

    access_log off;
    error_log /var/log/nginx/$DOMAIN.error.log warn;
EOF
}

tmp="$(mktemp)"
{
  echo "# Generat de deploy/deploy.sh: site static $DOMAIN (fără backend)"
  echo "server {"
  echo "    listen $HTTP_PORT;"
  echo "    listen [::]:$HTTP_PORT;"
  common_block
  echo "}"
  if [ -n "${SSL_CERT:-}" ] && [ -n "${SSL_KEY:-}" ]; then
    [ -f "$SSL_CERT" ] && [ -f "$SSL_KEY" ] || die "SSL_CERT/SSL_KEY nu există"
    echo "server {"
    echo "    listen 443 ssl;"
    echo "    listen [::]:443 ssl;"
    echo "    http2 on;"
    echo "    ssl_certificate $SSL_CERT;"
    echo "    ssl_certificate_key $SSL_KEY;"
    common_block
    echo "}"
  fi
} > "$tmp"

# nginx < 1.25 nu știe „http2 on;”: folosește forma veche
ngv="$(nginx -v 2>&1 | sed -n 's#.*nginx/\([0-9]*\)\.\([0-9]*\).*#\1 \2#p')"
read -r ngmaj ngmin <<<"${ngv:-1 18}"
if [ "$ngmaj" -lt 1 ] || { [ "$ngmaj" -eq 1 ] && [ "$ngmin" -lt 25 ]; }; then
  sed -i -e '/http2 on;/d' -e 's/listen 443 ssl;/listen 443 ssl http2;/' -e 's/listen \[::\]:443 ssl;/listen [::]:443 ssl http2;/' "$tmp"
fi

backup=""
if [ -f "$SITE_AVAIL" ]; then backup="$(mktemp)"; cp "$SITE_AVAIL" "$backup"; fi
install -m 644 "$tmp" "$SITE_AVAIL"; rm -f "$tmp"
ln -sf "$SITE_AVAIL" "$SITE_ENABLED"

if nginx -t 2>/tmp/nginx-test.log; then
  systemctl reload nginx 2>/dev/null || nginx -s reload
  log "nginx reîncărcat. Site: http://$DOMAIN (prin Cloudflare: https://$DOMAIN)"
else
  cat /tmp/nginx-test.log >&2
  if [ -n "$backup" ]; then cp "$backup" "$SITE_AVAIL"; else rm -f "$SITE_ENABLED" "$SITE_AVAIL"; fi
  die "nginx -t a eșuat. Am restaurat configurația anterioară; celelalte site-uri nu au fost afectate."
fi

# 5. verificare locală (fără DNS)
command -v curl >/dev/null 2>&1 || { log "curl lipsește: sar peste verificarea locală"; exit 0; }
code="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $DOMAIN" "http://127.0.0.1:$HTTP_PORT/" || true)"
qcode="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $DOMAIN" "http://127.0.0.1:$HTTP_PORT/data/q.json" || true)"
log "verificare locală: / -> $code, /data/q.json -> $qcode"
[ "$code" = "200" ] && [ "$qcode" = "200" ] || die "verificarea locală a eșuat (vezi /var/log/nginx/$DOMAIN.error.log)"
log "gata ✅"
