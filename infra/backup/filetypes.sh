# shellcheck shell=bash
# Sourced by restore.sh: a backup is a plain folder and keeps no content type, so the restore finds it again. The images by
# their first bytes, with the rules of FileTypes.Sniff (apps/business-backend); the snapshots by where they are, as the
# backend stores them.

# content_type <directory of the files> <path of a file in it, as the key in the bucket>: prints the type, or nothing.
content_type() {
  case "$2" in
    snapshots/*)
      echo application/gzip
      return
      ;;
  esac
  local head
  head="$(od -An -v -tx1 -N12 "$1/$2" | tr -d ' \n')"
  case "$head" in
    89504e470d0a1a0a*) echo image/png ;;
    ffd8ff*) echo image/jpeg ;;
    474946383761* | 474946383961*) echo image/gif ;;
    52494646????????57454250) echo image/webp ;;
  esac
}
