#!/bin/sh
set -eu

operation="${1:?npm-deps-build-fingerprint requires fingerprint or capture}"
source_root="${2:?npm-deps-build-fingerprint requires an input root}"
inputs_manifest='docker/operations/npm-deps-build-inputs.txt'

validate_input_path() {
  relative_path="$1"
  case "$relative_path" in
    ''|/*|.|..|./*|../*|*/./*|*/../*|*/.|*/..)
      printf '%s\n' "Invalid dependency build input path: '$relative_path'." >&2
      exit 2
      ;;
  esac
  test -f "$source_root/$relative_path"
}

remove_digest_manifest() {
  removal_status=0
  rm -f -- "$digest_manifest" || removal_status="$?"
  if [ "$removal_status" -eq 0 ]; then
    digest_manifest_state=released
  fi
  if [ "$removal_status" -ne 0 ]; then
    printf '%s\n' \
      'Dependency build fingerprint cleanup failed: the digest manifest could not be removed.' >&2 || true
  fi
  return "$removal_status"
}

digest_manifest=
digest_manifest_state=not-created
deferred_signal_status=0

cleanup_digest_manifest() {
  status="$?"
  cleanup_status=0
  trap - EXIT
  trap '' INT TERM

  if [ "$digest_manifest_state" = owned ]; then
    remove_digest_manifest || cleanup_status="$?"
  fi
  if [ "$status" -eq 0 ] && [ "$cleanup_status" -ne 0 ]; then status="$cleanup_status"; fi
  exit "$status"
}

handle_digest_manifest_signal() {
  deferred_signal_status="$1"
  case "$digest_manifest_state" in
    allocating) ;;
    *) exit "$deferred_signal_status" ;;
  esac
}

create_owned_digest_manifest() {
  digest_manifest_state=allocating
  trap cleanup_digest_manifest EXIT
  trap 'handle_digest_manifest_signal 130' INT
  trap 'handle_digest_manifest_signal 143' TERM

  digest_manifest="$(mktemp)"
  digest_manifest_state=owned
  [ "$deferred_signal_status" -eq 0 ] || exit "$deferred_signal_status"
}

case "$operation" in
  fingerprint)
    node_image="${3:?npm-deps-build-fingerprint requires the pinned Node image}"
    create_owned_digest_manifest
    while IFS= read -r relative_path || [ -n "$relative_path" ]; do
      validate_input_path "$relative_path"
      digest_line="$(sha256sum "$source_root/$relative_path")"
      digest="${digest_line%% *}"
      printf '%s  %s\n' "$digest" "$relative_path" >>"$digest_manifest"
    done <"$source_root/$inputs_manifest"
    printf '%s  %s\n' "$node_image" 'DOCKER_BASE_IMAGE_NODE' >>"$digest_manifest"
    manifest_digest_line="$(sha256sum "$digest_manifest")"
    fingerprint="${manifest_digest_line%% *}"
    remove_digest_manifest
    printf '%s\n' "$fingerprint"
    ;;
  capture)
    destination_root="${3:?npm-deps-build-fingerprint capture requires a destination root}"
    while IFS= read -r relative_path || [ -n "$relative_path" ]; do
      validate_input_path "$relative_path"
      destination="$destination_root/$relative_path"
      mkdir -p "$(dirname "$destination")"
      cp "$source_root/$relative_path" "$destination"
      if [ -x "$source_root/$relative_path" ]; then
        chmod +x "$destination"
      fi
    done <"$source_root/$inputs_manifest"
    ;;
  *)
    printf '%s\n' "Unknown dependency build input operation: '$operation'." >&2
    exit 2
    ;;
esac
