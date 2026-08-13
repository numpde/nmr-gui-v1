#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
receipt_tool="$repo_root/docker/operations/molecule-reference-receipt.sh"
fake_mktemp="$repo_root/tests/integration/fake-signalling-mktemp.py"
fake_rm="$repo_root/tests/integration/fake-rm-cleanup.sh"
real_mktemp=$(command -v mktemp)
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

assert_contains() {
  local text=$1 expected=$2
  if [[ $text != *"$expected"* ]]; then
    printf 'Expected diagnostic containing: %s\nActual diagnostic:\n%s\n' \
      "$expected" "$text" >&2
    exit 1
  fi
}

run_check_with_failing_cleanup() {
  local receipt=$1
  set +e
  check_diagnostic=$(
    cd "$repo_root" &&
      PATH="$temporary_directory/bin:$PATH" \
      FAKE_RM_ARGUMENTS="$temporary_directory/rm-arguments" \
        "$receipt_tool" --check "$receipt" playwright:test 2>&1
  )
  check_status=$?
  set -e

  temporary_receipt=$(tail -n 1 "$temporary_directory/rm-arguments")
  /bin/rm -f -- "$temporary_receipt"
}

mkdir "$temporary_directory/bin"
ln -s "$fake_rm" "$temporary_directory/bin/rm"

matching_receipt="$temporary_directory/matching-receipt.json"
(
  cd "$repo_root"
  "$receipt_tool" --write "$matching_receipt" playwright:test
)
run_check_with_failing_cleanup "$matching_receipt"
[[ $check_status -eq 17 ]]
assert_contains "$check_diagnostic" 'the temporary receipt could not be removed'

stale_receipt="$temporary_directory/stale-receipt.json"
printf '{}\n' > "$stale_receipt"
run_check_with_failing_cleanup "$stale_receipt"
[[ $check_status -eq 1 ]]
assert_contains "$check_diagnostic" 'visual inputs changed'
assert_contains "$check_diagnostic" 'the temporary receipt could not be removed'

mkdir "$temporary_directory/signalling-allocation-bin"
ln -s "$fake_mktemp" "$temporary_directory/signalling-allocation-bin/mktemp"

write_directory="$temporary_directory/interrupted-write"
mkdir "$write_directory"
set +e
(
  cd "$repo_root"
  PATH="$temporary_directory/signalling-allocation-bin:$PATH" \
  REAL_MKTEMP="$real_mktemp" \
    setsid "$receipt_tool" --write \
      "$write_directory/receipt.json" playwright:test
)
write_status=$?
set -e
[[ $write_status -eq 143 ]]
[[ -z $(find "$write_directory" -mindepth 1 -print -quit) ]]

check_directory="$temporary_directory/interrupted-check"
mkdir "$check_directory"
set +e
(
  cd "$repo_root"
  PATH="$temporary_directory/signalling-allocation-bin:$PATH" \
  REAL_MKTEMP="$real_mktemp" \
  TMPDIR="$check_directory" \
    setsid "$receipt_tool" --check "$matching_receipt" playwright:test
)
check_status=$?
set -e
[[ $check_status -eq 143 ]]
[[ -z $(find "$check_directory" -mindepth 1 -print -quit) ]]
