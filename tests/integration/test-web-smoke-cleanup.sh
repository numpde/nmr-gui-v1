#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
temporary_directory=; allocating=0; pending_signal=0
cleanup() { status=$?; trap - EXIT; trap '' INT TERM; if [[ -n $temporary_directory ]]; then /bin/rm -rf "$temporary_directory"; fi; exit "$status"; }
signal_received() { pending_signal=$1; if [[ $allocating == 0 ]]; then exit "$pending_signal"; fi; }
trap cleanup EXIT
trap 'signal_received 130' INT
trap 'signal_received 143' TERM
allocating=1
temporary_directory=$(trap '' INT TERM; mktemp -d)
allocating=0
if [[ $pending_signal != 0 ]]; then exit "$pending_signal"; fi

fake_bin="$temporary_directory/bin"
mkdir "$fake_bin"
cat >"$fake_bin/mktemp" <<'EOF'
#!/usr/bin/env bash
set -eu
count=0
if [[ -f $FAKE_MKTEMP_STATE ]]; then count=$(< "$FAKE_MKTEMP_STATE"); fi
count=$((count + 1))
printf '%s\n' "$count" > "$FAKE_MKTEMP_STATE"
workspace="$FAKE_MKTEMP_ROOT/workspace-$count"
mkdir "$workspace"
printf '%s\n' "$workspace"
EOF
chmod +x "$fake_bin/mktemp"
cat >"$fake_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$SMOKE_CALLS"
server_id=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
oneshot_id=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
if [[ $1 == run ]]; then
  arguments=" $* "
  name=
  while [[ $# -gt 0 ]]; do
    if [[ $1 == --name ]]; then name=$2; fi
    if [[ $1 == --cidfile ]]; then cidfile=$2; fi
    shift
  done
  [[ $name =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]+$ ]]
  if [[ $arguments == *' --detach '* ]]; then
    printf '%s\n' "$name" > "$SMOKE_NAME"
    if [[ $SMOKE_CASE == no_cid || $SMOKE_CASE == found_by_name || $SMOKE_CASE == wrong_owner ]]; then exit 23; fi
    if [[ $SMOKE_CASE == invalid_cid || $SMOKE_CASE == invalid_recovered ]]; then printf '%s\n' invalid > "$cidfile"; else printf '%s\n' "$server_id" > "$cidfile"; fi
    if [[ $SMOKE_CASE == after_cid ]]; then exit 23; fi
    exit 0
  fi
  printf '%s\n' "$name" > "$SMOKE_ONESHOT_NAME"
  printf '%s\n' "$oneshot_id" > "$cidfile"
  if [[ $arguments == *'NMR_API_ORIGIN=http://api.example.test:8080'* ]]; then
    printf '%s\n' 'NMR_API_ORIGIN must be an HTTPS origin when HTTPS is required.' >&2
    exit 2
  fi
  exit 23
fi
case "$1 $2" in
  'logs '* ) exit 0 ;;
  'container inspect')
    if [[ $* == *"$oneshot_id"* ]]; then printf '%s %s\n' "$oneshot_id" "$(< "$SMOKE_ONESHOT_NAME")";
    elif [[ $* == *"$server_id"* && $SMOKE_CASE == wrong_cid_owner ]]; then printf '%s foreign\n' "$server_id";
    elif [[ $* == *"$server_id"* ]]; then printf '%s %s\n' "$server_id" "$(< "$SMOKE_NAME")";
    elif [[ $SMOKE_CASE == found_by_name || $SMOKE_CASE == invalid_recovered ]]; then printf '%s %s\n' "$server_id" "$(< "$SMOKE_NAME")";
    elif [[ $SMOKE_CASE == wrong_owner ]]; then printf '%s foreign\n' "$server_id"; else exit 23; fi ;;
  'rm --force') if [[ $SMOKE_CASE == rm_failure && $3 == "$server_id" ]]; then exit 23; fi ;;
  'ps --all') if [[ $SMOKE_CASE == query_failure && "$*" == *"$server_id"* ]]; then exit 23; fi ;;
  *) printf 'unexpected Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
chmod +x "$fake_bin/docker"

for smoke_case in no_cid found_by_name wrong_owner wrong_cid_owner invalid_cid invalid_recovered after_cid rm_failure query_failure retired; do
  artifact_root="$temporary_directory/$smoke_case-artifacts"
  mkdir "$artifact_root"
  set +e
  SMOKE_CASE="$smoke_case" SMOKE_CALLS="$temporary_directory/$smoke_case-calls" SMOKE_NAME="$temporary_directory/$smoke_case-name" \
  SMOKE_ONESHOT_NAME="$temporary_directory/$smoke_case-oneshot-name" \
  FAKE_MKTEMP_CALLS="$temporary_directory/$smoke_case-mktemp" \
  FAKE_MKTEMP_ROOT="$artifact_root" FAKE_MKTEMP_STATE="$temporary_directory/$smoke_case-state" \
    make --no-print-directory -o guard-docker-base-images/npm-deps-present -o _web/image/build-from-source \
      -f "$repo_root/tests/integration/web-smoke-cleanup-fixture.mk" REPO_ROOT="$repo_root" \
      FAKE_BIN="$fake_bin" _web/test/runtime >"$temporary_directory/$smoke_case-output" 2>&1
  smoke_status=$?
  set -e
  [[ $smoke_status -ne 0 ]]
  if [[ $smoke_case == retired || $smoke_case == after_cid || $smoke_case == found_by_name || $smoke_case == invalid_recovered ]]; then
    [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
    grep -Fq 'rm --force bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' "$temporary_directory/$smoke_case-calls"
  else
    name_receipt=$(find "$artifact_root" -name web.name -print -quit)
    [[ -n $name_receipt ]] || { cat "$temporary_directory/$smoke_case-output" >&2; exit 1; }
    grep -Fq 'Production web smoke cleanup is unconfirmed; receipt retained at' "$temporary_directory/$smoke_case-output"
    if [[ $smoke_case != no_cid && $smoke_case != wrong_owner ]]; then [[ -f "${name_receipt%/*}/web.cid" ]]; fi
    if [[ $smoke_case == invalid_cid ]]; then ! grep -Fq 'rm --force invalid' "$temporary_directory/$smoke_case-calls"; fi
    if [[ $smoke_case == wrong_owner ]]; then ! grep -Fq 'rm --force bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' "$temporary_directory/$smoke_case-calls"; fi
    if [[ $smoke_case == wrong_cid_owner ]]; then ! grep -Fq 'rm --force bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' "$temporary_directory/$smoke_case-calls"; fi
    if [[ $smoke_case == invalid_cid || $smoke_case == wrong_cid_owner ]]; then
      ! grep -Fq -- '--network container:' "$temporary_directory/$smoke_case-calls"
    fi
  fi
done
