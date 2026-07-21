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

reference_id=
label_value=
candidate_id=
prior_final_id=
publication_attempted=0
publication_committed=0
cleanup_signal=0

is_image_id() {
  value="$1"
  [ "${#value}" -eq 71 ] || return 1
  case "$value" in
    sha256:*) value="${value#sha256:}" ;;
    *) return 1 ;;
  esac
  case "$value" in
    *[!0-9a-f]*) return 1 ;;
  esac
}

read_reference_id() {
  reference="$1"
  reference_id="$(docker image ls --no-trunc --quiet "$reference")" || return 1
  [ -z "$reference_id" ] && return 0
  case "$reference_id" in
    *'
'*)
      printf '%s\n' "Docker returned multiple image IDs for '$reference'." >&2
      return 2
      ;;
  esac
  if ! is_image_id "$reference_id"; then
    printf '%s\n' "Docker returned an invalid image ID for '$reference'." >&2
    return 2
  fi
}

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

  if [ "$publication_committed" -eq 0 ] && ! rm -f "$commit_marker"; then
    cleanup_status=2
  fi

  if [ "$publication_attempted" -eq 1 ] && \
    [ "$publication_committed" -eq 0 ] && [ -n "$candidate_id" ]; then
    if read_reference_id "$final_image"; then
      current_final_id="$reference_id"
      if [ "$current_final_id" = "$candidate_id" ]; then
        if [ -n "$prior_final_id" ]; then
          if ! docker image tag "$prior_final_id" "$final_image"; then
            cleanup_status=2
          elif ! read_reference_id "$final_image" || \
            [ "$reference_id" != "$prior_final_id" ]; then
            cleanup_status=2
          fi
        else
          if ! docker image rm "$final_image" >/dev/null; then
            cleanup_status=2
          elif ! read_reference_id "$final_image" || \
            [ -n "$reference_id" ]; then
            cleanup_status=2
          fi
        fi
      elif [ "$current_final_id" != "$prior_final_id" ]; then
        printf '%s\n' \
          'Dependency image changed during failed publication; refusing rollback.' >&2
        cleanup_status=2
      fi
    else
      cleanup_status=2
    fi
  fi

  if [ "$cleanup_signal" -ne 0 ]; then status="$cleanup_signal"; fi
  if [ "$publication_committed" -eq 1 ] && \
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

if ! read_reference_id "$candidate_image" || [ -z "$reference_id" ]; then
  printf '%s\n' 'Dependency image candidate is unavailable.' >&2
  exit 2
fi
candidate_id="$reference_id"
if ! read_fingerprint_receipt "$candidate_image" || \
  [ "$label_value" != "$expected_fingerprint" ]; then
  printf '%s\n' \
    'Dependency image candidate does not carry its captured input fingerprint.' >&2
  exit 2
fi
if ! read_reference_id "$final_image"; then
  printf '%s\n' 'Prior dependency image state could not be read.' >&2
  exit 2
fi
prior_final_id="$reference_id"

publication_attempted=1
if ! docker image tag "$candidate_id" "$final_image"; then
  printf '%s\n' 'Dependency image tag publication failed.' >&2
  exit 2
fi
if ! read_reference_id "$final_image" || [ "$reference_id" != "$candidate_id" ]; then
  printf '%s\n' 'Published dependency image does not identify its candidate.' >&2
  exit 2
fi
if ! read_fingerprint_receipt "$final_image" || \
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
publication_committed=1
