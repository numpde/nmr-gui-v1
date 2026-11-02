#!/bin/sh
set -eu

# The caller validates a complete candidate before publication and excludes
# live mount consumers. Per-file replacement may stop partway through, so each
# write is atomic and a rerun converges the owned artifact set to the candidate.

[ "$#" -eq 2 ] || {
  printf '%s\n' 'Usage: publish-api-contract-artifacts.sh CANDIDATE_ROOT TARGET_ROOT' >&2
  exit 2
}

candidate_root="$1"
target_root="$2"
candidate_contract="$candidate_root/api-contract"
candidate_generated="$candidate_root/app/src/generated/nmr-api"
target_contract="$target_root/api-contract"
target_generated="$target_root/app/src/generated/nmr-api"
candidate_fixture="$candidate_root/tests/system/fixtures/nmr-api"
target_fixture="$target_root/tests/system/fixtures/nmr-api"
public_snapshot=nmr_api_public.v1.json
signing_snapshot=user_private_signing.v2.schema.json
legacy_signing_snapshot=user_private_signing.v1.schema.json
publication_started=0
current_temporary=

fail() {
  printf '%s\n' "$1" >&2
  exit 2
}

for directory in "$candidate_root" "$candidate_contract" "$candidate_generated" \
  "$target_root" "$target_contract" "$target_generated" "$candidate_fixture" "$target_fixture"; do
  [ -d "$directory" ] && [ ! -L "$directory" ] || \
    fail "API contract publication directory is unavailable or unsafe: $directory"
done

for name in source.tar.gz receipt.json; do
  [ -f "$candidate_fixture/$name" ] && [ ! -L "$candidate_fixture/$name" ] || \
    fail "API fixture candidate is missing or unsafe: $name"
  [ -f "$target_fixture/$name" ] && [ ! -L "$target_fixture/$name" ] || \
    fail "API fixture target is missing or unsafe: $name"
done

[ "$(realpath "$candidate_root")" != "$(realpath "$target_root")" ] || \
  fail 'API contract candidate and target roots must differ.'

for snapshot in "$public_snapshot" "$signing_snapshot" "$legacy_signing_snapshot"; do
  [ -f "$candidate_contract/$snapshot" ] && [ ! -L "$candidate_contract/$snapshot" ] || \
    fail "API contract candidate is missing $snapshot."
done

unexpected_contract="$({ find "$candidate_contract" -mindepth 1 -maxdepth 1 \
  ! -name "$public_snapshot" ! -name "$signing_snapshot" ! -name "$legacy_signing_snapshot" -print -quit; } 2>/dev/null)"
[ -z "$unexpected_contract" ] || \
  fail "API contract candidate contains an unexpected snapshot entry: $unexpected_contract"
unexpected_target_contract="$({ find "$target_contract" -mindepth 1 -maxdepth 1 \
  ! -name "$public_snapshot" ! -name "$signing_snapshot" ! -name "$legacy_signing_snapshot" -print -quit; } 2>/dev/null)"
[ -z "$unexpected_target_contract" ] || \
  fail "API contract target contains an unexpected snapshot entry: $unexpected_target_contract"

candidate_generated_count=0
for source in "$candidate_generated"/*; do
  [ -e "$source" ] || continue
  [ -f "$source" ] && [ ! -L "$source" ] || \
    fail "Generated API contract candidate contains a non-regular entry: $source"
  candidate_generated_count=$((candidate_generated_count + 1))
done
[ "$candidate_generated_count" -gt 0 ] || fail 'Generated API contract candidate is empty.'

for target in "$target_contract"/* "$target_generated"/*; do
  [ -e "$target" ] || continue
  [ -f "$target" ] && [ ! -L "$target" ] || \
    fail "API contract target contains a non-regular entry: $target"
done

partial_failure() {
  status="$1"
  trap - EXIT INT TERM
  if [ -n "$current_temporary" ]; then
    rm -f -- "$current_temporary" || true
  fi
  if [ "$publication_started" -eq 1 ]; then
    printf '%s\n' \
      'API contract publication was interrupted after writing began; the owned artifacts may be partially refreshed. Rerun make api-contract/update-from-api-repo.' >&2 || true
  fi
  exit "$status"
}
trap 'partial_failure 130' INT
trap 'partial_failure 143' TERM
trap 'status=$?; if [ "$status" -ne 0 ]; then partial_failure "$status"; fi' EXIT

replace_file() {
  source="$1"
  target="$2"
  if [ -f "$target" ] && [ ! -L "$target" ] && cmp -s "$source" "$target"; then
    return
  fi
  publication_started=1
  temporary="$target.api-contract-new.$$"
  current_temporary="$temporary"
  rm -f -- "$temporary"
  cp -- "$source" "$temporary"
  chmod 0644 "$temporary"
  mv -f -- "$temporary" "$target"
  current_temporary=
}

replace_file "$candidate_contract/$public_snapshot" "$target_contract/$public_snapshot"
replace_file "$candidate_contract/$signing_snapshot" "$target_contract/$signing_snapshot"
replace_file "$candidate_contract/$legacy_signing_snapshot" "$target_contract/$legacy_signing_snapshot"

for source in "$candidate_generated"/*; do
  replace_file "$source" "$target_generated/$(basename "$source")"
done

for target in "$target_generated"/*; do
  [ -e "$target" ] || continue
  candidate="$candidate_generated/$(basename "$target")"
  if [ ! -e "$candidate" ]; then
    publication_started=1
    rm -f -- "$target"
  fi
done

# The receipt follows the archive so interrupted publication fails checksum admission.
replace_file "$candidate_fixture/source.tar.gz" "$target_fixture/source.tar.gz"
replace_file "$candidate_fixture/receipt.json" "$target_fixture/receipt.json"

for snapshot in "$public_snapshot" "$signing_snapshot" "$legacy_signing_snapshot"; do
  cmp -s "$candidate_contract/$snapshot" "$target_contract/$snapshot" || \
    fail "Published API contract snapshot does not match the candidate: $snapshot"
done

candidate_names="$(find "$candidate_generated" -mindepth 1 -maxdepth 1 -type f -printf '%f\n' | sort)"
target_names="$(find "$target_generated" -mindepth 1 -maxdepth 1 -type f -printf '%f\n' | sort)"
[ "$candidate_names" = "$target_names" ] || fail 'Published generated API contract inventory does not match the candidate.'
for source in "$candidate_generated"/*; do
  name="$(basename "$source")"
  cmp -s "$source" "$target_generated/$name" || \
    fail "Published generated API contract does not match the candidate: $name"
done

for name in source.tar.gz receipt.json; do
  cmp -s "$candidate_fixture/$name" "$target_fixture/$name" || \
    fail "Published API fixture does not match the candidate: $name"
done

trap - EXIT INT TERM
