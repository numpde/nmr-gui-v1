#!/bin/sh
set -eu

read_context_endpoint() {
  if [ -n "${FAKE_DOCKER_ENDPOINT_FILE:-}" ]; then
    IFS= read -r endpoint < "$FAKE_DOCKER_ENDPOINT_FILE"
    printf '%s\n' "$endpoint"
  else
    printf '%s\n' "${FAKE_DOCKER_ENDPOINT:?missing fake Docker endpoint}"
  fi
}

if [ "$#" -eq 2 ] && [ "$1" = context ] && [ "$2" = show ]; then
  printf '%s\n' "${DOCKER_CONTEXT:-${FAKE_DOCKER_CONTEXT:-default}}"
elif [ "$#" -eq 5 ] && [ "$1" = context ] && [ "$2" = inspect ] && \
  [ "$3" = "${FAKE_DOCKER_EXPECTED_CONTEXT:-${DOCKER_CONTEXT:-${FAKE_DOCKER_CONTEXT:-default}}}" ] && \
  [ "$4" = --format ] && [ "$5" = '{{(index .Endpoints "docker").Host}}' ]; then
  if [ -n "${FAKE_DOCKER_INSPECTED:-}" ]; then : > "$FAKE_DOCKER_INSPECTED"; fi
  if [ "${FAKE_DOCKER_INSPECT_STATUS:-0}" != 0 ]; then
    printf '%s' "${FAKE_DOCKER_INSPECT_ERROR:-}" >&2
    exit "$FAKE_DOCKER_INSPECT_STATUS"
  fi
  read_context_endpoint
elif [ "$#" -eq 1 ] && [ "$1" = endpoint ]; then
  if [ -n "${DOCKER_HOST:-}" ]; then
    printf '%s\n' "$DOCKER_HOST"
  else
    read_context_endpoint
  fi
else
  exit 9
fi
