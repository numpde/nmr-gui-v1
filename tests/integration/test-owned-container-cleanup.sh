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
cat >"$fake_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$OWNED_CALLS"
cid=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
case "$1 $2" in
  'run --name')
    while [[ $# -gt 0 ]]; do
      if [[ $1 == --name ]]; then printf '%s\n' "$2" > "$OWNED_NAME"; fi
      if [[ $1 == --cidfile ]]; then cidfile=$2; break; fi
      shift
    done
    if [[ $OWNED_CASE == missing || $OWNED_CASE == recovered || $OWNED_CASE == wrong_owner ]]; then exit 23; fi
    if [[ $OWNED_CASE == invalid_cid || $OWNED_CASE == invalid_recovered ]]; then printf '%s\n' invalid > "$cidfile"; else printf '%s\n' "$cid" > "$cidfile"; fi
    if [[ $OWNED_CASE == interrupt ]]; then kill "-${OWNED_SIGNAL:-TERM}" 0; exit 143; fi
    if [[ $OWNED_CASE == process_failed ]]; then exit 7; fi ;;
  'container inspect')
    if [[ $OWNED_CASE == wrong_cid_owner ]]; then printf '%s foreign\n' "$cid";
    elif [[ $OWNED_CASE == recovered || $OWNED_CASE == invalid_recovered || $* == *"$cid"* ]]; then printf '%s %s\n' "$cid" "$(< "$OWNED_NAME")";
    elif [[ $OWNED_CASE == wrong_owner ]]; then printf '%s foreign\n' "$cid"; else exit 23; fi ;;
  'rm --force') if [[ $OWNED_CASE == rm_failure || $OWNED_CASE == empty_after_rm_failure ]]; then exit 23; fi ;;
  'ps --all')
    if [[ $OWNED_CASE == query_failure ]]; then exit 23; fi
    if [[ $OWNED_CASE == remaining || $OWNED_CASE == rm_failure ]]; then printf '%s\n' "$cid"; fi ;;
  *) printf 'unexpected Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
chmod +x "$fake_bin/docker"

for owned_case in success process_failed recovered invalid_recovered missing wrong_owner wrong_cid_owner invalid_cid rm_failure empty_after_rm_failure query_failure remaining; do
  artifact_root="$temporary_directory/$owned_case"
  mkdir "$artifact_root"
  set +e
  PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE="$owned_case" \
    OWNED_CALLS="$temporary_directory/$owned_case-calls" OWNED_NAME="$temporary_directory/$owned_case-name" \
    bash "$repo_root/docker/operations/run-owned-container.sh" image command \
      >"$temporary_directory/$owned_case-output" 2>&1
  owned_status=$?
  set -e
  if [[ $owned_case == success || $owned_case == invalid_recovered ]]; then [[ $owned_status -eq 0 ]]; else [[ $owned_status -ne 0 ]]; fi
  if [[ $owned_case == process_failed ]]; then [[ $owned_status -eq 7 ]]; fi
  if [[ $owned_case == success || $owned_case == process_failed || $owned_case == recovered || $owned_case == invalid_recovered ]]; then
    [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
    grep -Fq 'rm --force aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$temporary_directory/$owned_case-calls"
  else
    [[ -n $(find "$artifact_root" -name container.name -print -quit) ]]
    grep -Fq 'One-off container cleanup is unconfirmed; receipt retained at' "$temporary_directory/$owned_case-output"
    if [[ $owned_case == wrong_owner || $owned_case == wrong_cid_owner || $owned_case == invalid_cid ]]; then
      ! grep -Fq 'rm --force' "$temporary_directory/$owned_case-calls"
    fi
  fi
done

for signal in TERM INT; do
  artifact_root="$temporary_directory/interrupt-$signal"
  mkdir "$artifact_root"
  set +e
  PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=interrupt OWNED_SIGNAL="$signal" \
    OWNED_CALLS="$temporary_directory/interrupt-$signal-calls" OWNED_NAME="$temporary_directory/interrupt-$signal-name" \
    timeout 10s setsid bash "$repo_root/docker/operations/run-owned-container.sh" image command \
      >"$temporary_directory/interrupt-$signal-output" 2>&1
  owned_status=$?
  set -e
  if [[ $signal == TERM ]]; then [[ $owned_status -eq 143 ]]; else [[ $owned_status -eq 130 ]]; fi
  [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
  grep -Fq 'rm --force aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$temporary_directory/interrupt-$signal-calls"
done
