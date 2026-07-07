#!/bin/sh
set -eu

origin="${NMR_API_ORIGIN:?missing_NMR_API_ORIGIN}"

case "$origin" in
  http://* | https://*) ;;
  *)
    printf '%s\n' 'NMR_API_ORIGIN must be an HTTP(S) origin.' >&2
    exit 2
    ;;
esac

without_scheme="${origin#http://}"
without_scheme="${without_scheme#https://}"

case "$without_scheme" in
  *"/"* | *"?"* | *"#"* | *"@"* | *"["* | *"]"* | *"\""* | *"\\"* | "")
    printf '%s\n' 'NMR_API_ORIGIN must be an HTTP(S) origin.' >&2
    exit 2
    ;;
esac

host="$without_scheme"
port=""
case "$without_scheme" in
  *:*)
    host="${without_scheme%:*}"
    port="${without_scheme##*:}"
    ;;
esac

case "$host" in
  "" | .* | *..* | *"." | *[!A-Za-z0-9.-]*)
    printf '%s\n' 'NMR_API_ORIGIN must be an HTTP(S) origin.' >&2
    exit 2
    ;;
esac

if [ -n "$port" ]; then
  case "$port" in
    "" | *[!0-9]*)
      printf '%s\n' 'NMR_API_ORIGIN must be an HTTP(S) origin.' >&2
      exit 2
      ;;
  esac
  if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    printf '%s\n' 'NMR_API_ORIGIN must be an HTTP(S) origin.' >&2
    exit 2
  fi
fi

cat > /tmp/runtime-config.js <<EOF_RUNTIME_CONFIG
window.__NMR_GUI_RUNTIME_CONFIG__ = {"nmrApiOrigin":"$origin"};
EOF_RUNTIME_CONFIG

exec "$@"
