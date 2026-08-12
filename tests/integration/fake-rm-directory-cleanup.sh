#!/bin/sh
set -eu

[ "$#" -eq 3 ]
[ "$1" = -rf ]
[ "$2" = -- ]
[ -d "$3" ]
printf '%s\n' "$@" > "${FAKE_RM_ARGUMENTS:?missing_FAKE_RM_ARGUMENTS}"
exit 17
