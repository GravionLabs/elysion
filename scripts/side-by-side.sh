#!/usr/bin/env bash
# Runs a release and the build of this checkout side by side, on one database, one object store and one Valkey, in the
# mixtures a rolling update goes through (ADR 0037), and checks each with real boards:
#   bash scripts/side-by-side.sh <version> [--tab] [--force]      e.g. 0.5.0
# It starts the release, fills it and goes through the mixtures of scripts/side-by-side.mjs; it stops at the first one that
# does not work, names it and leaves the stack up. With --tab it goes through no mixture: it runs the browser test of a tab
# that stays open while the release is updated to this checkout (apps/e2e/update/), which also needs Playwright's Chromium. It runs as the compose project `elysion` on the ports 80 and 8081 (and
# 3101 and 3102 for the two realtime services) and DELETES that project's data: it refuses to start when the project has
# volumes, unless --force is given. It needs `pnpm install`.
set -euo pipefail
cd "$(dirname "$0")/.."

usage="usage: bash scripts/side-by-side.sh <version> [--tab] [--force]"
version="${1:-}"
tab=""
force=""
bad=""
for option in "${@:2}"; do
  case "$option" in
    --tab) tab="$option" ;;
    --force) force="$option" ;;
    *) bad="$option" ;;
  esac
done
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || [ -n "$bad" ]; then
  echo "$usage" >&2
  exit 2
fi
fail() { echo "FAILED: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

# `infra/traefik/traefik.yml` names the project and its network. Nothing of the caller's shell may choose other files or
# another stack to check.
export COMPOSE_PROJECT_NAME=elysion
unset COMPOSE_FILE COMPOSE_PROFILES APP KEYCLOAK FILL_USER

volumes="$(docker volume ls -q --filter label=com.docker.compose.project=elysion)"
if [ -n "$volumes" ] && [ "$force" != "--force" ]; then
  fail "the compose project elysion already has volumes, and the data in them would be lost:
$volumes
Run it again with --force to delete them."
fi

apps=(bff realtime business-backend frontend)
first="http://127.0.0.1:${REALTIME_PORT:-3101}"
second="http://127.0.0.1:${REALTIME_NEXT_PORT:-3102}"
export BFF_VERSION="$version" REALTIME_VERSION="$version" BUSINESS_BACKEND_VERSION="$version" \
  FRONTEND_VERSION="$version" REALTIME_NEXT_VERSION="$version"
compose() { docker compose -f docker-compose.yml -f docker-compose.versions.yml "$@"; }

mixtures="$(node scripts/side-by-side.mjs mixtures "$version")"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/elysion-side-by-side.XXXXXX")"
current="the start of release $version"
finish() {
  local status=$?
  rm -rf "$tmp"
  if [ "$status" -ne 0 ]; then
    echo "FAILED at: $current (the stack is still up)" >&2
  fi
}
trap finish EXIT

if [ -n "$volumes" ]; then
  step "removing the stack and the data that was there (--force)"
  compose --profile two-realtimes --profile backup down --remove-orphans
  for volume in elysion_postgres-data elysion_rustfs-data elysion_valkey-data; do
    if grep -qx "$volume" <<<"$volumes"; then docker volume rm "$volume"; fi
  done
fi

step "building the images of this checkout"
# Under a tag of their own: with the release's tag the build would replace the published images.
ELYSION_VERSION=candidate docker compose -f docker-compose.yml build "${apps[@]}"

step "starting release $version"
compose pull "${apps[@]}"
compose up -d --no-build
node scripts/side-by-side.mjs ready

if [ -n "$tab" ]; then
  current="the tab of release $version on the services of this checkout"
  step "$current"
  # The test switches the services itself. It runs against this stack, whatever the root .env or the shell name.
  env -u E2E_BASE_URL -u E2E_KEYCLOAK_URL -u E2E_NO_COMPOSE ELYSION_STACK=elysion ELYSION_PORT_OFFSET=0 \
    pnpm --filter @elysion/e2e run test:update
  compose down
  echo
  echo "A tab of release $version goes on working on this checkout."
  exit 0
fi

step "filling it with data"
node scripts/fill-stack.mjs fill "$tmp/release.json"
manifests=("$tmp/release.json")

# On descriptor 3, so that no command of the loop reads the list away.
while IFS=$'\t' read -r -u 3 id BFF_VERSION REALTIME_VERSION BUSINESS_BACKEND_VERSION FRONTEND_VERSION next name; do
  current="the mixture \"$name\""
  step "$name"
  # The realtime services go first, while what they save to is still up: what is read afterwards is what was stored.
  compose rm --stop --force realtime realtime-next
  if [ "$next" != "-" ]; then REALTIME_NEXT_VERSION="$next"; fi
  compose up -d --no-build
  if [ "$next" = "-" ]; then
    node scripts/side-by-side.mjs ready
    for manifest in "${manifests[@]}"; do
      node scripts/fill-stack.mjs verify "$manifest"
    done
    node scripts/fill-stack.mjs fill "$tmp/$id.json"
    node scripts/fill-stack.mjs verify "$tmp/$id.json"
    manifests+=("$tmp/$id.json")
    node scripts/side-by-side.mjs calls
  else
    compose up -d --no-build --no-deps realtime-next
    node scripts/side-by-side.mjs ready "$first" "$second"
    node scripts/side-by-side.mjs share "$tmp/$id.json" "$first" "$second"
    compose rm --stop --force realtime realtime-next
    compose up -d --no-build --no-deps realtime realtime-next
    node scripts/side-by-side.mjs ready "$first" "$second"
    node scripts/side-by-side.mjs stored "$tmp/$id.json" "$first" "$second"
  fi
done 3<<<"$mixtures"

current="the end"
compose --profile two-realtimes down
echo
echo "Release $version and this checkout work side by side in every mixture."
