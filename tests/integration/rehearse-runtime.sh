#!/bin/sh
set -eu

repo_root="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
cd "$repo_root"

context="${DOCKER_CONTEXT:?Set DOCKER_CONTEXT to a local context}"
nonce_path="$(mktemp)"
run_nonce="$(printf '%s' "${nonce_path##*.}" | tr '[:upper:]' '[:lower:]')"
rm -f "$nonce_path"
suffix="$$-$run_nonce"
network="nmr-gui-rehearsal-$suffix"
dev_local_project="nmr-gui-rehearsal-dev-local-$suffix"
dev_project="nmr-gui-rehearsal-dev-$suffix"
web_project="nmr-gui-rehearsal-web-$suffix"
solo_project="nmr-gui-rehearsal-solo-$suffix"
origin="https://api.example.test"
host_tools_python="$repo_root/.make/host-tools/bin/python"
rehearsal_workspace=""
api_repo=""
foreign_container=""
foreign_volume=""
foreign_admitted_tag=""
candidate_admitted_tag=""
publication_fixture_container=""
stale_admitted_image=""
malformed_admitted_image=""
foreign_error=""
npm_deps_fixture_container=""
obsolete_npm_deps_image=""
npm_deps_fixture_alias=""
orphan_npm_deps_candidate=""
malformed_npm_deps_candidate=""
foreground_up_pid=""
foreground_up_log=""
cleanup_plan=""

run_make() {
  DOCKER_CONTEXT="$context" \
    NMR_API_ORIGIN="$origin" \
    NMR_GUI_EDGE_NETWORK="$network" \
    NMR_GUI_DEV_HOST_PORT=0 \
    make --no-print-directory \
      HOST_TOOLS_PYTHON="$host_tools_python" \
      DEV_COMPOSE_PROJECT="$dev_project" \
      DEV_LOCAL_COMPOSE_PROJECT="$dev_local_project" \
      DEV_SOLO_COMPOSE_PROJECT="$solo_project" \
      WEB_COMPOSE_PROJECT="$web_project" \
      "$@"
}

# The explicit rehearsal owns this preview file and removes it on every exit.
run_cleanup() {
  cleanup_plan="$(mktemp)"
  cleanup_result=0
  if run_make --silent cleanup/images/preview > "$cleanup_plan"; then
    run_make --silent cleanup/images/apply "CLEANUP_PLAN=$cleanup_plan" || cleanup_result=$?
  else
    cleanup_result=$?
  fi
  rm -f -- "$cleanup_plan"
  cleanup_plan=""
  return "$cleanup_result"
}

assert_admission_left_no_daemon_state() {
  for project in "$dev_local_project" "$dev_project" "$web_project"; do
    containers="$(DOCKER_CONTEXT="$context" docker ps --all --quiet \
      --filter "label=com.docker.compose.project=$project")"
    if [ -n "$containers" ]; then
      printf '%s\n' "Admission created containers for $project." >&2
      exit 1
    fi
  done
  if DOCKER_CONTEXT="$context" docker network inspect "$network" >/dev/null 2>&1; then
    printf '%s\n' 'Admission created the coordinator-owned edge network.' >&2
    exit 1
  fi
}

cleanup() {
  body_status="$?"
  cleanup_status=0
  trap - EXIT INT TERM
  if [ -n "$foreground_up_pid" ] && kill -0 "$foreground_up_pid" >/dev/null 2>&1; then
    kill "$foreground_up_pid" >/dev/null 2>&1 || cleanup_status=1
    wait "$foreground_up_pid" >/dev/null 2>&1 || true
  fi
  foreground_up_pid=""
  if [ -n "$foreground_up_log" ]; then
    rm -f "$foreground_up_log" || cleanup_status=1
  fi
  foreground_up_log=""
  if [ -n "$cleanup_plan" ]; then rm -f -- "$cleanup_plan" || cleanup_status=1; fi
  run_make integration/dev-local/down >/dev/null 2>&1 || cleanup_status=1
  run_make integration/dev/down >/dev/null 2>&1 || cleanup_status=1
  run_make integration/web/down >/dev/null 2>&1 || cleanup_status=1
  run_make dev/solo/down >/dev/null 2>&1 || cleanup_status=1
  if [ -n "$foreign_container" ]; then
    DOCKER_CONTEXT="$context" docker rm --force "$foreign_container" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$foreign_volume" ]; then
    DOCKER_CONTEXT="$context" docker volume rm --force "$foreign_volume" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$foreign_admitted_tag" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$foreign_admitted_tag" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$candidate_admitted_tag" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$candidate_admitted_tag" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$publication_fixture_container" ]; then
    DOCKER_CONTEXT="$context" docker rm --force "$publication_fixture_container" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$stale_admitted_image" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$stale_admitted_image" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$malformed_admitted_image" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$malformed_admitted_image" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$npm_deps_fixture_container" ]; then
    DOCKER_CONTEXT="$context" docker rm --force "$npm_deps_fixture_container" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$obsolete_npm_deps_image" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$obsolete_npm_deps_image" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$npm_deps_fixture_alias" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$npm_deps_fixture_alias" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$orphan_npm_deps_candidate" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$orphan_npm_deps_candidate" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$malformed_npm_deps_candidate" ]; then
    DOCKER_CONTEXT="$context" docker image rm --no-prune "$malformed_npm_deps_candidate" >/dev/null 2>&1 || cleanup_status=1
  fi
  if [ -n "$foreign_error" ]; then
    rm -f "$foreign_error" || cleanup_status=1
  fi
  if DOCKER_CONTEXT="$context" docker network inspect "$network" >/dev/null 2>&1; then
    DOCKER_CONTEXT="$context" docker network rm "$network" >/dev/null 2>&1 || cleanup_status=1
  fi
  for project in "$dev_local_project" "$dev_project" "$web_project" "$solo_project"; do
    containers="$(DOCKER_CONTEXT="$context" docker ps --all --quiet \
      --filter "label=com.docker.compose.project=$project")" || cleanup_status=1
    [ -z "$containers" ] || cleanup_status=1
  done
  if DOCKER_CONTEXT="$context" docker network inspect "$network" >/dev/null 2>&1; then
    cleanup_status=1
  fi
  if [ "$cleanup_status" -eq 0 ] && [ -n "$rehearsal_workspace" ]; then
    rm -rf "$rehearsal_workspace" || cleanup_status=1
  fi
  if [ "$cleanup_status" -ne 0 ] && [ -n "$rehearsal_workspace" ]; then
    printf '%s\n' "Runtime rehearsal workspace retained: $rehearsal_workspace" >&2
  fi
  if [ "$cleanup_status" -ne 0 ]; then
    printf '%s\n' 'Runtime rehearsal cleanup failed.' >&2
    if [ "$body_status" -eq 0 ]; then
      exit "$cleanup_status"
    fi
  fi
  if [ "$body_status" -ne 0 ]; then
    exit "$body_status"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# The rehearsal stages synthetic contract pins only inside its private clone.
# Operator checkouts and their optional API source remain unchanged.
dirty="$(git status --porcelain --untracked-files=all)"
if [ -n "$dirty" ]; then
  printf '%s\n' 'Runtime rehearsal requires a clean source checkout:' "$dirty" >&2
  exit 2
fi
run_make guard-host-output-tools
rehearsal_workspace="$(trap '' INT TERM; mktemp -d)"
git clone --quiet --no-hardlinks --no-recurse-submodules "$repo_root" "$rehearsal_workspace/gui"
repo_root="$rehearsal_workspace/gui"
cd "$repo_root"
api_repo="$rehearsal_workspace/api-source"
mkdir -p \
  "$api_repo/nmr_api/public/openapi" \
  "$api_repo/nmr_api/security/user_private_signing_schema"
cp api-contract/nmr_api_public.v1.json \
  "$api_repo/nmr_api/public/openapi/openapi.v1.json"
cp api-contract/user_private_signing.v1.schema.json \
  "$api_repo/nmr_api/security/user_private_signing_schema/user_private_signing.v1.schema.json"
cp api-contract/user_private_signing.v2.schema.json \
  "$api_repo/nmr_api/security/user_private_signing_schema/user_private_signing.v2.schema.json"
git -C "$api_repo" init --quiet --initial-branch=main
git -C "$api_repo" add -- nmr_api
git -C "$api_repo" \
  -c user.name=nmr-gui-runtime-rehearsal \
  -c user.email=nmr-gui-runtime-rehearsal@example.invalid \
  commit --quiet -m 'Provide API contract fixture'

# Inspection failure is not project absence: teardown must never claim success
# when it cannot establish what the selected daemon owns.
if DOCKER_HOST="unix:///tmp/nmr-gui-missing-docker-$suffix.sock" \
  make --no-print-directory DEV_COMPOSE_PROJECT="$dev_project" dev/down \
    >/dev/null 2>&1; then
  printf '%s\n' 'Direct down accepted an unreachable Docker daemon.' >&2
  exit 1
fi

# Admission must not depend on coordinator-owned edge preparation.
assert_admission_left_no_daemon_state
for lane in dev-local dev web; do
  if run_make "integration/$lane/check" >/dev/null 2>&1; then
    printf '%s\n' "$lane admission accepted a missing NMR_TOPOLOGY." >&2
    exit 1
  fi
  if [ "$lane" = dev ]; then other=web; else other=dev; fi
  if NMR_TOPOLOGY="$other" run_make "integration/$lane/check" >/dev/null 2>&1; then
    printf '%s\n' "$lane admission accepted the $other topology." >&2
    exit 1
  fi
  NMR_TOPOLOGY="$lane" run_make "integration/$lane/check"
done
assert_admission_left_no_daemon_state

DOCKER_CONTEXT="$context" docker network create "$network" >/dev/null

# Exercise both cold convergence and already-running convergence.
NMR_TOPOLOGY=dev-local run_make integration/dev-local/up
NMR_TOPOLOGY=dev-local run_make integration/dev-local/status
# A no-op refresh preserves the directory; a changed refresh cannot replace it
# while this Vite process still uses the mounted source graph.
snapshot_identity="$(stat -c '%d:%i' api-contract)"
# Explicit contract maintenance reads the staged gitlink, not a sibling override.
rmdir "$repo_root/upstream/nmr-api"
mv "$api_repo" "$repo_root/upstream/nmr-api"
api_repo="$repo_root/upstream/nmr-api"
git add -- upstream/nmr-api
run_make api-contract/update-from-api-repo
[ "$(stat -c '%d:%i' api-contract)" = "$snapshot_identity" ]
mounted_consumer="$(DOCKER_CONTEXT="$context" docker ps --quiet \
  --filter "label=com.docker.compose.project=$dev_local_project" \
  --filter 'label=com.docker.compose.service=dev')"
[ -n "$mounted_consumer" ]
# Whitespace changes the admitted artifact bytes without changing the schema.
fixture_signing="$api_repo/nmr_api/security/user_private_signing_schema/user_private_signing.v2.schema.json"
printf '\n' >>"$fixture_signing"
git -C "$api_repo" add --all
git -C "$api_repo" -c user.name=nmr-gui-runtime-rehearsal \
  -c user.email=nmr-gui-runtime-rehearsal@example.invalid \
  commit --quiet -m 'Change the contract fixture bytes'
git add -- upstream/nmr-api
if run_make api-contract/update-from-api-repo >"$rehearsal_workspace/blocked-refresh.log" 2>&1; then
  printf '%s\n' 'Changed snapshot refresh succeeded while Vite still had the directory mounted.' >&2
  exit 1
fi
grep -q 'API contract refresh.*active containers' \
  "$rehearsal_workspace/blocked-refresh.log"
grep -Fq "$mounted_consumer" "$rehearsal_workspace/blocked-refresh.log"
[ "$(stat -c '%d:%i' api-contract)" = "$snapshot_identity" ]
git diff --exit-code -- api-contract
cp api-contract/user_private_signing.v2.schema.json "$fixture_signing"
git -C "$api_repo" add "$fixture_signing"
git -C "$api_repo" -c user.name=nmr-gui-runtime-rehearsal \
  -c user.email=nmr-gui-runtime-rehearsal@example.invalid \
  commit --quiet -m 'Restore the contract fixture bytes'
# The remaining runtime lanes require a clean GUI checkout, without API source.
git restore --staged --source=HEAD -- upstream/nmr-api
rm -rf "$api_repo"
mkdir "$api_repo"
api_repo=""
NMR_TOPOLOGY=dev-local run_make integration/dev-local/up
NMR_TOPOLOGY=dev-local run_make integration/dev-local/status
run_make integration/dev-local/down
run_make integration/dev-local/down

NMR_TOPOLOGY=dev run_make integration/dev/up
NMR_TOPOLOGY=dev run_make integration/dev/status
foreign_volume="nmr-gui-rehearsal-foreign-volume-$suffix"
DOCKER_CONTEXT="$context" docker volume create \
  --label "com.docker.compose.project=$dev_project" \
  --label "io.github.numpde.nmr-gui.runtime-working-dir=$repo_root/docker/compose" \
  "$foreign_volume" >/dev/null
if NMR_TOPOLOGY=dev run_make integration/dev/status >/dev/null 2>&1; then
  printf '%s\n' 'Integration status ignored same-checkout project-volume residue.' >&2
  exit 1
fi
DOCKER_CONTEXT="$context" docker volume rm "$foreign_volume" >/dev/null
foreign_volume=""
NMR_TOPOLOGY=dev run_make integration/dev/status
NMR_TOPOLOGY=dev run_make integration/dev/up
NMR_TOPOLOGY=dev run_make integration/dev/status
dev_container="$(DOCKER_CONTEXT="$context" docker ps --quiet \
  --filter "label=com.docker.compose.project=$dev_project")"
fixture_image="$(DOCKER_CONTEXT="$context" \
  docker inspect --format '{{.Image}}' "$dev_container")"
current_npm_deps_image="$(DOCKER_CONTEXT="$context" \
  docker inspect --format '{{.Config.Image}}' "$dev_container")"
run_make integration/dev/down
run_make integration/dev/down

fixture_digest_line="$(printf '%s' "obsolete-npm-deps-$repo_root-$suffix" | sha256sum)"
obsolete_fingerprint="1${fixture_digest_line%% *}"
obsolete_fingerprint="${obsolete_fingerprint%?}"
obsolete_npm_deps_image="nmr-gui/npm-deps:inputs-$obsolete_fingerprint"
npm_deps_fixture_container="$(DOCKER_CONTEXT="$context" docker create "$fixture_image")"
DOCKER_CONTEXT="$context" docker commit \
  --change "LABEL io.github.numpde.nmr-gui.npm-deps-build-fingerprint=$obsolete_fingerprint" \
  "$npm_deps_fixture_container" "$obsolete_npm_deps_image" >/dev/null
DOCKER_CONTEXT="$context" docker rm "$npm_deps_fixture_container" >/dev/null
npm_deps_fixture_container=""
npm_deps_fixture_alias="nmr-gui/npm-deps:rehearsal-alias-$suffix"
DOCKER_CONTEXT="$context" docker image tag "$obsolete_npm_deps_image" "$npm_deps_fixture_alias"
orphan_npm_deps_candidate="nmr-gui/npm-deps:building-$obsolete_fingerprint-$$"
DOCKER_CONTEXT="$context" docker image tag \
  "$obsolete_npm_deps_image" "$orphan_npm_deps_candidate"
npm_deps_fixture_container="$(DOCKER_CONTEXT="$context" docker create "$obsolete_npm_deps_image")"
run_cleanup
DOCKER_CONTEXT="$context" docker image inspect "$current_npm_deps_image" >/dev/null
DOCKER_CONTEXT="$context" docker image inspect "$obsolete_npm_deps_image" >/dev/null
DOCKER_CONTEXT="$context" docker image inspect "$orphan_npm_deps_candidate" >/dev/null
DOCKER_CONTEXT="$context" docker rm "$npm_deps_fixture_container" >/dev/null
npm_deps_fixture_container=""
run_cleanup
# The foreign alias still shares this image even after its container is gone.
DOCKER_CONTEXT="$context" docker image inspect "$obsolete_npm_deps_image" >/dev/null
DOCKER_CONTEXT="$context" docker image inspect "$npm_deps_fixture_alias" >/dev/null

fixture_digest_line="$(printf '%s' "malformed-npm-deps-$repo_root-$suffix" | sha256sum)"
malformed_fingerprint="f${fixture_digest_line%% *}"
malformed_fingerprint="${malformed_fingerprint%?}"
malformed_npm_deps_candidate="nmr-gui/npm-deps:building-$malformed_fingerprint-$$"
DOCKER_CONTEXT="$context" docker image tag \
  "$current_npm_deps_image" "$malformed_npm_deps_candidate"
orphan_npm_deps_candidate="nmr-gui/npm-deps:building-$obsolete_fingerprint-$$"
DOCKER_CONTEXT="$context" docker image tag \
  "$npm_deps_fixture_alias" "$orphan_npm_deps_candidate"
if run_cleanup >/dev/null 2>&1; then
  printf '%s\n' 'Dependency image pruning accepted an incoherent build candidate.' >&2
  exit 1
fi
DOCKER_CONTEXT="$context" docker image inspect "$malformed_npm_deps_candidate" >/dev/null
DOCKER_CONTEXT="$context" docker image inspect "$orphan_npm_deps_candidate" >/dev/null
DOCKER_CONTEXT="$context" docker image rm --no-prune "$malformed_npm_deps_candidate" >/dev/null
malformed_npm_deps_candidate=""
DOCKER_CONTEXT="$context" docker image rm --no-prune "$orphan_npm_deps_candidate" >/dev/null
orphan_npm_deps_candidate=""
DOCKER_CONTEXT="$context" docker image rm --no-prune "$npm_deps_fixture_alias" >/dev/null
npm_deps_fixture_alias=""
fixture_digest_count="$(DOCKER_CONTEXT="$context" docker image inspect "$obsolete_npm_deps_image" \
  --format '{{len .RepoDigests}}')"
run_cleanup
if [ "$fixture_digest_count" -gt 0 ]; then
  # Some engines attach digests to local commits; those remain protected by policy.
  run_make --silent cleanup/images/preview | python3 -c '
import json, sys
images = json.load(sys.stdin)["images"]
fixture = next(image for image in images if image["reference"] == sys.argv[1])
assert fixture["action"] == "retain" and fixture["reasons"] == ["repository-digest"], fixture
' "$obsolete_npm_deps_image"
  DOCKER_CONTEXT="$context" docker image rm --no-prune "$obsolete_npm_deps_image" >/dev/null
elif DOCKER_CONTEXT="$context" docker image inspect "$obsolete_npm_deps_image" >/dev/null 2>&1; then
  printf '%s\n' 'Image cleanup retained a digest-free unshared dependency publication.' >&2
  exit 1
fi
obsolete_npm_deps_image=""

NMR_TOPOLOGY=web run_make integration/web/up
NMR_TOPOLOGY=web run_make integration/web/status
NMR_TOPOLOGY=web run_make integration/web/up
NMR_TOPOLOGY=web run_make integration/web/status
web_container="$(DOCKER_CONTEXT="$context" docker ps --quiet \
  --filter "label=com.docker.compose.project=$web_project")"
admitted_web_image="$(DOCKER_CONTEXT="$context" docker inspect \
  --format '{{.Config.Image}}' "$web_container")"
admitted_web_image_id="$(DOCKER_CONTEXT="$context" docker image inspect \
  --format '{{.Id}}' "$admitted_web_image")"
admitted_web_revision="$(DOCKER_CONTEXT="$context" docker inspect \
  --format '{{index .Config.Labels "io.github.numpde.nmr-gui.web-admitted-revision"}}' \
  "$web_container")"
admitted_web_publication="$(DOCKER_CONTEXT="$context" docker inspect \
  --format '{{index .Config.Labels "io.github.numpde.nmr-gui.web-publication"}}' \
  "$web_container")"
admitted_web_prefix="${admitted_web_image%"$admitted_web_revision"}"
[ "$admitted_web_publication" = "$admitted_web_image" ] || {
  printf '%s\n' 'Admitted web publication receipt does not name its configured image.' >&2
  exit 1
}
DOCKER_CONTEXT="$context" \
  WEB_ADMITTED_REVISION_LABEL="io.github.numpde.nmr-gui.web-admitted-revision" \
  WEB_PUBLICATION_LABEL="io.github.numpde.nmr-gui.web-publication" \
  WEB_ADMITTED_IMAGE_PREFIX="$admitted_web_prefix" \
  WEB_ADMITTED_IMAGE="$admitted_web_image" \
  WEB_ADMITTED_REVISION="$admitted_web_revision" \
  WEB_ADMITTED_IMAGE_ID="$admitted_web_image_id" \
  docker/operations/remove-unused-admitted-web-image.sh
DOCKER_CONTEXT="$context" docker image inspect "$admitted_web_image" >/dev/null
case "$admitted_web_prefix" in
  nmr-gui/web:admitted-*)
    candidate_web_prefix="nmr-gui/web:candidate-${admitted_web_prefix#nmr-gui/web:admitted-}"
    ;;
  *)
    printf '%s\n' 'Admitted web image does not use the checkout-owned namespace.' >&2
    exit 1
    ;;
esac
candidate_admitted_tag="${candidate_web_prefix}rehearsal-$suffix"
DOCKER_CONTEXT="$context" docker image tag \
  "$admitted_web_image" "$candidate_admitted_tag"
run_cleanup
DOCKER_CONTEXT="$context" docker image inspect "$candidate_admitted_tag" >/dev/null
DOCKER_CONTEXT="$context" docker image rm --no-prune "$candidate_admitted_tag" >/dev/null
candidate_admitted_tag=""
DOCKER_CONTEXT="$context" docker image inspect "$admitted_web_image" >/dev/null
foreign_admitted_tag="nmr-gui/web:admitted-foreign-$suffix"
DOCKER_CONTEXT="$context" docker image tag "$admitted_web_image" "$foreign_admitted_tag"
foreign_error="$(mktemp)"
if DOCKER_CONTEXT="$context" \
  WEB_ADMITTED_REVISION_LABEL="io.github.numpde.nmr-gui.web-admitted-revision" \
  WEB_PUBLICATION_LABEL="io.github.numpde.nmr-gui.web-publication" \
  WEB_ADMITTED_IMAGE_PREFIX="$admitted_web_prefix" \
  WEB_ADMITTED_IMAGE="$foreign_admitted_tag" \
  WEB_ADMITTED_REVISION="$admitted_web_revision" \
  WEB_ADMITTED_IMAGE_ID="$admitted_web_image_id" \
  docker/operations/remove-unused-admitted-web-image.sh 2>"$foreign_error"; then
  printf '%s\n' 'Admitted image cleanup accepted another publication identity.' >&2
  exit 1
fi
grep -F "it is not this checkout's publication" "$foreign_error" >/dev/null
rm -f "$foreign_error"
foreign_error=""
DOCKER_CONTEXT="$context" docker image rm --no-prune "$foreign_admitted_tag" >/dev/null
foreign_admitted_tag=""
run_make integration/web/down
run_make integration/web/down
if ! DOCKER_CONTEXT="$context" docker image inspect "$admitted_web_image" >/dev/null 2>&1; then
  printf '%s\n' 'Integration web teardown removed a deployment image.' >&2
  exit 1
fi
run_cleanup
# Current and rollback publications survive even without a container.
DOCKER_CONTEXT="$context" docker image inspect "$admitted_web_image" >/dev/null
stale_revision_line="$(printf '%s' "stale-web-$repo_root-$suffix" | sha1sum)"
stale_revision="${stale_revision_line%% *}"
stale_admitted_image="$admitted_web_prefix$stale_revision"
publication_fixture_container="$(DOCKER_CONTEXT="$context" docker create "$fixture_image")"
DOCKER_CONTEXT="$context" docker commit \
  --change "LABEL io.github.numpde.nmr-gui.web-admitted-revision=$stale_revision" \
  --change "LABEL io.github.numpde.nmr-gui.web-publication=$stale_admitted_image" \
  "$publication_fixture_container" "$stale_admitted_image" >/dev/null
DOCKER_CONTEXT="$context" docker rm "$publication_fixture_container" >/dev/null
publication_fixture_container=""
malformed_admitted_image="${candidate_web_prefix}malformed-$suffix"
DOCKER_CONTEXT="$context" docker image tag "$fixture_image" "$malformed_admitted_image"
if run_cleanup >/dev/null 2>&1; then
  printf '%s\n' 'Admitted image pruning accepted an incoherent publication alias.' >&2
  exit 1
fi
DOCKER_CONTEXT="$context" docker image inspect "$malformed_admitted_image" >/dev/null
DOCKER_CONTEXT="$context" docker image inspect "$stale_admitted_image" >/dev/null
DOCKER_CONTEXT="$context" docker image rm --no-prune "$malformed_admitted_image" >/dev/null
malformed_admitted_image=""
run_cleanup
# This newly built fixture is one of the two retained rollback publications.
DOCKER_CONTEXT="$context" docker image inspect "$stale_admitted_image" >/dev/null

# The foreground lane owns one supervised generation. Public down must lease
# that exact generation, stop it through the supervisor, and let up finish 0.
foreground_up_log="$(mktemp)"
run_make dev/solo/up >"$foreground_up_log" 2>&1 &
foreground_up_pid="$!"
foreground_container=""
foreground_ready=0
attempt=0
while [ "$attempt" -lt 60 ]; do
  foreground_container="$(DOCKER_CONTEXT="$context" docker ps --quiet \
    --filter "label=com.docker.compose.project=$solo_project" \
    --filter "label=com.docker.compose.service=dev")"
  if [ -n "$foreground_container" ] && \
    DOCKER_CONTEXT="$context" docker exec "$foreground_container" node -e \
      'fetch("http://127.0.0.1:5177/").then((response) => process.exit(response.ok ? 0 : 1), () => process.exit(1))' \
      >/dev/null 2>&1; then
    foreground_ready=1
    break
  fi
  if ! kill -0 "$foreground_up_pid" >/dev/null 2>&1; then break; fi
  sleep 0.25
  attempt=$((attempt + 1))
done
if [ "$foreground_ready" -ne 1 ]; then
  cat "$foreground_up_log" >&2
  printf '%s\n' 'Foreground solo runtime did not become ready.' >&2
  exit 1
fi
run_make dev/solo/down
if ! wait "$foreground_up_pid"; then
  cat "$foreground_up_log" >&2
  printf '%s\n' 'Foreground solo runtime did not accept its leased stop.' >&2
  exit 1
fi
foreground_up_pid=""
rm -f "$foreground_up_log"
foreground_up_log=""
if DOCKER_CONTEXT="$context" docker ps --all --quiet \
  --filter "label=com.docker.compose.project=$solo_project" | grep . >/dev/null; then
  printf '%s\n' 'Foreground solo teardown left a project container behind.' >&2
  exit 1
fi

# Teardown owns project resources, not merely containers. Rehearse recovery
# from a partial solo convergence that left only its default network.
solo_network="${solo_project}_default"
DOCKER_CONTEXT="$context" docker network create \
  --label "com.docker.compose.project=$solo_project" \
  --label "com.docker.compose.network=default" \
  --label "io.github.numpde.nmr-gui.runtime-working-dir=$repo_root/docker/compose" \
  "$solo_network" >/dev/null
run_make dev/solo/down
if DOCKER_CONTEXT="$context" docker network inspect "$solo_network" >/dev/null 2>&1; then
  printf '%s\n' 'Solo teardown left its containerless project network behind.' >&2
  exit 1
fi

# Every fixed project must refuse a same-named project owned by another checkout.
for lane in dev-local dev web solo; do
  case "$lane" in
    dev-local) foreign_project="$dev_local_project" ;;
    dev) foreign_project="$dev_project" ;;
    web) foreign_project="$web_project" ;;
    solo) foreign_project="$solo_project" ;;
  esac
  foreign_container="$(DOCKER_CONTEXT="$context" docker create \
      --label "com.docker.compose.project=$foreign_project" \
      --label "com.docker.compose.project.working_dir=/foreign-checkout" \
      "$fixture_image")"
  foreign_error="$(mktemp)"
  if [ "$lane" = solo ]; then
    targets="dev/solo/down dev/solo/up"
  else
    targets="integration/$lane/down integration/$lane/up"
  fi
  for target in $targets; do
    accepted=0
    if [ "$target" = "integration/$lane/up" ]; then
      if NMR_TOPOLOGY="$lane" run_make "$target" >/dev/null 2>"$foreign_error"; then
        accepted=1
      fi
    else
      if run_make "$target" >/dev/null 2>"$foreign_error"; then
        accepted=1
      fi
    fi
    if [ "$accepted" -eq 1 ]; then
      printf '%s\n' "$target accepted a foreign-owned Compose project." >&2
      exit 1
    fi
    if ! grep -F 'owned by /foreign-checkout' "$foreign_error" >/dev/null; then
      cat "$foreign_error" >&2
      printf '%s\n' "$target failed without identifying the foreign owner." >&2
      exit 1
    fi
  done
  rm -f "$foreign_error"
  foreign_error=""
  DOCKER_CONTEXT="$context" docker inspect "$foreign_container" >/dev/null
  DOCKER_CONTEXT="$context" docker rm "$foreign_container" >/dev/null
  foreign_container=""
done
