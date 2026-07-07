#!/bin/sh
set -eu

output_path="${1:?write-runtime-config requires an output path.}"
origin="${NMR_API_ORIGIN:?missing_NMR_API_ORIGIN}"

fail_origin() {
  printf '%s\n' 'NMR_API_ORIGIN must be an HTTP(S) origin.' >&2
  exit 2
}

if [ "${NMR_API_ORIGIN_REQUIRE_HTTPS:-0}" = "1" ]; then
  case "$origin" in
    https://*) ;;
    *)
      printf '%s\n' 'NMR_API_ORIGIN must be an HTTPS origin for the deployable web image.' >&2
      exit 2
      ;;
  esac
fi

case "$origin" in
  http://* | https://*) ;;
  *) fail_origin ;;
esac

without_scheme="${origin#http://}"
without_scheme="${without_scheme#https://}"

case "$without_scheme" in
  *"/"* | *"?"* | *"#"* | *"@"* | *"\""* | *"\\"* | "") fail_origin ;;
esac

host=""
port=""
case "$without_scheme" in
  \[*\]*)
    host="${without_scheme%%]*}]"
    rest="${without_scheme#"$host"}"
    case "$rest" in
      "") ;;
      :*) port="${rest#:}" ;;
      *) fail_origin ;;
    esac
    ipv6="${host#\[}"
    ipv6="${ipv6%\]}"
    case "$ipv6" in
      "" | *[!0-9A-Fa-f:.]* | *::*::*) fail_origin ;;
    esac
    ;;
  *"["* | *"]"*)
    fail_origin
    ;;
  *:*)
    host="${without_scheme%:*}"
    port="${without_scheme##*:}"
    ;;
  *)
    host="$without_scheme"
    ;;
esac

if [ -z "$host" ]; then
  fail_origin
fi

case "$host" in
  \[*\]) ;;
  .* | *..* | *"." | *[!A-Za-z0-9.-]*) fail_origin ;;
esac

if [ -n "$port" ]; then
  case "$port" in
    "" | *[!0-9]*) fail_origin ;;
  esac
  if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    fail_origin
  fi
fi

cat > "$output_path" <<EOF_RUNTIME_CONFIG
window.__NMR_GUI_RUNTIME_CONFIG__ = {"nmrApiOrigin":"$origin"};
EOF_RUNTIME_CONFIG
