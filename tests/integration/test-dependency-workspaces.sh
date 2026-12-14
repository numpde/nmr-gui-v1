#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
fixture="$repo_root/tests/integration/dependency-workspace-fixture.mk"
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/bin" "$temporary_directory/artifacts"
ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$temporary_directory/bin/mktemp"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$temporary_directory/bin/make"
cat >"$temporary_directory/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -eu
if [[ ! -e $FAKE_PREFLIGHT_STATE ]]; then
  case "$1 $2" in 'ps --all'|'network ls'|'volume ls') exit 0 ;; esac
fi
if [[ "$*" == *'run --build --rm npm-deps-update-package-lock'* ]]; then touch "$FAKE_PREFLIGHT_STATE"; fi
exec "$FAKE_FAILING_DOCKER" "$@"
EOF
chmod +x "$temporary_directory/bin/docker"

set +e
FAKE_DOCKER_CALLS="$temporary_directory/docker-calls" \
FAKE_DOCKER_ENVIRONMENTS="$temporary_directory/docker-environments" \
FAKE_MAKE_CALLS="$temporary_directory/make-calls" \
FAKE_MKTEMP_CALLS="$temporary_directory/mktemp-calls" \
FAKE_MKTEMP_ROOT="$temporary_directory/artifacts" \
FAKE_MKTEMP_STATE="$temporary_directory/mktemp-state" \
FAKE_PREFLIGHT_STATE="$temporary_directory/preflight-state" \
FAKE_FAILING_DOCKER="$repo_root/tests/integration/fake-failing-docker.sh" \
  make --no-print-directory -f "$fixture" \
    REPO_ROOT="$repo_root" \
    FAKE_BIN="$temporary_directory/bin" \
    __npm-deps/update-package-lock >"$temporary_directory/output" 2>&1
status=$?
set -e

[[ $status -eq 2 ]]
[[ $(< "$temporary_directory/make-calls") == guard-npm-deps-update-worktree ]]
[[ $(< "$temporary_directory/mktemp-calls") == directory ]]
[[ $(sed -n '1p' "$temporary_directory/docker-calls") == \
  *'run --build --rm npm-deps-update-package-lock' ]]
[[ $(sed -n '2p' "$temporary_directory/docker-calls") == \
  *'down --remove-orphans' ]]
[[ $(sed -n '3p' "$temporary_directory/docker-calls") == \
  *'ps --all --quiet --filter label=com.docker.compose.project=nmr-gui-npm-deps-update' ]]
[[ $(wc -l < "$temporary_directory/docker-calls") -eq 3 ]]
expected_environment="$temporary_directory/artifacts/workspace/input"$'\t'\
"$temporary_directory/artifacts/workspace/output"
[[ $(sed -n '1p' "$temporary_directory/docker-environments") == \
  "$expected_environment" ]]
[[ $(sed -n '2p' "$temporary_directory/docker-environments") == \
  "$expected_environment" ]]
[[ $(wc -l < "$temporary_directory/docker-environments") -eq 3 ]]
[[ -d "$temporary_directory/artifacts/workspace" ]]
grep -Fq "Package-lock workspace retained because teardown is unconfirmed: $temporary_directory/artifacts/workspace" \
  "$temporary_directory/output"

confirmed_bin="$temporary_directory/confirmed-bin"
mkdir "$confirmed_bin"
ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$confirmed_bin/mktemp"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$confirmed_bin/make"
cat >"$confirmed_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -eu
if [[ -n ${FAKE_DOCKER_LOG:-} ]]; then printf '%s\n' "$*" >> "$FAKE_DOCKER_LOG"; fi
after_run=0
if [[ -n ${FAKE_RUN_MARKER:-} && -f $FAKE_RUN_MARKER ]]; then after_run=1; fi
case "$*" in
  *'run --build --rm npm-deps-update-package-lock'*)
    if [[ -n ${FAKE_RUN_MARKER:-} ]]; then touch "$FAKE_RUN_MARKER"; fi
    if [[ ${FAKE_REMAINDER:-} == helper ]]; then
      mkdir "$TMPDIR/unresolved-oneoff"
      printf '%s\n' unconfirmed-container > "$TMPDIR/unresolved-oneoff/container.name"
    fi
    exit "${FAKE_RUN_STATUS:-0}" ;;
  *'down --remove-orphans'*)
    if [[ ${FAKE_DOWN_STATUS:-0} != 0 ]]; then printf '%s\n' 'Fixture Compose down request failed.' >&2; fi
    exit "${FAKE_DOWN_STATUS:-0}" ;;
  'ps --all --quiet '*)
    if [[ ${FAKE_EXISTING:-0} == 1 || $after_run == 1 && ${FAKE_REMAINDER:-} == container ]]; then printf '%s\n' foreign-container; fi
    if [[ $after_run == 1 && ${FAKE_REMAINDER:-} == unavailable ]]; then exit 23; fi ;;
  'network ls --quiet '*)
    if [[ $after_run == 1 && ${FAKE_REMAINDER:-} == network ]]; then printf '%s\n' remaining-network; fi ;;
  'volume ls --quiet '*)
    if [[ $after_run == 1 && ${FAKE_REMAINDER:-} == volume ]]; then printf '%s\n' remaining-volume; fi ;;
  *) printf 'unexpected Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
chmod +x "$confirmed_bin/docker"
mkdir "$temporary_directory/confirmed-artifacts"
set +e
FAKE_MAKE_CALLS="$temporary_directory/confirmed-make" \
FAKE_MKTEMP_CALLS="$temporary_directory/confirmed-mktemp" \
FAKE_MKTEMP_ROOT="$temporary_directory/confirmed-artifacts" \
FAKE_MKTEMP_STATE="$temporary_directory/confirmed-state" \
  make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
    FAKE_BIN="$confirmed_bin" __npm-deps/update-package-lock >"$temporary_directory/confirmed-output" 2>&1
confirmed_status=$?
set -e
[[ $confirmed_status -ne 0 ]]
[[ -z $(find "$temporary_directory/confirmed-artifacts" -mindepth 1 -print -quit) ]]
! grep -Fq 'workspace retained' "$temporary_directory/confirmed-output"

artifact_root="$temporary_directory/retired-artifacts"
mkdir "$artifact_root"
for run_status in 23 130 143; do
  set +e
  FAKE_RUN_STATUS="$run_status" FAKE_MAKE_CALLS="$temporary_directory/retired-$run_status-make" \
  FAKE_MKTEMP_CALLS="$temporary_directory/retired-$run_status-mktemp" \
  FAKE_MKTEMP_ROOT="$artifact_root" \
  FAKE_MKTEMP_STATE="$temporary_directory/retired-$run_status-state" \
    make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
      FAKE_BIN="$confirmed_bin" __npm-deps/update-package-lock >"$temporary_directory/retired-$run_status-output" 2>&1
  update_status=$?
  set -e
  [[ $update_status -ne 0 ]]
  grep -Fq "Error $run_status" "$temporary_directory/retired-$run_status-output"
  [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
  ! grep -Fq 'workspace retained' "$temporary_directory/retired-$run_status-output"
done

for remainder in container network volume unavailable helper down-failed admission-failed; do
  artifact_root="$temporary_directory/$remainder-artifacts"
  mkdir "$artifact_root"
  down_status=0
  if [[ $remainder == down-failed ]]; then down_status=23; fi
  ownership_status=0
  if [[ $remainder == admission-failed ]]; then ownership_status=1; fi
  set +e
  FAKE_RUN_STATUS=23 FAKE_DOWN_STATUS="$down_status" FAKE_REMAINDER="$remainder" \
  FAKE_OWNERSHIP_STATUS="$ownership_status" FAKE_DOCKER_LOG="$temporary_directory/$remainder-docker" \
  FAKE_RUN_MARKER="$temporary_directory/$remainder-started" \
  FAKE_MAKE_CALLS="$temporary_directory/$remainder-make" \
  FAKE_MKTEMP_CALLS="$temporary_directory/$remainder-mktemp" \
  FAKE_MKTEMP_ROOT="$artifact_root" FAKE_MKTEMP_STATE="$temporary_directory/$remainder-state" \
    make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
      FAKE_BIN="$confirmed_bin" __npm-deps/update-package-lock >"$temporary_directory/$remainder-output" 2>&1
  update_status=$?
  set -e
  [[ $update_status -ne 0 ]]
  grep -Fq 'Error 23' "$temporary_directory/$remainder-output"
  if [[ $remainder == down-failed || $remainder == admission-failed ]]; then
    [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
    grep -Fq 'Package-lock update cleanup failed.' "$temporary_directory/$remainder-output"
    ! grep -Fq 'workspace retained' "$temporary_directory/$remainder-output"
  else
    [[ -d "$artifact_root/workspace" ]]
    grep -Fq "Package-lock workspace retained because teardown is unconfirmed: $artifact_root/workspace" \
      "$temporary_directory/$remainder-output"
    if [[ $remainder == helper ]]; then
      [[ -f "$artifact_root/workspace/oneoffs/unresolved-oneoff/container.name" ]]
    fi
  fi
  if [[ $remainder == admission-failed ]]; then
    ! grep -Fq 'down --remove-orphans' "$temporary_directory/$remainder-docker"
  fi
  if [[ $remainder == down-failed ]]; then
    grep -Fq 'Fixture Compose down request failed.' "$temporary_directory/$remainder-output"
  fi
done

mkdir "$temporary_directory/existing-artifacts"
set +e
FAKE_EXISTING=1 FAKE_DOCKER_LOG="$temporary_directory/existing-docker" \
FAKE_MAKE_CALLS="$temporary_directory/existing-make" \
FAKE_MKTEMP_CALLS="$temporary_directory/existing-mktemp" \
FAKE_MKTEMP_ROOT="$temporary_directory/existing-artifacts" \
FAKE_MKTEMP_STATE="$temporary_directory/existing-state" \
  make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
    FAKE_BIN="$confirmed_bin" __npm-deps/update-package-lock >"$temporary_directory/existing-output" 2>&1
existing_status=$?
set -e
[[ $existing_status -ne 0 ]]
grep -Fq 'Cannot confirm Compose project nmr-gui-npm-deps-update is empty:' "$temporary_directory/existing-output"
! grep -Fq 'run --build' "$temporary_directory/existing-docker"
! grep -Fq 'down --remove-orphans' "$temporary_directory/existing-docker"
[[ -z $(find "$temporary_directory/existing-artifacts" -mindepth 1 -print -quit) ]]

mkdir "$temporary_directory/foreign-artifacts"
set +e
FAKE_RUN_STATUS=23 FAKE_OWNERSHIP_STATUS=1 FAKE_REMAINDER=container \
FAKE_RUN_MARKER="$temporary_directory/foreign-started" FAKE_DOCKER_LOG="$temporary_directory/foreign-docker" \
FAKE_MAKE_CALLS="$temporary_directory/foreign-make" \
FAKE_MKTEMP_CALLS="$temporary_directory/foreign-mktemp" \
FAKE_MKTEMP_ROOT="$temporary_directory/foreign-artifacts" \
FAKE_MKTEMP_STATE="$temporary_directory/foreign-state" \
  make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
    FAKE_BIN="$confirmed_bin" __npm-deps/update-package-lock >"$temporary_directory/foreign-output" 2>&1
foreign_status=$?
set -e
[[ $foreign_status -ne 0 ]]
! grep -Fq 'down --remove-orphans' "$temporary_directory/foreign-docker"
[[ -d "$temporary_directory/foreign-artifacts/workspace" ]]
grep -Fq 'Package-lock workspace retained because teardown is unconfirmed' "$temporary_directory/foreign-output"

builder_bin="$temporary_directory/builder-bin"
mkdir "$builder_bin"
cat >"$builder_bin/mktemp" <<'EOF'
#!/usr/bin/env bash
set -eu
if [[ ${1:-} == -d ]]; then
  mkdir "$BUILDER_ARTIFACTS/workspace"
  printf '%s\n' "$BUILDER_ARTIFACTS/workspace"
else
  exec /usr/bin/mktemp "$@"
fi
EOF
cat >"$builder_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >> "$BUILDER_CALLS"
case "$*" in
  *' build npm-deps-egress-proxy')
    if [[ $BUILDER_CASE == proxy-build-failed ]]; then exit 23; fi ;;
  *' up '*'npm-deps-egress-proxy')
    if [[ $BUILDER_CASE == proxy-start-failed ]]; then exit 23; fi ;;
  *' run '*'npm-deps-stage-node-modules')
    if [[ $BUILDER_CASE == proxy-build-failed || $BUILDER_CASE == proxy-start-failed || $BUILDER_CASE == stage-failed ]]; then exit 23; fi
    if [[ $BUILDER_CASE == stage-unknown ]]; then
      mkdir "$TMPDIR/unresolved-oneoff"
      printf '%s\n' 'unconfirmed-container' > "$TMPDIR/unresolved-oneoff/container.name"
      exit 23
    fi
    mkdir "$NPM_DEPS_BUILD_CONTEXT/node_modules" ;;
  *' build npm-deps') exit 23 ;;
  *' down --remove-orphans'|'ps --all '*|'network ls '*|'volume ls '*|'image ls '*) ;;
  *) printf 'Unexpected builder Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
chmod +x "$builder_bin/mktemp" "$builder_bin/docker"
for builder_case in proxy-build-failed proxy-start-failed stage-failed stage-unknown candidate-build-failed; do
  builder_artifacts="$temporary_directory/$builder_case-artifacts"
  builder_calls="$temporary_directory/$builder_case-calls"
  mkdir "$builder_artifacts"
  set +e
  TMPDIR="$builder_artifacts" BUILDER_CASE="$builder_case" BUILDER_ARTIFACTS="$builder_artifacts" BUILDER_CALLS="$builder_calls" \
    make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
      FAKE_BIN="$builder_bin" test-npm-deps-build >"$temporary_directory/$builder_case-output" 2>&1
  builder_status=$?
  set -e
  [[ $builder_status -ne 0 ]]
  grep -Fq 'Error 23' "$temporary_directory/$builder_case-output"
  grep -Fq ' build npm-deps-egress-proxy' "$builder_calls"
  if [[ $builder_case == proxy-build-failed ]]; then
    ! grep -Fq ' up ' "$builder_calls"
  else
    grep -Fq ' up --detach --wait --no-build --pull never npm-deps-egress-proxy' "$builder_calls"
    grep -Fq ' down --remove-orphans' "$builder_calls"
  fi
  if [[ $builder_case == proxy-build-failed || $builder_case == proxy-start-failed ]]; then
    ! grep -Fq ' run ' "$builder_calls"
  else
    grep -Fq ' run --no-deps --rm npm-deps-stage-node-modules' "$builder_calls"
  fi
  if [[ $builder_case == proxy-start-failed || $builder_case == stage-failed ]]; then
    [[ -z $(find "$builder_artifacts" -mindepth 1 -print -quit) ]]
  else
    [[ -d "$builder_artifacts/workspace" ]]
    grep -Fq 'Dependency build workspace retained' "$temporary_directory/$builder_case-output"
    if [[ $builder_case == stage-unknown ]]; then
      [[ -f "$builder_artifacts/workspace/oneoffs/unresolved-oneoff/container.name" ]]
    fi
  fi
done
