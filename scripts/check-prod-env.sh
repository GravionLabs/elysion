#!/bin/sh
# Refuses the settings of a production stack (docker-compose.prod.yml) that still carry a development value: the Compose counterpart of
# infra/helm/check-no-dev-values.sh (ADR 0028). The overlay runs it as the service `prod-check`, which every service with a secret waits
# for, so the stack does not start while one of them fails. Run it by hand with the variables in the environment:
#   set -a && . ./.env && set +a && sh scripts/check-prod-env.sh
# POSIX sh: it runs in an Alpine container.
set -u

failed=0
refuse() {
  echo "prod-check: $*" >&2
  failed=1
}

# The values the demo stack and the development realm use (docker-compose.yml, infra/keycloak), and the placeholder of .env.prod.example.
is_dev_value() {
  case "$1" in
    *dev-only-* | *elysion123* | *elysion-bff-dev-secret* | *localhost* | *change-me* | *CHANGE_ME* | *generate*) return 0 ;;
    elysion | admin | dev | dev1 | dev2 | password | secret) return 0 ;;
  esac
  return 1
}

# secret <name> <minimum length>
secret() {
  eval "value=\${$1:-}"
  if [ -z "$value" ]; then
    refuse "$1 is not set"
  elif is_dev_value "$value"; then
    refuse "$1 is a development value or a placeholder"
  elif [ "${#value}" -lt "$2" ]; then
    refuse "$1 is shorter than $2 characters"
  fi
}

# host <name>: a DNS name, not localhost and not an address of the demo.
host() {
  eval "value=\${$1:-}"
  case "$value" in
    '') refuse "$1 is not set" ;;
    localhost | *.localhost | 127.* | *[!a-zA-Z0-9.-]*) refuse "$1 must be the public DNS name of this host, not '$value'" ;;
  esac
}

host ELYSION_APP_HOST
host ELYSION_ID_HOST
if [ -n "${ELYSION_APP_HOST:-}" ] && [ "${ELYSION_APP_HOST:-}" = "${ELYSION_ID_HOST:-}" ]; then
  refuse "ELYSION_APP_HOST and ELYSION_ID_HOST must be two host names (ADR 0028)"
fi

secret POSTGRES_PASSWORD 32
secret VALKEY_PASSWORD 32
secret S3_ACCESS_KEY 16
secret S3_SECRET_KEY 32
secret WS_TOKEN_SECRET 32
secret INTERNAL_API_SECRET 32
secret KEYCLOAK_ADMIN_PASSWORD 32
secret ELYSION_BFF_CLIENT_SECRET 32
if [ -n "${WS_TOKEN_SECRET:-}" ] && [ "${WS_TOKEN_SECRET:-}" = "${INTERNAL_API_SECRET:-}" ]; then
  refuse "WS_TOKEN_SECRET and INTERNAL_API_SECRET must differ"
fi
case "${KEYCLOAK_ADMIN_USER:-}" in
  admin) refuse "KEYCLOAK_ADMIN_USER must not be 'admin'" ;;
esac

if [ "$failed" != 0 ]; then
  echo "prod-check: refused; fix .env (scripts/prod-env.sh writes one with generated secrets)" >&2
  exit 1
fi
echo "prod-check: no development value"
