#!/bin/sh
set -eu

if [ "$#" -eq 2 ] && [ "$1" = context ] && [ "$2" = show ]; then
  printf '%s\n' "${DOCKER_CONTEXT:-${FAKE_DOCKER_CONTEXT:-default}}"
elif [ "$#" -eq 5 ] && [ "$1" = context ] && [ "$2" = inspect ] && \
  [ "$3" = "${DOCKER_CONTEXT:-${FAKE_DOCKER_CONTEXT:-default}}" ] && \
  [ "$4" = --format ] && [ "$5" = '{{(index .Endpoints "docker").Host}}' ]; then
  if [ -n "${FAKE_DOCKER_INSPECTED:-}" ]; then : > "$FAKE_DOCKER_INSPECTED"; fi
  printf '%s\n' "${FAKE_DOCKER_ENDPOINT:?missing fake Docker endpoint}"
else
  exit 9
fi
