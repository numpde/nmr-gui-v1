#!/bin/sh
set -eu

[ "$#" -eq 2 ] || {
  printf '%s\n' \
    'Usage: publish-api-contract-snapshots.sh CANDIDATE_DIR TARGET_DIR' >&2
  exit 2
}

candidate_argument="$1"
target_argument="$2"
while [ "$candidate_argument" != / ] && \
  [ "${candidate_argument%/}" != "$candidate_argument" ]; do
  candidate_argument="${candidate_argument%/}"
done
while [ "$target_argument" != / ] && \
  [ "${target_argument%/}" != "$target_argument" ]; do
  target_argument="${target_argument%/}"
done
[ ! -L "$candidate_argument" ] && [ ! -L "$target_argument" ] || {
  printf '%s\n' 'API contract publication directories must not be symlinks.' >&2
  exit 2
}
candidate_dir="$(realpath "$candidate_argument")"
target_dir="$(realpath "$target_argument")"
public_snapshot=nmr_api_public.v1.json
signing_snapshot=user_private_signing.v1.schema.json

for directory in "$candidate_dir" "$target_dir"; do
  [ -d "$directory" ] && [ ! -L "$directory" ] || {
    printf '%s\n' 'API contract publication directories are unavailable.' >&2
    exit 2
  }
done
[ "$candidate_dir" != "$target_dir" ] || {
  printf '%s\n' 'API contract candidate and target directories must differ.' >&2
  exit 2
}
[ "$(stat -c %d "$candidate_dir")" = "$(stat -c %d "$target_dir")" ] || {
  printf '%s\n' 'API contract candidate and target directories must share a filesystem.' >&2
  exit 2
}

for snapshot in "$public_snapshot" "$signing_snapshot"; do
  [ -f "$candidate_dir/$snapshot" ] && [ ! -L "$candidate_dir/$snapshot" ] || {
    printf '%s\n' "API contract candidate is missing $snapshot." >&2
    exit 2
  }
done
unexpected_candidate="$({ find "$candidate_dir" -mindepth 1 -maxdepth 1 \
  ! -name "$public_snapshot" ! -name "$signing_snapshot" -print -quit; } 2>/dev/null)"
[ -z "$unexpected_candidate" ] || {
  printf '%s\n' 'API contract candidate contains an unexpected entry.' >&2
  exit 2
}
unexpected_target="$({ find "$target_dir" -mindepth 1 -maxdepth 1 \
  ! -name "$public_snapshot" ! -name "$signing_snapshot" -print -quit; } 2>/dev/null)"
[ -z "$unexpected_target" ] || {
  printf '%s\n' 'API contract target contains an unexpected entry.' >&2
  exit 2
}

target_parent="$(dirname "$target_dir")"
prior_root=
prior_dir=
target_move_started=0
candidate_move_started=0
publication_committed=0
deferred_signal_status=0

cleanup() {
  status="$?"
  cleanup_status=0
  rollback_complete=1
  trap - EXIT
  trap '' INT TERM

  if [ "$publication_committed" -eq 0 ]; then
    if [ "$candidate_move_started" -eq 1 ] && [ -d "$target_dir" ]; then
      if ! mv -T -- "$target_dir" "$candidate_dir"; then
        if [ -d "$target_dir" ] || [ ! -d "$candidate_dir" ]; then
          cleanup_status=2
          rollback_complete=0
        fi
      fi
    fi
    if [ "$target_move_started" -eq 1 ] && [ -d "$prior_dir" ]; then
      if ! mv -T -- "$prior_dir" "$target_dir"; then
        if [ -d "$prior_dir" ] || [ ! -d "$target_dir" ]; then
          cleanup_status=2
          rollback_complete=0
        fi
      fi
    fi
  fi

  if [ "$rollback_complete" -eq 0 ]; then
    printf '%s\n' \
      "API contract snapshot rollback is incomplete; prior snapshots remain at $prior_root." >&2 || true
  elif [ -n "$prior_root" ]; then
    if ! rm -rf -- "$prior_root"; then
      cleanup_status=2
      if [ "$publication_committed" -eq 1 ]; then
        printf '%s\n' \
          "API contract snapshot publication completed, but prior snapshots remain at $prior_root." >&2 || true
      else
        printf '%s\n' \
          "API contract snapshot rollback completed, but temporary state remains at $prior_root." >&2 || true
      fi
    fi
  fi

  if [ "$cleanup_status" -ne 0 ]; then
    if [ "$status" -eq 0 ]; then status="$cleanup_status"; fi
  fi
  exit "$status"
}

handle_prior_root_signal() {
  deferred_signal_status="$1"
  if [ -n "$prior_root" ]; then
    exit "$deferred_signal_status"
  fi
}

trap cleanup EXIT
trap 'handle_prior_root_signal 130' INT
trap 'handle_prior_root_signal 143' TERM

prior_root="$(mktemp -d "$target_parent/.api-contract-prior.XXXXXX")"
prior_dir="$prior_root/previous"
[ "$deferred_signal_status" -eq 0 ] || exit "$deferred_signal_status"

target_move_started=1
mv -T -- "$target_dir" "$prior_dir"
candidate_move_started=1
mv -T -- "$candidate_dir" "$target_dir"
publication_committed=1
