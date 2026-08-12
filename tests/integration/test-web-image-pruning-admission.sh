#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
pruner="$repo_root/docker/operations/prune-unused-admitted-web-images.sh"
fake_docker="$repo_root/tests/integration/fake-docker-pruning-admission.sh"
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/bin"
ln -s "$fake_docker" "$temporary_directory/bin/docker"

assert_overlap_is_rejected() {
  local publication_prefix=$1 candidate_prefix=$2
  local diagnostic status
  /bin/rm -f -- "$temporary_directory/docker-called"
  set +e
  diagnostic=$(
    PATH="$temporary_directory/bin:$PATH" \
    FAKE_DOCKER_CALLED="$temporary_directory/docker-called" \
    WEB_ADMITTED_REVISION_LABEL=revision-label \
    WEB_PUBLICATION_LABEL=publication-label \
    WEB_ADMITTED_IMAGE_PREFIX="$publication_prefix" \
    WEB_CANDIDATE_IMAGE_PREFIX="$candidate_prefix" \
      "$pruner" 2>&1
  )
  status=$?
  set -e

  [[ $status -eq 2 ]]
  [[ $diagnostic == *'publication and candidate namespaces overlap'* ]]
  [[ ! -e "$temporary_directory/docker-called" ]]
}

assert_overlap_is_rejected \
  'nmr-gui/web:owned-' \
  'nmr-gui/web:owned-candidate-'
assert_overlap_is_rejected \
  'nmr-gui/web:owned-publication-' \
  'nmr-gui/web:owned-'
assert_overlap_is_rejected \
  'nmr-gui/web:owned-' \
  'nmr-gui/web:owned-'

/bin/rm -f -- "$temporary_directory/docker-called"
set +e
PATH="$temporary_directory/bin:$PATH" \
FAKE_DOCKER_CALLED="$temporary_directory/docker-called" \
WEB_ADMITTED_REVISION_LABEL=revision-label \
WEB_PUBLICATION_LABEL=publication-label \
WEB_ADMITTED_IMAGE_PREFIX='nmr-gui/web:publication-' \
WEB_CANDIDATE_IMAGE_PREFIX='nmr-gui/web:candidate-' \
  "$pruner" >/dev/null 2>&1
disjoint_status=$?
set -e
[[ $disjoint_status -eq 99 ]]
[[ -e "$temporary_directory/docker-called" ]]
