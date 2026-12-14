#!/bin/sh
set -eu

printf '%s\n' "$*" >> "${FAKE_DOCKER_CALLS:?missing_FAKE_DOCKER_CALLS}"
if [ -n "${FAKE_DOCKER_ENVIRONMENTS:-}" ]; then
  printf '%s\t%s\n' \
    "${NPM_DEPS_INPUT_DIR:-}" \
    "${NPM_DEPS_OUTPUT_DIR:-}" >> "$FAKE_DOCKER_ENVIRONMENTS"
fi
case "$1 $2" in
  'compose up') exit "${FAKE_DOCKER_UP_STATUS:-23}" ;;
  'compose logs')
    printf '%s\n' 'Service startup cause from Docker.' >&2
    exit "${FAKE_DOCKER_LOGS_STATUS:-23}" ;;
esac
exit 23
