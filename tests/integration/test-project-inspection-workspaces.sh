#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
fixture="$repo_root/tests/integration/project-inspection-workspace-fixture.mk"
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/bin"
ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$temporary_directory/bin/mktemp"
ln -s "$repo_root/tests/integration/fake-failing-docker.sh" "$temporary_directory/bin/docker"

assert_failed_inspection_leaves_no_workspace() {
  local target=$1
  local expected_docker_call=$2
  local artifact_root="$temporary_directory/artifacts"
  local docker_calls="$temporary_directory/docker-calls"
  local mktemp_calls="$temporary_directory/mktemp-calls"
  /bin/rm -rf -- \
    "$artifact_root" \
    "$docker_calls" \
    "$mktemp_calls" \
    "$temporary_directory/mktemp-state"
  mkdir "$artifact_root"

  set +e
  FAKE_DOCKER_CALLS="$docker_calls" \
  FAKE_MKTEMP_CALLS="$mktemp_calls" \
  FAKE_MKTEMP_ROOT="$artifact_root" \
  FAKE_MKTEMP_STATE="$temporary_directory/mktemp-state" \
    make --no-print-directory -f "$fixture" \
      REPO_ROOT="$repo_root" \
      FAKE_BIN="$temporary_directory/bin" \
      "$target" >/dev/null 2>&1
  status=$?
  set -e

  [[ $status -eq 2 ]]
  [[ $(grep -c '^directory$' "$mktemp_calls") -eq 1 ]]
  [[ $(< "$docker_calls") == "$expected_docker_call" ]]
  [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
  [[ ! -e "$temporary_directory/mktemp-state" ]]
}

assert_failed_inspection_leaves_no_workspace \
  test-project-ownership \
  'ps --all --quiet --filter label=com.docker.compose.project=test-project'
assert_failed_inspection_leaves_no_workspace \
  test-integration-status \
  'compose config --format json'
