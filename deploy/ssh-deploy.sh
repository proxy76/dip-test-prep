#!/usr/bin/env bash
# Deploy de pe mașina ta, prin SSH, pe VM-ul Ubuntu.
#   ./deploy/ssh-deploy.sh user@server            # pull + deploy
#   REPO_URL=git@github.com:<user>/dip-test-prep.git ./deploy/ssh-deploy.sh user@server   # prima dată (clone)
# Variabile: REMOTE_DIR (implicit ~/apps/dip-test-prep), BRANCH (implicit main),
#            plus orice variabilă din deploy.sh (DOMAIN, SSL_CERT, SSL_KEY, HTTP_PORT, SKIP_NGINX).
set -euo pipefail

HOST="${1:-}"
[ -n "$HOST" ] || { echo "Utilizare: $0 user@server" >&2; exit 1; }
REMOTE_DIR="${REMOTE_DIR:-~/apps/dip-test-prep}"
BRANCH="${BRANCH:-main}"
REPO_URL="${REPO_URL:-}"

# variabile transmise mai departe către deploy.sh (doar cele setate)
pass=""
for v in DOMAIN WEB_ROOT SSL_CERT SSL_KEY HTTP_PORT SKIP_NGINX; do
  if [ -n "${!v:-}" ]; then pass+="$v=$(printf '%q' "${!v}") "; fi
done

# -t: permite promptul de parolă pentru sudo
ssh -t "$HOST" "bash -lc '
  set -euo pipefail
  dir=$REMOTE_DIR
  if [ ! -d \"\$dir/.git\" ]; then
    [ -n \"$REPO_URL\" ] || { echo \"Repo-ul nu există în \$dir. Rulează din nou cu REPO_URL=...\" >&2; exit 1; }
    mkdir -p \"\$(dirname \"\$dir\")\"
    git clone --branch $BRANCH --depth 1 \"$REPO_URL\" \"\$dir\"
  else
    git -C \"\$dir\" checkout -q $BRANCH
    git -C \"\$dir\" pull --ff-only origin $BRANCH
  fi
  sudo env $pass NO_PULL=1 bash \"\$dir/deploy/deploy.sh\"
'"
