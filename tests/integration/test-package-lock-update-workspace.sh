#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
fixture="$repo_root/tests/integration/package-lock-update-workspace-fixture.mk"
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/bin" "$temporary_directory/artifacts"
ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$temporary_directory/bin/mktemp"
ln -s "$repo_root/tests/integration/fake-failing-docker.sh" "$temporary_directory/bin/docker"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$temporary_directory/bin/make"

set +e
FAKE_DOCKER_CALLS="$temporary_directory/docker-calls" \
FAKE_DOCKER_ENVIRONMENTS="$temporary_directory/docker-environments" \
FAKE_MAKE_CALLS="$temporary_directory/make-calls" \
FAKE_MKTEMP_CALLS="$temporary_directory/mktemp-calls" \
FAKE_MKTEMP_ROOT="$temporary_directory/artifacts" \
FAKE_MKTEMP_STATE="$temporary_directory/mktemp-state" \
  make --no-print-directory -f "$fixture" \
    REPO_ROOT="$repo_root" \
    FAKE_BIN="$temporary_directory/bin" \
    __npm-deps/update-package-lock >/dev/null 2>&1
status=$?
set -e

[[ $status -eq 2 ]]
[[ $(< "$temporary_directory/make-calls") == guard-npm-deps-update-worktree ]]
[[ $(< "$temporary_directory/mktemp-calls") == directory ]]
[[ $(sed -n '1p' "$temporary_directory/docker-calls") == \
  *'run --build --rm npm-deps-update-package-lock' ]]
[[ $(sed -n '2p' "$temporary_directory/docker-calls") == \
  *'down --remove-orphans' ]]
[[ $(wc -l < "$temporary_directory/docker-calls") -eq 2 ]]
expected_environment="$temporary_directory/artifacts/workspace/input"$'\t'\
"$temporary_directory/artifacts/workspace/output"
[[ $(sed -n '1p' "$temporary_directory/docker-environments") == \
  "$expected_environment" ]]
[[ $(sed -n '2p' "$temporary_directory/docker-environments") == \
  "$expected_environment" ]]
[[ $(wc -l < "$temporary_directory/docker-environments") -eq 2 ]]
[[ -z $(find "$temporary_directory/artifacts" -mindepth 1 -print -quit) ]]
