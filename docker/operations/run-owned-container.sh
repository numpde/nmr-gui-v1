#!/usr/bin/env bash
# Own a one-off container and retain its receipt if retirement is uncertain.
set -eu -o pipefail
compose_command=()
if [[ ${1:-} == --compose ]]; then
  shift
  while [[ $# -gt 0 && $1 != -- ]]; do compose_command+=("$1"); shift; done
  if [[ $# == 0 || ${compose_command[0]:-} != docker || ${compose_command[1]:-} != compose ]]; then
    printf '%s\n' 'Supply docker compose arguments followed by -- and the run arguments.' >&2
    exit 2
  fi
  shift
fi
receipt_dir=; cidfile=; container_name=; container_id=; attempted=0
allocating=0; pending_signal=0

# An acknowledged ID can retire; a missing name cannot close an uncertain create.
container_id_is_absent() {
  local container_ids
  container_ids=$(docker ps --all --quiet --no-trunc --filter "id=$1") && [[ -z $container_ids ]]
}

cleanup() {
  status=$?
  cleanup_status=0
  trap - EXIT
  trap '' INT TERM
  if [[ -n $cidfile && -s $cidfile ]]; then
    container_id=$(cat "$cidfile") || container_id=
  fi
  if [[ -n $container_id && ! $container_id =~ ^[0-9a-f]{64}$ ]]; then container_id=; fi
  if [[ -z $container_id && $attempted == 1 ]]; then
    if recovered=$(docker container inspect --format '{{.Id}} {{index .Config.Labels "io.github.numpde.nmr-gui.oneshot"}}' "$container_name" 2>/dev/null); then
      read -r recovered_id recovered_owner recovered_extra <<< "$recovered"
      if [[ $recovered_id =~ ^[0-9a-f]{64}$ && $recovered_owner == "$container_name" && -z ${recovered_extra:-} ]]; then
        container_id=$recovered_id
      else
        cleanup_status=2
      fi
    else
      cleanup_status=2
    fi
  fi
  if [[ -n $container_id ]]; then
    if ! inspected=$(docker container inspect --format '{{.Id}} {{index .Config.Labels "io.github.numpde.nmr-gui.oneshot"}}' "$container_id" 2>/dev/null); then
      if ! container_id_is_absent "$container_id"; then cleanup_status=2; fi
    elif ! read -r inspected_id inspected_owner inspected_extra <<< "$inspected" || \
        [[ $inspected_id != "$container_id" || $inspected_owner != "$container_name" || -n ${inspected_extra:-} ]]; then
      cleanup_status=2
    elif ! docker rm --force "$container_id" >/dev/null; then
      cleanup_status=2
    elif ! container_id_is_absent "$container_id"; then
      cleanup_status=2
    fi
  fi
  if [[ $cleanup_status == 0 && -n $receipt_dir ]]; then
    rm -f "$cidfile" "$receipt_dir/container.name" || cleanup_status=2
    rmdir "$receipt_dir" || cleanup_status=2
  fi
  if [[ $cleanup_status != 0 ]]; then
    printf '%s\n' "One-off container cleanup is unconfirmed; receipt retained at $receipt_dir." >&2
    if [[ $status == 0 ]]; then status=$cleanup_status; fi
  fi
  exit "$status"
}

on_signal() {
  pending_signal=$1
  if [[ $allocating == 0 ]]; then exit "$pending_signal"; fi
}

trap cleanup EXIT
trap 'on_signal 130' INT
trap 'on_signal 143' TERM
allocating=1
receipt_dir=$(trap '' INT TERM; mktemp -d)
allocating=0
if [[ $pending_signal != 0 ]]; then exit "$pending_signal"; fi
cidfile="$receipt_dir/container.cid"
container_name="nmr-gui-once-$(basename "$receipt_dir")-$$"
printf '%s\n' "$container_name" > "$receipt_dir/container.name"
attempted=1
if [[ ${#compose_command[@]} -gt 0 ]]; then
  "${compose_command[@]}" run --name "$container_name" --label "io.github.numpde.nmr-gui.oneshot=$container_name" "$@"
else
  docker run --name "$container_name" --label "io.github.numpde.nmr-gui.oneshot=$container_name" --cidfile "$cidfile" "$@"
fi
