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
for scenario in success down-fails residual network-replaced api-success api-down-fails api-residual image-replaced; do
  workspace="$test_root/$scenario"
  mkdir "$workspace"
  export CALLS="$test_root/$scenario.calls" REMAINDER= NETWORK_ID=network-id INSPECTED_IMAGE=image-id
  [[ $scenario == residual ]] && export REMAINDER=browser
  [[ $scenario == api-residual ]] && export REMAINDER=api
  [[ $scenario == network-replaced ]] && export NETWORK_ID=replacement-id
  [[ $scenario == image-replaced ]] && export INSPECTED_IMAGE=replacement-id
  set +e
  PATH="$test_root/bin:$PATH" REPO_ROOT="$repo_root" WORKSPACE="$workspace" SCENARIO="$scenario" CLEANUP="$test_root/cleanup" bash -c '
    repo_root=$REPO_ROOT; temporary=$WORKSPACE; docker_context=nmr-app
    browser_project=browser-test; api_project=api-test; network=test-network
    status=0; browser_cleanup_required=1; api_cleanup_required=0
    [[ $SCENARIO != down-fails && $SCENARIO != residual && $SCENARIO != api-* && $SCENARIO != image-replaced ]] || api_cleanup_required=1
    network_create_attempted=1; network_id=network-id; api_runtime_image_id=image-id
    lifecycle_compose() { echo "browser-$*" >>"$CALLS"; [[ $SCENARIO != down-fails ]]; }
    api_make() { echo api-down >>"$CALLS"; [[ $SCENARIO != api-down-fails ]]; }
    source "$CLEANUP"
    cleanup
  ' >"$test_root/$scenario.out" 2>&1
  result=$?
  set -e
  grep -Fxq 'browser-down --remove-orphans' "$CALLS"
  grep -Fq 'label=com.docker.compose.project=browser-test' "$CALLS"
  if [[ $scenario == api-* || $scenario == image-replaced ]]; then
    grep -Fxq 'api-down' "$CALLS"
    grep -Fq 'label=com.docker.compose.project=api-test' "$CALLS"
  fi
  if [[ $scenario == success || $scenario == api-success ]]; then
    [[ $result == 0 && ! -e $workspace ]]
    grep -q 'network rm network-id' "$CALLS"
    if [[ $scenario == api-success ]]; then grep -q 'image rm image-id' "$CALLS"; fi
  else
    [[ $result != 0 && -d $workspace ]]
    ! grep -q 'network rm' "$CALLS"
    if [[ $scenario == down-fails || $scenario == residual ]]; then ! grep -q 'api-down' "$CALLS"; fi
    if [[ $scenario == image-replaced || $scenario == api-down-fails || $scenario == api-residual ]]; then ! grep -q 'image rm' "$CALLS"; fi
    grep -Fq "workspace retained because teardown is unconfirmed: $workspace" "$test_root/$scenario.out"
  fi
done

mkdir "$test_root/signal-bin" "$test_root/signal-workspaces"
ln -s "$repo_root/tests/integration/fake-signalling-mktemp.py" "$test_root/signal-bin/mktemp"
real_mktemp=$(command -v mktemp)
for signal in SIGINT SIGTERM; do
  set +e
  PATH="$test_root/signal-bin:$PATH" TMPDIR="$test_root/signal-workspaces" \
    REAL_MKTEMP="$real_mktemp" FAKE_MKTEMP_SIGNAL_GROUP=1 \
    FAKE_MKTEMP_SIGNAL="$signal" DOCKER_CONTEXT=nmr-app \
    timeout -k 2s 10s setsid sh "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" \
    >"$test_root/$signal.out" 2>&1
  result=$?
  set -e
  if [[ $signal == SIGINT ]]; then [[ $result == 130 ]]; else [[ $result == 143 ]]; fi
  [[ -z $(find "$test_root/signal-workspaces" -mindepth 1 -print -quit) ]]
done
