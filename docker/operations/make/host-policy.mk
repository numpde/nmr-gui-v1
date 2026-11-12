.PHONY: docker/base-images/pull guard-non-root-host-writes guard-nmr-api-origin-present
.PHONY: guard-nmr-api-origin-https guard-nmr-gui-edge-network-present guard-nmr-gui-edge-network-handoff
.PHONY: guard-integration-topology/dev-local guard-integration-topology/dev guard-integration-topology/web
.PHONY: guard-project-ownership/dev-local guard-project-ownership/dev guard-project-ownership/dev-solo
.PHONY: guard-project-ownership/web guard-project-ownership/browser guard-docker-base-images/npm-deps-present
.PHONY: guard-docker-base-images/web-present guard-docker-base-images/browser-present guard-reviewed-top-level
.PHONY: host-tools/prepare tests/host-tools guard-host-output-tools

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

.PHONY: guard-docker-base-images/nginx-present
guard-docker-base-images/nginx-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGE_NGINX)
guard-docker-base-images/npm-deps-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_NPM_DEPS)
guard-docker-base-images/web-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_WEB)
guard-docker-base-images/browser-present: DOCKER_BASE_IMAGES_REQUIRED = $(DOCKER_BASE_IMAGES_BROWSER)
guard-docker-base-images/npm-deps-present guard-docker-base-images/web-present guard-docker-base-images/browser-present guard-docker-base-images/nginx-present:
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

define RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK
	@$(LOCAL_DOCKER_LOCK) $(if $(NMR_GUI_DOCKER_ENDPOINT_ID),,--context "$${DOCKER_CONTEXT:-}") $(1) \
		--timeout "$(INTEGRATION_LOCK_TIMEOUT)" -- \
		$(MAKE) --no-print-directory $(2)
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
