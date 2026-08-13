#!/bin/sh
set -eu

printf '%s\n' "$*" > "${FAKE_PYTHON_CALL:?missing_FAKE_PYTHON_CALL}"
if [ "${FAKE_PYTHON_STATUS:-0}" -ne 0 ]; then
  printf '%s\n' 'Integration admission checker failed deliberately.' >&2
  exit "$FAKE_PYTHON_STATUS"
fi

/usr/bin/python3 "$@"
: > "${FAKE_PYTHON_SUCCEEDED:?missing_FAKE_PYTHON_SUCCEEDED}"
