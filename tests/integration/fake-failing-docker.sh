#!/bin/sh
set -eu

printf '%s\n' "$*" >> "${FAKE_DOCKER_CALLS:?missing_FAKE_DOCKER_CALLS}"
exit 23
