#!/usr/bin/env bash
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
test_root=$(mktemp -d)
trap 'rm -rf -- "$test_root"' EXIT
mkdir "$test_root/bin"
cat >"$test_root/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >>"$CALLS"
if [[ $1 == --context ]]; then shift 2; fi
case "$1 $2" in
  'ps --all')
    if [[ ${REMAINDER:-} == browser && $* == *project=browser-test* ]] || \
       [[ ${REMAINDER:-} == api && $* == *project=api-test* ]]; then echo remaining; fi
    exit 0 ;;
  'network ls'|'volume ls') exit 0 ;;
  'network inspect') echo "${NETWORK_ID:-network-id}" ;;
  'network rm') exit 0 ;;
  'image inspect') echo "${INSPECTED_IMAGE:-image-id}" ;;
  'image rm') exit 0 ;;
  *) exit 2 ;;
esac
DOCKER
chmod +x "$test_root/bin/docker"
sed -n '/^cleanup() {$/,/^}$/p' "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" >"$test_root/cleanup"
for scenario in success down-fails residual network-replaced api-success api-down-fails api-residual outstanding-receipt api-receipt api-down-receipt; do
  workspace="$test_root/$scenario"
  mkdir -p "$workspace/receipts" "$workspace/api-receipts"
  [[ $scenario != outstanding-receipt ]] || touch "$workspace/receipts/pending"
  [[ $scenario != api-receipt ]] || touch "$workspace/api-receipts/pending"
  export CALLS="$test_root/$scenario.calls" REMAINDER= NETWORK_ID=network-id INSPECTED_IMAGE=image-id
  [[ $scenario == residual ]] && export REMAINDER=browser
  [[ $scenario == api-residual ]] && export REMAINDER=api
  [[ $scenario == network-replaced ]] && export NETWORK_ID=replacement-id
  set +e
  PATH="$test_root/bin:$PATH" REPO_ROOT="$repo_root" WORKSPACE="$workspace" SCENARIO="$scenario" CLEANUP="$test_root/cleanup" bash -c '
    repo_root=$REPO_ROOT; temporary=$WORKSPACE; docker_context=nmr-app
    selected_docker_host=unix:///selected.sock
    oneoff_receipts=$WORKSPACE/receipts; api_helper_receipts=$WORKSPACE/api-receipts
    api_source_admitted=1
    browser_project=browser-test; api_project=api-test; network=test-network
    status=0; browser_cleanup_required=1; api_cleanup_required=0
    [[ $SCENARIO != down-fails && $SCENARIO != residual && $SCENARIO != api-* ]] || api_cleanup_required=1
    network_create_attempted=1; network_id=network-id; api_runtime_image_id=image-id
    lifecycle_compose() { echo "browser-$*" >>"$CALLS"; [[ $SCENARIO != down-fails ]]; }
    api_fixture() {
      echo api-down >>"$CALLS"
      [[ $SCENARIO != api-down-receipt ]] || touch "$api_helper_receipts/pending"
      [[ $SCENARIO != api-down-fails ]]
    }
    api_retired() { [[ -z $(find "$api_helper_receipts" -mindepth 1 -print -quit) ]]; }
    source "$CLEANUP"
    cleanup
  ' >"$test_root/$scenario.out" 2>&1
  result=$?
  set -e
  if [[ $scenario != outstanding-receipt && $scenario != api-receipt ]]; then
    grep -Fxq 'browser-down --remove-orphans' "$CALLS"
    grep -Fq 'label=com.docker.compose.project=browser-test' "$CALLS"
  else
    [[ ! -e $CALLS ]]
  fi
  if [[ $scenario == api-* && $scenario != api-receipt ]]; then
    grep -Fxq 'api-down' "$CALLS"
    grep -Fq 'label=com.docker.compose.project=api-test' "$CALLS"
  fi
  if [[ $scenario == success || $scenario == api-success ]]; then
    [[ $result == 0 && ! -e $workspace ]]
    grep -q 'network rm network-id' "$CALLS"
    ! grep -q 'image rm' "$CALLS"
  else
    [[ $result != 0 && -d $workspace ]]
    if [[ -e $CALLS ]]; then ! grep -q 'network rm' "$CALLS"; fi
    if [[ $scenario == down-fails || $scenario == residual ]]; then ! grep -q 'api-down' "$CALLS"; fi
    if [[ $scenario == api-down-fails || $scenario == api-residual ]]; then ! grep -q 'image rm' "$CALLS"; fi
    grep -Fq "workspace retained because teardown is unconfirmed: $workspace" "$test_root/$scenario.out"
  fi
done

mkdir "$test_root/signal-bin" "$test_root/signal-workspaces"
ln -s "$repo_root/tests/integration/fake-signalling-mktemp.py" "$test_root/signal-bin/mktemp"
real_mktemp=$(command -v mktemp)
# API mode reaches the shared allocation without requiring committed GUI inputs.
for signal in SIGINT SIGTERM; do
  set +e
  PATH="$test_root/signal-bin:$PATH" TMPDIR="$test_root/signal-workspaces" \
    REAL_MKTEMP="$real_mktemp" FAKE_MKTEMP_SIGNAL_GROUP=1 \
    FAKE_MKTEMP_SIGNAL="$signal" DOCKER_CONTEXT=nmr-app \
    DOCKER_HOST=unix:///selected.sock NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
    timeout -k 2s 10s setsid sh "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" api \
    >"$test_root/$signal.out" 2>&1
  result=$?
  set -e
  if [[ $signal == SIGINT ]]; then [[ $result == 130 ]]; else [[ $result == 143 ]]; fi
  [[ -z $(find "$test_root/signal-workspaces" -mindepth 1 -print -quit) ]]
done

mkdir "$test_root/owned-bin"
cat >"$test_root/owned-bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -eu
printf '%s | %s\n' "${DOCKER_HOST:-unset}" "$*" >>"$CALLS"
case "$1 $2" in
  'compose -p'|'compose --project-directory')
    while [[ $# -gt 0 && $1 != --name ]]; do shift; done
    [[ $# -gt 0 ]]
    printf '%s\n' "$2" >"$NAME_FILE"
    [[ $OWNED_CASE == success ]] ;;
  'container inspect')
    [[ $OWNED_CASE == success ]]
    printf '%s %s\n' aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "$(< "$NAME_FILE")" ;;
  'rm --force'|'ps --all') exit 0 ;;
  *) exit 2 ;;
esac
DOCKER
chmod +x "$test_root/owned-bin/docker"
sed -n '/^api_tools() {$/,/^}$/p; /^lifecycle_compose() {$/,/^}$/p' \
  "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" >"$test_root/compose-functions"
for owner in api browser; do
  for owned_case in success uncertain; do
    receipts="$test_root/$owner-$owned_case-receipts"
    mkdir -p "$receipts/workspace/api"
    set +e
    PATH="$test_root/owned-bin:$PATH" REPO_ROOT="$repo_root" RECEIPTS="$receipts" \
      CALLS="$test_root/$owner-$owned_case-owned.calls" NAME_FILE="$test_root/$owner-$owned_case.name" \
      OWNED_CASE="$owned_case" OWNER="$owner" FUNCTIONS="$test_root/compose-functions" \
      NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
      bash -c '
        repo_root=$REPO_ROOT; oneoff_receipts=$RECEIPTS; selected_docker_host=unix:///selected.sock
        api_repo=/test/api; api_project=api-test; browser_project=browser-test; browser_overlay=overlay.yml
        network=test-network; origin=https://example.test; tls_dir=/test/tls; credential_fixture_dir=/test/credentials
        DOCKER_BASE_IMAGE_PLAYWRIGHT=playwright; BROWSER_TESTS_IMAGE=browser; NPM_DEPS_IMAGE=deps; WEB_IMAGE=web
        temporary="$RECEIPTS/workspace"
        mkdir -p "$temporary/api"
        source "$FUNCTIONS"
        if [[ $OWNER == api ]]; then api_tools run --rm --no-deps -T -e EXAMPLE=value tools command --rm
        else lifecycle_compose run --rm --no-deps browser test-file; fi
      ' >"$test_root/$owner-$owned_case-owned.out" 2>&1
    result=$?
    set -e
    calls="$test_root/$owner-$owned_case-owned.calls"
    grep -Fq 'unix:///selected.sock | compose ' "$calls"
    if [[ $owner == api ]]; then grep -Eq ' --no-deps -T -e EXAMPLE=value tools command --rm$' "$calls"
    else grep -Eq ' --no-deps browser test-file$' "$calls"; fi
    if [[ $owned_case == success ]]; then
      [[ $result == 0 && -z $(find "$receipts" -name container.name -print -quit) ]]
      grep -Fq 'rm --force aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$calls"
    else
      [[ $result != 0 && -n $(find "$receipts" -name container.name -print -quit) ]]
    fi
  done
done

mkdir "$test_root/admission-bin"
cat >"$test_root/admission-bin/make" <<'MAKE'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$DOCKER_CONTEXT $NMR_API_EXPECTED_DOCKER_ENDPOINT $NMR_API_EXPECTED_DOCKER_ID $NMR_API_HELPER_RECEIPTS_DIR ${DOCKER_HOST:-unset} $*" >"$CALLS"
MAKE
chmod +x "$test_root/admission-bin/make"
sed -n '/^api_make() {$/,/^}$/p' "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" >"$test_root/api-make"
CALLS="$test_root/admission.calls" PATH="$test_root/admission-bin:$PATH" \
  API_MAKE="$test_root/api-make" bash -c '
    docker_context=nmr-app; api_repo=/test/api; selected_docker_host=unix:///selected.sock
    selected_docker_id=engine-id; api_helper_receipts=/test/receipts
    network=test-network; proxy_ipv4=192.0.2.1; authority=example.test
    source "$API_MAKE"
    api_make integration/dev-local/up
  '
grep -Fq 'nmr-app unix:///selected.sock engine-id /test/receipts unset --no-print-directory -C /test/api integration/dev-local/up' "$test_root/admission.calls"

mkdir -p "$test_root/status-api/tools/host"
cat >"$test_root/status-api/tools/host/dkr" <<'DKR'
#!/usr/bin/env bash
set -eu
[[ $1 == --coordinator-status ]]
[[ $DOCKER_CONTEXT == nmr-app && $NMR_API_EXPECTED_DOCKER_ENDPOINT == unix:///selected.sock ]]
[[ $NMR_API_EXPECTED_DOCKER_ID == engine-id && $NMR_API_HELPER_RECEIPTS_DIR == /test/receipts ]]
case $STATUS_CASE in
  retired) printf '%s\n' '{"contract":"nmr.api.coordinator.v1","state":"retired","receipts":0}' ;;
  unresolved) printf '%s\n' '{"contract":"nmr.api.coordinator.v1","state":"unresolved","receipts":1}'; exit 2 ;;
  wrong_contract) printf '%s\n' '{"contract":"other","state":"retired","receipts":0}' ;;
  false_count) printf '%s\n' '{"contract":"nmr.api.coordinator.v1","state":"retired","receipts":false}' ;;
  malformed) printf '%s\n' 'not json' ;;
  unavailable) exit 2 ;;
esac
DKR
chmod +x "$test_root/status-api/tools/host/dkr"
sed -n '/^api_retired() {$/,/^}$/p' "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" >"$test_root/api-retired"
for status_case in retired unresolved wrong_contract false_count malformed unavailable; do
  set +e
  STATUS_CASE="$status_case" API_RETIRED="$test_root/api-retired" API_REPO="$test_root/status-api" bash -c '
    docker_context=nmr-app; selected_docker_host=unix:///selected.sock; selected_docker_id=engine-id
    api_helper_receipts=/test/receipts; api_repo=$API_REPO
    source "$API_RETIRED"
    api_retired
  ' >/dev/null 2>&1
  result=$?
  set -e
  if [[ $status_case == retired ]]; then [[ $result == 0 ]]; else [[ $result != 0 ]]; fi
done

# The external API probe borrows the verified release through its owning launcher.
mkdir -p "$test_root/probe api/hub/bootstrap/acquisition_tool" "$test_root/probe api/tools/host"
cat >"$test_root/probe api/hub/bootstrap/acquisition_tool/maintain_source.sh" <<'LAUNCH'
#!/usr/bin/env bash
set -eu
[[ $1 == exec && $2 == --root && $3 == "$API_REPO" && $4 == -- ]]
shift 4
export HUB_RELEASE_ROOT="$API_REPO/selected-release"
exec "$@"
LAUNCH
cat >"$test_root/probe api/tools/host/dkr" <<'PROBE'
#!/usr/bin/env bash
set -eu
[[ $HUB_RELEASE_ROOT == "$API_REPO/selected-release" ]]
[[ $DOCKER_CONTEXT == nmr-app && $NMR_API_DOCKER_ENDPOINT == unix:///selected.sock ]]
[[ $NMR_API_EXPECTED_DOCKER_ENDPOINT == unix:///selected.sock && $NMR_API_EXPECTED_DOCKER_ID == engine-id ]]
[[ $NMR_API_HELPER_RECEIPTS_DIR == /test/receipts ]]
[[ $# == 5 && $1 == --probe && $2 == --endpoint && $3 == unix:///selected.sock && $4 == --image && $5 == selected-image ]]
printf '%s\n' '103:104'
PROBE
sed -n '/^api_host_bind_user() {$/,/^}$/p' "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" >"$test_root/api-probe"
API_PROBE="$test_root/api-probe" API_REPO="$test_root/probe api" bash -c '
  unset HUB_RELEASE_ROOT DOCKER_HOST
  docker_context=nmr-app; api_repo=$API_REPO; selected_docker_host=unix:///selected.sock
  selected_docker_id=engine-id; api_helper_receipts=/test/receipts
  source "$API_PROBE"
  [[ $(api_host_bind_user selected-image) == 103:104 ]]
'
