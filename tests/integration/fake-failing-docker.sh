#!/bin/sh
set -eu

printf '%s\n' "$*" >> "${FAKE_DOCKER_CALLS:?missing_FAKE_DOCKER_CALLS}"
if [ -n "${FAKE_DOCKER_ENVIRONMENTS:-}" ]; then
  printf '%s\t%s\n' \
    "${NPM_DEPS_INPUT_DIR:-}" \
    "${NPM_DEPS_OUTPUT_DIR:-}" >> "$FAKE_DOCKER_ENVIRONMENTS"
fi
exit 23
