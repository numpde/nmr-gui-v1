#!/bin/sh
set -eu

[ "$1" = image ]
[ "$2" = ls ]
exit "${FAKE_DOCKER_STATUS:-0}"
