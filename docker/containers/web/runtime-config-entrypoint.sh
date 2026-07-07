#!/bin/sh
set -eu

# The deployed GUI signs API requests in-browser; the signer intentionally
# refuses non-HTTPS targets. Fail the immutable web image before serving an
# unusable runtime config, while the dev compose lane can still exercise local
# HTTP backends through the shared writer.
export NMR_API_ORIGIN_REQUIRE_HTTPS=1
/runtime/write-runtime-config.sh /tmp/runtime-config.js

escaped_origin="$(printf '%s' "$NMR_API_ORIGIN" | sed 's/[&|]/\\&/g')"
sed "s|__NMR_API_ORIGIN__|$escaped_origin|g" \
  /runtime/nginx.conf.template > /tmp/nginx.conf

exec "$@"
