#!/usr/bin/env bash
# shellcheck disable=SC2016 # the scripts in single quotes run in the Keycloak container and expand there
# Runs scripts/demo-smoke.sh against a running production overlay (docker-compose.prod.yml), for a stack you can throw away (CI, a
# rehearsal): the production realm has no users and no password grant, so this adds the smoke test's three users (dev, dev1, dev2,
# with a random password) and turns the password grant of `elysion-frontend` on for the run, and undoes both at the end.
#   bash scripts/prod-smoke.sh <app host> <identity host> [https port]
# The host names need no DNS record: curl connects to this machine (`--connect-to`) and accepts the certificate (`-k`, so Traefik's
# own self-signed one with TLS_CERT_RESOLVER= in .env). `docker compose` acts on the project of COMPOSE_PROJECT_NAME, with the
# .env of COMPOSE_ENV_FILES when set.
set -euo pipefail
cd "$(dirname "$0")/.."

[ $# -ge 2 ] || { echo "usage: bash scripts/prod-smoke.sh <app host> <identity host> [https port]" >&2; exit 2; }
app="$1" id="$2" port="${3:-443}"
password="$(openssl rand -hex 16)"

kc() { # kc <shell script>: kcadm.sh in the Keycloak container, logged in as the bootstrap administrator
  docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T -e SMOKE_USER_PASSWORD="$password" keycloak bash -c '
    set -euo pipefail
    k() { /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/smoke-kcadm.config; }
    k config credentials --server http://localhost:8080 --realm master \
      --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null
    client="$(k get clients -r elysion -q clientId=elysion-frontend --fields id --format csv --noquotes)"
    '"$1"
}

# Wait for Keycloak (the stack may just have been started).
for _ in $(seq 1 90); do
  [ "$(curl -sk --connect-to "::127.0.0.1:$port" -o /dev/null -w '%{http_code}' "https://$id/realms/elysion")" = 200 ] && break
  sleep 2
done

cleanup() {
  kc '
    k update "clients/$client" -r elysion -s directAccessGrantsEnabled=false
    for user in dev dev1 dev2; do
      for uid in $(k get users -r elysion -q exact=true -q username="$user" --fields id --format csv --noquotes); do
        k delete "users/$uid" -r elysion
      done
    done' || echo "prod-smoke: the cleanup failed; remove the users dev, dev1, dev2 and the password grant by hand" >&2
}
trap cleanup EXIT

kc '
  k update "clients/$client" -r elysion -s directAccessGrantsEnabled=true
  for user in dev dev1 dev2; do
    k create users -r elysion -s username="$user" -s enabled=true -s email="$user@smoke.invalid" -s emailVerified=true \
      -s firstName=Smoke -s lastName="$user" >/dev/null
    k set-password -r elysion --username "$user" --new-password "$SMOKE_USER_PASSWORD"
    k add-roles -r elysion --uusername "$user" --rolename board-user
  done'

SMOKE_CURL_ARGS="-k --connect-to ::127.0.0.1:$port" SMOKE_USER_PASSWORD="$password" SMOKE_STUB=0 \
  bash scripts/demo-smoke.sh "https://$app" "https://$id"
