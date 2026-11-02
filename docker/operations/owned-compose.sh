#!/usr/bin/env bash
# Preserve Compose semantics while giving every one-off an exact cleanup owner.
set -eu -o pipefail
compose=(docker compose)
dry_run=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    -p|-f|--project-name|--file|--profile|--env-file|--project-directory|--ansi|--parallel|--progress)
      if [[ $# -lt 2 ]]; then printf '%s\n' "Compose option $1 requires a value." >&2; exit 2; fi
      compose+=("$1" "$2"); shift 2 ;;
    --project-name=*|--file=*|--profile=*|--env-file=*|--project-directory=*|--ansi=*|--parallel=*|--progress=*|-p?*|-f?*)
      compose+=("$1"); shift ;;
    --all-resources|--compatibility) compose+=("$1"); shift ;;
    --dry-run) dry_run=1; compose+=("$1"); shift ;;
    --help|-h) exec "${compose[@]}" "$@" ;;
    run)
      if [[ $dry_run == 1 ]]; then printf '%s\n' 'Compose one-offs cannot use dry-run with the cleanup runner.' >&2; exit 2; fi
      shift; break ;;
    -*) printf '%s\n' "Compose global option is not admitted by the cleanup runner: $1" >&2; exit 2 ;;
    *) exec "${compose[@]}" "$@" ;;
  esac
done
if [[ $# == 0 ]]; then printf '%s\n' 'Compose run requires a service.' >&2; exit 2; fi
if [[ ! ${NMR_GUI_DOCKER_ENDPOINT_ID:-} =~ ^[0-9a-f]{64}$ || ${DOCKER_HOST:-} != unix:///* ]]; then
  printf '%s\n' 'Compose one-offs require the repository-selected local Docker endpoint.' >&2
  exit 2
fi
run_args=()
service_seen=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --rm) shift ;;
    --name|--name=*|--label|--label=*|-l|-l*)
      printf '%s\n' 'Compose one-off names and ownership labels belong to the cleanup runner.' >&2; exit 2 ;;
    -e|-u|-v|-w|-p|--env|--env-from-file|--user|--volume|--workdir|--entrypoint|--publish|--pull|--cap-add|--cap-drop)
      if [[ $# -lt 2 ]]; then printf '%s\n' "Compose run option $1 requires a value." >&2; exit 2; fi
      run_args+=("$1" "$2"); shift 2 ;;
    --env=*|--env-from-file=*|--user=*|--volume=*|--workdir=*|--entrypoint=*|--publish=*|--pull=*|--cap-add=*|--cap-drop=*)
      run_args+=("$1"); shift ;;
    --build|--no-deps|--quiet|-q|--quiet-build|--quiet-pull|--service-ports|-P|--use-aliases|-T|--no-tty|-i|--interactive)
      run_args+=("$1"); shift ;;
    -*) printf '%s\n' "Compose run option is not admitted by the cleanup runner: $1" >&2; exit 2 ;;
    *) run_args+=("$@"); service_seen=1; break ;;
  esac
done
if [[ $service_seen == 0 ]]; then printf '%s\n' 'Compose run requires a service.' >&2; exit 2; fi
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
exec bash "$script_dir/run-owned-container.sh" --compose "${compose[@]}" -- "${run_args[@]}"
