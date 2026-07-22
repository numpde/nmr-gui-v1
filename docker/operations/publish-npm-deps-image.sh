#!/bin/sh
set -eu

[ "$#" -eq 7 ] || {
  printf '%s\n' \
    'Usage: publish-npm-deps-image.sh CANDIDATE FINAL EXPECTED_FINGERPRINT SOURCE_ROOT NODE_IMAGE FINGERPRINTER COMMIT_MARKER' >&2
  exit 2
}

candidate_image="$1"
final_image="$2"
expected_fingerprint="$3"
source_root="$4"
node_image="$5"
fingerprinter="$6"
commit_marker="$7"
fingerprint_label="${NPM_DEPS_BUILD_FINGERPRINT_LABEL:?missing_NPM_DEPS_BUILD_FINGERPRINT_LABEL}"
. "$(dirname "$0")/image-tag-publication.sh"

label_value=
cleanup_signal=0

read_fingerprint_receipt() {
  image="$1"
  label_value="$(docker image inspect \
    --format "{{index .Config.Labels \"$fingerprint_label\"}}" "$image")" || return 1
}

cleanup() {
  status="$?"
  cleanup_status=0
  trap - EXIT
  trap 'cleanup_signal=130' INT
  trap 'cleanup_signal=143' TERM

  if [ "$image_tag_publication_committed" -eq 0 ] && ! rm -f "$commit_marker"; then
    cleanup_status=2
  fi

  image_tag_publication_rollback || cleanup_status=2

  if [ "$cleanup_signal" -ne 0 ]; then status="$cleanup_signal"; fi
  if [ "$image_tag_publication_committed" -eq 1 ] && \
    { [ "$status" -eq 130 ] || [ "$status" -eq 143 ]; }; then
    status=0
  fi
  if [ "$cleanup_status" -ne 0 ]; then
    printf '%s\n' 'Dependency image publication rollback failed.' >&2
    if [ "$status" -eq 0 ]; then status="$cleanup_status"; fi
  fi
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

[ -n "$candidate_image" ] && [ -n "$final_image" ] && \
  [ "$candidate_image" != "$final_image" ] && [ -n "$node_image" ] && \
  [ -d "$source_root" ] && \
  [ -x "$fingerprinter" ] && [ -d "$(dirname "$commit_marker")" ] || {
  printf '%s\n' 'Dependency image publication arguments are invalid.' >&2
  exit 2
}
case "$expected_fingerprint" in
  *[!0-9a-f]* | "")
    printf '%s\n' 'Expected dependency input fingerprint is invalid.' >&2
    exit 2
    ;;
esac
[ "${#expected_fingerprint}" -eq 64 ] || {
  printf '%s\n' 'Expected dependency input fingerprint is invalid.' >&2
  exit 2
}

if ! image_tag_publication_begin "$candidate_image" "$final_image"; then
  printf '%s\n' 'Dependency image candidate is unavailable.' >&2
  exit 2
fi
if ! read_fingerprint_receipt "$image_tag_publication_candidate" || \
  [ "$label_value" != "$expected_fingerprint" ]; then
  printf '%s\n' \
    'Dependency image candidate does not carry its captured input fingerprint.' >&2
  exit 2
fi
if ! image_tag_publication_capture_prior; then
  printf '%s\n' 'Prior dependency image state could not be read.' >&2
  exit 2
fi

if ! image_tag_publication_publish; then
  printf '%s\n' 'Dependency image publication failed.' >&2
  exit 2
fi
if ! read_fingerprint_receipt "$image_tag_publication_final" || \
  [ "$label_value" != "$expected_fingerprint" ]; then
  printf '%s\n' 'Published dependency image lost its fingerprint receipt.' >&2
  exit 2
fi
current_fingerprint="$(
  "$fingerprinter" fingerprint "$source_root" "$node_image"
)" || {
  printf '%s\n' 'Current dependency image inputs could not be fingerprinted.' >&2
  exit 2
}
if [ "$current_fingerprint" != "$expected_fingerprint" ]; then
  printf '%s\n' \
    'Dependency image inputs changed during publication; rolling back the stale publication.' >&2
  exit 2
fi
: >"$commit_marker"
image_tag_publication_commit
