#!/bin/sh
set -eu

prefix="${NPM_DEPS_IMAGE_PREFIX:?missing_NPM_DEPS_IMAGE_PREFIX}"
current="${NPM_DEPS_CURRENT_IMAGE:?missing_NPM_DEPS_CURRENT_IMAGE}"
label="${NPM_DEPS_BUILD_FINGERPRINT_LABEL:?missing_NPM_DEPS_BUILD_FINGERPRINT_LABEL}"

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

inventory="$(mktemp)"
unsorted_inventory="$(mktemp)"
admitted="$(mktemp)"
trap 'rm -f "$inventory" "$unsorted_inventory" "$admitted"' EXIT
docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=${prefix}*" >"$unsorted_inventory"
LC_ALL=C sort "$unsorted_inventory" >"$inventory"

# Admit the whole namespace before deleting anything so malformed ownership
# cannot turn a partial cleanup into apparent success.
while IFS= read -r reference; do
  [ -n "$reference" ] || continue
  case "$reference" in
    "$prefix"*) ;;
    *)
      printf '%s\n' "Refusing dependency image pruning: Docker returned out-of-namespace reference '$reference'." >&2
      exit 2
      ;;
  esac
  suffix="${reference#"$prefix"}"
  if [ "${#suffix}" -ne 64 ]; then
    printf '%s\n' "Refusing dependency image pruning: '$reference' is not a canonical fingerprint publication." >&2
    exit 2
  fi
  case "$suffix" in
    *[!0-9a-f]*)
      printf '%s\n' "Refusing dependency image pruning: '$reference' is not a canonical fingerprint publication." >&2
      exit 2
      ;;
  esac
  image_id="$(docker image inspect --format '{{.Id}}' "$reference")"
  receipt="$(docker image inspect --format "{{index .Config.Labels \"$label\"}}" "$reference")"
  if [ -z "$image_id" ] || [ "$receipt" != "$suffix" ]; then
    printf '%s\n' "Refusing dependency image pruning: '$reference' has no coherent fingerprint receipt." >&2
    exit 2
  fi
  printf '%s\t%s\t%s\n' "$reference" "$image_id" "$receipt" >>"$admitted"
done <"$inventory"

removed_count=0
stop_after_mutation() {
  printf '%s\n' "Dependency image pruning stopped after removing $removed_count reference(s): $1" >&2
  exit 2
}

while IFS="$(printf '\t')" read -r reference admitted_id admitted_receipt; do
  [ -n "$reference" ] || continue
  [ "$reference" != "$current" ] || continue
  if ! users="$(docker container ls --all --quiet --filter "ancestor=$admitted_id")"; then
    stop_after_mutation "could not inspect container use for '$reference'."
  fi
  [ -z "$users" ] || continue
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
