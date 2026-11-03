#!/usr/bin/env bash
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
workspace=; allocating=0; pending_signal=0
cleanup() { status=$?; trap - EXIT; trap '' INT TERM; if [[ -n $workspace ]]; then rm -rf -- "$workspace"; fi; exit "$status"; }
on_signal() { pending_signal=$1; if [[ $allocating == 0 ]]; then exit "$pending_signal"; fi; }
trap cleanup EXIT
trap 'on_signal 130' INT
trap 'on_signal 143' TERM
allocating=1
workspace=$(trap '' INT TERM; mktemp -d)
allocating=0
if [[ $pending_signal != 0 ]]; then exit "$pending_signal"; fi
mkdir -m 700 "$workspace/receipts" "$workspace/api"
python3 -I -B "$repo_root/tests/system/api-fixture.py" extract "$workspace/api" >/dev/null
contract=$(bash "$workspace/api/tools/dkr" --coordinator-contract)
[[ $contract == '{"contract":"nmr.api.coordinator.v1"}' ]]
status=$(DOCKER_CONTEXT=nmr-app \
  NMR_API_EXPECTED_DOCKER_ENDPOINT=unix:///test/engine.sock \
  NMR_API_EXPECTED_DOCKER_ID=test-engine \
  NMR_API_HELPER_RECEIPTS_DIR="$workspace/receipts" \
  bash "$workspace/api/tools/dkr" --coordinator-status)
printf '%s\n' "$status" | python3 -I -B -c '
import json, sys
status = json.load(sys.stdin)
assert status == {"contract": "nmr.api.coordinator.v1", "state": "retired", "receipts": 0}
assert type(status["receipts"]) is int
'
