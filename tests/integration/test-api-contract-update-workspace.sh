#!/usr/bin/env bash
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

api_bin="$temporary_directory/api-bin"
mkdir "$api_bin"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$api_bin/make"
cat >"$api_bin/git" <<'EOF'
#!/usr/bin/env bash
set -eu
case "$*" in
  *' show '*) printf '{}\n' ;;
  *) printf 'unexpected Git command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
cat >"$api_bin/python3" <<'EOF'
#!/usr/bin/env bash
if [[ $API_CASE == ownership_failure && "$*" == *integration_state.py* ]]; then exit 2; fi
if [[ "$*" == *api-source.py* ]]; then
  if [[ "$*" == *--expected* ]]; then printf '%s\n' 'Staged API pin changed' >&2; exit 1; fi
  printf '%s\n' initial
fi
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
    "$api_root/upstream/nmr-api"
  : >"$api_root/api-contract/snapshot.json"
  : >"$api_root/app/src/generated/nmr-api/generated.ts"
  set +e
  ( cd "$api_root" && \
    API_CASE="$api_case" API_DOCKER_CALLS="$api_root/docker-calls" \
    API_RUN_STARTED="$api_root/run-started" \
    FAKE_MAKE_CALLS="$api_root/make-calls" \
    make --no-print-directory -f "$repo_root/tests/integration/api-contract-workspace-fixture.mk" \
      REPO_ROOT="$repo_root" FAKE_BIN="$api_bin" \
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
