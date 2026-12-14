#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
fixture="$repo_root/tests/integration/project-inspection-workspace-fixture.mk"
temporary_directory=$(mktemp -d)
trap '/bin/rm -rf "$temporary_directory"' EXIT

mkdir "$temporary_directory/bin"
ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$temporary_directory/bin/mktemp"
ln -s "$repo_root/tests/integration/fake-failing-docker.sh" "$temporary_directory/bin/docker"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$temporary_directory/bin/make"

for service in dev web; do
  startup_recipe=$(make --no-print-directory -n -f "$fixture" \
    REPO_ROOT="$repo_root" TEST_SERVICE="$service" INTEGRATION_HEALTH_TIMEOUT=41 test-integration-startup)
  for outcome in success failure unavailable-logs; do
    docker_calls="$temporary_directory/startup-$service-$outcome-calls"
    startup_finished="$temporary_directory/startup-$service-$outcome-finished"
    up_status=23
    logs_status=0
    if [[ $outcome == success ]]; then up_status=0; fi
    if [[ $outcome == unavailable-logs ]]; then logs_status=37; fi
    set +e
    PATH="$temporary_directory/bin:$PATH" \
      FAKE_DOCKER_CALLS="$docker_calls" FAKE_DOCKER_UP_STATUS="$up_status" \
      FAKE_DOCKER_LOGS_STATUS="$logs_status" STARTUP_FINISHED="$startup_finished" \
      bash -eu -o pipefail -c "$startup_recipe" \
      >"$docker_calls.stdout" 2>"$docker_calls.stderr"
    startup_status=$?
    set -e
    [[ $startup_status -eq $up_status ]]
    grep -Fxq "compose up --detach --wait --wait-timeout 41 --no-build --pull never --remove-orphans $service" "$docker_calls"
    [[ ! -s "$docker_calls.stdout" ]]
    if [[ $outcome == success ]]; then
      [[ -e $startup_finished && $(wc -l < "$docker_calls") -eq 1 ]]
      [[ ! -s "$docker_calls.stderr" ]]
    else
      [[ ! -e $startup_finished && $(wc -l < "$docker_calls") -eq 2 ]]
      grep -Exq "compose logs --no-color --since [0-9TZ:-]+ --tail 100 $service" "$docker_calls"
      grep -Fxq 'Service startup cause from Docker.' "$docker_calls.stderr"
    fi
  done
done

assert_failed_inspection_cleanup() {
  local target=$1
  local expected_docker_call=$2
  local cleanup_outcome=$3
  local artifact_root="$temporary_directory/artifacts"
  local docker_calls="$temporary_directory/docker-calls"
  local make_calls="$temporary_directory/make-calls"
  local mktemp_calls="$temporary_directory/mktemp-calls"
  local stderr_file="$temporary_directory/inspection-stderr"
  /bin/rm -rf -- \
    "$artifact_root" \
    "$docker_calls" \
    "$make_calls" \
    "$mktemp_calls" \
    "$temporary_directory/mktemp-state"
  mkdir "$artifact_root"
  /bin/rm -f -- "$temporary_directory/bin/rm"
  if [[ $cleanup_outcome == failure ]]; then
    ln -s "$repo_root/tests/integration/fake-rm-directory-cleanup.sh" "$temporary_directory/bin/rm"
  fi

  set +e
  FAKE_DOCKER_CALLS="$docker_calls" \
  FAKE_MAKE_CALLS="$make_calls" \
  FAKE_MKTEMP_CALLS="$mktemp_calls" \
  FAKE_MKTEMP_ROOT="$artifact_root" \
  FAKE_MKTEMP_STATE="$temporary_directory/mktemp-state" \
  FAKE_RM_ARGUMENTS="$temporary_directory/rm-arguments" \
    make --no-print-directory -f "$fixture" \
      REPO_ROOT="$repo_root" \
      FAKE_BIN="$temporary_directory/bin" \
      "$target" >/dev/null 2>"$stderr_file"
  status=$?
  set -e

  [[ $status -eq 2 ]]
  [[ $(grep -c '^directory$' "$mktemp_calls") -eq 1 ]]
  if [[ $target == test-integration-admission ]]; then
    [[ $(< "$make_calls") == '--no-print-directory guard-project-ownership/test-project' ]]
  else
    [[ ! -e $make_calls ]]
  fi
  [[ $(< "$docker_calls") == "$expected_docker_call" ]]
  if [[ $cleanup_outcome == failure ]]; then
    [[ -d "$artifact_root/workspace" ]]
    grep -Fxq "Inspection workspace: $artifact_root/workspace" "$stderr_file"
  else
    [[ -z $(find "$artifact_root" -mindepth 1 -print -quit) ]]
  fi
  [[ ! -e "$temporary_directory/mktemp-state" ]]
}

assert_admission_cleanup_failure() {
  local checker_status=$1
  local case_name=$2
  local artifact_root="$temporary_directory/$case_name-artifacts"
  local cleanup_bin="$temporary_directory/$case_name-bin"
  local stderr_file="$temporary_directory/$case_name-stderr"
  local python_call="$temporary_directory/$case_name-python-call"
  local python_succeeded="$temporary_directory/$case_name-python-succeeded"
  mkdir "$artifact_root" "$cleanup_bin"
  ln -s "$repo_root/tests/integration/fake-inspection-mktemp.sh" "$cleanup_bin/mktemp"
  ln -s "$repo_root/tests/integration/fake-rm-directory-cleanup.sh" "$cleanup_bin/rm"
  ln -s "$repo_root/tests/integration/fake-successful-inspection-docker.sh" "$cleanup_bin/docker"
  ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$cleanup_bin/make"
  ln -s "$repo_root/tests/integration/fake-recording-python3.sh" "$cleanup_bin/python3"

  set +e
  FAKE_DOCKER_CALLS="$temporary_directory/$case_name-docker-calls" \
  FAKE_MAKE_CALLS="$temporary_directory/$case_name-make-calls" \
  FAKE_MKTEMP_CALLS="$temporary_directory/$case_name-mktemp-calls" \
  FAKE_MKTEMP_ROOT="$artifact_root" \
  FAKE_MKTEMP_STATE="$temporary_directory/$case_name-mktemp-state" \
  FAKE_PYTHON_CALL="$python_call" \
  FAKE_PYTHON_STATUS="$checker_status" \
  FAKE_PYTHON_SUCCEEDED="$python_succeeded" \
  FAKE_RM_ARGUMENTS="$temporary_directory/$case_name-rm-arguments" \
  NMR_API_ORIGIN=https://api.example.test \
  NMR_GUI_EDGE_NETWORK=edge-test \
    make --no-print-directory -f "$fixture" \
      REPO_ROOT="$repo_root" \
      FAKE_BIN="$cleanup_bin" \
      test-integration-admission >/dev/null 2>"$stderr_file"
  status=$?
  set -e

  [[ $status -eq 2 ]]
  grep -Fxq 'Integration admission inspection cleanup failed.' "$stderr_file"
  [[ $(< "$temporary_directory/$case_name-docker-calls") == \
    'compose config --format json' ]]
  [[ $(< "$temporary_directory/$case_name-make-calls") == \
    '--no-print-directory guard-project-ownership/test-project' ]]
  [[ $(< "$temporary_directory/$case_name-mktemp-calls") == directory ]]
  [[ $(< "$temporary_directory/$case_name-rm-arguments") == \
    $'-rf\n--\n'"$artifact_root/workspace" ]]
  [[ $(< "$python_call") == *\
"admit --config $artifact_root/workspace/compose.json"* ]]
  [[ -f "$artifact_root/workspace/compose.json" ]]
  if [[ $checker_status -eq 0 ]]; then
    [[ -f $python_succeeded ]]
  else
    [[ ! -e $python_succeeded ]]
    grep -Fxq 'Integration admission checker failed deliberately.' "$stderr_file"
  fi
}

for cleanup_outcome in success failure; do
  assert_failed_inspection_cleanup \
    test-integration-admission \
    'compose config --format json' "$cleanup_outcome"
  assert_failed_inspection_cleanup \
    test-project-ownership \
    'ps --all --quiet --filter label=com.docker.compose.project=test-project' "$cleanup_outcome"
  assert_failed_inspection_cleanup \
    test-integration-status \
    'compose config --format json' "$cleanup_outcome"
done
assert_admission_cleanup_failure 0 successful-admission
assert_admission_cleanup_failure 23 failed-admission

down_bin="$temporary_directory/down-bin"
mkdir "$down_bin"
ln -s "$repo_root/tests/integration/fake-successful-make.sh" "$down_bin/make"
cat >"$down_bin/docker" <<'EOF'
#!/usr/bin/env bash
set -eu
case "$1 $2" in
  'compose down') touch "$DOWN_STARTED" ;;
  'ps --all')
    if [[ ! -e "$DOWN_STARTED" || $DOWN_REMAINDER == container ]]; then printf '%s\n' container-id; fi ;;
  'network ls')
    if [[ -e "$DOWN_STARTED" && $DOWN_REMAINDER == network ]]; then printf '%s\n' network-id; fi ;;
  'volume ls')
    if [[ -e "$DOWN_STARTED" && $DOWN_REMAINDER == volume ]]; then printf '%s\n' volume-name; fi ;;
  *) printf 'unexpected Docker command: %s\n' "$*" >&2; exit 2 ;;
esac
if [[ -e "$DOWN_STARTED" && $DOWN_REMAINDER == unavailable && "$1 $2" == 'network ls' ]]; then exit 1; fi
EOF
chmod +x "$down_bin/docker"

for remainder in none container network volume unavailable; do
  down_started="$temporary_directory/down-$remainder"
  set +e
  DOWN_STARTED="$down_started" DOWN_REMAINDER="$remainder" \
    FAKE_MAKE_CALLS="$temporary_directory/down-make-$remainder" \
    make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
      FAKE_BIN="$down_bin" test-project-down >"$temporary_directory/down-$remainder.out" 2>&1
  down_status=$?
  set -e
  [[ -e "$down_started" ]]
  if [[ $remainder == none ]]; then
    [[ $down_status -eq 0 ]]
  else
    [[ $down_status -ne 0 ]]
    if [[ $remainder != unavailable ]]; then
      grep -Fq 'Cannot confirm Compose project test-project is empty:' \
        "$temporary_directory/down-$remainder.out"
    fi
  fi
done

signal_bin="$temporary_directory/signal-bin"
signal_root="$temporary_directory/signal-artifacts"
mkdir "$signal_bin" "$signal_root"
ln -s "$repo_root/tests/integration/fake-signalling-mktemp.py" "$signal_bin/mktemp"
signal_recipe=$(make --no-print-directory -n -f "$fixture" REPO_ROOT="$repo_root" test-temp-allocation)
real_mktemp=$(command -v mktemp)
for signal in SIGTERM SIGINT; do
  set +e
  PATH="$signal_bin:$PATH" TMPDIR="$signal_root" REAL_MKTEMP="$real_mktemp" \
    FAKE_MKTEMP_SIGNAL_GROUP=1 FAKE_MKTEMP_SIGNAL="$signal" \
    timeout 10s setsid bash -eu -o pipefail -c "$signal_recipe" >/dev/null 2>&1
  signal_status=$?
  set -e
  if [[ $signal == SIGTERM ]]; then [[ $signal_status -eq 143 ]]; else [[ $signal_status -eq 130 ]]; fi
  [[ -z $(find "$signal_root" -mindepth 1 -print -quit) ]]
done

for remainder in none container network volume unavailable; do
  down_started="$temporary_directory/retired-$remainder"
  touch "$down_started"
  set +e
  DOWN_STARTED="$down_started" DOWN_REMAINDER="$remainder" \
    make --no-print-directory -f "$fixture" REPO_ROOT="$repo_root" \
      FAKE_BIN="$down_bin" test-project-retired >"$temporary_directory/retired-$remainder.out" 2>&1
  down_status=$?
  set -e
  if [[ $remainder == none ]]; then
    [[ $down_status -eq 0 ]]
  else
    [[ $down_status -ne 0 ]]
  fi
done
