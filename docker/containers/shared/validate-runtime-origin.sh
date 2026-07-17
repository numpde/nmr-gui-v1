#!/bin/sh
set -eu

origin="${NMR_API_ORIGIN:?missing_NMR_API_ORIGIN}"

fail_origin() {
  printf '%s\n' 'NMR_API_ORIGIN must use a canonical HTTP(S) origin with lowercase DNS, IPv4, or [::1].' >&2
  exit 2
}

case "$origin" in
  http://*) scheme="http" ;;
  https://*) scheme="https" ;;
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
  # General IPv6 canonicalization is not a POSIX-shell responsibility. Keep
  # the exact loopback form needed for local development and reject the rest.
  \[::1\])
    host="[::1]"
    ;;
  \[::1\]:*)
    host="[::1]"
    port="${without_scheme#\[::1\]:}"
    [ -n "$port" ] || fail_origin
    ;;
  *"["* | *"]"*)
    fail_origin
    ;;
  *:*)
    host="${without_scheme%:*}"
    port="${without_scheme##*:}"
    [ -n "$port" ] || fail_origin
    ;;
  *)
    host="$without_scheme"
    ;;
esac

[ -n "$host" ] || fail_origin

case "$host" in
  "[::1]") ;;
  .* | *..* | *"." | *[!a-z0-9.-]*) fail_origin ;;
  *[!0-9.]* )
    [ "${#host}" -le 253 ] || fail_origin
    old_ifs="$IFS"
    IFS=.
    set -- $host
    IFS="$old_ifs"
    for label in "$@"; do
      case "$label" in
        "" | -* | *- | *[!a-z0-9-]*) fail_origin ;;
      esac
      [ "${#label}" -le 63 ] || fail_origin
    done
    final_label="${host##*.}"
    case "$final_label" in
      0x*) fail_origin ;;
      *[a-z]*) ;;
      *) fail_origin ;;
    esac
    ;;
  *)
    old_ifs="$IFS"
    IFS=.
    set -- $host
    IFS="$old_ifs"
    [ "$#" -eq 4 ] || fail_origin
    for octet in "$@"; do
      case "$octet" in
        0 | [1-9] | [1-9][0-9] | [1-9][0-9][0-9]) ;;
        *) fail_origin ;;
      esac
      [ "$octet" -le 255 ] || fail_origin
    done
    ;;
esac

if [ -n "$port" ]; then
  case "$port" in
    0 | 0* | *[!0-9]*) fail_origin ;;
  esac
  [ "${#port}" -le 5 ] || fail_origin
  if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    fail_origin
  fi
  if { [ "$scheme" = "http" ] && [ "$port" -eq 80 ]; } ||
    { [ "$scheme" = "https" ] && [ "$port" -eq 443 ]; }; then
    fail_origin
  fi
fi

if [ "${NMR_API_ORIGIN_REQUIRE_HTTPS:-0}" = "1" ] && [ "$scheme" != "https" ]; then
  printf '%s\n' 'NMR_API_ORIGIN must be an HTTPS origin when HTTPS is required.' >&2
  exit 2
fi
