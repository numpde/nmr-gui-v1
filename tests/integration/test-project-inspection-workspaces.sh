#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/bin"
ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$temporary_directory/bin/mktemp"
ln -s "$repo_root/tests/integration/fake-failing-docker.sh" "$temporary_directory/bin/docker"

assert_failed_inspection_leaves_no_workspace() {
  local target=$1
  local artifact_root="$temporary_directory/artifacts"
  /bin/rm -rf -- "$artifact_root" "$temporary_directory/mktemp-state"
  mkdir "$artifact_root"

  set +e
  PATH="$temporary_directory/bin:$PATH" \
  FAKE_MKTEMP_ROOT="$artifact_root" \
  FAKE_MKTEMP_STATE="$temporary_directory/mktemp-state" \
  NMR_TOPOLOGY=dev-local \
  NMR_API_ORIGIN=https://api.example.test \
  NMR_GUI_EDGE_NETWORK=edge-test \
    make --no-print-directory "$target" >/dev/null 2>&1
  status=$?
  set -e

  [[ $status -eq 2 ]]
  [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
  [[ ! -e "$temporary_directory/mktemp-state" ]]
}

assert_failed_inspection_leaves_no_workspace guard-project-ownership/dev-local
assert_failed_inspection_leaves_no_workspace _integration/dev-local/status
