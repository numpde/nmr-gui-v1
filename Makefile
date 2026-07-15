SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

# Root Make targets are the operator entrypoint. JavaScript metadata stays under
# app/, and later targets must call app-owned scripts through Docker lanes rather
# than turning the repository root into an npm workspace.
DOCKER_COMPOSE = docker compose
LOCAL_UID = $(shell id -u)
LOCAL_GID = $(shell id -g)
DOCKER_BASE_IMAGE_NODE = docker.io/library/node:24.4.1-alpine3.22@sha256:820e86612c21d0636580206d802a726f2595366e1b867e564cbc652024151e8a
DOCKER_BASE_IMAGE_PYTHON_PROXY = docker.io/library/python:3.13-alpine@sha256:420cd0bf0f3998275875e02ecd5808168cf0843cbb4d3c536432f729247b2acc
DOCKER_BASE_IMAGE_NGINX = docker.io/nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6
NPM_DEPS_IMAGE = nmr-gui/npm-deps:built-from-package-lock
# Fingerprints artifact-producing inputs and npm staging policy.
# CONNECT proxy implementation/Python base are excluded: reuse runs no fetch,
# and registry bytes remain TLS+lockfile owned.
override NPM_DEPS_BUILD_FINGERPRINT := $(shell { \
	printf '%s\0' 'app/package.json'; sha256sum app/package.json; \
	printf '%s\0' 'app/package-lock.json'; sha256sum app/package-lock.json; \
	printf '%s\0' 'docker/containers/npm-deps/Dockerfile'; sha256sum docker/containers/npm-deps/Dockerfile; \
	printf '%s\0' 'docker/compose/npm-deps.build-from-package-lock.yml'; sha256sum docker/compose/npm-deps.build-from-package-lock.yml; \
	printf '%s\0' 'docker/compose/npm-deps.shared-egress.yml'; sha256sum docker/compose/npm-deps.shared-egress.yml; \
	printf '%s\0' 'DOCKER_BASE_IMAGE_NODE'; printf '%s' '$(DOCKER_BASE_IMAGE_NODE)'; \
} | sha256sum | cut -d' ' -f1)
WEB_IMAGE = nmr-gui/web:built-from-source
DOCKER_BASE_IMAGES_NPM_DEPS = \
	$(DOCKER_BASE_IMAGE_NODE) \
	$(DOCKER_BASE_IMAGE_PYTHON_PROXY)
DOCKER_BASE_IMAGES_WEB = \
	$(DOCKER_BASE_IMAGE_NODE) \
	$(DOCKER_BASE_IMAGE_NGINX)
DOCKER_BASE_IMAGES = $(sort $(DOCKER_BASE_IMAGES_NPM_DEPS) $(DOCKER_BASE_IMAGES_WEB))
DOCKER_BASE_IMAGE_ENV := \
	DOCKER_BASE_IMAGE_NODE=$(DOCKER_BASE_IMAGE_NODE) \
	DOCKER_BASE_IMAGE_PYTHON_PROXY=$(DOCKER_BASE_IMAGE_PYTHON_PROXY) \
	DOCKER_BASE_IMAGE_NGINX=$(DOCKER_BASE_IMAGE_NGINX)
FINAL_IMAGE_ENV := \
	NPM_DEPS_IMAGE=$(NPM_DEPS_IMAGE) \
	WEB_IMAGE=$(WEB_IMAGE)
# Fixed Compose project names and final image tags assume one active checkout
# per Docker daemon. Same-daemon parallel checkouts are unsupported for now;
# command-line overrides remain mechanically possible but are not documented
# or promised as an isolation scheme.
NPM_DEPS_BUILD_PROJECT = nmr-gui-npm-deps-build
NPM_DEPS_UPDATE_PROJECT = nmr-gui-npm-deps-update
TESTS_UNIT_PROJECT = nmr-gui-tests-unit
TESTS_REPO_CHECKS_PROJECT = nmr-gui-tests-repo-checks
DEV_COMPOSE_PROJECT = nmr-gui-dev
DEV_SOLO_COMPOSE_PROJECT = nmr-gui-dev-solo
WEB_BUILD_PROJECT = nmr-gui-web-build
WEB_COMPOSE_PROJECT = nmr-gui-web
API_CONTRACT_UPDATE_PROJECT = nmr-gui-api-contract-update
COMPOSE_HOST_IDENTITY := LOCAL_UID=$(LOCAL_UID) LOCAL_GID=$(LOCAL_GID)
# The npm dependency lanes share a final image tag and fixed compose projects.
# Serialize them instead of making parallel fetch/build races observable to
# operators.
NPM_DEPS_COMPOSE_LOCK = $(CURDIR)/.make/locks/npm-deps-compose.lock
NPM_DEPS_BUILD_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(NPM_DEPS_BUILD_PROJECT) \
	-f docker/compose/npm-deps.shared-egress.yml \
	-f docker/compose/npm-deps.build-from-package-lock.yml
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
DEV_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(DEV_COMPOSE_PROJECT) \
	-f docker/compose/dev.base.yml \
	-f docker/compose/shared-edge.yml \
	-f docker/compose/dev.up.yml
DEV_SOLO_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(DEV_SOLO_COMPOSE_PROJECT) \
	-f docker/compose/dev.base.yml \
	-f docker/compose/dev.solo.up.yml
WEB_BUILD_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(WEB_BUILD_PROJECT) \
	-f docker/compose/web.build-from-source.yml
WEB_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(WEB_COMPOSE_PROJECT) \
	-f docker/compose/shared-edge.yml \
	-f docker/compose/web.up.yml
API_CONTRACT_UPDATE_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(API_CONTRACT_UPDATE_PROJECT) \
	-f docker/compose/api-contract.update-from-api-repo.yml

.PHONY: help
.PHONY: docker/base-images/pull
.PHONY: guard-non-root-host-writes guard-npm-deps-update-worktree
.PHONY: guard-nmr-api-origin guard-nmr-api-origin-present
.PHONY: guard-nmr-api-origin-https guard-nmr-gui-edge-network-present
.PHONY: guard-runtime-compose-shape
.PHONY: guard-docker-base-images/node-present
.PHONY: guard-docker-base-images/npm-deps-present
.PHONY: guard-docker-base-images/web-present
.PHONY: guard-reviewed-top-level
.PHONY: guard-api-contract-update-worktree guard-api-contract-sibling-artifact
.PHONY: npm-deps/image/build-from-package-lock npm-deps/image/ensure-built-from-package-lock npm-deps/update-package-lock
# Keep public aggregate targets folder-shaped. `make tests` means the tests/
# inventory; deploy-image checks stay explicit so operators can see when a
# target builds or runs production-like containers.
.PHONY: tests tests/unit tests/repo-checks
.PHONY: dev/up dev/down dev/solo/up dev/solo/down
.PHONY: web/image/build-from-source web/test/runtime web/up web/down
.PHONY: api-contract/update-from-api-repo api-contract/check-from-api-repo

help:
	@printf '%s\n' \
		'NMR GUI v1' \
		'' \
		'Hot path:' \
		'  make docker/base-images/pull                 Pull pinned base images once per daemon.' \
		'  make tests web/test/runtime                  Build deps/web image; run local gates.' \
		'  NMR_API_ORIGIN=... NMR_GUI_EDGE_NETWORK=... make web/up' \
		'                                                Start edge-routed nginx web container.' \
		'' \
		'Source refresh targets:' \
		'  make npm-deps/update-package-lock            Refresh app/package-lock.json through npm proxy.' \
		'  make api-contract/update-from-api-repo       Snapshot API schemas from ../nmr-api-v1.' \
		'' \
		'Build prerequisites:' \
		'  make npm-deps/image/build-from-package-lock  Build $(NPM_DEPS_IMAGE).' \
		'  make web/image/build-from-source             Build $(WEB_IMAGE).' \
		'' \
		'Validation:' \
		'  make tests/unit                              Typecheck app; run unit tests.' \
		'  make tests/repo-checks                       Run repository posture checks.' \
		'  make tests                                   Run tests/unit then tests/repo-checks.' \
		'  make api-contract/check-from-api-repo        Check snapshots against ../nmr-api-v1 HEAD.' \
		'  make guard-runtime-compose-shape             Check rendered runtime Compose lanes.' \
		'  make web/test/runtime                        Inspect config; smoke-test the production web process.' \
		'' \
		'Development runtime:' \
		'  NMR_API_ORIGIN=... NMR_GUI_EDGE_NETWORK=... make dev/up' \
		'                                                Start edge-routed Vite dev container.' \
		'  make dev/down                                Stop fixed Compose project nmr-gui-dev.' \
		'  NMR_API_ORIGIN=... make dev/solo/up          Start loopback Vite dev container; API must be HTTPS.' \
		'  make dev/solo/down                           Stop fixed Compose project nmr-gui-dev-solo.' \
		'  Host port default: NMR_GUI_DEV_HOST_PORT=5177.' \
		'' \
		'Deployable web runtime:' \
		'  NMR_API_ORIGIN=... NMR_GUI_EDGE_NETWORK=... make web/up' \
		'                                                Start edge-routed nginx web container.' \
		'  make web/down                                Stop fixed Compose project nmr-gui-web.' \
		'' \
		'Runtime project names:' \
		'  DEV_COMPOSE_PROJECT=nmr-gui-dev; DEV_SOLO_COMPOSE_PROJECT=nmr-gui-dev-solo.' \
		'  WEB_COMPOSE_PROJECT=nmr-gui-web.' \
		'  Same-daemon parallel checkouts are unsupported for now.' \
		'' \
		'Meta:' \
		'  make help                                    Show this operator map.'

docker/base-images/pull:
	@# This is the only Make lane that intentionally refreshes daemon base images.
	@set -eu; \
	for image in $(DOCKER_BASE_IMAGES); do \
		docker pull "$$image"; \
	done

guard-non-root-host-writes:
	@# The lockfile update lane writes into the checkout. Keep those writes
	@# owned by the invoking user so Docker does not leave root-owned repo files.
	@case "$(LOCAL_UID)" in ''|0|*[!0-9]*) \
		printf '%s\n' 'LOCAL_UID must be a positive decimal host uid.' >&2; \
		exit 2; \
	esac; \
	case "$(LOCAL_GID)" in ''|0|*[!0-9]*) \
		printf '%s\n' 'LOCAL_GID must be a positive decimal host gid.' >&2; \
		exit 2; \
	esac

guard-docker-base-images/node-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGE_NODE)
guard-docker-base-images/npm-deps-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_NPM_DEPS)
guard-docker-base-images/web-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_WEB)
guard-docker-base-images/node-present guard-docker-base-images/npm-deps-present guard-docker-base-images/web-present:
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
		':!api-contract/nmr_api_public.v1.json' \
		':!api-contract/project_owner_private_signing.v1.schema.json')"; \
	if [ -n "$$dirty" ]; then \
		printf '%s\n' 'Refusing API contract update with unrelated working-tree changes:' >&2; \
		printf '%s\n' "$$dirty" >&2; \
		exit 2; \
	fi

guard-api-contract-sibling-artifact:
	@# Unrelated sibling work is allowed. Contract lanes read the immutable
	@# artifacts from one captured sibling HEAD, never mutable worktree bytes.
	@source_head="$$(git -C ../nmr-api-v1 rev-parse --verify HEAD)"; \
	git -C ../nmr-api-v1 cat-file -e \
		"$$source_head:nmr_api/public/openapi/openapi.v1.json"; \
	git -C ../nmr-api-v1 cat-file -e \
		"$$source_head:nmr_api/security/project_owner_private_signing_schema/project_owner_private_signing.v1.schema.json"

guard-nmr-api-origin:
	@# Compose expands service environment before it decides whether a command
	@# starts or stops containers. Keep NMR_API_ORIGIN required for up targets
	@# here so down targets remain usable without runtime config.
	@if [ -z "$${NMR_API_ORIGIN:-}" ]; then \
		printf '%s\n' 'NMR_API_ORIGIN is required. Example: NMR_API_ORIGIN=https://127.0.0.1:8000 make dev/solo/up' >&2; \
		exit 2; \
	fi

guard-nmr-api-origin-present: guard-nmr-api-origin

guard-nmr-api-origin-https: guard-nmr-api-origin-present
	@case "$${NMR_API_ORIGIN}" in \
		https://*) ;; \
		*) \
			printf '%s\n' 'NMR_API_ORIGIN must be HTTPS for signed runtime lanes.' >&2; \
			exit 2; \
			;; \
	esac

guard-nmr-gui-edge-network-present:
	@if [ -z "$${NMR_GUI_EDGE_NETWORK:-}" ]; then \
		printf '%s\n' 'NMR_GUI_EDGE_NETWORK is required for edge-routed runtime lanes.' >&2; \
		exit 2; \
	fi; \
	if ! docker network inspect -- "$${NMR_GUI_EDGE_NETWORK}" >/dev/null 2>&1; then \
		printf '%s\n' "NMR_GUI_EDGE_NETWORK must name an accessible existing Docker network: $${NMR_GUI_EDGE_NETWORK}" >&2; \
		exit 2; \
	fi

guard-runtime-compose-shape:
	@solo_default_config="$$(mktemp)"; \
	solo_override_config="$$(mktemp)"; \
	edge_config="$$(mktemp)"; \
	web_config="$$(mktemp)"; \
	cleanup() { rm -f "$$solo_default_config" "$$solo_override_config" "$$edge_config" "$$web_config"; }; \
	trap cleanup EXIT; \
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
		$(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) config --format json >"$$solo_default_config"; \
	NMR_GUI_DEV_HOST_PORT=55177 \
	NMR_API_ORIGIN=https://api.example.test \
		$(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) config --format json >"$$solo_override_config"; \
	NMR_GUI_EDGE_NETWORK=nmr_gui_edge_probe \
	NMR_API_ORIGIN=https://api.example.test \
		$(FINAL_IMAGE_ENV) $(DEV_COMPOSE) config --format json >"$$edge_config"; \
	NMR_GUI_EDGE_NETWORK=nmr_gui_edge_probe \
	NMR_API_ORIGIN=https://api.example.test \
		$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) config --format json >"$$web_config"; \
	python3 tests/repo-checks/assert-runtime-compose-shape.py \
		"$$solo_default_config" "$$solo_override_config" "$$edge_config" "$$web_config"

npm-deps/update-package-lock: guard-docker-base-images/npm-deps-present guard-non-root-host-writes
	@mkdir -p "$(dir $(NPM_DEPS_COMPOSE_LOCK))"; \
	exec 9>"$(NPM_DEPS_COMPOSE_LOCK)"; \
	flock 9; \
	$(MAKE) guard-npm-deps-update-worktree; \
	input_dir="$$(mktemp -d)"; \
	output_dir="$$(mktemp -d)"; \
	cleanup() { \
		status="$$?"; \
		$(COMPOSE_HOST_IDENTITY) \
			$(DOCKER_BASE_IMAGE_ENV) \
			$(FINAL_IMAGE_ENV) \
			NPM_DEPS_INPUT_DIR="$$input_dir" \
			NPM_DEPS_OUTPUT_DIR="$$output_dir" \
			$(NPM_DEPS_UPDATE_COMPOSE) down --remove-orphans >/dev/null 2>&1 || true; \
		rm -rf "$$input_dir" "$$output_dir"; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	cp app/package.json "$$input_dir/package.json"; \
	if [ -f app/package-lock.json ]; then \
		cp app/package-lock.json "$$input_dir/package-lock.json"; \
	fi; \
	$(COMPOSE_HOST_IDENTITY) \
		$(DOCKER_BASE_IMAGE_ENV) \
		$(FINAL_IMAGE_ENV) \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_OUTPUT_DIR="$$output_dir" \
		$(NPM_DEPS_UPDATE_COMPOSE) run --build --rm npm-deps-update-package-lock; \
	test -f "$$output_dir/package-lock.json"; \
	cp "$$output_dir/package-lock.json" app/package-lock.json

define NPM_DEPS_BUILD_COMPOSE_ENV
	$(COMPOSE_HOST_IDENTITY) \
		$(DOCKER_BASE_IMAGE_ENV) \
		$(FINAL_IMAGE_ENV) \
		NPM_DEPS_BUILD_FINGERPRINT="$(NPM_DEPS_BUILD_FINGERPRINT)" \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_BUILD_CONTEXT="$$build_context" \
		NPM_DEPS_DOCKERFILE="$(CURDIR)/docker/containers/npm-deps/Dockerfile"
endef

define NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE
	test -f app/package-lock.json || { \
		printf '%s\n' \
			'Missing app/package-lock.json. Run make npm-deps/update-package-lock first.' >&2; \
		exit 2; \
	}; \
	work_dir=; \
	input_dir=; \
	build_context=; \
	cleanup() { \
		status="$$?"; \
		if [ -d "$$work_dir" ] && [ -d "$$input_dir" ] && [ -d "$$build_context" ]; then \
			$(NPM_DEPS_BUILD_COMPOSE_ENV) \
				$(NPM_DEPS_BUILD_COMPOSE) down --remove-orphans >/dev/null 2>&1 || true; \
		fi; \
		if [ -n "$$work_dir" ]; then rm -rf "$$work_dir"; fi; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	work_dir="$$(mktemp -d)"; \
	input_dir="$$work_dir/input"; \
	build_context="$$work_dir/build_context"; \
	mkdir "$$input_dir" "$$build_context"; \
	cp app/package.json app/package-lock.json "$$input_dir"/; \
	$(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_BUILD_COMPOSE) run --build --rm npm-deps-stage-node-modules; \
	test -d "$$build_context/node_modules"; \
	$(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_BUILD_COMPOSE) build npm-deps
endef

npm-deps/image/build-from-package-lock: guard-docker-base-images/npm-deps-present guard-non-root-host-writes
	@mkdir -p "$(dir $(NPM_DEPS_COMPOSE_LOCK))"; \
	exec 9>"$(NPM_DEPS_COMPOSE_LOCK)"; \
	flock 9; \
	$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)

npm-deps/image/ensure-built-from-package-lock:
	@mkdir -p "$(dir $(NPM_DEPS_COMPOSE_LOCK))"; \
	exec 9>"$(NPM_DEPS_COMPOSE_LOCK)"; \
	flock 9; \
	label="$$(docker image inspect --format '{{index .Config.Labels "io.github.numpde.nmr-gui.npm-deps-build-fingerprint"}}' "$(NPM_DEPS_IMAGE)" 2>/dev/null || true)"; \
	if [ "$$label" = "$(NPM_DEPS_BUILD_FINGERPRINT)" ]; then \
		exit 0; \
	fi; \
	printf '%s\n' 'npm-deps image missing or stale; rebuilding.'; \
	$(MAKE) guard-docker-base-images/npm-deps-present guard-non-root-host-writes; \
	$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)

tests: tests/unit tests/repo-checks

tests/unit: npm-deps/image/ensure-built-from-package-lock
	$(FINAL_IMAGE_ENV) $(TESTS_UNIT_COMPOSE) run --rm --no-deps unit-tests

tests/repo-checks: guard-reviewed-top-level guard-runtime-compose-shape npm-deps/image/ensure-built-from-package-lock
	$(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks

dev/up: guard-nmr-gui-edge-network-present guard-nmr-api-origin-https npm-deps/image/ensure-built-from-package-lock
	$(FINAL_IMAGE_ENV) $(DEV_COMPOSE) up --remove-orphans dev

dev/down:
	NMR_GUI_EDGE_NETWORK=__nmr_gui_down_unused__ \
	NMR_API_ORIGIN=https://down.invalid \
	$(FINAL_IMAGE_ENV) $(DEV_COMPOSE) down --remove-orphans

dev/solo/up: guard-nmr-api-origin-https npm-deps/image/ensure-built-from-package-lock
	$(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) up --remove-orphans dev

dev/solo/down:
	$(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) down --remove-orphans

web/image/build-from-source: guard-docker-base-images/web-present npm-deps/image/ensure-built-from-package-lock
	$(DOCKER_BASE_IMAGE_ENV) $(FINAL_IMAGE_ENV) $(WEB_BUILD_COMPOSE) build web

web/test/runtime: guard-docker-base-images/npm-deps-present web/image/build-from-source
	! docker run --rm \
		-e NMR_API_ORIGIN=http://api.example.test:8080 \
		$(WEB_IMAGE) \
		true
	docker run --rm \
		-e NMR_API_ORIGIN=https://api.example.test:8443 \
		--entrypoint sh \
		$(WEB_IMAGE) \
		-eu -c '\
			/runtime/runtime-config-entrypoint.sh nginx -T -c /tmp/nginx.conf \
				2>/tmp/nginx.err \
				| grep -F "connect-src '\''self'\'' https://api.example.test:8443" >/dev/null; \
			cat /tmp/nginx.err >&2; \
			grep -F "\"nmrApiOrigin\":\"https://api.example.test:8443\"" \
				/tmp/runtime-config.js >/dev/null; \
			! grep -F "connect-src '\''self'\'' http: https:" /tmp/nginx.conf >/dev/null'
	@cid_dir="$$(mktemp -d)"; \
	cidfile="$$cid_dir/web.cid"; \
	web_cid=""; \
	cleanup() { \
		status="$$?"; \
		trap - EXIT INT TERM; \
		if [ -z "$$web_cid" ] && [ -s "$$cidfile" ]; then \
			web_cid="$$(cat "$$cidfile")"; \
		fi; \
		if [ -n "$$web_cid" ]; then \
			if [ "$$status" -ne 0 ]; then \
				docker logs "$$web_cid" >&2 || true; \
			fi; \
			if docker rm --force "$$web_cid" >/dev/null; then \
				:; \
			else \
				remove_status="$$?"; \
				if [ "$$status" -eq 0 ]; then \
					status="$$remove_status"; \
				fi; \
			fi; \
		fi; \
		rm -f "$$cidfile"; \
		rmdir "$$cid_dir"; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	trap 'exit 130' INT; \
	trap 'exit 143' TERM; \
	docker run --detach \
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
	docker run --rm \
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
		-v "$(CURDIR)/tests/repo-checks/live-web-smoke.py:/probe/live-web-smoke.py:ro" \
		--entrypoint python3 \
		$(DOCKER_BASE_IMAGE_PYTHON_PROXY) \
		/probe/live-web-smoke.py

web/up: guard-nmr-gui-edge-network-present guard-nmr-api-origin-https web/image/build-from-source
	$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) up --remove-orphans web

web/down:
	NMR_GUI_EDGE_NETWORK=__nmr_gui_down_unused__ \
	NMR_API_ORIGIN=https://down.invalid \
	$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) down --remove-orphans

api-contract/update-from-api-repo: guard-non-root-host-writes guard-docker-base-images/node-present guard-api-contract-update-worktree guard-api-contract-sibling-artifact
	@input_dir="$$(mktemp -d)"; \
	output_dir="$$(mktemp -d)"; \
	public_snapshot_tmp="$$(mktemp api-contract/.nmr_api_public.v1.json.XXXXXX)"; \
	credential_snapshot_tmp="$$(mktemp api-contract/.project_owner_private_signing.v1.schema.json.XXXXXX)"; \
	cleanup() { \
		status="$$?"; \
		rm -rf "$$input_dir" "$$output_dir"; \
		rm -f "$$public_snapshot_tmp" "$$credential_snapshot_tmp"; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	source_head="$$(git -C ../nmr-api-v1 rev-parse --verify HEAD)"; \
	git -C ../nmr-api-v1 show \
		"$$source_head:nmr_api/public/openapi/openapi.v1.json" \
		>"$$input_dir/openapi.v1.json"; \
	git -C ../nmr-api-v1 show \
		"$$source_head:nmr_api/security/project_owner_private_signing_schema/project_owner_private_signing.v1.schema.json" \
		>"$$input_dir/project_owner_private_signing.v1.schema.json"; \
	$(COMPOSE_HOST_IDENTITY) \
	DOCKER_BASE_IMAGE_NODE=$(DOCKER_BASE_IMAGE_NODE) \
	API_CONTRACT_INPUT_DIR="$$input_dir" \
	API_CONTRACT_OUTPUT_DIR="$$output_dir" \
		$(API_CONTRACT_UPDATE_COMPOSE) run --rm --no-deps api-contract-update; \
	test -f "$$output_dir/nmr_api_public.v1.json"; \
	test -f "$$output_dir/project_owner_private_signing.v1.schema.json"; \
	cp "$$output_dir/nmr_api_public.v1.json" "$$public_snapshot_tmp"; \
	cp "$$output_dir/project_owner_private_signing.v1.schema.json" "$$credential_snapshot_tmp"; \
	chmod 0644 "$$public_snapshot_tmp" "$$credential_snapshot_tmp"; \
	mv "$$public_snapshot_tmp" api-contract/nmr_api_public.v1.json; \
	mv "$$credential_snapshot_tmp" api-contract/project_owner_private_signing.v1.schema.json

api-contract/check-from-api-repo: guard-api-contract-sibling-artifact
	@source_head="$$(git -C ../nmr-api-v1 rev-parse --verify HEAD)"; \
	if ! git -C ../nmr-api-v1 show \
		"$$source_head:nmr_api/public/openapi/openapi.v1.json" \
		| cmp -s - api-contract/nmr_api_public.v1.json || \
		! git -C ../nmr-api-v1 show \
		"$$source_head:nmr_api/security/project_owner_private_signing_schema/project_owner_private_signing.v1.schema.json" \
		| cmp -s - api-contract/project_owner_private_signing.v1.schema.json; then \
		printf '%s\n' 'API contract snapshots differ from ../nmr-api-v1 HEAD; run make api-contract/update-from-api-repo.' >&2; \
		exit 1; \
	fi
