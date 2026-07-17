#!/bin/sh
set -eu

repo_root="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
cd "$repo_root"

context="${NMR_DOCKER_CONTEXT:-$(docker context show)}"
suffix="$$"
network="nmr-gui-rehearsal-$suffix"
dev_project="nmr-gui-rehearsal-dev-$suffix"
web_project="nmr-gui-rehearsal-web-$suffix"
origin="https://api.example.test"

run_make() {
  NMR_DOCKER_CONTEXT="$context" \
    NMR_API_ORIGIN="$origin" \
    NMR_GUI_EDGE_NETWORK="$network" \
    make --no-print-directory \
      DEV_COMPOSE_PROJECT="$dev_project" \
      WEB_COMPOSE_PROJECT="$web_project" \
      "$@"
}

cleanup() {
  status="$?"
  trap - EXIT INT TERM
  run_make integration/dev/down >/dev/null 2>&1 || true
  run_make integration/web/down >/dev/null 2>&1 || true
  DOCKER_CONTEXT="$context" docker network rm "$network" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Admission must not depend on coordinator-owned edge preparation.
run_make integration/dev/check
run_make integration/web/check

DOCKER_CONTEXT="$context" docker network create "$network" >/dev/null

run_make integration/dev/up
run_make integration/dev/status
run_make integration/dev/down
run_make integration/dev/down

run_make integration/web/up
run_make integration/web/status
run_make integration/web/down
run_make integration/web/down
