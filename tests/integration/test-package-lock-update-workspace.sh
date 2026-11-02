#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
fixture="$repo_root/tests/integration/package-lock-update-workspace-fixture.mk"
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
case "$*" in
  *'run --build --rm npm-deps-update-package-lock'*) exit "${FAKE_RUN_STATUS:-0}" ;;
  *'down --remove-orphans'*) exit 0 ;;
  'ps --all --quiet '*) if [[ ${FAKE_EXISTING:-0} == 1 ]]; then printf '%s\n' foreign-container; fi ;;
  'network ls --quiet '*) exit 0 ;;
  'volume ls --quiet '*) exit 0 ;;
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

mkdir "$temporary_directory/uncertain-artifacts"
set +e
FAKE_RUN_STATUS=23 FAKE_MAKE_CALLS="$temporary_directory/uncertain-make" \
FAKE_MKTEMP_CALLS="$temporary_directory/uncertain-mktemp" \
FAKE_MKTEMP_ROOT="$temporary_directory/uncertain-artifacts" \
FAKE_MKTEMP_STATE="$temporary_directory/uncertain-state" \
  make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
    FAKE_BIN="$confirmed_bin" __npm-deps/update-package-lock >"$temporary_directory/uncertain-output" 2>&1
uncertain_status=$?
set -e
[[ $uncertain_status -ne 0 ]]
[[ -d "$temporary_directory/uncertain-artifacts/workspace" ]]
grep -Fq 'Package-lock workspace retained because teardown is unconfirmed' "$temporary_directory/uncertain-output"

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
FAKE_RUN_STATUS=23 FAKE_OWNERSHIP_STATUS=1 FAKE_DOCKER_LOG="$temporary_directory/foreign-docker" \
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

api_bin="$temporary_directory/api-bin"
mkdir "$api_bin"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$api_bin/make"
cat >"$api_bin/git" <<'EOF'
#!/usr/bin/env bash
set -eu
case "$*" in
  *'rev-parse --verify HEAD^{commit}'*)
    if [[ -e "$API_HEAD_READ" ]]; then printf '%s\n' changed; else touch "$API_HEAD_READ"; printf '%s\n' initial; fi ;;
  *' show '*) printf '{}\n' ;;
  *) printf 'unexpected Git command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
cat >"$api_bin/python3" <<'EOF'
#!/usr/bin/env bash
if [[ $API_CASE == ownership_failure && "$*" == *integration_state.py* ]]; then exit 2; fi
exit 0
EOF
cat >"$api_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >> "$API_DOCKER_CALLS"
case "$*" in
  *' run --rm --no-deps api-contract-generate'*)
    touch "$API_RUN_STARTED"
    if [[ $API_CASE == writer_failure ]]; then exit 23; fi ;;
  *' down --remove-orphans'*)
    if [[ $API_CASE == down_failure ]]; then exit 23; fi ;;
  'ps --all --quiet '*)
    if [[ $API_CASE == leftover && -e $API_RUN_STARTED ]]; then printf '%s\n' container-id; fi ;;
  'network ls --quiet '*) ;;
  'volume ls --quiet '*) ;;
  'container inspect '*) printf '[]\n' ;;
  *' run --rm --no-deps unit-tests '*) ;;
  *) printf 'unexpected Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
chmod +x "$api_bin/git" "$api_bin/python3" "$api_bin/docker"

for api_case in writer_failure down_failure ownership_failure leftover retired; do
  api_root="$temporary_directory/api-$api_case"
  mkdir -p "$api_root/api-contract" "$api_root/app/src/generated/nmr-api" \
    "$api_root/tests/system/fixtures/nmr-api" "$api_root/api"
  : >"$api_root/api-contract/snapshot.json"
  : >"$api_root/app/src/generated/nmr-api/generated.ts"
  : >"$api_root/tests/system/fixtures/nmr-api/source.tar.gz"
  : >"$api_root/tests/system/fixtures/nmr-api/receipt.json"
  set +e
  ( cd "$api_root" && \
    API_CASE="$api_case" API_HEAD_READ="$api_root/head-read" API_DOCKER_CALLS="$api_root/docker-calls" \
    API_RUN_STARTED="$api_root/run-started" \
    FAKE_MAKE_CALLS="$api_root/make-calls" \
    make --no-print-directory -f "$repo_root/tests/integration/api-contract-workspace-fixture.mk" \
      REPO_ROOT="$repo_root" FAKE_BIN="$api_bin" NMR_API_REPO="$api_root/api" \
      __api-contract/update-from-api-repo >"$api_root/output" 2>&1 )
  api_status=$?
  set -e
  [[ $api_status -ne 0 ]]
  if [[ $api_case == ownership_failure ]]; then
    ! grep -Fq 'down --remove-orphans' "$api_root/docker-calls"
  else
    grep -Fq 'down --remove-orphans' "$api_root/docker-calls"
  fi
  if [[ $api_case == retired ]]; then
    [[ -z $(find "$api_root/.make/api-contract-update" -mindepth 1 -print -quit) ]]
    ! grep -Fq 'workspace retained' "$api_root/output"
  else
    [[ -n $(find "$api_root/.make/api-contract-update" -mindepth 1 -print -quit) ]]
    grep -Fq 'API contract workspace retained because teardown is unconfirmed' "$api_root/output"
  fi
done
