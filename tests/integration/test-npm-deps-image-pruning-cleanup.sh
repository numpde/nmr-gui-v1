#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
pruner="$repo_root/docker/operations/prune-unused-npm-deps-images.sh"
fake_docker="$repo_root/tests/integration/fake-empty-image-inventory-docker.sh"
fake_mktemp="$repo_root/tests/integration/fake-signalling-mktemp.py"
fake_rm="$repo_root/tests/integration/fake-rm-directory-cleanup.sh"
real_mktemp=$(command -v mktemp)
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/docker-bin" "$temporary_directory/failing-cleanup-bin"
ln -s "$fake_docker" "$temporary_directory/docker-bin/docker"
ln -s "$fake_docker" "$temporary_directory/failing-cleanup-bin/docker"
ln -s "$fake_rm" "$temporary_directory/failing-cleanup-bin/rm"

pruner_temporary_root="$temporary_directory/pruner-temporary-root"
mkdir "$pruner_temporary_root"
PATH="$temporary_directory/docker-bin:$PATH" \
TMPDIR="$pruner_temporary_root" \
NPM_DEPS_IMAGE_PREFIX='nmr-gui/npm-deps:inputs-' \
NPM_DEPS_CANDIDATE_IMAGE_PREFIX='nmr-gui/npm-deps:building-' \
NPM_DEPS_CURRENT_IMAGE="nmr-gui/npm-deps:inputs-$(printf 'a%.0s' {1..64})" \
NPM_DEPS_BUILD_FINGERPRINT_LABEL=fingerprint-label \
  "$pruner"
[[ -z $(find "$pruner_temporary_root" -mindepth 1 -print -quit) ]]

run_pruner_with_failing_cleanup() {
  local docker_status=$1
  set +e
  diagnostic=$(
    PATH="$temporary_directory/failing-cleanup-bin:$PATH" \
    TMPDIR="$pruner_temporary_root" \
    FAKE_DOCKER_STATUS="$docker_status" \
    FAKE_RM_ARGUMENTS="$temporary_directory/rm-arguments" \
    NPM_DEPS_IMAGE_PREFIX='nmr-gui/npm-deps:inputs-' \
    NPM_DEPS_CANDIDATE_IMAGE_PREFIX='nmr-gui/npm-deps:building-' \
    NPM_DEPS_CURRENT_IMAGE="nmr-gui/npm-deps:inputs-$(printf 'a%.0s' {1..64})" \
    NPM_DEPS_BUILD_FINGERPRINT_LABEL=fingerprint-label \
      "$pruner" 2>&1
  )
  pruner_status=$?
  set -e

  removed_directory=$(tail -n 1 "$temporary_directory/rm-arguments")
  [[ ${removed_directory%/*} == "$pruner_temporary_root" ]]
  /bin/rm -rf -- "$removed_directory"
}

run_pruner_with_failing_cleanup 0
[[ $pruner_status -eq 17 ]]
[[ $diagnostic == *'temporary inventory could not be removed'* ]]

run_pruner_with_failing_cleanup 23
[[ $pruner_status -eq 23 ]]
[[ $diagnostic == *'temporary inventory could not be removed'* ]]

mkdir "$temporary_directory/signalling-allocation-bin"
ln -s "$fake_docker" "$temporary_directory/signalling-allocation-bin/docker"
ln -s "$fake_mktemp" "$temporary_directory/signalling-allocation-bin/mktemp"
set +e
PATH="$temporary_directory/signalling-allocation-bin:$PATH" \
TMPDIR="$pruner_temporary_root" \
REAL_MKTEMP="$real_mktemp" \
NPM_DEPS_IMAGE_PREFIX='nmr-gui/npm-deps:inputs-' \
NPM_DEPS_CANDIDATE_IMAGE_PREFIX='nmr-gui/npm-deps:building-' \
NPM_DEPS_CURRENT_IMAGE="nmr-gui/npm-deps:inputs-$(printf 'a%.0s' {1..64})" \
NPM_DEPS_BUILD_FINGERPRINT_LABEL=fingerprint-label \
  setsid "$pruner"
pruner_status=$?
set -e
[[ $pruner_status -eq 143 ]]
[[ -z $(find "$pruner_temporary_root" -mindepth 1 -print -quit) ]]
