#!/bin/sh
set -eu

# NMR_API_ORIGIN is the browser-visible API origin, not Traefik's internal
# upstream. Traefik may forward to HTTP inside Docker, but the deployed GUI
# signs requests from the browser and the signer refuses non-HTTPS targets.
# Fail before serving unusable runtime config; the dev compose lane can still
# exercise local HTTP backends through the shared writer.
export NMR_API_ORIGIN_REQUIRE_HTTPS=1
/runtime/write-runtime-config.sh /tmp/runtime-config.js

# The writer validates without normalizing, so the accepted environment bytes
# are exactly the browser origin written above and the CSP source rendered here.
validated_origin="$NMR_API_ORIGIN"
escaped_origin="$(printf '%s' "$validated_origin" | sed 's/[&|]/\\&/g')"
sed "s|__NMR_API_ORIGIN__|$escaped_origin|g" \
  /runtime/nginx.conf.template > /tmp/nginx.conf

exec "$@"
