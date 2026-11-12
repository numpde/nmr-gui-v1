#!/bin/sh
set -eu

api_only=0
case "${1:-job}" in
  api) api_only=1 ;;
  job)
    browser_test=tests/e2e/signed-job-lifecycle.test.mjs
    browser_overlay=tests.signed-job-browser.yml
    ;;
  invitations)
    browser_test=tests/e2e/signed-invitation-projects.test.mjs
    browser_overlay=tests.signed-invitation-browser.yml
    ;;
  upload)
    browser_test=tests/e2e/signed-upload-lifecycle.test.mjs
    browser_overlay=tests.signed-upload-browser.yml
    ;;
  *) printf '%s\n' "Lifecycle proof must select api, job, upload, or invitations." >&2; exit 2 ;;
esac

repo_root="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
docker_context="${DOCKER_CONTEXT:-${NMR_GUI_DOCKER_CONTEXT_NAME:?Selected context name is missing}}"
selected_docker_host="${DOCKER_HOST:?A pinned Docker endpoint is required}"
: "${NMR_GUI_DOCKER_ENDPOINT_ID:?A pinned Docker endpoint identity is required}"
# The GUI image lock may project the selected endpoint through DOCKER_HOST.
# The API integration lane intentionally accepts only its named context.
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS_VERIFY DOCKER_CERT_PATH
production_changes="$(git -C "$repo_root" status --porcelain -- \
  app api-contract docker/containers/shared docker/containers/web)"
if [ "$api_only" -eq 0 ] && [ -n "$production_changes" ]; then
  printf '%s\n' "The signed lifecycle requires committed GUI production inputs:" >&2
  printf '%s\n' "$production_changes" >&2
  exit 2
fi
gui_commit="$(git -C "$repo_root" rev-parse --verify HEAD)"
temporary=
oneoff_receipts=
api_helper_receipts=
selected_docker_id=
api_contract_admitted=0
authority="nmr.localhost:8443"
origin="https://$authority"
status=0
network_create_attempted=0
network_id=
api_cleanup_required=0
api_worktree=
browser_cleanup_required=0

api_make() {
  DOCKER_CONTEXT="$docker_context" \
  NMR_API_EXPECTED_DOCKER_ENDPOINT="$selected_docker_host" \
  NMR_API_EXPECTED_DOCKER_ID="$selected_docker_id" \
  NMR_API_HELPER_RECEIPTS_DIR="$api_helper_receipts" \
  make --no-print-directory -C "$api_repo" "$@"
}

api_retired() {
  api_status="$(DOCKER_CONTEXT="$docker_context" \
    NMR_API_EXPECTED_DOCKER_ENDPOINT="$selected_docker_host" \
    NMR_API_EXPECTED_DOCKER_ID="$selected_docker_id" \
    NMR_API_HELPER_RECEIPTS_DIR="$api_helper_receipts" \
    bash "$api_repo/tools/dkr" --coordinator-status)" || return 1
  printf '%s\n' "$api_status" | python3 -I -B -c '
import json, sys
try:
    status = json.load(sys.stdin)
    assert status == {"contract": "nmr.api.coordinator.v1", "state": "retired", "receipts": 0}
    assert type(status["receipts"]) is int
except (ValueError, AssertionError):
    sys.exit(1)
'
}

api_manifest() {
  DOCKER_HOST="$selected_docker_host" TMPDIR="$oneoff_receipts" \
    python3 -I -B "$repo_root/tests/system/disposable-api-compose.py" \
      "$temporary/api/manifest.json" "$@"
}

api_tools() {
  api_manifest compose "$@"
}

lifecycle_compose() {
  if [ "$api_only" -eq 1 ]; then
    NMR_SIGNED_JOB_LIFECYCLE_NETWORK="$network" \
    NMR_SIGNED_JOB_LIFECYCLE_CERTIFICATE="$tls_dir/tls.crt" \
    NMR_SIGNED_JOB_LIFECYCLE_PRIVATE_KEY="$tls_dir/tls.key" \
    DOCKER_HOST="$selected_docker_host" TMPDIR="$oneoff_receipts" \
      bash "$repo_root/docker/operations/owned-compose.sh" -p "$browser_project" \
        -f "$repo_root/docker/compose/dev.disposable-api.yml" "$@"
    return
  fi
  NMR_SIGNED_JOB_LIFECYCLE_NETWORK="$network" \
  NMR_SIGNED_JOB_LIFECYCLE_ORIGIN="$origin" \
  NMR_SIGNED_JOB_LIFECYCLE_CERTIFICATE="$tls_dir/tls.crt" \
  NMR_SIGNED_JOB_LIFECYCLE_PRIVATE_KEY="$tls_dir/tls.key" \
  NMR_SIGNED_JOB_LIFECYCLE_INVITATION="$credential_fixture_dir/user-invitation.txt" \
  NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL="$credential_fixture_dir/user-signing.private.json" \
  NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL="$credential_fixture_dir/provider-signing.private.json" \
  NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE="$api_repo/nmr_api/discovery_examples/sign_request.js" \
  DOCKER_BASE_IMAGE_PLAYWRIGHT="$DOCKER_BASE_IMAGE_PLAYWRIGHT" \
  BROWSER_TESTS_IMAGE="$BROWSER_TESTS_IMAGE" \
  NPM_DEPS_IMAGE="$NPM_DEPS_IMAGE" \
  WEB_IMAGE="$WEB_IMAGE" \
  DOCKER_HOST="$selected_docker_host" TMPDIR="$oneoff_receipts" \
  bash "$repo_root/docker/operations/owned-compose.sh" -p "$browser_project" \
    -f "$repo_root/docker/compose/tests.signed-job-lifecycle.yml" \
    -f "$repo_root/docker/compose/$browser_overlay" "$@"
}

cleanup() {
  body_status="$?"
  trap - EXIT
  trap '' INT TERM
  retired=1
  if [ -n "$oneoff_receipts" ] && { ! outstanding_receipt="$(find "$oneoff_receipts" -mindepth 1 -print -quit)" || [ -n "$outstanding_receipt" ]; }; then
    printf '%s\n' "Signed lifecycle one-off retirement is unconfirmed: $oneoff_receipts" >&2
    retired=0
  fi
  if [ "$api_contract_admitted" -eq 1 ] && ! api_retired; then
    printf '%s\n' "API helper retirement is unconfirmed: $api_helper_receipts" >&2
    retired=0
  fi
  if [ "$body_status" -ne 0 ] && [ "$body_status" -ne 130 ] && [ "$body_status" -ne 143 ] && [ "$browser_cleanup_required" -eq 1 ]; then
    if [ "$api_only" -eq 1 ]; then
      lifecycle_compose logs --tail 80 gateway >&2 || true
    else
      lifecycle_compose logs gateway web >&2 || true
    fi
    if [ "$api_cleanup_required" -eq 1 ]; then api_manifest compose logs --tail 80 public-api provider-api >&2 || true; fi
  fi
  if [ "$retired" -eq 1 ] && [ "$browser_cleanup_required" -eq 1 ]; then
    lifecycle_compose down --remove-orphans >/dev/null 2>&1 || retired=0
    DOCKER_HOST="$selected_docker_host" bash "$repo_root/docker/operations/assert-compose-project-retired.sh" "$browser_project" || retired=0
  fi
  if [ "$retired" -eq 1 ] && [ "$api_cleanup_required" -eq 1 ]; then
    api_manifest compose stop >/dev/null 2>&1 || retired=0
    if [ "$retired" -eq 1 ]; then api_manifest dispose >/dev/null 2>&1 || retired=0; fi
    if [ "$retired" -eq 1 ]; then api_manifest compose down --volumes --remove-orphans >/dev/null 2>&1 || retired=0; fi
    if ! api_retired; then
      printf '%s\n' "API helper retirement is unconfirmed: $api_helper_receipts" >&2
      retired=0
    fi
    DOCKER_HOST="$selected_docker_host" bash "$repo_root/docker/operations/assert-compose-project-retired.sh" "$api_project" || retired=0
  fi
  if [ "$retired" -eq 1 ] && [ "$network_create_attempted" -eq 1 ]; then
    current_network_id="$(DOCKER_HOST="$selected_docker_host" docker network inspect "$network" --format '{{.Id}}')" || retired=0
    if [ "$retired" -eq 1 ] && [ -n "$network_id" ] && [ "$current_network_id" = "$network_id" ]; then
      DOCKER_HOST="$selected_docker_host" docker network rm "$network_id" >/dev/null 2>&1 || retired=0
    else
      retired=0
    fi
  fi
  if [ "$retired" -eq 1 ]; then
    if [ -n "${api_worktree:-}" ]; then
      # A failed add may never register the reserved path. Consult Git before
      # removing it; an unreadable registry leaves recovery evidence intact.
      if worktrees="$(git -C "$candidate_repository" worktree list --porcelain)"; then
        if printf '%s\n' "$worktrees" | grep -Fxq "worktree $api_worktree"; then
          git -C "$candidate_repository" worktree remove --force "$api_worktree" || status=1
        fi
      else
        status=1
      fi
    fi
    if [ "$status" -eq 0 ] && [ -n "$temporary" ]; then rm -rf "$temporary" || status=1; fi
  else
    status=1
    printf '%s\n' "Signed lifecycle workspace retained because teardown is unconfirmed: $temporary" >&2
  fi
  if [ "$status" -ne 0 ]; then
    printf '%s\n' "Signed lifecycle cleanup did not complete. Workspace: $temporary" >&2
  fi
  if [ "$body_status" -ne 0 ]; then
    exit "$body_status"
  fi
  exit "$status"
}
trap cleanup EXIT
allocating=0
pending_signal=0
handle_signal() {
  pending_signal="$1"
  if [ "$allocating" -eq 0 ]; then exit "$pending_signal"; fi
}
trap 'handle_signal 130' INT
trap 'handle_signal 143' TERM
allocating=1
temporary="$(trap '' INT TERM; mktemp -d)"
allocating=0
if [ "$pending_signal" -ne 0 ]; then exit "$pending_signal"; fi

api_repo="$repo_root/upstream/nmr-api"
tls_dir="$temporary/tls"
credential_fixture_dir="$temporary/browser-credentials"
mkdir -m 700 "$temporary/one-off-receipts" "$temporary/api-helper-receipts"
oneoff_receipts="$temporary/one-off-receipts"
api_helper_receipts="$temporary/api-helper-receipts"
run_id="$(basename "$temporary" | tr '[:upper:].' '[:lower:]-')-$$"
network="nmr-gui-signed-lifecycle-$run_id"
api_project="nmr-gui-signed-lifecycle-api-$run_id"
browser_project="nmr-gui-signed-lifecycle-browser-$run_id"

mkdir -p "$tls_dir" "$credential_fixture_dir"
if [ -n "${NMR_API_CANDIDATE_REVISION:-}" ]; then
  candidate_repository="${NMR_API_CANDIDATE_REPOSITORY:?Candidate API repository is required}"
  api_commit="$(git -C "$candidate_repository" rev-parse --verify --end-of-options "$NMR_API_CANDIDATE_REVISION^{commit}")"
  if [ "$(git -C "$candidate_repository" rev-parse HEAD)" = "$api_commit" ] && \
    [ -z "$(git -C "$candidate_repository" status --porcelain)" ]; then
    api_repo="$(CDPATH= cd -- "$candidate_repository" && pwd)"
  else
    api_worktree="$temporary/api-source"
    git -C "$candidate_repository" worktree add --quiet --detach "$api_worktree" "$api_commit"
    # Reuse only prepared public wheels. The API build validates them against
    # this candidate's locks; source and private deployment state stay separate.
    if [ -d "$candidate_repository/.cache/dependency-wheels/runtime" ]; then
      mkdir -p "$api_worktree/.cache/dependency-wheels"
      cp -a "$candidate_repository/.cache/dependency-wheels/runtime" "$api_worktree/.cache/dependency-wheels/runtime"
    fi
    api_repo="$api_worktree"
  fi
  api_commit="$(python3 -I -B "$repo_root/docker/operations/api-source.py" candidate --repository "$api_repo" --revision "$api_commit")"
  api_input=candidate
else
  api_commit="$(python3 -I -B "$repo_root/docker/operations/api-source.py" check)"
  api_input=submodule
fi
selected_docker_id="$(DOCKER_HOST="$selected_docker_host" docker info --format '{{.ID}}')"
api_contract_admitted=1
printf '%s\n' "GUI checkout $gui_commit; upstream API $api_input $api_commit"
api_make run/build
api_image="$(DOCKER_HOST="$selected_docker_host" docker image inspect "nmr-api-v1/run-api:git-$(printf '%s' "$api_commit" | cut -c1-12)" --format '{{.Id}}')"
image_revision="$(DOCKER_HOST="$selected_docker_host" docker image inspect "$api_image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')"
if [ "$image_revision" != "$api_commit" ]; then
  printf '%s\n' "API image $api_image identifies revision $image_revision; expected $api_commit. Rebuild the selected API before running the lifecycle." >&2
  exit 2
fi
printf '%s\n' "Selected API runtime image $api_image from commit $api_commit"
postgres_image="$(sed -n 's/^  \(docker.io\/library\/postgres:[^ ]*\)$/\1/p' "$api_repo/compose/run.shared.yml")"
postgres_image="$(DOCKER_HOST="$selected_docker_host" docker image inspect "$postgres_image" --format '{{.Id}}')"
host_bind_user="$(DOCKER_CONTEXT="$docker_context" NMR_API_DOCKER_ENDPOINT="$selected_docker_host" \
 NMR_API_EXPECTED_DOCKER_ENDPOINT="$selected_docker_host" NMR_API_EXPECTED_DOCKER_ID="$selected_docker_id" \
 NMR_API_HELPER_RECEIPTS_DIR="$api_helper_receipts" bash "$api_repo/tools/host/dkr" --probe \
 --endpoint "$selected_docker_host" --image "$api_image")"

network_create_attempted=1
network_id="$(DOCKER_HOST="$selected_docker_host" docker network create "$network")"

openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout "$tls_dir/tls.key" \
  -out "$tls_dir/tls.crt" \
  -days 1 \
  -subj '/CN=nmr.localhost' \
  -addext 'subjectAltName=DNS:nmr.localhost' >/dev/null 2>&1
chmod 0644 "$tls_dir/tls.key" "$tls_dir/tls.crt"

browser_cleanup_required=1
lifecycle_compose up --detach --no-build --wait --wait-timeout 60 gateway
gateway_container="$(lifecycle_compose ps --quiet gateway)"
proxy_ipv4="$(DOCKER_HOST="$selected_docker_host" docker container inspect \
  --format "{{(index .NetworkSettings.Networks \"$network\").IPAddress}}" \
  "$gateway_container")"
python3 -I -B "$api_repo/tools/host/disposable_api.py" \
  --run-root "$temporary" --project "$api_project" --run-id "$run_id" \
  --api-network "$network" --traefik-ip "$proxy_ipv4" \
  --api-image "$api_image" --postgres-image "$postgres_image" \
  --host-bind-user "$host_bind_user" >"$temporary/api-manifest.json"
api_cleanup_required=1
api_manifest setup
if [ "$api_only" -eq 1 ]; then
  printf '%s\n' \
    "Disposable API ready: $origin/v1/" \
    "TLS certificate: $tls_dir/tls.crt" \
    "Client credentials: $temporary/api/actors/users/acceptance-client" \
    "Provider credentials: $temporary/api/actors/providers" \
    'Listening on 127.0.0.1:8443. Stop with Ctrl-C to remove this disposable environment.'
  # Wait in the shell so signals reach the existing cleanup owner promptly.
  while :; do sleep 1 & wait "$!"; done
fi
# Scenario data is created through API tools; deployment setup stays API-owned.
api_tools run --rm --no-deps -T actor-issuer nmr_api.entrypoints.user_credential_artifacts \
  --profile dev-local --user-id demo --users-dir /actors/users
api_tools run --rm --no-deps -T tools provision_user_registration --profile dev-local \
  --user-id demo --registration /actors/users/demo/registration.json
if [ "${1:-job}" = invitations ]; then
  (
    umask 077
    api_tools run --rm --no-deps -T -e NMR_API_CANONICAL_AUTHORITY="$authority" tools shell --verbosity=0 \
      -c "$(cat "$repo_root/tests/system/invitation-project-cases.py")" >"$credential_fixture_dir/user-invitation.txt"
  )
else
# Exercise the generic key issuance used by invitations, independently of the
# legacy development seed that creates the demo account and Project.
(
  umask 077
  api_tools run --rm --no-deps -T -e NMR_API_CANONICAL_AUTHORITY="$authority" tools shell --verbosity=0 -c '
import json
import os
import secrets
import sys
from datetime import timedelta
from django.conf import settings
from django.utils import timezone
from nmr_api.operations.user_create import UserCredentialStoragePolicy
from nmr_api.operations.user_credential_issue import UserCredentialIssueCommand, UserCredentialIssueService
from nmr_api.operations.user_credential_invitation import UserCredentialInvitationService
from nmr_api.security.default_authority_policy import current_default_authority_policy
from nmr_api.security.user_credential_identity import UserCredentialIdentity
from nmr_api.user_credential_admission_policy import UserCredentialAdmissionPolicy
identity = UserCredentialIdentity(secrets.token_bytes(32), timezone.now() + timedelta(hours=1))
service = UserCredentialIssueService(
    now=timezone.now, profile=settings.NMR_API_USER_CREDENTIAL_PROFILE, using="default",
    storage_policy=UserCredentialStoragePolicy.load(),
    admission_policy=UserCredentialAdmissionPolicy.load(settings),
)
command = UserCredentialIssueCommand(
    principal_ref="principal:user:demo", credential_ref=identity.credential_ref,
    identity=identity, credential_actions=current_default_authority_policy().credential_actions,
)
invitation_service = UserCredentialInvitationService(
    now=timezone.now, profile=settings.NMR_API_USER_CREDENTIAL_PROFILE, using="default",
    audience=os.environ["NMR_API_CANONICAL_AUTHORITY"],
    storage_policy=UserCredentialStoragePolicy.load(),
    admission_policy=UserCredentialAdmissionPolicy.load(settings),
    invitation_policy=settings.NMR_API_INVITATION_POLICY,
)
invitation = invitation_service.create_issuance(command)
result = service.issue(command)
json.dump({"document": result.canonical_private_credential.decode("utf-8"), "token": invitation.secret}, sys.stdout)
' >"$credential_fixture_dir/issued-invitation.json"
  python3 - "$credential_fixture_dir" <<'PYFIXTURE'
import json
from pathlib import Path
import sys
root = Path(sys.argv[1])
issued = json.loads((root / "issued-invitation.json").read_text())
(root / "user-signing.private.json").write_text(issued["document"])
(root / "user-invitation.txt").write_text(issued["token"])
(root / "issued-invitation.json").unlink()
PYFIXTURE
)
fi
chmod 0444 "$credential_fixture_dir/user-invitation.txt"
if [ "${1:-job}" != invitations ]; then
  chmod 0444 "$credential_fixture_dir/user-signing.private.json"
fi
if [ "$browser_overlay" = tests.signed-job-browser.yml ]; then
  install -m 0444 \
    "$temporary/api/actors/providers/dev/signing.private.json" \
    "$credential_fixture_dir/provider-signing.private.json"
fi

lifecycle_compose build browser
lifecycle_compose run --rm --no-deps browser "$browser_test"

if [ "${1:-job}" = invitations ]; then
  api_tools run --rm --no-deps -T tools shell --verbosity=0 -c '
from nmr_api.security.persistence.models import Principal, Project, ProjectMembership
assert ProjectMembership.objects.filter(principal__ref="principal:user:native-create", project__ref="project:user-native-create", role="owner").exists()
assert ProjectMembership.objects.filter(principal__ref="principal:user:native-join", project__ref="project:user-demo", role="viewer").exists()
assert not Project.objects.filter(ref="project:user-native-join").exists()
assert not Principal.objects.filter(ref="principal:user:native-revoked").exists()
assert not ProjectMembership.objects.filter(principal__ref="principal:user:native-revoked").exists()
print("Native Project invitation effects verified: owner creation, viewer membership, no extra join Project, no revoked-invitation account or grant.")
'
fi
