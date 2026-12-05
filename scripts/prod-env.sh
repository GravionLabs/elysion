#!/usr/bin/env bash
# Writes the .env of a production stack (docker-compose.prod.yml) from .env.prod.example: the two host names, the e-mail for Let's Encrypt
# and a random value for every `generate`. It never overwrites a .env: the secrets in it are what the data was made with.
#   bash scripts/prod-env.sh <app host> <identity host> [e-mail] [out-file]     (out-file: default .env next to docker-compose.yml)
set -euo pipefail
cd "$(dirname "$0")/.."

[ $# -ge 2 ] || { echo "usage: bash scripts/prod-env.sh <app host> <identity host> [e-mail] [out-file]" >&2; exit 2; }
app="$1" id="$2" email="${3:-}" out="${4:-.env}"
[ ! -e "$out" ] || { echo "$out exists; it is not overwritten (move it away first)" >&2; exit 1; }

random() { openssl rand -hex "$1"; }
umask 077
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    ELYSION_APP_HOST=*) echo "ELYSION_APP_HOST=$app" ;;
    ELYSION_ID_HOST=*) echo "ELYSION_ID_HOST=$id" ;;
    ACME_EMAIL=*) echo "ACME_EMAIL=$email" ;;
    S3_ACCESS_KEY=generate) echo "S3_ACCESS_KEY=$(random 12)" ;;
    *=generate) echo "${line%=generate}=$(random 32)" ;;
    *) echo "$line" ;;
  esac
done <.env.prod.example >"$out"
echo "Wrote $out (mode 600). Check it, then: docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d"
