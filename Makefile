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
# Compose project names are fixed operator names, not per-checkout hashes. This
# keeps `docker ps` and `make * /down` predictable for the normal single-checkout
# workflow; running multiple clones on one Docker daemon requires explicit Make
# variable overrides such as `DEV_PROJECT=...` or `WEB_PROJECT=...`.
NPM_DEPS_BUILD_PROJECT = nmr-gui-npm-deps-build
NPM_DEPS_UPDATE_PROJECT = nmr-gui-npm-deps-update
TESTS_UNIT_PROJECT = nmr-gui-tests-unit
TESTS_REPO_CHECKS_PROJECT = nmr-gui-tests-repo-checks
DEV_PROJECT = nmr-gui-dev
WEB_BUILD_PROJECT = nmr-gui-web-build
WEB_PROJECT = nmr-gui-web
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
	-p $(DEV_PROJECT) \
	-f docker/compose/dev.up.yml
WEB_BUILD_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(WEB_BUILD_PROJECT) \
	-f docker/compose/web.build-from-source.yml
WEB_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(WEB_PROJECT) \
	-f docker/compose/web.up.yml
API_CONTRACT_UPDATE_COMPOSE := $(DOCKER_COMPOSE) \
	-p $(API_CONTRACT_UPDATE_PROJECT) \
	-f docker/compose/api-contract.update-from-api-repo.yml

.PHONY: help
.PHONY: docker/base-images/pull
.PHONY: guard-non-root-host-writes guard-npm-deps-update-worktree
.PHONY: guard-nmr-api-origin
.PHONY: guard-docker-base-images/npm-deps-present
.PHONY: guard-docker-base-images/web-present
.PHONY: guard-reviewed-top-level
.PHONY: guard-api-contract-update-worktrees
.PHONY: npm-deps/image/build-from-package-lock npm-deps/update-package-lock
# Keep public aggregate targets folder-shaped. `make tests` means the tests/
# inventory; deploy-image checks stay explicit so operators can see when a
# target builds or runs production-like containers.
.PHONY: tests tests/unit tests/repo-checks
.PHONY: dev/up dev/down
.PHONY: web/image/build-from-source web/test/runtime-config web/up web/down
.PHONY: api-contract/update-from-api-repo

help:
	@printf '%s\n' \
		'NMR GUI v1' \
		'' \
		'Hot path:' \
		'  make tests web/test/runtime-config' \
		'  NMR_API_ORIGIN=... make web/up' \
		'' \
		'Docker base images:' \
		'  make docker/base-images/pull                 Networked refresh of digest-pinned daemon base images.' \
		'' \
		'Dependency and source inputs:' \
		'  make npm-deps/update-package-lock            Update app/package-lock.json through the npm proxy container lane.' \
		'  make npm-deps/image/build-from-package-lock  Fetch npm through proxy; final Docker build has network disabled; base images must be local.' \
		'  make api-contract/update-from-api-repo       Build deps image; snapshot API schema from ../nmr-api-v1.' \
		'' \
		'Validation:' \
		'  make tests/unit                              Build deps image; run app type checks and unit tests.' \
		'  make tests/repo-checks                       Build deps image; run repository posture checks.' \
		'  make tests                                   Run tests/unit then tests/repo-checks.' \
		'' \
		'Development runtime:' \
		'  NMR_API_ORIGIN=... make dev/up                 # HTTP(S)' \
		'                                               Build deps image; start the Vite dev server container.' \
		'                                               Port: NMR_GUI_DEV_PORT=5177.' \
		'  make dev/down                                Stop and remove the dev Compose project.' \
		'' \
		'Deployable web image:' \
		'  make web/image/build-from-source             Build deps image; build nmr-gui/web:built-from-source.' \
		'  make web/test/runtime-config                 Build web image; reject HTTP origin; check HTTPS config and CSP.' \
		'  NMR_API_ORIGIN=... make web/up                # HTTPS only' \
		'                                               Build web image; start the nginx web container.' \
		'                                               Port: NMR_GUI_WEB_HOST_PORT=5178.' \
		'  make web/down                                Stop and remove the web Compose project.' \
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

guard-docker-base-images/npm-deps-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_NPM_DEPS)
guard-docker-base-images/web-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_WEB)
guard-docker-base-images/npm-deps-present guard-docker-base-images/web-present:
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

guard-api-contract-update-worktrees:
	@# Contract refresh is a generated write lane. Refuse unrelated local dirt
	@# and refuse to snapshot uncommitted sibling API contract edits.
	@dirty="$$(git status --porcelain --untracked-files=all -- . \
		':!api-contract/nmr_api_public.v1.json')"; \
	if [ -n "$$dirty" ]; then \
		printf '%s\n' 'Refusing API contract update with unrelated working-tree changes:' >&2; \
		printf '%s\n' "$$dirty" >&2; \
		exit 2; \
	fi; \
	git -C ../nmr-api-v1 ls-files --error-unmatch \
		nmr_api/public/openapi/openapi.v1.json >/dev/null; \
	if [ -n "$$(git -C ../nmr-api-v1 status --porcelain --untracked-files=all)" ]; then \
		printf '%s\n' 'Refusing to snapshot with a dirty ../nmr-api-v1 worktree.' >&2; \
		exit 2; \
	fi; \
	if ! git -C ../nmr-api-v1 diff --quiet -- \
		nmr_api/public/openapi/openapi.v1.json; then \
		printf '%s\n' 'Refusing to snapshot dirty ../nmr-api-v1 public OpenAPI artifact.' >&2; \
		exit 2; \
	fi

guard-nmr-api-origin:
	@# Compose expands service environment before it decides whether a command
	@# starts or stops containers. Keep NMR_API_ORIGIN required for up targets
	@# here so dev/down and web/down remain usable without runtime config.
	@if [ -z "$${NMR_API_ORIGIN:-}" ]; then \
		printf '%s\n' 'NMR_API_ORIGIN is required. Example: NMR_API_ORIGIN=https://127.0.0.1:8000 make dev/up' >&2; \
		exit 2; \
	fi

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
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_OUTPUT_DIR="$$output_dir" \
		$(NPM_DEPS_UPDATE_COMPOSE) run --build --rm npm-deps-update-package-lock; \
	test -f "$$output_dir/package-lock.json"; \
	cp "$$output_dir/package-lock.json" app/package-lock.json

npm-deps/image/build-from-package-lock: guard-docker-base-images/npm-deps-present guard-non-root-host-writes
	@test -f app/package-lock.json || { \
		printf '%s\n' \
			'Missing app/package-lock.json. Run make npm-deps/update-package-lock first.' >&2; \
		exit 2; \
	}
	@mkdir -p "$(dir $(NPM_DEPS_COMPOSE_LOCK))"; \
	exec 9>"$(NPM_DEPS_COMPOSE_LOCK)"; \
	flock 9; \
	input_dir="$$(mktemp -d)"; \
	build_context="$$(mktemp -d)"; \
	cleanup() { \
		status="$$?"; \
		$(COMPOSE_HOST_IDENTITY) \
			$(DOCKER_BASE_IMAGE_ENV) \
			NPM_DEPS_INPUT_DIR="$$input_dir" \
			NPM_DEPS_BUILD_CONTEXT="$$build_context" \
			NPM_DEPS_DOCKERFILE="$(CURDIR)/docker/containers/npm-deps/Dockerfile" \
			$(NPM_DEPS_BUILD_COMPOSE) down --remove-orphans >/dev/null 2>&1 || true; \
		rm -rf "$$input_dir" "$$build_context"; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	cp app/package.json app/package-lock.json "$$input_dir"/; \
	$(COMPOSE_HOST_IDENTITY) \
		$(DOCKER_BASE_IMAGE_ENV) \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_BUILD_CONTEXT="$$build_context" \
		NPM_DEPS_DOCKERFILE="$(CURDIR)/docker/containers/npm-deps/Dockerfile" \
		$(NPM_DEPS_BUILD_COMPOSE) run --build --rm npm-deps-stage-node-modules; \
	test -d "$$build_context/node_modules"; \
	$(COMPOSE_HOST_IDENTITY) \
		$(DOCKER_BASE_IMAGE_ENV) \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_BUILD_CONTEXT="$$build_context" \
		NPM_DEPS_DOCKERFILE="$(CURDIR)/docker/containers/npm-deps/Dockerfile" \
		$(NPM_DEPS_BUILD_COMPOSE) build npm-deps

tests: tests/unit tests/repo-checks

tests/unit: npm-deps/image/build-from-package-lock
	$(TESTS_UNIT_COMPOSE) run --rm --no-deps unit-tests

tests/repo-checks: guard-reviewed-top-level npm-deps/image/build-from-package-lock
	$(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks

dev/up: guard-nmr-api-origin npm-deps/image/build-from-package-lock
	$(DEV_COMPOSE) up --remove-orphans dev

dev/down:
	$(DEV_COMPOSE) down --remove-orphans

web/image/build-from-source: guard-docker-base-images/web-present
	$(MAKE) npm-deps/image/build-from-package-lock
	$(DOCKER_BASE_IMAGE_ENV) $(WEB_BUILD_COMPOSE) build web

web/test/runtime-config: web/image/build-from-source
	! docker run --rm \
		-e NMR_API_ORIGIN=http://api.example.test:8080 \
		nmr-gui/web:built-from-source \
		true
	docker run --rm \
		-e NMR_API_ORIGIN=https://api.example.test:8443 \
		--entrypoint sh \
		nmr-gui/web:built-from-source \
		-eu -c '\
			/runtime/runtime-config-entrypoint.sh nginx -T -c /tmp/nginx.conf \
				2>/tmp/nginx.err \
				| grep -F "connect-src '\''self'\'' https://api.example.test:8443" >/dev/null; \
			cat /tmp/nginx.err >&2; \
			grep -F "\"nmrApiOrigin\":\"https://api.example.test:8443\"" \
				/tmp/runtime-config.js >/dev/null; \
			! grep -F "connect-src '\''self'\'' http: https:" /tmp/nginx.conf >/dev/null'

web/up: guard-nmr-api-origin web/image/build-from-source
	$(WEB_COMPOSE) up --remove-orphans web

web/down:
	$(WEB_COMPOSE) down --remove-orphans

api-contract/update-from-api-repo: guard-api-contract-update-worktrees npm-deps/image/build-from-package-lock
	@output_dir="$$(mktemp -d)"; \
	cleanup() { \
		status="$$?"; \
		API_CONTRACT_OUTPUT_DIR="$$output_dir" \
			$(API_CONTRACT_UPDATE_COMPOSE) down --remove-orphans >/dev/null 2>&1 || true; \
		rm -rf "$$output_dir"; \
		exit "$$status"; \
	}; \
	trap cleanup EXIT; \
	API_CONTRACT_OUTPUT_DIR="$$output_dir" \
		$(API_CONTRACT_UPDATE_COMPOSE) run --rm --no-deps api-contract-update; \
	test -f "$$output_dir/nmr_api_public.v1.json"; \
	mkdir -p api-contract; \
	cp "$$output_dir/nmr_api_public.v1.json" api-contract/nmr_api_public.v1.json
