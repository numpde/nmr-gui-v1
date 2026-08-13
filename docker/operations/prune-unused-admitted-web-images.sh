#!/bin/sh
set -eu

revision_label="${WEB_ADMITTED_REVISION_LABEL:?missing_WEB_ADMITTED_REVISION_LABEL}"
publication_label="${WEB_PUBLICATION_LABEL:?missing_WEB_PUBLICATION_LABEL}"
prefix="${WEB_ADMITTED_IMAGE_PREFIX:?missing_WEB_ADMITTED_IMAGE_PREFIX}"
candidate_prefix="${WEB_CANDIDATE_IMAGE_PREFIX:?missing_WEB_CANDIDATE_IMAGE_PREFIX}"
cleaner="$(dirname "$0")/remove-unused-admitted-web-image.sh"

case "$candidate_prefix" in "$prefix"*) prefixes_overlap=1 ;; *) prefixes_overlap=0 ;; esac
case "$prefix" in "$candidate_prefix"*) prefixes_overlap=1 ;; esac
if [ "$prefixes_overlap" -eq 1 ]; then
  printf '%s\n' 'Refusing admitted web image pruning: publication and candidate namespaces overlap.' >&2
  exit 2
fi

is_admitted_revision() {
  [ "${#1}" -eq 40 ] || return 1
  case "$1" in *[!0-9a-f]*) return 1 ;; esac
}

is_image_id() {
  [ "${#1}" -eq 71 ] || return 1
  case "$1" in sha256:*) ;; *) return 1 ;; esac
  case "${1#sha256:}" in *[!0-9a-f]*) return 1 ;; esac
}

temporary_directory=
deferred_signal_status=0
cleanup_temporary_directory() {
  operation_status="$?"
  cleanup_status=0
  trap - EXIT
  trap '' INT TERM
  if [ -n "$temporary_directory" ]; then
    rm -rf -- "$temporary_directory" || cleanup_status="$?"
  fi
  if [ "$cleanup_status" -ne 0 ]; then
    printf '%s\n' 'Admitted web image pruning cleanup failed: temporary inventory could not be removed.' >&2 || true
    if [ "$operation_status" -eq 0 ]; then operation_status="$cleanup_status"; fi
  fi
  exit "$operation_status"
}
handle_temporary_directory_signal() {
  deferred_signal_status="$1"
  if [ -n "$temporary_directory" ]; then
    exit "$deferred_signal_status"
  fi
}
trap cleanup_temporary_directory EXIT
trap 'handle_temporary_directory_signal 130' INT
trap 'handle_temporary_directory_signal 143' TERM

temporary_directory="$(mktemp -d)"
inventory="$temporary_directory/inventory"
admitted="$temporary_directory/admitted"
[ "$deferred_signal_status" -eq 0 ] || exit "$deferred_signal_status"
: >"$admitted"
docker image ls --filter "reference=${prefix}*" --format '{{.Repository}}:{{.Tag}}' >"$inventory"
docker image ls --filter "reference=${candidate_prefix}*" --format '{{.Repository}}:{{.Tag}}' >>"$inventory"

# Image tags and labels jointly prove checkout ownership. Admit the complete
# namespace before mutation so one malformed publication cannot cause a
# partially successful cleanup.
while IFS= read -r reference; do
  [ -n "$reference" ] || continue
  case "$reference" in
    "$candidate_prefix"*) kind=candidate ;;
    "$prefix"*) kind=publication ;;
    *)
      printf '%s\n' "Refusing admitted web image pruning: Docker returned out-of-namespace reference '$reference'." >&2
      exit 2
      ;;
  esac
  revision="$(docker image inspect --format "{{index .Config.Labels \"$revision_label\"}}" "$reference")"
  publication="$(docker image inspect --format "{{index .Config.Labels \"$publication_label\"}}" "$reference")"
  image_id="$(docker image inspect --format '{{.Id}}' "$reference")"
  if ! is_admitted_revision "$revision" || ! is_image_id "$image_id" || \
    [ "$publication" != "$prefix$revision" ] || \
    { [ "$kind" = publication ] && [ "$reference" != "$publication" ]; }; then
    printf '%s\n' "Refusing admitted web image pruning: '$reference' has no coherent publication receipt." >&2
    exit 2
  fi
  printf '%s\t%s\t%s\n' "$reference" "$image_id" "$revision" >>"$admitted"
done <"$inventory"

stop_after_mutation() {
  printf '%s\n' "Admitted web image pruning stopped during mutation: $1" >&2
  exit 2
}

while IFS="$(printf '\t')" read -r reference image_id revision; do
  [ -n "$reference" ] || continue
  case "$reference" in
    "$candidate_prefix"*) kind=candidate ;;
    "$prefix"*) kind=publication ;;
    *) stop_after_mutation "admitted inventory contains out-of-namespace reference '$reference'." ;;
  esac
  publication="$prefix$revision"
  if [ "$kind" = candidate ]; then
    current_id="$(docker image inspect --format '{{.Id}}' "$reference")" || \
      stop_after_mutation "could not re-inspect '$reference'."
    current_revision="$(docker image inspect --format "{{index .Config.Labels \"$revision_label\"}}" "$reference")" || \
      stop_after_mutation "could not re-inspect the revision receipt for '$reference'."
    current_publication="$(docker image inspect --format "{{index .Config.Labels \"$publication_label\"}}" "$reference")" || \
      stop_after_mutation "could not re-inspect the publication receipt for '$reference'."
    if [ "$current_id" != "$image_id" ] || \
      [ "$current_revision" != "$revision" ] || \
      [ "$current_publication" != "$publication" ]; then
      stop_after_mutation "'$reference' changed after admission."
    fi
    docker image rm "$reference" >/dev/null || \
      stop_after_mutation "Docker could not remove '$reference'."
    continue
  fi
  WEB_ADMITTED_REVISION_LABEL="$revision_label" \
    WEB_PUBLICATION_LABEL="$publication_label" \
    WEB_ADMITTED_IMAGE_PREFIX="$prefix" \
    WEB_ADMITTED_IMAGE="$reference" \
    WEB_ADMITTED_REVISION="$revision" \
    WEB_ADMITTED_IMAGE_ID="$image_id" \
    "$cleaner" || stop_after_mutation "exact cleanup failed for '$reference'."
done <"$admitted"
