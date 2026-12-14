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
if [[ $1 == compose ]]; then
  while [[ $# -gt 0 && $1 != run ]]; do shift; done
  while [[ $# -gt 0 ]]; do
    if [[ $1 == --name ]]; then printf '%s\n' "$2" > "$OWNED_NAME"; break; fi
    shift
  done
  if [[ $OWNED_CASE == interrupt ]]; then kill "-${OWNED_SIGNAL:-TERM}" 0; exit 143; fi
  if [[ $OWNED_CASE == missing || $OWNED_CASE == recovered || $OWNED_CASE == wrong_owner ]]; then exit 23; fi
  if [[ $OWNED_CASE == process_failed ]]; then exit 7; fi
  exit 0
fi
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
    if [[ $OWNED_CASE == process_failed || $OWNED_CASE == id_absent_failed ]]; then exit 7; fi ;;
  'container inspect')
    if [[ $OWNED_CASE == id_* ]]; then exit 23;
    elif [[ $OWNED_CASE == wrong_cid_owner ]]; then printf '%s foreign\n' "$cid";
    elif [[ $OWNED_CASE == recovered || $OWNED_CASE == invalid_recovered || $* == *"$cid"* || ${OWNED_KIND:-direct} == compose && $OWNED_CASE != missing && $OWNED_CASE != wrong_owner ]]; then printf '%s %s\n' "$cid" "$(< "$OWNED_NAME")";
    elif [[ $OWNED_CASE == wrong_owner ]]; then printf '%s foreign\n' "$cid"; else exit 23; fi ;;
  'rm --force') if [[ $OWNED_CASE == rm_failure || $OWNED_CASE == empty_after_rm_failure ]]; then exit 23; fi ;;
  'ps --all')
    if [[ $OWNED_CASE == query_failure || $OWNED_CASE == id_query_failure ]]; then exit 23; fi
    if [[ $OWNED_CASE == remaining || $OWNED_CASE == rm_failure || $OWNED_CASE == id_present ]]; then printf '%s\n' "$cid"; fi ;;
  *) printf 'unexpected Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
EOF
chmod +x "$fake_bin/docker"

for owned_case in success process_failed recovered invalid_recovered missing id_absent id_absent_failed id_query_failure id_present wrong_owner wrong_cid_owner invalid_cid rm_failure empty_after_rm_failure query_failure remaining; do
  artifact_root="$temporary_directory/$owned_case"
  mkdir "$artifact_root"
  set +e
  PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE="$owned_case" \
    OWNED_CALLS="$temporary_directory/$owned_case-calls" OWNED_NAME="$temporary_directory/$owned_case-name" \
    bash "$repo_root/docker/operations/run-owned-container.sh" image command \
      >"$temporary_directory/$owned_case-output" 2>&1
  owned_status=$?
  set -e
  if [[ $owned_case == success || $owned_case == invalid_recovered || $owned_case == id_absent ]]; then [[ $owned_status -eq 0 ]]; else [[ $owned_status -ne 0 ]]; fi
  if [[ $owned_case == process_failed || $owned_case == id_absent_failed ]]; then [[ $owned_status -eq 7 ]]; fi
  if [[ $owned_case == missing ]]; then [[ $owned_status -eq 23 ]]; fi
  if [[ $owned_case == success || $owned_case == process_failed || $owned_case == recovered || $owned_case == invalid_recovered || $owned_case == id_absent* ]]; then
    [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
    if [[ $owned_case == id_absent* ]]; then
      ! grep -Fq 'rm --force' "$temporary_directory/$owned_case-calls"
      grep -Fq 'ps --all --quiet --no-trunc --filter' "$temporary_directory/$owned_case-calls"
    else
      grep -Fq 'rm --force aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$temporary_directory/$owned_case-calls"
    fi
  else
    [[ -n $(find "$artifact_root" -name container.name -print -quit) ]]
    grep -Fq 'One-off container cleanup is unconfirmed; receipt retained at' "$temporary_directory/$owned_case-output"
    if [[ $owned_case == wrong_owner || $owned_case == wrong_cid_owner || $owned_case == invalid_cid || $owned_case == missing* || $owned_case == id_* ]]; then
      ! grep -Fq 'rm --force' "$temporary_directory/$owned_case-calls"
    fi
  fi
done

for signal in TERM INT; do
  artifact_root="$temporary_directory/compose-interrupt-$signal"
  mkdir "$artifact_root"
  set +e
  PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=interrupt OWNED_KIND=compose OWNED_SIGNAL="$signal" \
    OWNED_CALLS="$temporary_directory/compose-interrupt-$signal-calls" OWNED_NAME="$temporary_directory/compose-interrupt-$signal-name" \
    NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
    DOCKER_HOST=unix:///selected.sock \
    timeout 10s setsid bash "$repo_root/docker/operations/owned-compose.sh" -p example run --rm service \
      >"$temporary_directory/compose-interrupt-$signal-output" 2>&1
  owned_status=$?
  set -e
  if [[ $signal == TERM ]]; then [[ $owned_status -eq 143 ]]; else [[ $owned_status -eq 130 ]]; fi
  [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
  grep -Fq 'rm --force aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$temporary_directory/compose-interrupt-$signal-calls"
done

for owned_case in success process_failed recovered missing wrong_owner rm_failure query_failure remaining; do
  artifact_root="$temporary_directory/compose-$owned_case"
  mkdir "$artifact_root"
  set +e
  PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE="$owned_case" OWNED_KIND=compose \
    OWNED_CALLS="$temporary_directory/compose-$owned_case-calls" OWNED_NAME="$temporary_directory/compose-$owned_case-name" \
    bash "$repo_root/docker/operations/run-owned-container.sh" --compose docker compose -p example -- service \
      >"$temporary_directory/compose-$owned_case-output" 2>&1
  owned_status=$?
  set -e
  if [[ $owned_case == success ]]; then [[ $owned_status -eq 0 ]]; else [[ $owned_status -ne 0 ]]; fi
  if [[ $owned_case == missing ]]; then [[ $owned_status -eq 23 ]]; fi
  if [[ $owned_case == success || $owned_case == process_failed || $owned_case == recovered ]]; then
    [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
    grep -Fq 'rm --force aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$temporary_directory/compose-$owned_case-calls"
  else
    [[ -n $(find "$artifact_root" -name container.name -print -quit) ]]
    grep -Fq 'One-off container cleanup is unconfirmed; receipt retained at' "$temporary_directory/compose-$owned_case-output"
    if [[ $owned_case == wrong_owner || $owned_case == missing* ]]; then ! grep -Fq 'rm --force' "$temporary_directory/compose-$owned_case-calls"; fi
  fi
done

artifact_root="$temporary_directory/compose-wrapper"
mkdir "$artifact_root"
PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-wrapper-calls" OWNED_NAME="$temporary_directory/compose-wrapper-name" \
  NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  DOCKER_HOST=unix:///selected.sock \
  bash "$repo_root/docker/operations/owned-compose.sh" -p example -f compose.yml \
    run --build --rm --no-deps service --rm
[[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
grep -Eq 'compose -p example -f compose.yml run --name [^ ]+ --label [^ ]+ --build --no-deps service --rm$' \
  "$temporary_directory/compose-wrapper-calls"

PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-globals-calls" OWNED_NAME="$temporary_directory/compose-globals-name" \
  NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  DOCKER_HOST=unix:///selected.sock \
  bash "$repo_root/docker/operations/owned-compose.sh" --ansi never --project-name=example \
    run --rm --no-tty service
grep -Eq 'compose --ansi never --project-name=example run --name [^ ]+ --label [^ ]+ --no-tty service$' \
  "$temporary_directory/compose-globals-calls"
[[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]

set +e
PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-rejected-calls" OWNED_NAME="$temporary_directory/compose-rejected-name" \
  NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  DOCKER_HOST=unix:///selected.sock \
  bash "$repo_root/docker/operations/owned-compose.sh" -p example run --name foreign service >/dev/null 2>&1
owned_status=$?
set -e
[[ $owned_status -eq 2 ]]
[[ ! -e "$temporary_directory/compose-rejected-calls" ]]
[[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]

PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-config-calls" OWNED_NAME="$temporary_directory/compose-config-name" \
  bash "$repo_root/docker/operations/owned-compose.sh" -p example config
[[ $(< "$temporary_directory/compose-config-calls") == 'compose -p example config' ]]
[[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]

set +e
PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-unpinned-calls" OWNED_NAME="$temporary_directory/compose-unpinned-name" \
  env -u DOCKER_HOST -u NMR_GUI_DOCKER_ENDPOINT_ID \
  bash "$repo_root/docker/operations/owned-compose.sh" -p example run --rm service >/dev/null 2>&1
owned_status=$?
set -e
[[ $owned_status -eq 2 ]]
[[ ! -e "$temporary_directory/compose-unpinned-calls" ]]

set +e
PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-unknown-calls" OWNED_NAME="$temporary_directory/compose-unknown-name" \
  NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  DOCKER_HOST=unix:///selected.sock \
  bash "$repo_root/docker/operations/owned-compose.sh" --unknown-option run --rm service >/dev/null 2>&1
owned_status=$?
set -e
[[ $owned_status -eq 2 ]]
[[ ! -e "$temporary_directory/compose-unknown-calls" ]]

set +e
PATH="$fake_bin:$PATH" TMPDIR="$artifact_root" OWNED_CASE=success OWNED_KIND=compose \
  OWNED_CALLS="$temporary_directory/compose-orphans-calls" OWNED_NAME="$temporary_directory/compose-orphans-name" \
  NMR_GUI_DOCKER_ENDPOINT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  DOCKER_HOST=unix:///selected.sock \
  bash "$repo_root/docker/operations/owned-compose.sh" -p example run --remove-orphans service >/dev/null 2>&1
owned_status=$?
set -e
[[ $owned_status -eq 2 ]]
[[ ! -e "$temporary_directory/compose-orphans-calls" ]]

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
