#!/bin/sh
set -eu

printf '%s\n' "$@" > "${FAKE_RM_ARGUMENTS:?missing_FAKE_RM_ARGUMENTS}"
exit 17
