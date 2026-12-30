#!/usr/bin/env bash
# Rehearses the upgrade from a release and the way back (docs/self-hosting.md, "Update"):
#   bash scripts/upgrade-rehearsal.sh <version> [--force]      e.g. 0.5.0
# It starts that release from a worktree of its tag (its compose file, scripts and images), fills it, takes a backup with
# its own backup service, switches to images built from this checkout and compares the content. Then it removes the data
# volumes, starts the old release again, restores the backup with its own scripts/restore.sh and compares once more.
# It runs as the compose project `elysion` on the ports 80 and 8081 and DELETES that project's data: it refuses to start
# when the project has volumes, unless --force is given. It needs `pnpm install` (scripts/fill-stack.mjs).
set -euo pipefail
cd "$(dirname "$0")/.."

usage="usage: bash scripts/upgrade-rehearsal.sh <version> [--force]"
version="${1:?$usage}"
force="${2:-}"
if [ -n "$force" ] && [ "$force" != "--force" ]; then echo "$usage" >&2; exit 2; fi
fail() { echo "FAILED: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

git rev-parse -q --verify "refs/tags/v$version" >/dev/null || fail "there is no tag v$version"

# `infra/traefik/traefik.yml` names the project and its network. Nothing of the caller's shell may choose other files, or
# switch off a check of the smoke test.
export COMPOSE_PROJECT_NAME=elysion
unset COMPOSE_FILE COMPOSE_PROFILES SMOKE_HEADERS SMOKE_STUB SMOKE_PUBLIC_API SMOKE_CURL_ARGS SMOKE_USER_PASSWORD

volumes="$(docker volume ls -q --filter label=com.docker.compose.project=elysion)"
if [ -n "$volumes" ] && [ "$force" != "--force" ]; then
  fail "the compose project elysion already has volumes, and the data in them would be lost:
$volumes
Run it again with --force to delete them."
fi

data_volumes=(elysion_postgres-data elysion_rustfs-data elysion_valkey-data)
apps=(bff realtime business-backend frontend)

tmp="$(mktemp -d "${TMPDIR:-/tmp}/elysion-upgrade.XXXXXX")"
old="$tmp/old"
cleanup() {
  if [ -d "$old" ]; then git worktree remove --force "$old" || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
git worktree add --quiet --detach "$old" "v$version"

# The release, with its own files. Exported for its scripts/restore.sh too, which calls compose itself.
old_compose() { ELYSION_VERSION="$version" docker compose -f "$old/docker-compose.yml" "$@"; }
# This checkout, under an image tag of its own: with the release's tag the build would replace the published image.
new_compose() { ELYSION_VERSION=candidate docker compose -f docker-compose.yml "$@"; }

if [ -n "$volumes" ]; then
  step "removing the stack and the data that was there (--force)"
  old_compose --profile backup down --remove-orphans
  for volume in "${data_volumes[@]}"; do
    if grep -qx "$volume" <<<"$volumes"; then docker volume rm "$volume"; fi
  done
fi

step "starting release $version"
old_compose pull "${apps[@]}"
old_compose up -d --no-build
ELYSION_VERSION="$version" bash "$old/scripts/demo-smoke.sh"

step "filling it with data"
node scripts/fill-stack.mjs fill "$tmp/manifest.json"

step "taking a backup with the backup service of $version"
old_compose --profile backup run --rm --no-deps --build backup backup.sh

step "switching to the images of this checkout, on the same volumes"
new_compose build "${apps[@]}"
new_compose up -d
bash scripts/demo-smoke.sh
node scripts/fill-stack.mjs verify "$tmp/manifest.json"

step "going back: $version on empty volumes, with the backup restored"
new_compose down --remove-orphans
docker volume rm "${data_volumes[@]}"
# The restore needs the database and the object store; it starts the services itself.
old_compose up -d --no-build --wait postgres rustfs
ELYSION_VERSION="$version" bash "$old/scripts/restore.sh" latest
old_compose up -d --no-build
ELYSION_VERSION="$version" bash "$old/scripts/demo-smoke.sh"
# The published backup scripts of 0.5.0 lose the content type of images (#1254); no other release is excused.
lost_type=""
if [ "$version" = "0.5.0" ]; then lost_type="--allow-lost-content-type"; fi
node scripts/fill-stack.mjs verify "$tmp/manifest.json" ${lost_type:+"$lost_type"}

# The containers mount files of the worktree, which is removed now. The volumes stay.
old_compose down
echo
echo "The upgrade from $version and the restore of its backup work."
