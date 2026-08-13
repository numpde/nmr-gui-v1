#!/bin/sh
set -eu

prefix="${NPM_DEPS_IMAGE_PREFIX:?missing_NPM_DEPS_IMAGE_PREFIX}"
candidate_prefix="${NPM_DEPS_CANDIDATE_IMAGE_PREFIX:?missing_NPM_DEPS_CANDIDATE_IMAGE_PREFIX}"
current="${NPM_DEPS_CURRENT_IMAGE:?missing_NPM_DEPS_CURRENT_IMAGE}"
label="${NPM_DEPS_BUILD_FINGERPRINT_LABEL:?missing_NPM_DEPS_BUILD_FINGERPRINT_LABEL}"

case "$candidate_prefix" in "$prefix"*) prefixes_overlap=1 ;; *) prefixes_overlap=0 ;; esac
case "$prefix" in "$candidate_prefix"*) prefixes_overlap=1 ;; esac
if [ "$prefixes_overlap" -eq 1 ]; then
  printf '%s\n' 'Refusing dependency image pruning: publication and candidate namespaces overlap.' >&2
  exit 2
fi

case "$current" in
  "$prefix"????????????????????????????????????????????????????????????????) ;;
  *)
    printf '%s\n' "Refusing dependency image pruning: current image '$current' is outside the owned fingerprint namespace." >&2
    exit 2
    ;;
esac
current_suffix="${current#"$prefix"}"
case "$current_suffix" in
  *[!0-9a-f]*)
    printf '%s\n' "Refusing dependency image pruning: current image '$current' is not canonical." >&2
    exit 2
    ;;
esac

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
    printf '%s\n' 'Dependency image pruning cleanup failed: temporary inventory could not be removed.' >&2 || true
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
unsorted_inventory="$temporary_directory/unsorted-inventory"
admitted="$temporary_directory/admitted"
[ "$deferred_signal_status" -eq 0 ] || exit "$deferred_signal_status"
: >"$admitted"
docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=${prefix}*" >"$unsorted_inventory"
docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=${candidate_prefix}*" >>"$unsorted_inventory"
LC_ALL=C sort "$unsorted_inventory" >"$inventory"

# Admit the whole namespace before deleting anything so malformed ownership
# cannot turn a partial cleanup into apparent success.
while IFS= read -r reference; do
  [ -n "$reference" ] || continue
  case "$reference" in
    "$candidate_prefix"*)
      kind=candidate
      suffix="${reference#"$candidate_prefix"}"
      fingerprint="${suffix%%-*}"
      transaction="${suffix#*-}"
      case "$transaction" in
        "$suffix"|''|*[!0-9]*)
          printf '%s\n' "Refusing dependency image pruning: '$reference' is not a canonical build candidate." >&2
          exit 2
          ;;
      esac
      ;;
    "$prefix"*)
      kind=publication
      fingerprint="${reference#"$prefix"}"
      ;;
    *)
      printf '%s\n' "Refusing dependency image pruning: Docker returned out-of-namespace reference '$reference'." >&2
      exit 2
      ;;
  esac
  if [ "${#fingerprint}" -ne 64 ]; then
    printf '%s\n' "Refusing dependency image pruning: '$reference' has no canonical fingerprint identity." >&2
    exit 2
  fi
  case "$fingerprint" in
    *[!0-9a-f]*)
      printf '%s\n' "Refusing dependency image pruning: '$reference' has no canonical fingerprint identity." >&2
      exit 2
      ;;
  esac
  image_id="$(docker image inspect --format '{{.Id}}' "$reference")"
  receipt="$(docker image inspect --format "{{index .Config.Labels \"$label\"}}" "$reference")"
  if [ -z "$image_id" ] || [ "$receipt" != "$fingerprint" ]; then
    printf '%s\n' "Refusing dependency image pruning: '$reference' has no coherent fingerprint receipt." >&2
    exit 2
  fi
  printf '%s\t%s\t%s\t%s\n' "$kind" "$reference" "$image_id" "$receipt" >>"$admitted"
done <"$inventory"

removed_count=0
stop_after_mutation() {
  printf '%s\n' "Dependency image pruning stopped after removing $removed_count reference(s): $1" >&2
  exit 2
}

while IFS="$(printf '\t')" read -r kind reference admitted_id admitted_receipt; do
  [ -n "$reference" ] || continue
  if [ "$kind" = publication ] && [ "$reference" = "$current" ]; then continue; fi
  if [ "$kind" = publication ]; then
    if ! users="$(docker container ls --all --quiet --filter "ancestor=$admitted_id")"; then
      stop_after_mutation "could not inspect container use for '$reference'."
    fi
    [ -z "$users" ] || continue
  fi
  if ! current_id="$(docker image inspect --format '{{.Id}}' "$reference")"; then
    stop_after_mutation "could not re-inspect '$reference'."
  fi
  if ! current_receipt="$(docker image inspect --format "{{index .Config.Labels \"$label\"}}" "$reference")"; then
    stop_after_mutation "could not re-inspect the receipt for '$reference'."
  fi
  if [ "$current_id" != "$admitted_id" ] || [ "$current_receipt" != "$admitted_receipt" ]; then
    stop_after_mutation "'$reference' changed after admission."
  fi
  if ! docker image rm "$reference" >/dev/null; then
    stop_after_mutation "Docker could not remove '$reference'."
  fi
  removed_count=$((removed_count + 1))
done <"$admitted"
