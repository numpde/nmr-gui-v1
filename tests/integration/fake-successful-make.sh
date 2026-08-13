#!/bin/sh
set -eu

printf '%s\n' "$*" >> "${FAKE_MAKE_CALLS:?missing_FAKE_MAKE_CALLS}"
