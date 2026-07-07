#!/bin/sh
set -eu

/runtime/write-runtime-config.sh /tmp/runtime-config.js

exec "$@"
