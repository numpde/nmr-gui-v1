#!/bin/sh
set -eu

role="${0##*/}"
case "$role:$1" in
  fake-compose:ps)
    printf '%s\n' "${FAKE_CONTAINER_ID-}"
    exit "${FAKE_PS_STATUS:-0}"
    ;;
  docker:logs)
    if [ -n "${FAKE_LOGS_READY:-}" ]; then
      : > "$FAKE_LOGS_READY"
      while [ ! -e "${FAKE_LOGS_RELEASE:?}" ]; do sleep 0.01; done
    fi
    printf '%s\n' 'service output'
    exit "${FAKE_LOGS_STATUS:-0}"
    ;;
  docker:inspect)
    printf '%s\n' "${FAKE_CONTAINER_STATE:-false 0}"
    exit "${FAKE_INSPECT_STATUS:-0}"
    ;;
  docker:stop)
    printf '%s\n' "$2" >> "${FAKE_STOP_RECORD:?}"
    exit "${FAKE_STOP_STATUS:-0}"
    ;;
  make:--no-print-directory)
    printf '%s\n' "$2" >> "${FAKE_DOWN_RECORD:?}"
    exit "${FAKE_DOWN_STATUS:-0}"
    ;;
  *)
    exit 9
    ;;
esac
