#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$repo_root"
temporary_directory=$(mktemp -d)
trap 'rm -rf "$temporary_directory"' EXIT

# Real consumers are covered by the runtime rehearsal. This probe covers an
# empty inventory and an engine error, which must not be treated as absence.
docker() {
  return "$INSPECTION_STATUS"
}
export -f docker
for scenario in unmounted inspection_failed; do
  export INSPECTION_STATUS=0
  if [[ "$scenario" == inspection_failed ]]; then INSPECTION_STATUS=7; fi
  status=0
  make --no-print-directory guard-api-contract-unmounted \
    >"$temporary_directory/result" 2>&1 || status=$?
  if [[ "$scenario" == unmounted ]]; then
    [[ $status -eq 0 ]]
  else
    [[ $status -ne 0 ]]
  fi
done
