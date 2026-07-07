#!/bin/sh
set -eu

/runtime/write-runtime-config.sh /tmp/runtime-config.js

escaped_origin="$(printf '%s' "$NMR_API_ORIGIN" | sed 's/[&|]/\\&/g')"
sed "s|__NMR_API_ORIGIN__|$escaped_origin|g" \
  /runtime/nginx.conf.template > /tmp/nginx.conf

exec "$@"
