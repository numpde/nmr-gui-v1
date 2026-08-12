#!/bin/sh
set -eu

if [ "${1:-}" = -d ]; then
  workspace="${FAKE_MKTEMP_ROOT:?missing_FAKE_MKTEMP_ROOT}/workspace"
  mkdir "$workspace"
  printf '%s\n' "$workspace"
  exit 0
fi

if [ ! -e "${FAKE_MKTEMP_STATE:?missing_FAKE_MKTEMP_STATE}" ]; then
  : > "$FAKE_MKTEMP_STATE"
  leaked_file="${FAKE_MKTEMP_ROOT:?missing_FAKE_MKTEMP_ROOT}/leaked-file"
  : > "$leaked_file"
  printf '%s\n' "$leaked_file"
  exit 0
fi
exit 23
