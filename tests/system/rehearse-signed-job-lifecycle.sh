#!/bin/sh
set -eu

case "${1:-job}" in
  job)
    browser_test=tests/e2e/signed-job-lifecycle.test.mjs
    browser_overlay=tests.signed-job-browser.yml
    ;;
  upload)
    browser_test=tests/e2e/signed-upload-lifecycle.test.mjs
    browser_overlay=tests.signed-upload-browser.yml
    ;;
  nmrpeak)
    browser_test=tests/e2e/signed-nmrpeak-provider-failure.test.mjs
    browser_overlay=tests.signed-nmrpeak-browser.yml
    ;;
  *) printf '%s\n' "Lifecycle proof must select job, upload, or nmrpeak." >&2; exit 2 ;;
esac

repo_root="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
api_source="${NMR_API_REPO:-$repo_root/../nmr-api-v1}"
# Qualify the GUI against the published API line, even when the sibling
# checkout contains unrelated local work. Callers may pin another revision.
api_revision="${NMR_API_TEST_REVISION:-origin/main}"
docker_context="${NMR_DOCKER_CONTEXT:-$(docker context show)}"
# The GUI image lock may project the selected endpoint through DOCKER_HOST.
# The API integration lane intentionally accepts only its named context.
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS_VERIFY DOCKER_CERT_PATH
production_changes="$(git -C "$repo_root" status --porcelain -- \
  app api-contract docker/containers/shared docker/containers/web)"
if [ -n "$production_changes" ]; then
  printf '%s\n' "The signed lifecycle requires committed GUI production inputs:" >&2
  printf '%s\n' "$production_changes" >&2
  exit 2
fi
gui_commit="$(git -C "$repo_root" rev-parse --verify HEAD)"
api_commit="$(git -C "$api_source" rev-parse --verify "${api_revision}^{commit}")"
printf '%s\n' "Qualifying GUI $gui_commit against API $api_commit"
temporary="$(mktemp -d)"
api_repo="$temporary/api"
tls_dir="$temporary/tls"
credential_fixture_dir="$temporary/browser-credentials"
smoke_directory="$temporary/nmrpeak-smoke"
run_id="$(basename "$temporary" | tr '[:upper:].' '[:lower:]-')-$$"
network="nmr-gui-signed-lifecycle-$run_id"
api_project="nmr-gui-signed-lifecycle-api-$run_id"
browser_project="nmr-gui-signed-lifecycle-browser-$run_id"
authority="nmr-lifecycle.test:8443"
origin="https://$authority"
status=0
network_created=0
api_cleanup_required=0
browser_cleanup_required=0

api_make() {
  NMR_DOCKER_CONTEXT="$docker_context" \
  NMR_TOPOLOGY=dev-local \
  NMR_API_EDGE_NETWORK="$network" \
  NMR_API_EDGE_TRAEFIK_IPV4="$proxy_ipv4" \
  NMR_API_CANONICAL_AUTHORITY="$authority" \
  NMR_API_PROVIDER_INGRESS=enabled \
  make --no-print-directory -C "$api_repo" "$@"
}

api_tools() {
  NMR_API_CHECKOUT_ID="$api_repo" \
  NMR_API_DEV_IMAGE_REF="${api_project}-runtime:local" \
  docker --context "$docker_context" compose -p "$api_project" \
    -f "$api_repo/compose/dev.shared.yml" \
    -f "$api_repo/compose/dev-local.lifecycle.yml" "$@"
}

lifecycle_compose() {
  NMR_SIGNED_JOB_LIFECYCLE_NETWORK="$network" \
  NMR_SIGNED_JOB_LIFECYCLE_ORIGIN="$origin" \
  NMR_SIGNED_JOB_LIFECYCLE_PROXY_IPV4="$proxy_ipv4" \
  NMR_SIGNED_JOB_LIFECYCLE_CERTIFICATE="$tls_dir/tls.crt" \
  NMR_SIGNED_JOB_LIFECYCLE_PRIVATE_KEY="$tls_dir/tls.key" \
  NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL="$credential_fixture_dir/user-signing.private.json" \
  NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL="$credential_fixture_dir/provider-signing.private.json" \
  NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE="$api_repo/nmr_api/discovery_examples/sign_request.js" \
  NMR_SIGNED_NMRPEAK_SMOKE_DIRECTORY="$smoke_directory" \
  DOCKER_BASE_IMAGE_PLAYWRIGHT="$DOCKER_BASE_IMAGE_PLAYWRIGHT" \
  BROWSER_TESTS_IMAGE="$BROWSER_TESTS_IMAGE" \
  NPM_DEPS_IMAGE="$NPM_DEPS_IMAGE" \
  WEB_IMAGE="$WEB_IMAGE" \
  docker --context "$docker_context" compose -p "$browser_project" \
    -f "$repo_root/docker/compose/tests.signed-job-lifecycle.yml" \
    -f "$repo_root/docker/compose/$browser_overlay" "$@"
}

cleanup() {
  body_status="$?"
  trap - EXIT INT TERM
  if [ "$body_status" -ne 0 ] && [ "$browser_cleanup_required" -eq 1 ]; then
    lifecycle_compose logs gateway web >&2 || true
  fi
  if [ "$browser_cleanup_required" -eq 1 ]; then
    lifecycle_compose down --remove-orphans >/dev/null 2>&1 || status=1
  fi
  if [ "$api_cleanup_required" -eq 1 ]; then
    api_make integration/dev-local/down >/dev/null 2>&1 || status=1
    docker --context "$docker_context" image rm "${api_project}-runtime:local" \
      >/dev/null 2>&1 || status=1
  fi
  if [ "$network_created" -eq 1 ]; then
    docker --context "$docker_context" network rm "$network" \
      >/dev/null 2>&1 || status=1
  fi
  rm -rf "$temporary" || status=1
  if [ "$status" -ne 0 ]; then
    printf '%s\n' "Signed lifecycle cleanup did not complete." >&2
  fi
  if [ "$body_status" -ne 0 ]; then
    exit "$body_status"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir -p "$api_repo" "$tls_dir" "$credential_fixture_dir"
if [ "${1:-job}" = nmrpeak ]; then
  : "${NMRPEAK_PROVIDER_IMAGE:?NMRPEAK_PROVIDER_IMAGE must name a committed provider image}"
  nmrpeak_repo="${NMRPEAK_REPO:?NMRPEAK_REPO must name the committed source checkout}"
  nmrpeak_revision="$(git -C "$nmrpeak_repo" rev-parse --verify HEAD)"
  image_input_id="$(docker --context "$docker_context" image inspect "$NMRPEAK_PROVIDER_IMAGE" --format '{{index .Config.Labels "io.numpde.nmrpeak.image.input-id"}}')"
  image_contract="$(docker --context "$docker_context" image inspect "$NMRPEAK_PROVIDER_IMAGE" --format '{{index .Config.Labels "io.numpde.nmrpeak.provider.contract-id"}}')"
  mkdir "$temporary/nmrpeak-provider-inputs"
  current_input_id="$(PYTHONPATH="$nmrpeak_repo" /usr/bin/python3 -c \
    'from pathlib import Path; from repository_checks.nmrpeak_image_inputs import materialize_image_context; import sys; print(materialize_image_context(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), "provider"))' \
    "$nmrpeak_repo" "$nmrpeak_revision" "$temporary/nmrpeak-provider-inputs")"
  if [ "$image_input_id" != "$current_input_id" ] || [ "$image_contract" != nmr.provider.http.v1 ]; then
    printf '%s\n' "The NMRPeak provider image does not match the committed provider inputs and contract." >&2
    exit 2
  fi
  mkdir -m 0777 "$smoke_directory"
fi
git -C "$api_source" archive "$api_commit" | tar -x -C "$api_repo"
git -C "$api_repo" init --quiet --initial-branch=main
git -C "$api_repo" add -- .
git -C "$api_repo" \
  -c user.name=nmr-gui-signed-lifecycle \
  -c user.email=nmr-gui-signed-lifecycle@example.invalid \
  commit --quiet -m 'Archive signed lifecycle API fixture'
# The API integration lane correctly binds dev-local to its declared edge
# network. This disposable source projection gives that same lane a unique
# network identity without changing API runtime or contract source.
replace_exact_occurrences() {
  file="$1"
  old="$2"
  new="$3"
  expected="$4"
  actual="$(grep -F -o "$old" "$file" | wc -l | tr -d ' ')"
  if [ "$actual" -ne "$expected" ]; then
    printf '%s\n' \
      "Expected $expected occurrences of '$old' in $file; found $actual." >&2
    exit 2
  fi
  sed -i "s|$old|$new|g" "$file"
}
replace_exact_occurrences "$api_repo/integration/nmr_edge.v1.json" \
  nmr_api_edge_dev_local "$network" 1
replace_exact_occurrences "$api_repo/Makefile" \
  nmr_api_edge_dev_local "$network" 1
replace_exact_occurrences "$api_repo/Makefile" \
  nmr-api-v1-dev-local "$api_project" 2
if [ "$(git -C "$api_repo" diff --name-only)" != "$(printf '%s\n' Makefile integration/nmr_edge.v1.json)" ]; then
  printf '%s\n' "Disposable API adaptation changed an unexpected file." >&2
  exit 2
fi
git -C "$api_repo" add -- Makefile integration/nmr_edge.v1.json
git -C "$api_repo" \
  -c user.name=nmr-gui-signed-lifecycle \
  -c user.email=nmr-gui-signed-lifecycle@example.invalid \
  commit --quiet -m 'Isolate signed lifecycle API fixture'

cmp "$repo_root/api-contract/nmr_api_public.v1.json" \
  "$api_repo/nmr_api/public/openapi/openapi.v1.json"
cmp "$repo_root/api-contract/user_private_signing.v1.schema.json" \
  "$api_repo/nmr_api/security/user_private_signing_schema/user_private_signing.v1.schema.json"

docker --context "$docker_context" network create "$network" >/dev/null
network_created=1
gateway="$(docker --context "$docker_context" network inspect \
  --format '{{(index .IPAM.Config 0).Gateway}}' "$network")"
proxy_ipv4="${gateway%.*}.10"

openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout "$tls_dir/tls.key" \
  -out "$tls_dir/tls.crt" \
  -days 1 \
  -subj '/CN=nmr-lifecycle.test' \
  -addext 'subjectAltName=DNS:nmr-lifecycle.test' >/dev/null 2>&1
chmod 0644 "$tls_dir/tls.key" "$tls_dir/tls.crt"

api_make integration/dev-local/check
browser_cleanup_required=1
lifecycle_compose up --detach --no-build --wait --wait-timeout 60 gateway
api_cleanup_required=1
api_make integration/dev-local/up
if [ "${1:-job}" = nmrpeak ]; then
  # The demo account starts with only the HF entitlement. Grant CHF only in
  # this disposable API database through its existing authority operation.
  api_tools run --rm --no-deps -T tools shell -c '
from django.utils import timezone
from nmr_api.operations.project_analysis_entitlement_grant import (
    ProjectAnalysisEntitlementGrantCommand,
    ProjectAnalysisEntitlementGrantService,
)
result = ProjectAnalysisEntitlementGrantService(now=timezone.now, using="default").grant(
    ProjectAnalysisEntitlementGrantCommand(
        project_ref="project:user-demo", analysis_kind_ref="mol_from_1h_13c_formula"
    )
)
assert result.outcome.value in {"enabled", "already_enabled"}
'
fi
install -m 0444 \
  "$api_repo/secrets/dev-local/users/demo/signing.private.json" \
  "$credential_fixture_dir/user-signing.private.json"
if [ "$browser_overlay" = tests.signed-job-browser.yml ] || [ "$browser_overlay" = tests.signed-nmrpeak-browser.yml ]; then
  install -m 0444 \
    "$api_repo/secrets/dev-local/providers/dev/signing.private.json" \
    "$credential_fixture_dir/provider-signing.private.json"
fi

lifecycle_compose build browser
if [ "${1:-job}" = nmrpeak ]; then
  lifecycle_compose run --rm --no-deps -e NMR_SIGNED_NMRPEAK_SMOKE_PHASE=setup browser "$browser_test"
  docker --context "$docker_context" run --rm --network "$network" \
    --user 65532:65532 --read-only --cap-drop ALL \
    --security-opt no-new-privileges:true \
    --mount "type=bind,src=$smoke_directory,dst=/run/nmrpeak-smoke" \
    --mount "type=bind,src=$credential_fixture_dir/provider-signing.private.json,dst=/run/nmrpeak-smoke/provider-signing.private.json,readonly" \
    --mount "type=bind,src=$tls_dir/tls.crt,dst=/run/nmrpeak-smoke/tls.crt,readonly" \
    --mount "type=bind,src=$repo_root/tests/system/nmrpeak-provider-failure-smoke.py,dst=/run/nmrpeak-smoke.py,readonly" \
    --entrypoint python "$NMRPEAK_PROVIDER_IMAGE" -P /run/nmrpeak-smoke.py
  lifecycle_compose run --rm --no-deps -e NMR_SIGNED_NMRPEAK_SMOKE_PHASE=verify browser "$browser_test"
else
  lifecycle_compose run --rm --no-deps browser "$browser_test"
fi
