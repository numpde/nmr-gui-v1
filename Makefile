SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

# Root Make targets are the operator entrypoint. JavaScript metadata stays under
# app/, and later targets must call app-owned scripts through Docker lanes rather
# than turning the repository root into an npm workspace.
override DOCKER_COMPOSE := bash docker/operations/owned-compose.sh
LOCAL_UID = $(shell id -u)
LOCAL_GID = $(shell id -g)
DOCKER_BASE_IMAGE_NODE = docker.io/library/node:24.21.0-bookworm-slim@sha256:0e0ff40c39bc087845bfb27465a0df4ea419520094bc35842ff83dd8cbe6f9b6
DOCKER_BASE_IMAGE_PYTHON_PROXY = docker.io/library/python:3.13.15-alpine3.24@sha256:1a63a53928ce53d2b0baf08092a703f4840ac5dfbd61fd48802dbf48e08c801e
DOCKER_BASE_IMAGE_NGINX = docker.io/nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6
DOCKER_BASE_IMAGE_PLAYWRIGHT = mcr.microsoft.com/playwright:v1.61.1-noble@sha256:5b8f294aff9041b7191c34a4bab3ac270157a28774d4b0660e9743297b697e48
override NPM_DEPS_BUILD_FINGERPRINT_LABEL := io.github.numpde.nmr-gui.npm-deps-build-fingerprint
override NPM_DEPS_BUILD_FINGERPRINTER := docker/operations/npm-deps-build-fingerprint.sh
override NPM_DEPS_IMAGE_PUBLISHER := docker/operations/publish-npm-deps-image.sh
override IMAGE_TAG_PUBLICATION_LIBRARY := docker/operations/image-tag-publication.sh
# The fingerprint command owns artifact-producing inputs and npm staging policy.
# CONNECT proxy implementation/Python are excluded: registry bytes remain
# TLS-and-lockfile owned, and reuse performs no fetch.
override NPM_DEPS_BUILD_FINGERPRINT := $(shell $(NPM_DEPS_BUILD_FINGERPRINTER) fingerprint . '$(DOCKER_BASE_IMAGE_NODE)')
override NPM_DEPS_IMAGE_PREFIX := nmr-gui/npm-deps:inputs-
override NPM_DEPS_CANDIDATE_IMAGE_PREFIX := nmr-gui/npm-deps:building-
override NPM_DEPS_IMAGE := $(NPM_DEPS_IMAGE_PREFIX)$(NPM_DEPS_BUILD_FINGERPRINT)
WEB_IMAGE = nmr-gui/web:built-from-source
BROWSER_TESTS_IMAGE = nmr-gui/browser-tests:built-for-tests
DEPICTION_WEB_IMAGE = nmr-gui/depiction-web:built-for-tests
WEB_INTEGRATION_PUBLICATION_ID := $(shell pwd -P | sha256sum | cut -d' ' -f1)
WEB_ADMITTED_IMAGE_NAMESPACE = nmr-gui/web:admitted-
WEB_ADMITTED_IMAGE_PREFIX = $(WEB_ADMITTED_IMAGE_NAMESPACE)$(WEB_INTEGRATION_PUBLICATION_ID)-
WEB_CANDIDATE_IMAGE_PREFIX = nmr-gui/web:candidate-$(WEB_INTEGRATION_PUBLICATION_ID)-
WEB_INTEGRATION_IMAGE = $(WEB_ADMITTED_IMAGE_PREFIX)$(shell git rev-parse --verify HEAD)
override WEB_UNADMITTED_REVISION := unadmitted
override WEB_ADMITTED_REVISION_LABEL := io.github.numpde.nmr-gui.web-admitted-revision
override WEB_PUBLICATION_LABEL := io.github.numpde.nmr-gui.web-publication
INTEGRATION_STATE_CHECKER = docker/operations/integration_state.py
ADMITTED_WEB_IMAGE_CLEANER = docker/operations/remove-unused-admitted-web-image.sh
INTEGRATION_CHECK_TIMEOUT = 20s
INTEGRATION_STATUS_TIMEOUT = 20s
INTEGRATION_DOWN_TIMEOUT = 30s
INTEGRATION_LOCK_TIMEOUT = 20
INTEGRATION_HEALTH_TIMEOUT = 60
DOCKER_BASE_IMAGES_NPM_DEPS = \
	$(DOCKER_BASE_IMAGE_NODE) \
	$(DOCKER_BASE_IMAGE_PYTHON_PROXY)
DOCKER_BASE_IMAGES_WEB = \
	$(DOCKER_BASE_IMAGE_NODE) \
	$(DOCKER_BASE_IMAGE_NGINX)
DOCKER_BASE_IMAGES_BROWSER = $(DOCKER_BASE_IMAGE_PLAYWRIGHT)
DOCKER_BASE_IMAGES = $(sort $(DOCKER_BASE_IMAGES_NPM_DEPS) $(DOCKER_BASE_IMAGES_WEB) $(DOCKER_BASE_IMAGES_BROWSER))
DOCKER_BASE_IMAGE_ENV := \
	DOCKER_BASE_IMAGE_NODE=$(DOCKER_BASE_IMAGE_NODE) \
	DOCKER_BASE_IMAGE_PYTHON_PROXY=$(DOCKER_BASE_IMAGE_PYTHON_PROXY) \
	DOCKER_BASE_IMAGE_NGINX=$(DOCKER_BASE_IMAGE_NGINX) \
	DOCKER_BASE_IMAGE_PLAYWRIGHT=$(DOCKER_BASE_IMAGE_PLAYWRIGHT)
FINAL_IMAGE_ENV := \
	NPM_DEPS_IMAGE=$(NPM_DEPS_IMAGE) \
	WEB_IMAGE=$(WEB_IMAGE)
DOWN_COMPOSE_ENV = $(RUNTIME_OWNER_ENV) \
	NMR_GUI_EDGE_NETWORK=__nmr_gui_down_unused__ \
	NMR_API_ORIGIN=https://down.invalid \
	$(FINAL_IMAGE_ENV)
# Fixed runtime Compose projects retain one active owning checkout per Docker
# daemon. Daemon-global image and build-project mutations are serialized across
# checkouts by the host lock executor below.
NPM_DEPS_BUILD_PROJECT = nmr-gui-npm-deps-build
NPM_DEPS_UPDATE_PROJECT = nmr-gui-npm-deps-update
TESTS_UNIT_PROJECT = nmr-gui-tests-unit
TESTS_REPO_CHECKS_PROJECT = nmr-gui-tests-repo-checks
API_CONTRACT_GENERATE_PROJECT = nmr-gui-api-contract-generate
TESTS_BROWSER_PROJECT = nmr-gui-tests-browser
DEV_COMPOSE_PROJECT = nmr-gui-dev
DEV_LOCAL_COMPOSE_PROJECT = nmr-gui-dev-local
DEV_SOLO_COMPOSE_PROJECT = nmr-gui-dev-solo
WEB_BUILD_PROJECT = nmr-gui-web-build
WEB_COMPOSE_PROJECT = nmr-gui-web
RUNTIME_COMPOSE_WORKING_DIR = $(CURDIR)/docker/compose
RUNTIME_WORKING_DIR = $(realpath $(RUNTIME_COMPOSE_WORKING_DIR))
RUNTIME_OWNER_ENV = NMR_GUI_RUNTIME_WORKING_DIR=$(RUNTIME_WORKING_DIR)
NMR_API_REPO = ../nmr-api-v1
NMR_API_PUBLIC_CONTRACT_ARTIFACT = nmr_api/public/openapi/openapi.v1.json
NMR_API_SIGNING_CONTRACT_ARTIFACT = nmr_api/security/user_private_signing_schema/user_private_signing.v2.schema.json
GUI_PUBLIC_CONTRACT_SNAPSHOT = api-contract/nmr_api_public.v1.json
GUI_SIGNING_CONTRACT_SNAPSHOT = api-contract/user_private_signing.v2.schema.json
NMR_API_LEGACY_SIGNING_CONTRACT_ARTIFACT = nmr_api/security/user_private_signing_schema/user_private_signing.v1.schema.json
GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT = api-contract/user_private_signing.v1.schema.json
API_CONTRACT_ARTIFACT_PUBLISHER = docker/operations/publish-api-contract-artifacts.sh
COMPOSE_HOST_IDENTITY := LOCAL_UID=$(LOCAL_UID) LOCAL_GID=$(LOCAL_GID)
HOST_TOOLS_PYTHON := $(CURDIR)/.make/host-tools/bin/python
# Recursive Make must not re-export a selector over an already pinned socket.
ifneq ($(NMR_GUI_DOCKER_ENDPOINT_ID),)
unexport DOCKER_CONTEXT
endif
LOCAL_DOCKER_LOCK = docker/operations/with-local-docker-lock.py
COMPOSE_SERVICE_SUPERVISOR = docker/operations/supervise-compose-service.py
RUNTIME_STOP_WAIT_SECONDS = 30
RUNTIME_STOP_ROOT = $(CURDIR)/.make/runtime-stops
DEV_LOCAL_STOP_REQUEST_DIR = $(RUNTIME_STOP_ROOT)/dev-local
DEV_STOP_REQUEST_DIR = $(RUNTIME_STOP_ROOT)/dev
DEV_SOLO_STOP_REQUEST_DIR = $(RUNTIME_STOP_ROOT)/dev-solo
WEB_STOP_REQUEST_DIR = $(RUNTIME_STOP_ROOT)/web
NPM_DEPS_UPDATE_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(NPM_DEPS_UPDATE_PROJECT) \
	-f docker/compose/npm-deps.shared-egress.yml \
	-f docker/compose/npm-deps.update-package-lock.yml
TESTS_UNIT_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(TESTS_UNIT_PROJECT) \
	-f docker/compose/tests.unit.yml
TESTS_REPO_CHECKS_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(TESTS_REPO_CHECKS_PROJECT) \
	-f docker/compose/tests.repo-checks.yml
API_CONTRACT_GENERATE_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(API_CONTRACT_GENERATE_PROJECT) \
	-f docker/compose/api-contract.generate.yml
TESTS_PRODUCTION_BROWSER_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(TESTS_BROWSER_PROJECT) \
	-f docker/compose/web.base.yml \
	-f docker/compose/tests.prod-shaped.yml
TESTS_DEPICTION_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(TESTS_BROWSER_PROJECT) \
	-f docker/compose/tests.depiction.yml
TESTS_DEPICTION_UPDATE_COMPOSE := $(TESTS_DEPICTION_COMPOSE) \
	-f docker/compose/tests.depiction-reference-update.yml
MOLECULE_REFERENCE_RECEIPT := tests/e2e/fixtures/molecule-structure/references/receipt.json
MOLECULE_REFERENCE_RECEIPT_TOOL := docker/operations/molecule-reference-receipt.sh
TESTS_BROWSER_ENV := \
	DOCKER_BASE_IMAGE_PLAYWRIGHT=$(DOCKER_BASE_IMAGE_PLAYWRIGHT) \
	BROWSER_TESTS_IMAGE=$(BROWSER_TESTS_IMAGE) \
	$(FINAL_IMAGE_ENV) \
	NMR_API_ORIGIN=https://api.example.test:8443
TESTS_DEPICTION_ENV := $(TESTS_BROWSER_ENV) \
	DEPICTION_WEB_IMAGE=$(DEPICTION_WEB_IMAGE)
DEV_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(DEV_COMPOSE_PROJECT) \
	-f docker/compose/dev.base.yml \
	-f docker/compose/shared-edge.yml \
	-f docker/compose/dev.up.yml
DEV_LOCAL_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(DEV_LOCAL_COMPOSE_PROJECT) \
	-f docker/compose/dev.base.yml \
	-f docker/compose/shared-edge.yml \
	-f docker/compose/dev-local.up.yml
DEV_SOLO_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(DEV_SOLO_COMPOSE_PROJECT) \
	-f docker/compose/dev.base.yml \
	-f docker/compose/dev.solo.up.yml
WEB_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(WEB_COMPOSE_PROJECT) \
	-f docker/compose/web.base.yml \
	-f docker/compose/shared-edge.yml \
	-f docker/compose/web.up.yml
INTEGRATION_CHECK_TARGETS := \
	_integration/dev-local/check \
	_integration/dev/check \
	_integration/web/check

.PHONY: help
.PHONY: docker/base-images/pull
.PHONY: guard-non-root-host-writes guard-npm-deps-update-worktree guard-npm-deps-build-fingerprint-valid
.PHONY: guard-nmr-api-origin-present
.PHONY: guard-nmr-api-origin-https guard-nmr-gui-edge-network-present
.PHONY: guard-nmr-gui-edge-network-handoff
.PHONY: guard-integration-topology/dev-local guard-integration-topology/dev guard-integration-topology/web
.PHONY: guard-project-ownership/dev-local guard-project-ownership/dev guard-project-ownership/dev-solo guard-project-ownership/web guard-project-ownership/browser
.PHONY: guard-integration-npm-deps-inputs guard-integration-web-deployment-inputs
.PHONY: runtime/compose/check
.PHONY: guard-docker-base-images/npm-deps-present
.PHONY: guard-docker-base-images/web-present guard-docker-base-images/browser-present
.PHONY: guard-reviewed-top-level
.PHONY: guard-api-contract-update-worktree
.PHONY: npm-deps/image/build-from-package-lock npm-deps/image/ensure-built-from-package-lock npm-deps/update-package-lock
# Keep public aggregate targets folder-shaped. `make tests` means the tests/
# inventory; deploy-image checks stay explicit so operators can see when a
# target builds or runs production-like containers.
.PHONY: tests tests/unit tests/repo-checks tests/browser tests/signed-job-lifecycle tests/depiction-references/update tests/integration-runtime guard-molecule-reference-receipt
.PHONY: dev/up dev/down dev/solo/up dev/solo/down
.PHONY: web/image/build-from-source web/test/runtime web/up web/down
.PHONY: _web/image/build-from-source _web/test/runtime _tests/browser _tests/browser/production _tests/browser/depiction _tests/signed-job-lifecycle _tests/depiction-references/update
.PHONY: integration/dev-local/check integration/dev-local/up integration/dev-local/status integration/dev-local/down
.PHONY: integration/dev/check integration/dev/up integration/dev/status integration/dev/down
.PHONY: integration/web/check integration/web/up integration/web/status integration/web/down
.PHONY: $(INTEGRATION_CHECK_TARGETS)
.PHONY: _integration/dev-local/status _integration/dev-local/up _integration/dev-local/down-with-runtime-lock _integration/dev-local/down _integration/dev-local/down-project
.PHONY: _integration/dev/status _integration/dev/up _integration/dev/down-with-runtime-lock _integration/dev/down _integration/dev/down-project
.PHONY: _integration/web/up-with-image-lock _integration/web/up _integration/web/status
.PHONY: _integration/web/down-with-runtime-lock _integration/web/down _integration/web/down-project
.PHONY: _integration/web/image/build-from-source
.PHONY: api-contract/update-from-api-repo api-contract/check-from-api-repo
.PHONY: host-tools/prepare tests/host-tools guard-host-output-tools
.PHONY: api-contract/generate api-contract/check-generated guard-api-contract-generated-output
.PHONY: _api-contract/generate _api-contract/check-generated
.PHONY: _npm-deps/update-package-lock __npm-deps/update-package-lock _npm-deps/image/build-from-package-lock
.PHONY: _npm-deps/image/ensure-built-from-package-lock
.PHONY: _tests/unit _tests/repo-checks
.PHONY: messages/inventory _messages/inventory
.PHONY: _integration/dev-local/up-with-npm-lock _integration/dev-local/up
.PHONY: _integration/dev/up-with-npm-lock _integration/dev/up
.PHONY: _dev/run _dev/start _dev/down _dev/down-final
.PHONY: _dev/solo/run _dev/solo/start _dev/solo/down _dev/solo/down-final
.PHONY: __web/image/build-from-source __integration/web/image/build-from-source
.PHONY: _web/run _web/start _web/down _web/down-final
.PHONY: _api-contract/update-from-api-repo __api-contract/update-from-api-repo

help:
	@printf '%s\n' \
		'NMR GUI v1' \
		'  Docker commands require DOCKER_CONTEXT=<local-context>.' \
		'' \
		'Development:' \
		'  make dev/solo/up NMR_API_ORIGIN=https://...  Run Vite in the foreground on loopback; the default host port is 5177.' \
		'  make dev/solo/down                           Stop the loopback runtime.' \
		'  make dev/up NMR_API_ORIGIN=https://... NMR_GUI_EDGE_NETWORK=...' \
		'                                                Run Vite in the foreground on an existing edge network.' \
		'  make dev/down                                Stop the edge-routed Vite runtime.' \
		'' \
		'Web runtime:' \
		'  make web/up NMR_API_ORIGIN=https://... NMR_GUI_EDGE_NETWORK=...' \
		'                                                Build and run nginx in the foreground on an existing edge network.' \
		'  make web/down                                Stop the edge-routed nginx runtime.' \
		'  make web/test/runtime                        Smoke-test the production web process.' \
		'' \
		'Edge-wizard interface (replace {topology} with dev-local, dev, or web):' \
		'  make integration/{topology}/check            Check configuration, build inputs, and existing GUI resources; make no changes.' \
		'  make integration/{topology}/up               Build if needed; start or update the GUI in the background; wait until healthy.' \
		'  make integration/{topology}/status           Verify GUI containers, networks, volumes, and image identity; make no changes.' \
		'  make integration/{topology}/down             Remove GUI containers, networks, and volumes; safe to repeat.' \
		'  The edge wizard calls these with the inputs declared by integration/nmr_edge.v1.json.' \
		'' \
		'Validation:' \
		'  make tests                                   Run unit and repository checks.' \
		'  make tests/unit                              Typecheck the app and run unit tests.' \
		'  make tests/repo-checks                       Run repository posture checks.' \
		'  make messages/inventory                     Print GUI message definitions, consumers and guideline findings as JSON.' \
		'  make tests/browser                           Exercise production browser boundaries and dev/web molecule rendering.' \
		'  make tests/browser/startup                   Load both workspaces through the real Vite source graph.' \
		'  make tests/signed-invitation-projects CANDIDATE_API_REVISION=<commit>  Qualify native Project create/join invitations and rejection.' \
		'  make tests/signed-job-lifecycle              Exercise one real signed Job lifecycle in Chromium against an ephemeral API.' \
		'  make tests/signed-upload-lifecycle           Prove browser Upload transfer and recovery against a disposable API and store.' \
		'  Candidate API: add CANDIDATE_API_REVISION=<commit> NMR_API_REPO=<path> to a signed lifecycle target.' \
		'  Without CANDIDATE_API_REVISION, signed lifecycle tests use the verified bundled API fixture.' \
		'  make tests/api-fixture/check                 Verify the bundled API system-test dependency.' \
		'  make tests/depiction-references/update       Regenerate browser-rendered molecule images for review.' \
		'  make tests/integration-runtime               Rehearse all edge-wizard lanes on Docker.' \
		'  make api-contract/check-from-api-repo        Compare source documents with ../nmr-api-v1 HEAD; this does not establish compatibility.' \
		'  make api-contract/check-generated            Check generated client contract artifacts.' \
		'  make runtime/compose/check                    Check rendered runtime Compose lanes.' \
		'' \
		'Inputs and images:' \
		'  make host-tools/prepare                      Install pinned tooling for host output updates.' \
		'  make docker/base-images/pull                 Pull pinned base images.' \
		'  make npm-deps/update-package-lock            Refresh app/package-lock.json through the npm proxy.' \
		'  make api-contract/update-from-api-repo       Deliberately update the pinned client dependency from ../nmr-api-v1 for review.' \
		'  make api-contract/generate                   Refresh generated client contract artifacts.' \
		'  make npm-deps/image/build-from-package-lock  Build $(NPM_DEPS_IMAGE).' \
		'  make tests/image-cleanup                     Check image cleanup and publication without Docker.' \
		'  make cleanup/images/preview                  Emit the GUI-owned image cleanup plan as JSON.' \
		'  make cleanup/images/apply CLEANUP_PLAN=path   Apply an unchanged reviewed cleanup plan.' \
		'  make web/image/build-from-source             Build the local web image $(WEB_IMAGE).'

host-tools/prepare:
	@bootstrap_dir=; \
	cleanup() { status="$$?"; trap - EXIT; trap '' INT TERM; \
		if [ -n "$$bootstrap_dir" ] && ! rm -rf -- "$$bootstrap_dir"; then \
			printf '%s\n' "Host-tool bootstrap cleanup failed: $$bootstrap_dir" >&2; \
			if [ "$$status" -eq 0 ]; then status=2; fi; \
		fi; exit "$$status"; }; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,bootstrap_dir,-d); \
	curl --fail --location --silent --show-error --max-time 60 \
		https://bootstrap.pypa.io/pip/zipapp/pip-26.3.pyz -o "$$bootstrap_dir/pip.pyz"; \
	printf '%s  %s\n' be510f6d23d345eeabdd3eec2599a3ca2df3cbc98c4afbe2631561ca12e744d7 "$$bootstrap_dir/pip.pyz" | sha256sum --check; \
	python3 -m venv --without-pip .make/host-tools; \
	python3 "$$bootstrap_dir/pip.pyz" --python "$(HOST_TOOLS_PYTHON)" install \
		--no-deps --require-hashes --only-binary=:all: -r docker/operations/requirements.host.lock

tests/host-tools: guard-host-output-tools
	"$(HOST_TOOLS_PYTHON)" tests/integration/host_output_identity.py -v

guard-host-output-tools:
	@test -x "$(HOST_TOOLS_PYTHON)" && \
		"$(HOST_TOOLS_PYTHON)" -c 'import linux_idmap; from importlib.metadata import version; assert version("linux-idmap") == "0.3.0"' >/dev/null 2>&1 || { \
		printf '%s\n' 'Run make host-tools/prepare before writing host outputs.' >&2; exit 2; \
	}

define SELECT_HOST_OUTPUT_IDENTITY
	if [ ! -x "$(HOST_TOOLS_PYTHON)" ]; then \
		printf '%s\n' 'Run make host-tools/prepare before writing host outputs.' >&2; exit 2; \
	fi; \
	if ! docker image inspect '$(DOCKER_BASE_IMAGE_PYTHON_PROXY)' >/dev/null 2>&1; then \
		printf '%s\n' 'The Python probe image is missing; run make docker/base-images/pull on the selected engine.' >&2; exit 2; \
	fi; \
	identity="$$($(HOST_TOOLS_PYTHON) docker/operations/host-output-identity.py "$(1)" '$(DOCKER_BASE_IMAGE_PYTHON_PROXY)')"; \
	read -r container_uid container_gid <<< "$$identity"
endef

docker/base-images/pull:
	@# This is the only Make lane that intentionally refreshes daemon base images.
	@set -eu; \
	for image in $(DOCKER_BASE_IMAGES); do \
		docker pull "$$image"; \
	done

guard-non-root-host-writes:
	@# Checkout maintenance lanes write as the invoking user so they cannot
	@# leave root-owned repository files behind.
	@case "$(LOCAL_UID)" in ''|0|*[!0-9]*) \
		printf '%s\n' 'LOCAL_UID must be a positive decimal host uid.' >&2; \
		exit 2; \
	esac; \
	case "$(LOCAL_GID)" in ''|0|*[!0-9]*) \
		printf '%s\n' 'LOCAL_GID must be a positive decimal host gid.' >&2; \
		exit 2; \
	esac

guard-docker-base-images/npm-deps-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_NPM_DEPS)
guard-docker-base-images/web-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_WEB)
guard-docker-base-images/browser-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_BROWSER)
guard-docker-base-images/npm-deps-present guard-docker-base-images/web-present guard-docker-base-images/browser-present:
	@# Keep image guards lane-scoped; only this shared recipe owns the probe.
	@missing=0; \
	for image in $(DOCKER_BASE_IMAGES_REQUIRED); do \
		if ! docker image inspect "$$image" >/dev/null 2>&1; then \
			printf '%s\n' "Missing Docker base image: $$image" >&2; \
			missing=1; \
		fi; \
	done; \
	if [ "$$missing" -ne 0 ]; then \
		printf '%s\n' 'Run `make docker/base-images/pull` to refresh digest-pinned base images.' >&2; \
		exit 2; \
	fi

guard-npm-deps-update-worktree:
	@# Lockfile refresh is a write lane. Refuse unrelated dirt so npm cannot
	@# hide source edits inside generated dependency churn.
	@dirty="$$(git status --porcelain --untracked-files=all -- . \
		':!app/package.json' \
		':!app/package-lock.json')"; \
	if [ -n "$$dirty" ]; then \
		printf '%s\n' 'Refusing lockfile update with unrelated working-tree changes:' >&2; \
		printf '%s\n' "$$dirty" >&2; \
		exit 2; \
	fi

guard-reviewed-top-level:
	@# Repo-checks intentionally avoid mounting the whole checkout into Node.
	@# Keep the host-owned top-level inventory check outside that container.
	@allowed=" $$(sed -e '/^[[:space:]]*#/d' -e '/^[[:space:]]*$$/d' tests/repo-checks/reviewed-top-level.txt | tr '\n' ' ')"; \
	status=0; \
	while IFS= read -r entry; do \
		case "$$entry" in .git|.agents|.codex) continue ;; esac; \
		if git check-ignore -q -- "$$entry"; then \
			continue; \
		fi; \
		case "$$allowed" in *" $$entry "*) ;; \
			*) \
				printf '%s\n' "$$entry must be reviewed before it is added at repo root." >&2; \
				status=2; \
				;; \
		esac; \
	done < <(find . -mindepth 1 -maxdepth 1 -printf '%f\n' | sort); \
	exit "$$status"

guard-api-contract-update-worktree:
	@# Contract refresh is a generated write lane. Refuse unrelated local dirt.
	@dirty="$$(git status --porcelain --untracked-files=all -- . \
		':!$(GUI_PUBLIC_CONTRACT_SNAPSHOT)' \
		':!$(GUI_SIGNING_CONTRACT_SNAPSHOT)' \
		':!$(GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT)' \
		':!tests/system/fixtures/nmr-api/source.tar.gz' \
		':!tests/system/fixtures/nmr-api/receipt.json' \
		':!app/src/generated/nmr-api/**')"; \
	if [ -n "$$dirty" ]; then \
		printf '%s\n' 'Refusing API contract update with unrelated working-tree changes:' >&2; \
		printf '%s\n' "$$dirty" >&2; \
		exit 2; \
	fi

guard-nmr-api-origin-present:
	@# Compose expands service environment before it decides whether a command
	@# starts or stops containers. Keep NMR_API_ORIGIN required for up targets
	@# here so down targets remain usable without runtime config.
	@if [ -z "$${NMR_API_ORIGIN:-}" ]; then \
		printf '%s\n' 'NMR_API_ORIGIN is required. Example: NMR_API_ORIGIN=https://127.0.0.1:8000 make dev/solo/up' >&2; \
		exit 2; \
	fi

guard-nmr-api-origin-https: guard-nmr-api-origin-present
	@NMR_API_ORIGIN_REQUIRE_HTTPS=1 \
		docker/containers/shared/validate-runtime-origin.sh

guard-nmr-gui-edge-network-handoff:
	@if [ -z "$${NMR_GUI_EDGE_NETWORK:-}" ]; then \
		printf '%s\n' 'Edge-wizard GUI checks require NMR_GUI_EDGE_NETWORK.' >&2; \
		exit 2; \
	fi

guard-nmr-gui-edge-network-present:
	@if [ -z "$${NMR_GUI_EDGE_NETWORK:-}" ]; then \
		printf '%s\n' 'NMR_GUI_EDGE_NETWORK is required for edge-routed runtime lanes.' >&2; \
		exit 2; \
	fi; \
	if ! docker network inspect -- "$${NMR_GUI_EDGE_NETWORK}" >/dev/null 2>&1; then \
		printf '%s\n' "NMR_GUI_EDGE_NETWORK must name an accessible existing Docker network: $${NMR_GUI_EDGE_NETWORK}" >&2; \
		exit 2; \
	fi

define READ_PROJECT_CONTAINER_IDS
	container_ids_output="$$( $(1) docker ps --all --quiet \
		--filter "label=com.docker.compose.project=$(2)")" || exit 2; \
	container_ids=(); \
	if [ -n "$$container_ids_output" ]; then \
		mapfile -t container_ids <<<"$$container_ids_output"; \
	fi
endef

define READ_PROJECT_RESOURCE_IDS
	$(call READ_PROJECT_CONTAINER_IDS,$(1),$(2)); \
	network_ids_output="$$( $(1) docker network ls --quiet --filter "label=com.docker.compose.project=$(2)")" || exit 2; \
	network_ids=(); \
	if [ -n "$$network_ids_output" ]; then mapfile -t network_ids <<<"$$network_ids_output"; fi; \
	volume_names_output="$$( $(1) docker volume ls --quiet --filter "label=com.docker.compose.project=$(2)")" || exit 2; \
	volume_names=(); \
	if [ -n "$$volume_names_output" ]; then mapfile -t volume_names <<<"$$volume_names_output"; fi
endef

define WRITE_PROJECT_RESOURCE_INSPECTIONS
	$(call READ_PROJECT_RESOURCE_IDS,$(1),$(2)); \
	if [ "$${#container_ids[@]}" -eq 0 ]; then printf '%s\n' '[]' >"$(3)"; \
	else $(1) docker container inspect "$${container_ids[@]}" >"$(3)"; fi; \
	if [ "$${#network_ids[@]}" -eq 0 ]; then printf '%s\n' '[]' >"$(4)"; \
	else $(1) docker network inspect "$${network_ids[@]}" >"$(4)"; fi; \
	if [ "$${#volume_names[@]}" -eq 0 ]; then printf '%s\n' '[]' >"$(5)"; \
	else $(1) docker volume inspect "$${volume_names[@]}" >"$(5)"; fi
endef

define ARM_TEMP_ALLOCATION_SIGNALS
	temp_allocating=0; temp_signal=0; \
	handle_temp_signal() { \
		temp_signal="$$1"; \
		if [ "$$temp_allocating" -eq 0 ]; then exit "$$temp_signal"; fi; \
	}; \
	trap 'handle_temp_signal 130' INT; \
	trap 'handle_temp_signal 143' TERM
endef

define ALLOCATE_OWNED_TEMP
	temp_allocating=1; \
	$(1)="$$(trap '' INT TERM; mktemp $(2))"; \
	temp_allocating=0; \
	if [ "$$temp_signal" -ne 0 ]; then exit "$$temp_signal"; fi
endef

define ASSERT_PROJECT_OWNERSHIP
	inspection_directory=; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ -n "$$inspection_directory" ]; then rm -rf -- "$$inspection_directory" || cleanup_status="$$?"; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'Project ownership inspection cleanup failed.' >&2 || true; \
			if [ "$$status" -eq 0 ]; then status="$$cleanup_status"; fi; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,inspection_directory,-d); \
	container_inspect="$$inspection_directory/containers.json"; \
	network_inspect="$$inspection_directory/networks.json"; \
	volume_inspect="$$inspection_directory/volumes.json"; \
	$(call WRITE_PROJECT_RESOURCE_INSPECTIONS,,$(1),$$container_inspect,$$network_inspect,$$volume_inspect); \
	python3 $(INTEGRATION_STATE_CHECKER) ownership \
		--containers "$$container_inspect" --networks "$$network_inspect" --volumes "$$volume_inspect" \
		--project "$(1)" \
		--working-dir "$$(realpath "$(if $(2),$(2),$(RUNTIME_COMPOSE_WORKING_DIR))")"
endef

guard-project-ownership/dev-local: OWNED_COMPOSE_PROJECT = $(DEV_LOCAL_COMPOSE_PROJECT)
guard-project-ownership/dev: OWNED_COMPOSE_PROJECT = $(DEV_COMPOSE_PROJECT)
guard-project-ownership/dev-solo: OWNED_COMPOSE_PROJECT = $(DEV_SOLO_COMPOSE_PROJECT)
guard-project-ownership/web: OWNED_COMPOSE_PROJECT = $(WEB_COMPOSE_PROJECT)
guard-project-ownership/browser: OWNED_COMPOSE_PROJECT = $(TESTS_BROWSER_PROJECT)
guard-project-ownership/dev-local guard-project-ownership/dev guard-project-ownership/dev-solo guard-project-ownership/web guard-project-ownership/browser:
	@$(call ASSERT_PROJECT_OWNERSHIP,$(OWNED_COMPOSE_PROJECT))

guard-integration-topology/dev-local: REQUIRED_INTEGRATION_TOPOLOGY = dev-local
guard-integration-topology/dev: REQUIRED_INTEGRATION_TOPOLOGY = dev
guard-integration-topology/web: REQUIRED_INTEGRATION_TOPOLOGY = web
guard-integration-topology/dev-local guard-integration-topology/dev guard-integration-topology/web:
	@if [ "$${NMR_TOPOLOGY:-}" != "$(REQUIRED_INTEGRATION_TOPOLOGY)" ]; then \
		printf '%s\n' 'NMR_TOPOLOGY must be $(REQUIRED_INTEGRATION_TOPOLOGY) for this integration lane.' >&2; \
		exit 2; \
	fi

guard-integration-npm-deps-inputs:
	@$(MAKE) --no-print-directory guard-npm-deps-build-fingerprint-valid
	@test -f app/package-lock.json || { \
		printf '%s\n' 'Missing app/package-lock.json; cannot build the GUI dependency image.' >&2; \
		exit 2; \
	}; \
	$(call READ_NPM_DEPS_IMAGE_LABEL,) \
	if [ "$$label" != "$(NPM_DEPS_BUILD_FINGERPRINT)" ]; then \
		$(MAKE) --no-print-directory guard-docker-base-images/npm-deps-present; \
	fi

guard-npm-deps-build-fingerprint-valid:
	@if [[ ! "$(NPM_DEPS_BUILD_FINGERPRINT)" =~ ^[0-9a-f]{64}$$ ]]; then \
		printf '%s\n' 'Cannot derive the dependency image identity from its governed inputs.' >&2; \
		exit 2; \
	fi

guard-integration-web-deployment-inputs: guard-integration-npm-deps-inputs
	@dirty="$$(git status --porcelain --untracked-files=all)"; \
	if [ -n "$$dirty" ]; then \
		printf '%s\n' 'Edge-wizard web deployment requires a clean checkout.' >&2; \
		printf '%s\n' "$$dirty" >&2; \
		exit 2; \
	fi; \
	$(MAKE) --no-print-directory guard-docker-base-images/web-present

# Make owns lane-specific environment and Compose merging; the Python test owns
# assertions over the normalized models that Compose renders.
runtime/compose/check:
	@rendered_configs=; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ -n "$$rendered_configs" ]; then rm -rf "$$rendered_configs" || cleanup_status="$$?"; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'Compose check cleanup failed: rendered configuration files could not be removed.' >&2 || true; \
			if [ "$$status" -eq 0 ]; then status="$$cleanup_status"; fi; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,rendered_configs,-d); \
	env -u NMR_GUI_EDGE_NETWORK $(MAKE) --no-print-directory guard-nmr-gui-edge-network-present >/dev/null 2>&1 && { \
		printf '%s\n' 'guard-nmr-gui-edge-network-present passed without NMR_GUI_EDGE_NETWORK.' >&2; \
		exit 2; \
	} || test "$$?" -eq 2; \
	env -u NMR_API_ORIGIN $(MAKE) --no-print-directory guard-nmr-api-origin-present >/dev/null 2>&1 && { \
		printf '%s\n' 'guard-nmr-api-origin-present passed without NMR_API_ORIGIN.' >&2; \
		exit 2; \
	} || test "$$?" -eq 2; \
	env -u NMR_GUI_DEV_HOST_PORT \
		NMR_API_ORIGIN=https://api.example.test \
		$(RUNTIME_OWNER_ENV) $(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) config --format json >"$$rendered_configs/dev-solo-default.json"; \
	NMR_GUI_DEV_HOST_PORT=55177 \
	NMR_API_ORIGIN=https://api.example.test \
		$(RUNTIME_OWNER_ENV) $(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) config --format json >"$$rendered_configs/dev-solo-override.json"; \
	NMR_GUI_EDGE_NETWORK=nmr_gui_edge_probe \
	NMR_API_ORIGIN=https://api.example.test \
		$(FINAL_IMAGE_ENV) $(DEV_LOCAL_COMPOSE) config --format json >"$$rendered_configs/dev-local.json"; \
	NMR_GUI_EDGE_NETWORK=nmr_gui_edge_probe \
	NMR_API_ORIGIN=https://api.example.test \
		$(FINAL_IMAGE_ENV) $(DEV_COMPOSE) config --format json >"$$rendered_configs/dev.json"; \
	NMR_GUI_EDGE_NETWORK=nmr_gui_edge_probe \
	NMR_API_ORIGIN=https://api.example.test \
		$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) config --format json >"$$rendered_configs/web.json"; \
	$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) \
		config --format json >"$$rendered_configs/production-browser.json"; \
	$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) \
		config --format json >"$$rendered_configs/depiction.json"; \
	$(COMPOSE_HOST_IDENTITY) $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) \
		config --format json >"$$rendered_configs/depiction-update.json"; \
	for scenario in job upload invitation; do \
		NMR_SIGNED_JOB_LIFECYCLE_NETWORK=nmr_gui_signed_probe \
		NMR_SIGNED_JOB_LIFECYCLE_ORIGIN=https://nmr-lifecycle.test:8443 \
		NMR_SIGNED_JOB_LIFECYCLE_CERTIFICATE="$$rendered_configs/tls.crt" \
		NMR_SIGNED_JOB_LIFECYCLE_PRIVATE_KEY="$$rendered_configs/tls.key" \
		NMR_SIGNED_JOB_LIFECYCLE_INVITATION="$$rendered_configs/invitation.txt" \
		NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL="$$rendered_configs/user.json" \
		NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL="$$rendered_configs/provider.json" \
		NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE="$$rendered_configs/sign-request.js" \
		$(TESTS_BROWSER_ENV) $(DOCKER_COMPOSE) -p nmr-gui-signed-lifecycle-shape \
			-f docker/compose/tests.signed-job-lifecycle.yml \
			-f "docker/compose/tests.signed-$$scenario-browser.yml" \
			config --format json >"$$rendered_configs/signed-$$scenario.json"; \
	done; \
	NMR_GUI_RENDERED_COMPOSE_DIR="$$rendered_configs" \
		python3 tests/repo-checks/test_runtime_compose_shape.py -v

npm-deps/update-package-lock: guard-docker-base-images/npm-deps-present guard-non-root-host-writes guard-host-output-tools
	@$(LOCAL_DOCKER_LOCK) npm-deps-worktree -- \
		$(MAKE) --no-print-directory _npm-deps/update-package-lock

_npm-deps/update-package-lock:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,__npm-deps/update-package-lock)

__npm-deps/update-package-lock:
	@$(MAKE) guard-npm-deps-update-worktree; \
	package_before="$$(git hash-object app/package.json)"; \
	lock_before=missing; \
	if [ -f app/package-lock.json ]; then \
		lock_before="$$(git hash-object app/package-lock.json)"; \
	fi; \
	work_dir=; input_dir=; output_dir=; \
	publish_tmp=; \
	compose_started=0; writer_uncertain=0; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		workspace_retired=1; \
		trap - EXIT; trap '' INT TERM; \
		if [ "$$compose_started" -eq 1 ]; then \
			if ! ( $(call ASSERT_PROJECT_OWNERSHIP,$(NPM_DEPS_UPDATE_PROJECT)) ); then workspace_retired=0; \
			elif ! $(RUNTIME_OWNER_ENV) $(COMPOSE_HOST_IDENTITY) \
				$(DOCKER_BASE_IMAGE_ENV) \
				$(FINAL_IMAGE_ENV) \
				NPM_DEPS_INPUT_DIR="$$input_dir" \
				NPM_DEPS_OUTPUT_DIR="$$output_dir" \
				$(NPM_DEPS_UPDATE_COMPOSE) down --remove-orphans >/dev/null 2>&1; then workspace_retired=0; fi; \
			if ! ( $(call ASSERT_PROJECT_RETIRED,,$(NPM_DEPS_UPDATE_PROJECT)) ); then workspace_retired=0; fi; \
		fi; \
		if [ "$$writer_uncertain" -eq 1 ]; then workspace_retired=0; fi; \
		if [ -n "$$publish_tmp" ] && ! rm -f "$$publish_tmp"; then cleanup_status=2; fi; \
		if [ "$$workspace_retired" -eq 0 ]; then \
			printf '%s\n' "Package-lock workspace retained because teardown is unconfirmed: $$work_dir" >&2; cleanup_status=2; \
		elif [ -n "$$work_dir" ] && ! rm -rf "$$work_dir"; then cleanup_status=2; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'Package-lock update cleanup failed.' >&2 || true; \
		fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then status="$$cleanup_status"; fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,work_dir,-d); \
	input_dir="$$work_dir/input"; \
	output_dir="$$work_dir/output"; \
	mkdir "$$input_dir" "$$output_dir"; \
	cp app/package.json "$$input_dir/package.json"; \
	if [ -f app/package-lock.json ]; then \
		cp app/package-lock.json "$$input_dir/package-lock.json"; \
	fi; \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$$output_dir); \
	$(call ASSERT_PROJECT_RETIRED,,$(NPM_DEPS_UPDATE_PROJECT)); \
	compose_started=1; writer_uncertain=1; \
	$(RUNTIME_OWNER_ENV) LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		$(DOCKER_BASE_IMAGE_ENV) \
		$(FINAL_IMAGE_ENV) \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_OUTPUT_DIR="$$output_dir" \
		$(NPM_DEPS_UPDATE_COMPOSE) run --build --rm npm-deps-update-package-lock; \
	writer_uncertain=0; \
	test -f "$$output_dir/package-lock.json"; \
	$(call ALLOCATE_OWNED_TEMP,publish_tmp,app/.package-lock.json.XXXXXX); \
	install -m 0644 "$$output_dir/package-lock.json" "$$publish_tmp"; \
	lock_current=missing; \
	if [ -f app/package-lock.json ]; then \
		lock_current="$$(git hash-object app/package-lock.json)"; \
	fi; \
	package_current=missing; \
	if [ -f app/package.json ]; then \
		package_current="$$(git hash-object app/package.json)"; \
	fi; \
	if [ "$$package_current" != "$$package_before" ] || \
		[ "$$lock_current" != "$$lock_before" ]; then \
		printf '%s\n' \
			'Dependency inputs changed while refreshing the lockfile; refusing to overwrite it.' >&2; \
		exit 2; \
	fi; \
	mv "$$publish_tmp" app/package-lock.json; \
	publish_tmp=

define NPM_DEPS_BUILD_COMPOSE_ENV
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		NMR_GUI_RUNTIME_WORKING_DIR="$$(realpath "$$snapshot_root/docker/compose")" \
		$(DOCKER_BASE_IMAGE_ENV) \
		NPM_DEPS_IMAGE="$$candidate_image" \
		WEB_IMAGE=$(WEB_IMAGE) \
		NPM_DEPS_BUILD_FINGERPRINT_LABEL="$(NPM_DEPS_BUILD_FINGERPRINT_LABEL)" \
		NPM_DEPS_BUILD_FINGERPRINT="$$admitted_fingerprint" \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_BUILD_CONTEXT="$$build_context"
endef

define NPM_DEPS_SNAPSHOT_COMPOSE
	$(DOCKER_COMPOSE) \
		-p $(NPM_DEPS_BUILD_PROJECT) \
		-f "$$snapshot_root/docker/compose/npm-deps.shared-egress.yml" \
		-f "$$snapshot_root/docker/compose/npm-deps.build-from-package-lock.yml"
endef

define NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE
	test -f app/package-lock.json || { \
		printf '%s\n' \
			'Missing app/package-lock.json. Run make npm-deps/update-package-lock first.' >&2; \
		exit 2; \
	}; \
	work_dir=; \
	snapshot_root=; \
	input_dir=; \
	build_context=; \
	candidate_image=; \
	candidate_id=; \
	admitted_fingerprint=; \
	commit_marker=; \
	compose_started=0; build_uncertain=0; candidate_unidentified=0; \
	container_uid="$(LOCAL_UID)"; container_gid="$(LOCAL_GID)"; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		workspace_retired=1; \
		trap - EXIT; trap '' INT TERM; \
		publication_committed=0; \
		if [ -n "$$commit_marker" ] && [ -f "$$commit_marker" ]; then \
			publication_committed=1; \
		fi; \
		if [ -n "$$candidate_id" ]; then \
			if ! current_candidate_id="$$(docker image ls --quiet --no-trunc "$$candidate_image")"; then \
				workspace_retired=0; \
			elif [ "$$current_candidate_id" = "$$candidate_id" ]; then \
				docker image rm --no-prune "$$candidate_image" >/dev/null || workspace_retired=0; \
			elif [ -n "$$current_candidate_id" ]; then \
				printf '%s\n' 'Dependency image candidate tag changed; refusing to remove its replacement.' >&2; \
				workspace_retired=0; \
			fi; \
		fi; \
		if [ "$$compose_started" -eq 1 ]; then \
			if ! ( $(call ASSERT_PROJECT_OWNERSHIP,$(NPM_DEPS_BUILD_PROJECT),$$snapshot_root/docker/compose) ); then workspace_retired=0; \
			elif ! $(NPM_DEPS_BUILD_COMPOSE_ENV) \
				$(NPM_DEPS_SNAPSHOT_COMPOSE) down --remove-orphans >/dev/null 2>&1; then workspace_retired=0; fi; \
			if ! ( $(call ASSERT_PROJECT_RETIRED,,$(NPM_DEPS_BUILD_PROJECT)) ); then workspace_retired=0; fi; \
		fi; \
		if [ "$$build_uncertain" -eq 1 ]; then workspace_retired=0; fi; \
		if [ "$$candidate_unidentified" -eq 1 ]; then workspace_retired=0; fi; \
		if [ "$$workspace_retired" -eq 0 ]; then \
			printf '%s\n' "Dependency build workspace retained because teardown is unconfirmed: $$work_dir" >&2; cleanup_status=2; \
		elif [ -n "$$work_dir" ] && ! rm -rf "$$work_dir"; then cleanup_status=2; fi; \
		if [ "$$publication_committed" -eq 1 ]; then \
			if [ "$$cleanup_status" -ne 0 ]; then \
				printf '%s\n' 'Dependency image was published, but build cleanup was incomplete.' >&2; \
				if [ "$$status" -eq 0 ]; then status="$$cleanup_status"; fi; \
			else \
				case "$$status" in 130|143) status=0 ;; esac; \
			fi; \
		elif [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then \
			status="$$cleanup_status"; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,work_dir,-d); \
	commit_marker="$$work_dir/npm-deps-publication-committed"; \
	snapshot_root="$$work_dir/source"; \
	input_dir="$$snapshot_root/app"; \
	build_context="$$work_dir/build_context"; \
	mkdir -p \
		"$$build_context" \
		"$$snapshot_root/docker/containers/https-egress-proxy"; \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$$build_context); \
	$(NPM_DEPS_BUILD_FINGERPRINTER) capture . "$$snapshot_root"; \
	cp "$(NPM_DEPS_IMAGE_PUBLISHER)" \
		"$$snapshot_root/$(NPM_DEPS_IMAGE_PUBLISHER)"; \
	cp "$(IMAGE_TAG_PUBLICATION_LIBRARY)" \
		"$$snapshot_root/$(IMAGE_TAG_PUBLICATION_LIBRARY)"; \
	chmod +x "$$snapshot_root/$(NPM_DEPS_IMAGE_PUBLISHER)"; \
	cp -a docker/containers/https-egress-proxy/. \
		"$$snapshot_root/docker/containers/https-egress-proxy"/; \
	admitted_fingerprint="$$( \
		"$$snapshot_root/$(NPM_DEPS_BUILD_FINGERPRINTER)" fingerprint "$$snapshot_root" "$(DOCKER_BASE_IMAGE_NODE)" \
	)"; \
	if [ "$$admitted_fingerprint" != "$(NPM_DEPS_BUILD_FINGERPRINT)" ]; then \
		printf '%s\n' 'Dependency image inputs changed before capture; retry the operation.' >&2; \
		exit 2; \
	fi; \
	candidate_image="$(NPM_DEPS_CANDIDATE_IMAGE_PREFIX)$$admitted_fingerprint-$$$$"; \
	published_image="$(NPM_DEPS_IMAGE_PREFIX)$$admitted_fingerprint"; \
	$(call ASSERT_PROJECT_RETIRED,,$(NPM_DEPS_BUILD_PROJECT)); \
	if ! existing_candidate="$$(docker image ls --quiet --no-trunc "$$candidate_image")"; then \
		printf '%s\n' "Cannot inspect dependency image candidate: $$candidate_image." >&2; exit 2; \
	fi; \
	if [ -n "$$existing_candidate" ]; then \
		printf '%s\n' "Dependency image candidate already exists: $$candidate_image." >&2; exit 2; \
	fi; \
	printf '%s\n' "$$candidate_image" >"$$work_dir/candidate-image.txt"; \
	compose_started=1; build_uncertain=1; \
	$(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_SNAPSHOT_COMPOSE) run --build --rm npm-deps-stage-node-modules; \
	build_uncertain=0; \
	test -d "$$build_context/node_modules"; \
	cp "$$snapshot_root/docker/containers/npm-deps/Dockerfile" "$$build_context/Dockerfile"; \
	build_uncertain=1; candidate_unidentified=1; \
	$(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_SNAPSHOT_COMPOSE) build npm-deps; \
	build_uncertain=0; \
	candidate_id="$$(docker image inspect --format '{{.Id}}' "$$candidate_image")"; \
	if [[ ! "$$candidate_id" =~ ^sha256:[0-9a-f]{64}$$ ]]; then \
		printf '%s\n' "Dependency image candidate has an invalid identity: $$candidate_image." >&2; candidate_id=; exit 2; \
	fi; \
	candidate_unidentified=0; \
	NPM_DEPS_BUILD_FINGERPRINT_LABEL="$(NPM_DEPS_BUILD_FINGERPRINT_LABEL)" \
		"$$snapshot_root/$(NPM_DEPS_IMAGE_PUBLISHER)" \
		"$$candidate_image" "$$published_image" "$$admitted_fingerprint" \
		"$(CURDIR)" "$(DOCKER_BASE_IMAGE_NODE)" \
		"$$snapshot_root/$(NPM_DEPS_BUILD_FINGERPRINTER)" "$$commit_marker"
endef

# Argument 4 carries optional inner-Make command-line assignments. Environment
# values cannot override this Makefile's image defaults.
define RUN_BOUNDED_INTEGRATION
	@status=0; \
	timeout --kill-after=2s "$(1)" \
		$(LOCAL_DOCKER_LOCK) $(if $(NMR_GUI_DOCKER_ENDPOINT_ID),,--context "$${DOCKER_CONTEXT:-}") \
			--admit-endpoint -- \
			$(MAKE) --no-print-directory $(4) "$(2)" || status="$$?"; \
	case "$$status" in \
		124|137) printf '%s\n' '$(2) exceeded its operation deadline. $(3)' >&2; exit 2 ;; \
		*) exit "$$status" ;; \
	esac
endef

define CHECK_INTEGRATION_ADMISSION
	@$(MAKE) --no-print-directory "guard-project-ownership/$(1)"; \
	inspection_directory=; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ -n "$$inspection_directory" ]; then rm -rf -- "$$inspection_directory" || cleanup_status="$$?"; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'Integration admission inspection cleanup failed.' >&2 || true; \
			if [ "$$status" -eq 0 ]; then status="$$cleanup_status"; fi; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,inspection_directory,-d); \
	config_file="$$inspection_directory/compose.json"; \
	$(FINAL_IMAGE_ENV) $(2) config --format json >"$$config_file"; \
	python3 $(INTEGRATION_STATE_CHECKER) admit \
		--config "$$config_file" \
		--project "$(3)" \
		--service "$(4)" \
		--topology "$(6)" \
		--origin "$${NMR_API_ORIGIN}" \
		--network "$${NMR_GUI_EDGE_NETWORK}" \
		--alias "$(5)"
endef

define CHECK_INTEGRATION_STATUS
	@inspection_directory=; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ -n "$$inspection_directory" ]; then rm -rf -- "$$inspection_directory" || cleanup_status="$$?"; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'Integration status inspection cleanup failed.' >&2 || true; \
			if [ "$$status" -eq 0 ]; then status="$$cleanup_status"; fi; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,inspection_directory,-d); \
	config_file="$$inspection_directory/compose.json"; \
	container_inspect="$$inspection_directory/containers.json"; \
	network_inspect="$$inspection_directory/networks.json"; \
	volume_inspect="$$inspection_directory/volumes.json"; \
	$(FINAL_IMAGE_ENV) $(1) config --format json >"$$config_file"; \
	hash_output="$$( $(FINAL_IMAGE_ENV) $(1) config --hash "$(3)")"; \
	read -r hash_service service_hash extra <<<"$$hash_output"; \
	if [ "$$hash_service" != "$(3)" ] || [ -z "$$service_hash" ] || [ -n "$${extra:-}" ]; then \
		printf '%s\n' 'Compose returned an invalid service hash.' >&2; \
		exit 2; \
	fi; \
	$(call WRITE_PROJECT_RESOURCE_INSPECTIONS,,$(2),$$container_inspect,$$network_inspect,$$volume_inspect); \
	python3 $(INTEGRATION_STATE_CHECKER) status \
		--config "$$config_file" \
		--containers "$$container_inspect" \
		--networks "$$network_inspect" \
		--volumes "$$volume_inspect" \
		--project "$(2)" \
		--service "$(3)" \
		--topology "$(5)" \
		--service-hash "$$service_hash" \
		--origin "$${NMR_API_ORIGIN}" \
		--network "$${NMR_GUI_EDGE_NETWORK}" \
		--alias "$(4)" \
		--working-dir "$$(realpath "$(RUNTIME_COMPOSE_WORKING_DIR)")" \
		--receipt-label "$(6)" \
		--receipt-value "$(7)" \
		$(if $(8),--publication-label "$(8)" --publication-value "$(9)")
endef

define ASSERT_PROJECT_RETIRED
	$(1) bash docker/operations/assert-compose-project-retired.sh "$(2)"
endef

define DOWN_OWNED_PROJECT_AFTER_READ
	if [ "$${#container_ids[@]}" -eq 0 ] && [ "$${#network_ids[@]}" -eq 0 ] && \
		[ "$${#volume_names[@]}" -eq 0 ]; then exit 0; fi; \
	$(1) $(MAKE) --no-print-directory "guard-project-ownership/$(2)"; \
	$(1) $(DOWN_COMPOSE_ENV) $(4) down --remove-orphans; \
	$(call ASSERT_PROJECT_RETIRED,$(1),$(3))
endef

define DOWN_OWNED_PROJECT
	@$(call READ_PROJECT_RESOURCE_IDS,$(1),$(3)); \
	$(call DOWN_OWNED_PROJECT_AFTER_READ,$(1),$(2),$(3),$(4))
endef

define ASSERT_WEB_IMAGE_RECEIPT
	built_revision="$$( $(1) docker image inspect \
		--format '{{index .Config.Labels "$(WEB_ADMITTED_REVISION_LABEL)"}}' "$(3)")"; \
	built_publication="$$( $(1) docker image inspect \
		--format '{{index .Config.Labels "$(WEB_PUBLICATION_LABEL)"}}' "$(3)")"; \
	if [ "$$built_revision" != "$(2)" ]; then \
		printf '%s\n' 'Built web image does not carry the expected revision receipt.' >&2; \
		exit 2; \
	fi; \
	if [ "$$built_publication" != "$(4)" ]; then \
		printf '%s\n' 'Built web image does not carry the expected publication receipt.' >&2; \
		exit 2; \
	fi
endef

define BUILD_WEB_IMAGE
	WEB_BUILD_CONTEXT="$(1)" \
	WEB_ADMITTED_REVISION_LABEL="$(WEB_ADMITTED_REVISION_LABEL)" \
	WEB_ADMITTED_REVISION="$(3)" \
	WEB_PUBLICATION_LABEL="$(WEB_PUBLICATION_LABEL)" \
	WEB_PUBLICATION="$(4)" \
	$(DOCKER_BASE_IMAGE_ENV) \
	NPM_DEPS_IMAGE="$(5)" \
	WEB_IMAGE="$(2)" \
	$(DOCKER_COMPOSE) -p $(WEB_BUILD_PROJECT) \
		-f "$(1)/docker/compose/web.build-from-source.yml" build web
endef

define REMOVE_UNUSED_ADMITTED_WEB_IMAGE
	$(1) WEB_ADMITTED_REVISION_LABEL="$(WEB_ADMITTED_REVISION_LABEL)" \
		WEB_PUBLICATION_LABEL="$(WEB_PUBLICATION_LABEL)" \
		WEB_ADMITTED_IMAGE_PREFIX="$(WEB_ADMITTED_IMAGE_PREFIX)" \
		WEB_ADMITTED_IMAGE="$(2)" \
		WEB_ADMITTED_REVISION="$(3)" \
		WEB_ADMITTED_IMAGE_ID="$(4)" \
		$(ADMITTED_WEB_IMAGE_CLEANER)
endef



# The web build, its mutable local tag, derivative browser-proof tags, and every
# consumer form one operation. Holding this lock prevents another lane from
# replacing any of those images between admission and use.
define RUN_WITH_WEB_IMAGE_LOCK
	@$(LOCAL_DOCKER_LOCK) web-image -- \
		$(MAKE) --no-print-directory $(1)
endef

define RUN_WITH_BOUNDED_WEB_IMAGE_LOCK
	@$(LOCAL_DOCKER_LOCK) web-image \
		--timeout "$(INTEGRATION_LOCK_TIMEOUT)" -- \
		$(MAKE) --no-print-directory $(1)
endef

define RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK
	@$(LOCAL_DOCKER_LOCK) $(if $(NMR_GUI_DOCKER_ENDPOINT_ID),,--context "$${DOCKER_CONTEXT:-}") $(1) \
		--timeout "$(INTEGRATION_LOCK_TIMEOUT)" -- \
		$(MAKE) --no-print-directory $(2)
endef

define READ_NPM_DEPS_IMAGE_LABEL
	image_id="$$( $(1) docker image ls --quiet --no-trunc "$(NPM_DEPS_IMAGE)")" || { \
		printf '%s\n' 'Dependency image state could not be read from Docker.' >&2; \
		exit 2; \
	}; \
	label=; \
	if [ -n "$$image_id" ]; then \
		label="$$( $(1) docker image inspect \
			--format '{{index .Config.Labels "$(NPM_DEPS_BUILD_FINGERPRINT_LABEL)"}}' \
			"$$image_id")" || { \
			printf '%s\n' 'Dependency image receipt could not be read from Docker.' >&2; \
			exit 2; \
		}; \
	fi;
endef

define ENSURE_NPM_DEPS_IMAGE
	$(call READ_NPM_DEPS_IMAGE_LABEL,) \
	if [ "$$label" != "$(NPM_DEPS_BUILD_FINGERPRINT)" ]; then \
		printf '%s\n' 'npm-deps image missing or stale; rebuilding.'; \
		$(MAKE) guard-docker-base-images/npm-deps-present guard-non-root-host-writes guard-host-output-tools; \
		$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE); \
	fi
endef

define RUN_WITH_NPM_DEPS_IMAGE_LOCK
	@$(LOCAL_DOCKER_LOCK) npm-deps -- \
		$(MAKE) --no-print-directory $(1)
endef

define RUN_WITH_RUNTIME_LOCK
	@$(LOCAL_DOCKER_LOCK) $(1) -- \
		$(MAKE) --no-print-directory $(2)
endef

define RUN_WITH_LOCAL_DOCKER_ENDPOINT
	@$(LOCAL_DOCKER_LOCK) --admit-endpoint -- \
		$(MAKE) --no-print-directory $(1)
endef

define STOP_RUNTIME
	@$(MAKE) --no-print-directory guard-project-ownership/$(1); \
	$(COMPOSE_SERVICE_SUPERVISOR) --request-stop "$(2)" -- \
		$(LOCAL_DOCKER_LOCK) $(3) --timeout "$(RUNTIME_STOP_WAIT_SECONDS)" -- \
		$(COMPOSE_SERVICE_SUPERVISOR) --accept-published -- \
		$(MAKE) --no-print-directory $(4)
endef

define SUPERVISE_RUNNING_SERVICE
	@$(COMPOSE_SERVICE_SUPERVISOR) \
		--service $(2) \
		--stop-request-dir "$(3)" \
		--down-target $(4) -- \
		env $(1)
endef

npm-deps/image/build-from-package-lock: guard-npm-deps-build-fingerprint-valid guard-docker-base-images/npm-deps-present guard-non-root-host-writes guard-host-output-tools
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_npm-deps/image/build-from-package-lock)

_npm-deps/image/build-from-package-lock:
	@$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)

npm-deps/image/ensure-built-from-package-lock: guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_npm-deps/image/ensure-built-from-package-lock)

_npm-deps/image/ensure-built-from-package-lock:
	@$(ENSURE_NPM_DEPS_IMAGE)

# Both policies share one reviewed plan and the same lock order as web builds.
.PHONY: cleanup/images/preview cleanup/images/apply _cleanup/images/preview _cleanup/images/apply __cleanup/images/preview __cleanup/images/apply
cleanup/images/preview cleanup/images/apply: guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_WEB_IMAGE_LOCK,_$@)

_cleanup/images/preview _cleanup/images/apply:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_$@)

__cleanup/images/preview __cleanup/images/apply: private export NMR_GUI_CLEANUP_PLAN := $(value CLEANUP_PLAN)
__cleanup/images/preview __cleanup/images/apply:
	@if [[ '$(@F)' == apply && -z "$$NMR_GUI_CLEANUP_PLAN" ]]; then \
		printf '%s\n' 'Image cleanup apply requires CLEANUP_PLAN=<reviewed JSON path>.' >&2; exit 2; \
	fi; \
	WEB_ADMITTED_REVISION_LABEL='$(WEB_ADMITTED_REVISION_LABEL)' \
	WEB_PUBLICATION_LABEL='$(WEB_PUBLICATION_LABEL)' \
	WEB_ADMITTED_IMAGE_PREFIX='$(WEB_ADMITTED_IMAGE_PREFIX)' \
	WEB_CANDIDATE_IMAGE_PREFIX='$(WEB_CANDIDATE_IMAGE_PREFIX)' \
	NPM_DEPS_IMAGE_PREFIX='$(NPM_DEPS_IMAGE_PREFIX)' \
	NPM_DEPS_CANDIDATE_IMAGE_PREFIX='$(NPM_DEPS_CANDIDATE_IMAGE_PREFIX)' \
	NPM_DEPS_CURRENT_IMAGE='$(NPM_DEPS_IMAGE)' \
	NPM_DEPS_BUILD_FINGERPRINT_LABEL='$(NPM_DEPS_BUILD_FINGERPRINT_LABEL)' \
		python3 -I -B docker/operations/image_cleanup.py '$(@F)' $(if $(filter apply,$(@F)),--plan "$$NMR_GUI_CLEANUP_PLAN",)

# Same offline version policy as the API suite; no sibling checkout is needed.
.PHONY: tests/dependency-versions _tests/dependency-versions
tests/dependency-versions:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_tests/dependency-versions)

_tests/dependency-versions:
	@$(DOCKER_BASE_IMAGE_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps python-policy-tests python3 tests/integration/test_dependency_versions.py

tests: tests/unit tests/repo-checks

guard-api-contract-generated-output:
	@output_dir="$(CURDIR)/app/src/generated/nmr-api"; \
	test ! -L "$$output_dir" && test -d "$$output_dir" || { \
		printf '%s\n' 'Generated API contract output must be a pre-existing non-symlink directory.' >&2; \
		exit 2; \
	}; \
	[ "$$(realpath "$$output_dir")" = "$$output_dir" ] || { \
		printf '%s\n' 'Generated API contract output resolves outside its reviewed directory.' >&2; \
		exit 2; \
	}

api-contract/generate: guard-non-root-host-writes guard-api-contract-generated-output guard-npm-deps-build-fingerprint-valid guard-host-output-tools
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_api-contract/generate)

_api-contract/generate:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$(CURDIR)/app/src/generated/nmr-api); \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		API_CONTRACT_SOURCE_DIR="$(CURDIR)/api-contract" \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate

api-contract/check-generated: guard-api-contract-generated-output guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_api-contract/check-generated)

_api-contract/check-generated:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(COMPOSE_HOST_IDENTITY) \
		API_CONTRACT_SOURCE_DIR="$(CURDIR)/api-contract" \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate \
			npm run check:api-contract-generated

tests/unit: guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/unit)

_tests/unit:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	API_CONTRACT_SOURCE_DIR="$(CURDIR)/api-contract" \
	API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(FINAL_IMAGE_ENV) $(TESTS_UNIT_COMPOSE) run --rm --no-deps unit-tests

tests/repo-checks: guard-reviewed-top-level runtime/compose/check api-contract/check-generated guard-npm-deps-build-fingerprint-valid
	@tests/integration/test-api-contract-mount-guard.sh
	@tests/integration/test-molecule-reference-receipt.sh
	@tests/integration/test-npm-deps-build-fingerprint.sh
	@tests/integration/test-package-lock-update-workspace.sh
	@tests/integration/test-project-inspection-workspaces.sh
	@bash tests/integration/test-owned-container-cleanup.sh
	@bash tests/integration/test-web-smoke-cleanup.sh
	@bash tests/integration/test-signed-lifecycle-cleanup.sh
	@bash tests/integration/test-host-tools-bootstrap.sh
	# Recursive Make endpoint pinning belongs to the host operator preflights.
	python3 -I -B tests/integration/local_docker_lock.py -v
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/repo-checks)

messages/inventory: guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_messages/inventory)

_messages/inventory:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(DOCKER_BASE_IMAGE_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks \
		node tests/repo-checks/user-message-inventory.mjs

_tests/repo-checks:
	python3 -I -B tests/system/api-fixture.py check
	bash tests/integration/test-api-fixture-contract.sh
	python3 -I -B tests/integration/api-fixture-import-proof.py
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(DOCKER_BASE_IMAGE_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks; \
	$(DOCKER_BASE_IMAGE_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps python-policy-tests

tests/browser: guard-molecule-reference-receipt
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/browser)

.PHONY: tests/browser/startup _tests/browser/startup
tests/browser/startup:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/browser/startup)

_tests/browser/startup: guard-docker-base-images/browser-present _web/image/build-from-source
	$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) build browser-tests
	@$(MAKE) --no-print-directory guard-project-ownership/browser
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/browser/production BROWSER_TEST_ARGUMENTS=tests/e2e/workspace-dev-startup.test.mjs)

tests/signed-invitation-projects:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/signed-invitation-projects)

tests/signed-job-lifecycle:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/signed-job-lifecycle)

.PHONY: tests/signed-upload-lifecycle _tests/signed-upload-lifecycle tests/api-fixture/check
tests/api-fixture/check:
	python3 -I -B tests/system/api-fixture.py check
	bash tests/integration/test-api-fixture-contract.sh

tests/signed-upload-lifecycle:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/signed-upload-lifecycle)

_tests/signed-invitation-projects: SIGNED_LIFECYCLE_SCENARIO = invitations
_tests/signed-job-lifecycle: SIGNED_LIFECYCLE_SCENARIO = job
_tests/signed-upload-lifecycle: SIGNED_LIFECYCLE_SCENARIO = upload
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects: private export NMR_API_CANDIDATE_REVISION := $(value CANDIDATE_API_REVISION)
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects: private export NMR_API_CANDIDATE_REPOSITORY := $(NMR_API_REPO)
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects: guard-docker-base-images/browser-present
	@if [ "$(origin CANDIDATE_API_REVISION)" != undefined ]; then \
		if [ "$(origin CANDIDATE_API_REVISION)" != 'command line' ] || [ -z "$$NMR_API_CANDIDATE_REVISION" ]; then \
			printf '%s\n' 'CANDIDATE_API_REVISION must be a nonempty Make command-line assignment.' >&2; exit 2; \
		fi; \
	fi
	@test "$(SIGNED_LIFECYCLE_SCENARIO)" != invitations || test -n "$$NMR_API_CANDIDATE_REVISION" || { echo 'Native Project invitation qualification requires CANDIDATE_API_REVISION=<commit>.' >&2; exit 2; }
	$(MAKE) --no-print-directory _web/image/build-from-source
	@$(ENSURE_NPM_DEPS_IMAGE); \
	DOCKER_BASE_IMAGE_PLAYWRIGHT='$(DOCKER_BASE_IMAGE_PLAYWRIGHT)' \
	BROWSER_TESTS_IMAGE='$(BROWSER_TESTS_IMAGE)' \
	NPM_DEPS_IMAGE='$(NPM_DEPS_IMAGE)' \
	WEB_IMAGE='$(WEB_IMAGE)' \
		$(LOCAL_DOCKER_LOCK) npm-deps -- \
			tests/system/rehearse-signed-job-lifecycle.sh $(SIGNED_LIFECYCLE_SCENARIO)

guard-molecule-reference-receipt:
	@$(MOLECULE_REFERENCE_RECEIPT_TOOL) --check $(MOLECULE_REFERENCE_RECEIPT) $(DOCKER_BASE_IMAGE_PLAYWRIGHT)

_tests/browser: guard-docker-base-images/browser-present _web/image/build-from-source
	@$(call ASSERT_WEB_IMAGE_RECEIPT,,$(WEB_UNADMITTED_REVISION),$(WEB_IMAGE),$(WEB_IMAGE))
	$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) build browser-tests
	$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) build web
	@$(MAKE) --no-print-directory guard-project-ownership/browser
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/browser/production)
	@$(MAKE) --no-print-directory _tests/browser/depiction

_tests/browser/production:
	@cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT INT TERM; \
		if [ "$$status" -ne 0 ]; then \
			$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) logs dev web >&2 || true; \
		fi; \
		$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) \
			down --remove-orphans >/dev/null 2>&1 || cleanup_status="$$?"; \
		if ! ( $(call ASSERT_PROJECT_RETIRED,,$(TESTS_BROWSER_PROJECT)) ); then cleanup_status=2; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then printf '%s\n' 'Browser test cleanup did not complete.' >&2; fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then status="$$cleanup_status"; fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	trap 'exit 130' INT; \
	trap 'exit 143' TERM; \
	$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) \
		down --remove-orphans >/dev/null; \
	$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) \
		up --detach --no-build --pull never --wait --wait-timeout 40 dev web; \
	$(TESTS_BROWSER_ENV) $(TESTS_PRODUCTION_BROWSER_COMPOSE) \
		run --rm --no-deps browser-tests $(BROWSER_TEST_ARGUMENTS)

_tests/browser/depiction:
	@cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT INT TERM; \
		if [ "$$status" -ne 0 ]; then \
			$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) logs dev web >&2 || true; \
		fi; \
		$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) \
			down --remove-orphans >/dev/null 2>&1 || cleanup_status="$$?"; \
		if ! ( $(call ASSERT_PROJECT_RETIRED,,$(TESTS_BROWSER_PROJECT)) ); then cleanup_status=2; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then printf '%s\n' 'Depiction test cleanup did not complete.' >&2; fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then status="$$cleanup_status"; fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	trap 'exit 130' INT; \
	trap 'exit 143' TERM; \
	$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) \
		down --remove-orphans >/dev/null; \
	$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) \
		up --detach --no-build --pull never --wait --wait-timeout 20 dev web; \
	$(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_COMPOSE) \
		run --rm --no-deps browser-visual

tests/depiction-references/update: guard-non-root-host-writes guard-host-output-tools
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/depiction-references/update)

_tests/depiction-references/update: guard-docker-base-images/browser-present _web/image/build-from-source
	@$(call ASSERT_WEB_IMAGE_RECEIPT,,$(WEB_UNADMITTED_REVISION),$(WEB_IMAGE),$(WEB_IMAGE))
	$(COMPOSE_HOST_IDENTITY) $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) \
		build web browser-reference-update
	@$(MAKE) --no-print-directory guard-project-ownership/browser
	@cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT INT TERM; \
		if [ "$$status" -ne 0 ]; then \
			$(COMPOSE_HOST_IDENTITY) $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) logs web >&2 || true; \
		fi; \
		$(COMPOSE_HOST_IDENTITY) $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) \
			down --remove-orphans >/dev/null 2>&1 || cleanup_status="$$?"; \
		if ! ( $(call ASSERT_PROJECT_RETIRED,,$(TESTS_BROWSER_PROJECT)) ); then cleanup_status=2; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then printf '%s\n' 'Depiction reference cleanup did not complete.' >&2; fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then status="$$cleanup_status"; fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	trap 'exit 130' INT; \
	trap 'exit 143' TERM; \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$(CURDIR)/tests/e2e/fixtures/molecule-structure/references); \
	$(COMPOSE_HOST_IDENTITY) $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) \
		down --remove-orphans >/dev/null; \
	$(COMPOSE_HOST_IDENTITY) $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) \
		up --detach --no-build --pull never --wait --wait-timeout 20 web; \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" $(TESTS_DEPICTION_ENV) $(TESTS_DEPICTION_UPDATE_COMPOSE) \
		run --rm --no-deps browser-reference-update
	$(MOLECULE_REFERENCE_RECEIPT_TOOL) --write $(MOLECULE_REFERENCE_RECEIPT) $(DOCKER_BASE_IMAGE_PLAYWRIGHT)
	@printf '%s\n' \
		'Candidate molecule references written. Review the Git image changes before accepting them.'

tests/integration-runtime:
	tests/integration/rehearse-runtime.sh

integration/dev-local/check:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_CHECK_TIMEOUT),_integration/dev-local/check,)

integration/dev/check:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_CHECK_TIMEOUT),_integration/dev/check,)

integration/web/check:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_CHECK_TIMEOUT),_integration/web/check,,WEB_IMAGE="$(WEB_INTEGRATION_IMAGE)")

integration/dev-local/status:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_STATUS_TIMEOUT),_integration/dev-local/status,)

integration/dev/status:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_STATUS_TIMEOUT),_integration/dev/status,)

integration/web/status:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_STATUS_TIMEOUT),_integration/web/status,,WEB_IMAGE="$(WEB_INTEGRATION_IMAGE)")

integration/dev-local/down:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_DOWN_TIMEOUT),_integration/dev-local/down-with-runtime-lock,Teardown may be partial.)

integration/dev/down:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_DOWN_TIMEOUT),_integration/dev/down-with-runtime-lock,Teardown may be partial.)

integration/web/down:
	$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_DOWN_TIMEOUT),_integration/web/down-with-runtime-lock,Teardown may be partial.)

_integration/dev-local/down-with-runtime-lock:
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-local-runtime,_integration/dev-local/down)

_integration/dev/down-with-runtime-lock:
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-runtime,_integration/dev/down)

_integration/web/down-with-runtime-lock:
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,web-runtime,_integration/web/down)

_integration/dev-local/check: guard-integration-topology/dev-local guard-nmr-api-origin-https guard-nmr-gui-edge-network-handoff guard-integration-npm-deps-inputs
	$(call CHECK_INTEGRATION_ADMISSION,dev-local,$(DEV_LOCAL_COMPOSE),$(DEV_LOCAL_COMPOSE_PROJECT),dev,nmr-gui-dev-local,dev-local)

_integration/dev/check: guard-integration-topology/dev guard-nmr-api-origin-https guard-nmr-gui-edge-network-handoff guard-integration-npm-deps-inputs
	$(call CHECK_INTEGRATION_ADMISSION,dev,$(DEV_COMPOSE),$(DEV_COMPOSE_PROJECT),dev,nmr-gui-dev,dev)

_integration/web/check: guard-integration-topology/web guard-nmr-api-origin-https guard-nmr-gui-edge-network-handoff guard-integration-web-deployment-inputs
	$(call CHECK_INTEGRATION_ADMISSION,web,$(WEB_COMPOSE),$(WEB_COMPOSE_PROJECT),web,nmr-gui-web,web)

_integration/dev-local/status: guard-integration-topology/dev-local guard-nmr-api-origin-https guard-nmr-gui-edge-network-handoff
	$(call CHECK_INTEGRATION_STATUS,$(DEV_LOCAL_COMPOSE),$(DEV_LOCAL_COMPOSE_PROJECT),dev,nmr-gui-dev-local,dev-local,$(NPM_DEPS_BUILD_FINGERPRINT_LABEL),$(NPM_DEPS_BUILD_FINGERPRINT))

_integration/dev/status: guard-integration-topology/dev guard-nmr-api-origin-https guard-nmr-gui-edge-network-handoff
	$(call CHECK_INTEGRATION_STATUS,$(DEV_COMPOSE),$(DEV_COMPOSE_PROJECT),dev,nmr-gui-dev,dev,$(NPM_DEPS_BUILD_FINGERPRINT_LABEL),$(NPM_DEPS_BUILD_FINGERPRINT))

_integration/web/status: guard-integration-topology/web guard-nmr-api-origin-https guard-nmr-gui-edge-network-handoff
	$(call CHECK_INTEGRATION_STATUS,$(WEB_COMPOSE),$(WEB_COMPOSE_PROJECT),web,nmr-gui-web,web,$(WEB_ADMITTED_REVISION_LABEL),$$(git rev-parse --verify HEAD),$(WEB_PUBLICATION_LABEL),$(WEB_INTEGRATION_IMAGE))

define CONVERGE_INTEGRATION_VITE
	@$(MAKE) --no-print-directory integration/$(1)/check; \
	$(ENSURE_NPM_DEPS_IMAGE); \
	$(MAKE) --no-print-directory guard-nmr-gui-edge-network-present; \
	$(MAKE) --no-print-directory guard-project-ownership/$(1); \
	if [ -n "$(3)" ]; then \
		$(COMPOSE_SERVICE_SUPERVISOR) --require-no-live-stop "$(3)"; \
	fi; \
	$(FINAL_IMAGE_ENV) $(2) up \
			--detach --wait --wait-timeout $(INTEGRATION_HEALTH_TIMEOUT) \
			--no-build --pull never --remove-orphans dev; \
	$(MAKE) --no-print-directory integration/$(1)/status
endef

integration/dev-local/up: api-contract/check-generated
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-local-runtime,_integration/dev-local/up-with-npm-lock)

integration/dev/up: api-contract/check-generated
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-runtime,_integration/dev/up-with-npm-lock)

_integration/dev-local/up-with-npm-lock:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_integration/dev-local/up)

_integration/dev/up-with-npm-lock:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_integration/dev/up)

_integration/dev-local/up:
	$(call CONVERGE_INTEGRATION_VITE,dev-local,$(DEV_LOCAL_COMPOSE),$(DEV_LOCAL_STOP_REQUEST_DIR))

_integration/dev/up:
	$(call CONVERGE_INTEGRATION_VITE,dev,$(DEV_COMPOSE),$(DEV_STOP_REQUEST_DIR))

integration/web/up: api-contract/check-generated
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,web-runtime,_integration/web/up-with-image-lock)

_integration/web/up-with-image-lock:
	$(call RUN_WITH_BOUNDED_WEB_IMAGE_LOCK,_integration/web/up)

_integration/web/up:
	@$(MAKE) --no-print-directory integration/web/check; \
	admitted_revision="$$(git rev-parse --verify HEAD)"; \
	admitted_image="$(WEB_ADMITTED_IMAGE_PREFIX)$$admitted_revision"; \
	admitted_image_id=""; \
	cleanup() { \
		status="$$?"; cleanup_status=0; \
		if [ -z "$$admitted_image_id" ]; then \
			admitted_image_id="$$(docker image ls --no-trunc --quiet "$$admitted_image")" || \
				cleanup_status="$$?"; \
		fi; \
		if [ -n "$$admitted_image_id" ]; then \
			$(call REMOVE_UNUSED_ADMITTED_WEB_IMAGE,,$$admitted_image,$$admitted_revision,$$admitted_image_id) || cleanup_status="$$?"; \
		fi; \
		if [ "$$cleanup_status" -ne 0 ]; then printf '%s\n' 'Admitted web image cleanup failed.' >&2; fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then status="$$cleanup_status"; fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(MAKE) --no-print-directory \
			WEB_IMAGE="$$admitted_image" \
			INTEGRATION_WEB_ADMITTED_REVISION="$$admitted_revision" \
			_integration/web/image/build-from-source; \
	admitted_image_id="$$(docker image inspect \
		--format '{{.Id}}' "$$admitted_image")"; \
	$(call ASSERT_WEB_IMAGE_RECEIPT,,$$admitted_revision,$$admitted_image,$$admitted_image); \
	$(MAKE) --no-print-directory guard-nmr-gui-edge-network-present; \
	$(MAKE) --no-print-directory guard-project-ownership/web; \
	$(COMPOSE_SERVICE_SUPERVISOR) --require-no-live-stop "$(WEB_STOP_REQUEST_DIR)"; \
	NPM_DEPS_IMAGE="$(NPM_DEPS_IMAGE)" WEB_IMAGE="$$admitted_image" $(WEB_COMPOSE) up \
			--detach --wait --wait-timeout $(INTEGRATION_HEALTH_TIMEOUT) \
			--no-build --pull never --remove-orphans web; \
	$(MAKE) --no-print-directory WEB_IMAGE="$$admitted_image" integration/web/status

_integration/dev-local/down:
	@$(COMPOSE_SERVICE_SUPERVISOR) --complete-teardown "$(DEV_LOCAL_STOP_REQUEST_DIR)" -- \
		$(MAKE) --no-print-directory _integration/dev-local/down-project

_integration/dev-local/down-project:
	$(call DOWN_OWNED_PROJECT,,dev-local,$(DEV_LOCAL_COMPOSE_PROJECT),$(DEV_LOCAL_COMPOSE))

_integration/dev/down:
	@$(COMPOSE_SERVICE_SUPERVISOR) --complete-teardown "$(DEV_STOP_REQUEST_DIR)" -- \
		$(MAKE) --no-print-directory _integration/dev/down-project

_integration/dev/down-project:
	$(call DOWN_OWNED_PROJECT,,dev,$(DEV_COMPOSE_PROJECT),$(DEV_COMPOSE))

_integration/web/down:
	@$(COMPOSE_SERVICE_SUPERVISOR) --complete-teardown "$(WEB_STOP_REQUEST_DIR)" -- \
		$(MAKE) --no-print-directory _integration/web/down-project

_integration/web/down-project:
	$(call DOWN_OWNED_PROJECT,,web,$(WEB_COMPOSE_PROJECT),$(WEB_COMPOSE))

dev/up: api-contract/check-generated guard-nmr-gui-edge-network-present guard-nmr-api-origin-https
	$(call RUN_WITH_RUNTIME_LOCK,dev-runtime,_dev/run)

_dev/run:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_dev/start)
	$(call SUPERVISE_RUNNING_SERVICE,$(FINAL_IMAGE_ENV) $(DEV_COMPOSE),dev,$(DEV_STOP_REQUEST_DIR),_dev/down-final)

_dev/start:
	@$(MAKE) --no-print-directory guard-project-ownership/dev; \
	$(ENSURE_NPM_DEPS_IMAGE); \
	$(COMPOSE_SERVICE_SUPERVISOR) --require-no-live-stop "$(DEV_STOP_REQUEST_DIR)"; \
	$(FINAL_IMAGE_ENV) $(DEV_COMPOSE) up --detach --no-build --pull never --remove-orphans dev

dev/down:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_dev/down)

_dev/down:
	$(call STOP_RUNTIME,dev,$(DEV_STOP_REQUEST_DIR),dev-runtime,_dev/down-final)

_dev/down-final:
	$(call DOWN_OWNED_PROJECT,,dev,$(DEV_COMPOSE_PROJECT),$(DEV_COMPOSE))

dev/solo/up: api-contract/check-generated guard-nmr-api-origin-https
	$(call RUN_WITH_RUNTIME_LOCK,dev-solo-runtime,_dev/solo/run)

_dev/solo/run:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_dev/solo/start)
	$(call SUPERVISE_RUNNING_SERVICE,$(RUNTIME_OWNER_ENV) $(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE),dev,$(DEV_SOLO_STOP_REQUEST_DIR),_dev/solo/down-final)

_dev/solo/start:
	@$(MAKE) --no-print-directory guard-project-ownership/dev-solo; \
	$(ENSURE_NPM_DEPS_IMAGE); \
	$(COMPOSE_SERVICE_SUPERVISOR) --require-no-live-stop "$(DEV_SOLO_STOP_REQUEST_DIR)"; \
	$(RUNTIME_OWNER_ENV) $(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) up --detach --no-build --pull never --remove-orphans dev

dev/solo/down:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_dev/solo/down)

_dev/solo/down:
	$(call STOP_RUNTIME,dev-solo,$(DEV_SOLO_STOP_REQUEST_DIR),dev-solo-runtime,_dev/solo/down-final)

_dev/solo/down-final:
	$(call DOWN_OWNED_PROJECT,,dev-solo,$(DEV_SOLO_COMPOSE_PROJECT),$(DEV_SOLO_COMPOSE))

web/image/build-from-source: api-contract/check-generated
	$(call RUN_WITH_WEB_IMAGE_LOCK,_web/image/build-from-source)

_web/image/build-from-source: guard-docker-base-images/web-present guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,__web/image/build-from-source)

__web/image/build-from-source:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(call BUILD_WEB_IMAGE,$(CURDIR),$(WEB_IMAGE),$(WEB_UNADMITTED_REVISION),$(WEB_IMAGE),$(NPM_DEPS_IMAGE))

_integration/web/image/build-from-source: guard-docker-base-images/web-present guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,__integration/web/image/build-from-source)

__integration/web/image/build-from-source:
	@$(ENSURE_NPM_DEPS_IMAGE)
	@admitted_revision="$(INTEGRATION_WEB_ADMITTED_REVISION)"; \
	admitted_image="$(WEB_IMAGE)"; \
	work_dir=; \
	snapshot_root=; \
	candidate_image=; \
	candidate_id=; \
	build_uncertain=0; candidate_unidentified=0; \
	cleanup() { \
		status="$$?"; cleanup_status=0; candidate_retired=1; \
		trap - EXIT; trap '' INT TERM; \
		if [ -n "$$candidate_id" ]; then \
			if ! current_candidate_id="$$(docker image ls --quiet --no-trunc "$$candidate_image")"; then candidate_retired=0; \
			elif [ "$$current_candidate_id" = "$$candidate_id" ]; then \
				docker image rm --no-prune "$$candidate_image" >/dev/null || candidate_retired=0; \
			elif [ -n "$$current_candidate_id" ]; then candidate_retired=0; fi; \
		fi; \
		if [ "$$build_uncertain" -eq 1 ] || [ "$$candidate_unidentified" -eq 1 ] || [ "$$candidate_retired" -eq 0 ]; then \
			printf '%s\n' "Web build workspace retained because candidate retirement is unconfirmed: $$work_dir (candidate $$candidate_image)." >&2; \
			cleanup_status=2; \
		elif [ -n "$$work_dir" ]; then \
			rm -rf "$$work_dir" || cleanup_status="$$?"; \
		fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then \
			status="$$cleanup_status"; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	if [ -z "$$admitted_revision" ] || \
		[ "$$(git rev-parse --verify HEAD)" != "$$admitted_revision" ] || \
		[ -n "$$(git status --porcelain --untracked-files=all)" ]; then \
		printf '%s\n' 'Integration web image build requires the clean current HEAD.' >&2; \
		exit 2; \
	fi; \
	$(call ALLOCATE_OWNED_TEMP,work_dir,-d); \
	chmod 0700 "$$work_dir"; \
	snapshot_root="$$work_dir/source"; \
	mkdir "$$snapshot_root"; \
	git archive --format=tar --output="$$work_dir/source.tar" \
		"$$admitted_revision"; \
	tar -xf "$$work_dir/source.tar" -C "$$snapshot_root"; \
	rm -f "$$work_dir/source.tar"; \
	snapshot_fingerprint="$$( \
		"$$snapshot_root/$(NPM_DEPS_BUILD_FINGERPRINTER)" fingerprint \
			"$$snapshot_root" "$(DOCKER_BASE_IMAGE_NODE)" \
	)"; \
	if [ "$$snapshot_fingerprint" != "$(NPM_DEPS_BUILD_FINGERPRINT)" ]; then \
		printf '%s\n' 'Captured web source does not match the admitted dependency inputs.' >&2; \
		exit 2; \
	fi; \
	dependency_fingerprint="$$(docker image inspect \
		--format '{{index .Config.Labels "$(NPM_DEPS_BUILD_FINGERPRINT_LABEL)"}}' \
		"$(NPM_DEPS_IMAGE)")"; \
	if [ "$$dependency_fingerprint" != "$$snapshot_fingerprint" ]; then \
		printf '%s\n' 'Dependency image does not match the captured web source.' >&2; \
		exit 2; \
	fi; \
	candidate_image="$(WEB_CANDIDATE_IMAGE_PREFIX)$${work_dir##*.}"; \
	if ! existing_candidate="$$(docker image ls --quiet --no-trunc "$$candidate_image")"; then \
		printf '%s\n' "Cannot inspect web image candidate: $$candidate_image." >&2; exit 2; \
	fi; \
	if [ -n "$$existing_candidate" ]; then \
		printf '%s\n' "Web image candidate already exists: $$candidate_image." >&2; exit 2; \
	fi; \
	printf '%s\n' "$$candidate_image" >"$$work_dir/candidate-image.txt"; \
	build_uncertain=1; candidate_unidentified=1; \
	$(call BUILD_WEB_IMAGE,$$snapshot_root,$$candidate_image,$$admitted_revision,$$admitted_image,$(NPM_DEPS_IMAGE)); \
	build_uncertain=0; \
	candidate_id="$$(docker image inspect --format '{{.Id}}' "$$candidate_image")"; \
	if [[ ! "$$candidate_id" =~ ^sha256:[0-9a-f]{64}$$ ]]; then \
		printf '%s\n' "Web image candidate has an invalid identity: $$candidate_image." >&2; candidate_id=; exit 2; \
	fi; \
	candidate_unidentified=0; \
	if [ "$$(git rev-parse --verify HEAD)" != "$$admitted_revision" ] || \
		[ -n "$$(git status --porcelain --untracked-files=all)" ]; then \
		printf '%s\n' 'Checkout changed while building the admitted web image.' >&2; \
		exit 2; \
	fi; \
	export WEB_ADMITTED_REVISION_LABEL="$(WEB_ADMITTED_REVISION_LABEL)"; \
	export WEB_PUBLICATION_LABEL="$(WEB_PUBLICATION_LABEL)"; \
	exec "$$snapshot_root/docker/operations/publish-admitted-web-image.sh" \
		"$$candidate_image" "$$admitted_image" "$$admitted_revision" "$$work_dir"

web/test/runtime:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_web/test/runtime)

_web/test/runtime: guard-docker-base-images/npm-deps-present _web/image/build-from-source
	@$(call ASSERT_WEB_IMAGE_RECEIPT,,$(WEB_UNADMITTED_REVISION),$(WEB_IMAGE),$(WEB_IMAGE))
	@capture_dir=; stdout_file=; stderr_file=; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ -n "$$capture_dir" ]; then \
			if ! rm -f "$$stdout_file" "$$stderr_file"; then cleanup_status=2; fi; \
			if ! rmdir "$$capture_dir"; then cleanup_status=2; fi; \
		fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'Production web HTTP-origin probe cleanup failed.' >&2 || true; \
		fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then \
			status="$$cleanup_status"; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,capture_dir,-d); \
	stdout_file="$$capture_dir/stdout"; stderr_file="$$capture_dir/stderr"; \
	if bash docker/operations/run-owned-container.sh \
			-e NMR_API_ORIGIN=http://api.example.test:8080 \
			$(WEB_IMAGE) \
			true >"$$stdout_file" 2>"$$stderr_file"; then \
		printf '%s\n' 'Production web accepted an HTTP API origin.' >&2; \
		exit 2; \
	else \
		container_status="$$?"; \
	fi; \
	if [ "$$container_status" -ne 2 ]; then \
		cat "$$stderr_file" >&2; \
		printf '%s\n' \
			"Production web HTTP-origin probe exited with status $$container_status; expected status 2." >&2; \
		exit "$$container_status"; \
	fi; \
	expected_diagnostic='NMR_API_ORIGIN must be an HTTPS origin when HTTPS is required.'; \
	if ! printf '%s\n' "$$expected_diagnostic" | cmp -s - "$$stderr_file"; then \
		cat "$$stderr_file" >&2; \
		printf '%s\n' 'Production web rejected HTTP for an unexpected reason.' >&2; \
		exit 2; \
	fi; \
	if [ -s "$$stdout_file" ]; then \
		cat "$$stdout_file" >&2; \
		printf '%s\n' 'Production web HTTP-origin rejection produced unexpected output.' >&2; \
		exit 2; \
	fi
	@cid_dir=; cidfile=; web_name=; \
	web_cid=""; create_attempted=0; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; trap '' INT TERM; \
		if [ -z "$$web_cid" ] && [ -n "$$cidfile" ] && [ -s "$$cidfile" ]; then \
			if ! web_cid="$$(cat "$$cidfile")"; then web_cid=; fi; \
		fi; \
		if [[ -n "$$web_cid" && ! "$$web_cid" =~ ^[0-9a-f]{64}$$ ]]; then web_cid=; fi; \
		if [ -z "$$web_cid" ] && [ "$$create_attempted" -eq 1 ]; then \
			if recovered="$$(docker container inspect --format '{{.Id}} {{index .Config.Labels "io.github.numpde.nmr-gui.smoke"}}' "$$web_name" 2>/dev/null)"; then \
				read -r recovered_id recovered_owner recovered_extra <<< "$$recovered"; \
				if [[ "$$recovered_id" =~ ^[0-9a-f]{64}$$ ]] && [ "$$recovered_owner" = "$$web_name" ] && [ -z "$${recovered_extra:-}" ]; then web_cid="$$recovered_id"; \
				else printf '%s\n' "Production web smoke ownership could not be verified: $$web_name." >&2; cleanup_status=2; fi; \
			else cleanup_status=2; fi; \
		fi; \
		if [ -n "$$web_cid" ]; then \
			if [[ ! "$$web_cid" =~ ^[0-9a-f]{64}$$ ]]; then \
				printf '%s\n' 'Production web smoke returned an invalid container identity.' >&2; cleanup_status=2; \
			elif ! inspected="$$(docker container inspect --format '{{.Id}} {{index .Config.Labels "io.github.numpde.nmr-gui.smoke"}}' "$$web_cid" 2>/dev/null)"; then cleanup_status=2; \
			elif ! read -r inspected_id inspected_owner inspected_extra <<< "$$inspected" || \
				[[ "$$inspected_id" != "$$web_cid" || "$$inspected_owner" != "$$web_name" || -n "$${inspected_extra:-}" ]]; then cleanup_status=2; \
			else \
				if [ "$$status" -ne 0 ]; then docker logs "$$web_cid" >&2 || true; fi; \
				if ! docker rm --force "$$web_cid" >/dev/null; then cleanup_status=2; \
				elif ! remaining="$$(docker ps --all --quiet --no-trunc --filter "id=$$web_cid")" || [ -n "$$remaining" ]; then cleanup_status=2; fi; \
			fi; \
		elif [ "$$create_attempted" -eq 1 ]; then \
			printf '%s\n' "Production web smoke container identity is unavailable: $$web_name." >&2; cleanup_status=2; \
		fi; \
		if [ "$$cleanup_status" -eq 0 ] && [ -n "$$cid_dir" ]; then \
			if [ -n "$$cidfile" ] && ! rm -f "$$cidfile"; then cleanup_status=2; fi; \
			if [ -n "$$web_name" ] && ! rm -f "$$cid_dir/web.name"; then cleanup_status=2; fi; \
			if ! rmdir "$$cid_dir"; then cleanup_status=2; fi; \
		fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' "Production web smoke cleanup is unconfirmed; receipt retained at $$cid_dir." >&2 || true; \
		fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then \
			status="$$cleanup_status"; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,cid_dir,-d); \
	cidfile="$$cid_dir/web.cid"; \
	web_name="nmr-gui-web-smoke-$$(basename "$$cid_dir")-$$$$"; \
	printf '%s\n' "$$web_name" >"$$cid_dir/web.name"; \
	create_attempted=1; \
	docker run --detach \
		--name "$$web_name" \
		--label "io.github.numpde.nmr-gui.smoke=$$web_name" \
		--cidfile "$$cidfile" \
		--init \
		--network none \
		--read-only \
		--security-opt no-new-privileges:true \
		--cap-drop ALL \
		--pids-limit 128 \
		--memory 256m \
		--tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
		-e NMR_API_ORIGIN=https://api.example.test:8443 \
		$(WEB_IMAGE) >/dev/null; \
	web_cid="$$(cat "$$cidfile")"; \
	if [[ ! "$$web_cid" =~ ^[0-9a-f]{64}$$ ]]; then \
		printf '%s\n' 'Production web smoke returned an invalid container identity.' >&2; exit 2; \
	fi; \
	if ! inspected="$$(docker container inspect --format '{{.Id}} {{index .Config.Labels "io.github.numpde.nmr-gui.smoke"}}' "$$web_cid")"; then \
		printf '%s\n' "Production web smoke container could not be inspected: $$web_name." >&2; exit 2; \
	fi; \
	read -r inspected_id inspected_owner inspected_extra <<< "$$inspected"; \
	if [[ "$$inspected_id" != "$$web_cid" || "$$inspected_owner" != "$$web_name" || -n "$${inspected_extra:-}" ]]; then \
		printf '%s\n' "Production web smoke ownership could not be verified: $$web_name." >&2; exit 2; \
	fi; \
	bash docker/operations/run-owned-container.sh \
		--network "container:$$web_cid" \
		--read-only \
		--security-opt no-new-privileges:true \
		--cap-drop ALL \
		--pids-limit 32 \
		--memory 64m \
		--tmpfs /tmp:rw,noexec,nosuid,nodev,size=8m,mode=1777 \
		--user 65532:65532 \
		-e PYTHONDONTWRITEBYTECODE=1 \
		-e EXPECTED_NMR_API_ORIGIN=https://api.example.test:8443 \
		-e EXPECTED_NMR_GUI_ADMITTED_REVISION=$(WEB_UNADMITTED_REVISION) \
		-v "$(CURDIR)/tests/repo-checks/live-web-smoke.py:/probe/live-web-smoke.py:ro" \
		-v "$(CURDIR)/docker/containers/shared/validate-runtime-origin.sh:/probe/validate-runtime-origin.sh:ro" \
		-v "$(CURDIR)/docker/containers/shared/write-runtime-config.sh:/probe/write-runtime-config.sh:ro" \
		--entrypoint python3 \
		$(DOCKER_BASE_IMAGE_PYTHON_PROXY) \
		/probe/live-web-smoke.py

web/up: api-contract/check-generated
	$(call RUN_WITH_RUNTIME_LOCK,web-runtime,_web/run)

_web/run:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_web/start)
	$(call SUPERVISE_RUNNING_SERVICE,$(FINAL_IMAGE_ENV) $(WEB_COMPOSE),web,$(WEB_STOP_REQUEST_DIR),_web/down-final)

_web/start: guard-nmr-gui-edge-network-present guard-nmr-api-origin-https
	@$(MAKE) --no-print-directory guard-project-ownership/web
	@$(MAKE) --no-print-directory _web/image/build-from-source
	@$(COMPOSE_SERVICE_SUPERVISOR) --require-no-live-stop "$(WEB_STOP_REQUEST_DIR)"
	$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) up --detach --no-build --pull never --remove-orphans web

web/down:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_web/down)

_web/down:
	$(call STOP_RUNTIME,web,$(WEB_STOP_REQUEST_DIR),web-runtime,_web/down-final)

_web/down-final:
	$(call DOWN_OWNED_PROJECT,,web,$(WEB_COMPOSE_PROJECT),$(WEB_COMPOSE))

api-contract/update-from-api-repo: guard-non-root-host-writes guard-npm-deps-build-fingerprint-valid guard-host-output-tools
	@$(LOCAL_DOCKER_LOCK) api-contract-update -- \
		$(MAKE) --no-print-directory _api-contract/update-from-api-repo

_api-contract/update-from-api-repo:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,__api-contract/update-from-api-repo)

__api-contract/update-from-api-repo:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(MAKE) --no-print-directory guard-api-contract-update-worktree; \
	artifact_state() { \
		for root in api-contract app/src/generated/nmr-api; do \
			test -d "$$root" && test ! -L "$$root" || return 2; \
			while IFS= read -r path; do \
				test -f "$$path" && test ! -L "$$path" || return 2; \
				printf '%s ' "$$path"; sha256sum "$$path" | cut -d' ' -f1; \
			done < <(find "$$root" -mindepth 1 -maxdepth 1 -print | sort); \
		done; \
		for path in tests/system/fixtures/nmr-api/source.tar.gz tests/system/fixtures/nmr-api/receipt.json; do \
			test -f "$$path" && test ! -L "$$path" || return 2; \
			printf '%s ' "$$path"; sha256sum "$$path" | cut -d' ' -f1; \
		done; \
	}; \
	artifacts_before="$$(artifact_state)" || { \
		printf '%s\n' 'API contract artifact destinations are unsafe.' >&2; exit 2; \
	}; \
	$(call ASSERT_PROJECT_RETIRED,,$(API_CONTRACT_GENERATE_PROJECT)); \
	$(call ASSERT_PROJECT_RETIRED,,$(TESTS_UNIT_PROJECT)); \
	candidate_root=.make/api-contract-update; \
	mkdir -p "$$candidate_root"; \
	candidate_dir=; contract_writer_started=0; unit_checker_started=0; writer_uncertain=0; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		workspace_retired=1; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ "$$contract_writer_started" -eq 1 ]; then \
			if ! ( $(call ASSERT_PROJECT_OWNERSHIP,$(API_CONTRACT_GENERATE_PROJECT)) ); then workspace_retired=0; \
			elif ! LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
				API_CONTRACT_SOURCE_DIR="$(CURDIR)/$$candidate_contract" \
				API_CONTRACT_GENERATED_DIR="$(CURDIR)/$$candidate_generated" \
				$(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
					down --remove-orphans >/dev/null 2>&1; then workspace_retired=0; fi; \
			if ! ( $(call ASSERT_PROJECT_RETIRED,,$(API_CONTRACT_GENERATE_PROJECT)) ); then workspace_retired=0; fi; \
		fi; \
		if [ "$$unit_checker_started" -eq 1 ]; then \
			if ! ( $(call ASSERT_PROJECT_OWNERSHIP,$(TESTS_UNIT_PROJECT)) ); then workspace_retired=0; \
			elif ! API_CONTRACT_SOURCE_DIR="$(CURDIR)/$$candidate_contract" \
				API_CONTRACT_GENERATED_DIR="$(CURDIR)/$$candidate_generated" \
				$(FINAL_IMAGE_ENV) $(TESTS_UNIT_COMPOSE) \
					down --remove-orphans >/dev/null 2>&1; then workspace_retired=0; fi; \
			if ! ( $(call ASSERT_PROJECT_RETIRED,,$(TESTS_UNIT_PROJECT)) ); then workspace_retired=0; fi; \
		fi; \
		if [ "$$writer_uncertain" -eq 1 ]; then workspace_retired=0; fi; \
		if [ "$$workspace_retired" -eq 0 ]; then \
			printf '%s\n' "API contract workspace retained because teardown is unconfirmed: $$candidate_dir" >&2; cleanup_status=2; \
		elif [ -n "$$candidate_dir" ] && ! rm -rf "$$candidate_dir"; then cleanup_status=2; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'API contract update cleanup failed.' >&2 || true; \
		fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then \
			status="$$cleanup_status"; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,candidate_dir,-d "$$candidate_root/candidate.XXXXXX"); \
	candidate_contract="$$candidate_dir/api-contract"; \
	candidate_generated="$$candidate_dir/app/src/generated/nmr-api"; \
	mkdir -p "$$candidate_contract" "$$candidate_generated"; \
	public_snapshot_tmp="$$candidate_contract/$(notdir $(GUI_PUBLIC_CONTRACT_SNAPSHOT))"; \
	credential_snapshot_tmp="$$candidate_contract/$(notdir $(GUI_SIGNING_CONTRACT_SNAPSHOT))"; \
	legacy_credential_snapshot_tmp="$$candidate_contract/$(notdir $(GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT))"; \
	source_head="$$(git -C "$(NMR_API_REPO)" rev-parse --verify 'HEAD^{commit}')"; \
	git -C "$(NMR_API_REPO)" show \
		"$$source_head:$(NMR_API_PUBLIC_CONTRACT_ARTIFACT)" \
		>"$$public_snapshot_tmp"; \
	git -C "$(NMR_API_REPO)" show \
		"$$source_head:$(NMR_API_SIGNING_CONTRACT_ARTIFACT)" \
		>"$$credential_snapshot_tmp"; \
	git -C "$(NMR_API_REPO)" show \
		"$$source_head:$(NMR_API_LEGACY_SIGNING_CONTRACT_ARTIFACT)" \
		>"$$legacy_credential_snapshot_tmp"; \
	python3 -I -B tests/system/api-fixture.py \
		--fixture "$$candidate_dir/tests/system/fixtures/nmr-api" \
		--contracts "$$candidate_contract" stage \
		--repository "$(NMR_API_REPO)" --revision "$$source_head"; \
	chmod 0755 "$$candidate_dir" "$$candidate_contract" "$$candidate_dir/app" \
		"$$candidate_dir/app/src" "$$candidate_dir/app/src/generated" "$$candidate_generated"; \
	chmod 0644 "$$public_snapshot_tmp" "$$credential_snapshot_tmp" "$$legacy_credential_snapshot_tmp"; \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$$candidate_generated); \
	contract_writer_started=1; writer_uncertain=1; \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		API_CONTRACT_SOURCE_DIR="$(CURDIR)/$$candidate_contract" \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/$$candidate_generated" \
		$(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate; \
	writer_uncertain=0; \
	writer_uncertain=1; \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		API_CONTRACT_SOURCE_DIR="$(CURDIR)/$$candidate_contract" \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/$$candidate_generated" \
		$(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate \
			npm run check:api-contract-generated; \
	writer_uncertain=0; \
	unit_checker_started=1; writer_uncertain=1; \
	API_CONTRACT_SOURCE_DIR="$(CURDIR)/$$candidate_contract" \
	API_CONTRACT_GENERATED_DIR="$(CURDIR)/$$candidate_generated" \
		$(FINAL_IMAGE_ENV) $(TESTS_UNIT_COMPOSE) run --rm --no-deps \
		unit-tests ./node_modules/.bin/tsc --noEmit; \
	writer_uncertain=0; \
	current_source_head="$$(git -C "$(NMR_API_REPO)" rev-parse --verify 'HEAD^{commit}')"; \
	if [ "$$current_source_head" != "$$source_head" ]; then \
		printf '%s\n' 'nmr-api-v1 HEAD changed while contract refresh was running; refusing to publish stale snapshots.' >&2; \
		exit 2; \
	fi; \
	artifacts_current="$$(artifact_state)" || { \
		printf '%s\n' 'API contract artifact destinations became unsafe.' >&2; exit 2; \
	}; \
	if [ "$$artifacts_current" != "$$artifacts_before" ]; then \
		printf '%s\n' 'API contract artifacts changed while refresh was running; refusing to overwrite them.' >&2; \
		exit 2; \
	fi; \
	candidate_names="$$(find "$$candidate_generated" -mindepth 1 -maxdepth 1 -type f -printf '%f\n' | sort)"; \
	target_names="$$(find app/src/generated/nmr-api -mindepth 1 -maxdepth 1 -type f -printf '%f\n' | sort)"; \
	unchanged=1; \
	cmp -s "$$public_snapshot_tmp" "$(GUI_PUBLIC_CONTRACT_SNAPSHOT)" || unchanged=0; \
	cmp -s "$$credential_snapshot_tmp" "$(GUI_SIGNING_CONTRACT_SNAPSHOT)" || unchanged=0; \
	cmp -s "$$legacy_credential_snapshot_tmp" "$(GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT)" || unchanged=0; \
	[ "$$candidate_names" = "$$target_names" ] || unchanged=0; \
	if [ "$$unchanged" -eq 1 ]; then \
		for source in "$$candidate_generated"/*; do \
			cmp -s "$$source" "app/src/generated/nmr-api/$$(basename "$$source")" || unchanged=0; \
		done; \
	fi; \
	contracts_unchanged="$$unchanged"; \
	cmp -s "$$candidate_dir/tests/system/fixtures/nmr-api/source.tar.gz" tests/system/fixtures/nmr-api/source.tar.gz || unchanged=0; \
	cmp -s "$$candidate_dir/tests/system/fixtures/nmr-api/receipt.json" tests/system/fixtures/nmr-api/receipt.json || unchanged=0; \
	if [ "$$unchanged" -eq 1 ]; then \
		printf '%s\n' "API contract artifacts already match nmr-api-v1 $$source_head."; \
		exit 0; \
	fi; \
	if [ "$$contracts_unchanged" -ne 1 ]; then \
		$(MAKE) --no-print-directory guard-api-contract-unmounted; \
	fi; \
	$(API_CONTRACT_ARTIFACT_PUBLISHER) "$$candidate_dir" "$(CURDIR)"; \
	printf '%s\n' "API contracts, generated client and test fixture refreshed from nmr-api-v1 $$source_head."

.PHONY: guard-api-contract-unmounted
# Do not expose maintained containers to a partially published source revision.
guard-api-contract-unmounted:
	@consumers="$$( { docker ps --quiet --filter "volume=$$(realpath api-contract)"; \
		docker ps --quiet --filter "volume=$$(realpath app/src)"; } | sort -u )"; \
	if [ -n "$$consumers" ]; then \
		printf '%s\n' 'API contract refresh cannot change artifacts used by active containers.' \
			'Run the owning GUI lane down, refresh the snapshots, then bring that lane up again.' \
			"Containers retaining the artifacts: $$consumers" >&2; \
		exit 2; \
	fi

api-contract/check-from-api-repo:
	@if ! source_head="$$(git -C "$(NMR_API_REPO)" rev-parse --verify 'HEAD^{commit}')"; then \
		printf '%s\n' 'API contract source HEAD could not be read from $(NMR_API_REPO).' >&2; \
		exit 2; \
	fi; \
	source_dir=; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		trap - EXIT; \
		trap '' INT TERM; \
		if [ -n "$$source_dir" ] && ! rm -rf "$$source_dir"; then cleanup_status=2; fi; \
		if [ "$$cleanup_status" -ne 0 ]; then \
			printf '%s\n' 'API contract check cleanup failed.' >&2 || true; \
		fi; \
		if [ "$$status" -eq 0 ] && [ "$$cleanup_status" -ne 0 ]; then \
			status="$$cleanup_status"; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,source_dir,-d); \
	public_source_file="$$source_dir/public-contract"; \
	signing_source_file="$$source_dir/signing-contract"; \
	if ! git -C "$(NMR_API_REPO)" show \
		"$$source_head:$(NMR_API_PUBLIC_CONTRACT_ARTIFACT)" \
		>"$$public_source_file"; then \
		printf '%s\n' 'Public API contract could not be read from $(NMR_API_REPO) HEAD.' >&2; \
		exit 2; \
	fi; \
	if ! git -C "$(NMR_API_REPO)" show \
		"$$source_head:$(NMR_API_SIGNING_CONTRACT_ARTIFACT)" \
		>"$$signing_source_file"; then \
		printf '%s\n' 'Signing contract could not be read from $(NMR_API_REPO) HEAD.' >&2; \
		exit 2; \
	fi; \
	git -C "$(NMR_API_REPO)" show \
		"$$source_head:$(NMR_API_LEGACY_SIGNING_CONTRACT_ARTIFACT)" \
		>"$$source_dir/legacy-signing-contract" || exit 2; \
	contracts_differ=0; \
	if [ -L "$(GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT)" ] || [ ! -f "$(GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Legacy signing contract snapshot must be a regular nonsymlink file.' >&2; \
		exit 2; \
	fi; \
	if ! cmp -s "$$source_dir/legacy-signing-contract" "$(GUI_LEGACY_SIGNING_CONTRACT_SNAPSHOT)"; then \
		printf '%s\n' 'Legacy signing contract snapshot differs from API source HEAD.' >&2; \
		contracts_differ=1; \
	fi; \
	if [ -L "$(GUI_PUBLIC_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Public API contract snapshot must be a regular nonsymlink file.' >&2; \
		exit 2; \
	elif [ ! -e "$(GUI_PUBLIC_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Public API contract snapshot is missing.' >&2; \
		contracts_differ=1; \
	elif [ ! -f "$(GUI_PUBLIC_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Public API contract snapshot must be a regular nonsymlink file.' >&2; \
		exit 2; \
	elif cmp -s "$$public_source_file" "$(GUI_PUBLIC_CONTRACT_SNAPSHOT)"; then \
		:; \
	else \
		public_comparison_status="$$?"; \
		if [ "$$public_comparison_status" -eq 1 ]; then \
			printf '%s\n' 'Public API contract snapshot differs from $(NMR_API_REPO) HEAD.' >&2; \
			contracts_differ=1; \
		else \
			printf '%s\n' 'Public API contract snapshot could not be read.' >&2; \
			exit 2; \
		fi; \
	fi; \
	if [ -L "$(GUI_SIGNING_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Signing contract snapshot must be a regular nonsymlink file.' >&2; \
		exit 2; \
	elif [ ! -e "$(GUI_SIGNING_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Signing contract snapshot is missing.' >&2; \
		contracts_differ=1; \
	elif [ ! -f "$(GUI_SIGNING_CONTRACT_SNAPSHOT)" ]; then \
		printf '%s\n' 'Signing contract snapshot must be a regular nonsymlink file.' >&2; \
		exit 2; \
	elif cmp -s "$$signing_source_file" "$(GUI_SIGNING_CONTRACT_SNAPSHOT)"; then \
		:; \
	else \
		signing_comparison_status="$$?"; \
		if [ "$$signing_comparison_status" -eq 1 ]; then \
			printf '%s\n' 'Signing contract snapshot differs from $(NMR_API_REPO) HEAD.' >&2; \
			contracts_differ=1; \
		else \
			printf '%s\n' 'Signing contract snapshot could not be read.' >&2; \
			exit 2; \
		fi; \
	fi; \
	if [ "$$contracts_differ" -ne 0 ]; then \
		printf '%s\n' 'Source documents differ. Inspect the differences; use make api-contract/update-from-api-repo when deliberately updating the pinned client dependency.' >&2; \
		exit 1; \
	fi

.PHONY: tests/signed-invitation-projects _tests/signed-invitation-projects

.PHONY: tests/image-cleanup
tests/image-cleanup:
	@python3 -I -B -m unittest discover -s tests/integration -p 'test*image*.py' -v
