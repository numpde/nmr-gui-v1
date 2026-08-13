#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
fingerprinter="$repo_root/docker/operations/npm-deps-build-fingerprint.sh"
fake_mktemp="$repo_root/tests/integration/fake-signalling-mktemp.py"
fake_rm="$repo_root/tests/integration/fake-rm-cleanup.sh"
fake_signalling_rm="$repo_root/tests/integration/fake-signalling-rm.py"
real_mktemp=$(command -v mktemp)
real_rm=$(command -v rm)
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

run_fingerprint_with_failing_cleanup() {
  local source_root=$1
  set +e
  PATH="$temporary_directory/bin:$PATH" \
  FAKE_RM_ARGUMENTS="$temporary_directory/rm-arguments" \
    "$fingerprinter" fingerprint "$source_root" node:test \
      >"$temporary_directory/stdout" 2>"$temporary_directory/stderr"
  fingerprint_status=$?
  set -e

  fingerprint_output=$(<"$temporary_directory/stdout")
  fingerprint_diagnostic=$(<"$temporary_directory/stderr")
  digest_manifest=$(tail -n 1 "$temporary_directory/rm-arguments")
  /bin/rm -f -- "$digest_manifest"
}

captured_inputs="$temporary_directory/captured-inputs"
"$fingerprinter" capture "$repo_root" "$captured_inputs"
mkdir "$temporary_directory/bin"
ln -s "$fake_rm" "$temporary_directory/bin/rm"

run_fingerprint_with_failing_cleanup "$captured_inputs"
[[ $fingerprint_status -eq 17 ]]
[[ -z $fingerprint_output ]]
assert_contains "$fingerprint_diagnostic" 'the digest manifest could not be removed'

signalling_bin="$temporary_directory/signalling-allocation-bin"
manifest_directory="$temporary_directory/interrupted-manifest"
mkdir "$signalling_bin" "$manifest_directory"
ln -s "$fake_mktemp" "$signalling_bin/mktemp"
set +e
PATH="$signalling_bin:$PATH" \
REAL_MKTEMP="$real_mktemp" \
TMPDIR="$manifest_directory" \
  setsid "$fingerprinter" fingerprint "$captured_inputs" node:test \
    >"$temporary_directory/interrupted-stdout"
fingerprint_status=$?
set -e
[[ $fingerprint_status -eq 143 ]]
[[ ! -s "$temporary_directory/interrupted-stdout" ]]
[[ -z $(find "$manifest_directory" -mindepth 1 -print -quit) ]]

release_bin="$temporary_directory/signalling-release-bin"
release_state="$temporary_directory/signalling-release-state"
mkdir "$release_bin"
ln -s "$fake_signalling_rm" "$release_bin/rm"
set +e
PATH="$release_bin:$PATH" \
FAKE_SIGNALLING_RM_STATE="$release_state" \
REAL_RM="$real_rm" \
  setsid "$fingerprinter" fingerprint "$captured_inputs" node:test \
    >"$temporary_directory/release-stdout"
fingerprint_status=$?
set -e
[[ $fingerprint_status -eq 143 ]]
[[ ! -s "$temporary_directory/release-stdout" ]]
released_manifest=$(<"$release_state")
[[ -n $released_manifest ]]
[[ ! -e $released_manifest ]]

/bin/rm -f -- "$captured_inputs/app/package.json"
run_fingerprint_with_failing_cleanup "$captured_inputs"
[[ $fingerprint_status -eq 1 ]]
[[ -z $fingerprint_output ]]
assert_contains "$fingerprint_diagnostic" 'the digest manifest could not be removed'
