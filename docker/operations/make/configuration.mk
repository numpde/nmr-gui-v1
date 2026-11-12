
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
NMR_API_REPO = upstream/nmr-api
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
