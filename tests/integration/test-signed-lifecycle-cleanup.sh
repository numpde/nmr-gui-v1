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
  'ps --all') [[ ${REMAINDER:-0} == 1 ]] && echo remaining; exit 0 ;;
  'network ls'|'volume ls') exit 0 ;;
  'network inspect') echo "${NETWORK_ID:-network-id}" ;;
  'network rm') exit 0 ;;
  *) exit 2 ;;
esac
DOCKER
chmod +x "$test_root/bin/docker"
sed -n '/^cleanup() {$/,/^}$/p' "$repo_root/tests/system/rehearse-signed-job-lifecycle.sh" >"$test_root/cleanup"
for scenario in success down-fails residual network-replaced; do
  workspace="$test_root/$scenario"
  mkdir "$workspace"
  export CALLS="$test_root/$scenario.calls" REMAINDER=0 NETWORK_ID=network-id
  [[ $scenario == residual ]] && export REMAINDER=1
  [[ $scenario == network-replaced ]] && export NETWORK_ID=replacement-id
  set +e
  PATH="$test_root/bin:$PATH" REPO_ROOT="$repo_root" WORKSPACE="$workspace" SCENARIO="$scenario" CLEANUP="$test_root/cleanup" bash -c '
    repo_root=$REPO_ROOT; temporary=$WORKSPACE; docker_context=nmr-app
    browser_project=browser-test; api_project=api-test; network=test-network
    status=0; browser_cleanup_required=1; api_cleanup_required=0
    [[ $SCENARIO != down-fails && $SCENARIO != residual ]] || api_cleanup_required=1
    network_create_attempted=1; network_id=network-id; api_runtime_image_id=
    lifecycle_compose() { [[ $SCENARIO != down-fails ]]; }
    api_make() { echo api-down >>"$CALLS"; }
    source "$CLEANUP"
    cleanup
  ' >"$test_root/$scenario.out" 2>&1
  result=$?
  set -e
  if [[ $scenario == success ]]; then
    [[ $result == 0 && ! -e $workspace ]]
    grep -q 'network rm network-id' "$CALLS"
  else
    [[ $result != 0 && -d $workspace ]]
    ! grep -q 'network rm' "$CALLS"
    ! grep -q 'api-down' "$CALLS"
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
