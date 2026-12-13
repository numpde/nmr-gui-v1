.PHONY: guard-integration-npm-deps-inputs guard-integration-web-deployment-inputs tests/integration-runtime
.PHONY: integration/dev-local/check integration/dev-local/up integration/dev-local/status
.PHONY: integration/dev-local/down integration/dev/check integration/dev/up integration/dev/status
.PHONY: integration/dev/down integration/web/check integration/web/up integration/web/status
.PHONY: integration/web/down $(INTEGRATION_CHECK_TARGETS) _integration/dev-local/status
.PHONY: _integration/dev-local/up _integration/dev-local/down-with-runtime-lock _integration/dev-local/down
.PHONY: _integration/dev-local/down-project _integration/dev/status _integration/dev/up
.PHONY: _integration/dev/down-with-runtime-lock _integration/dev/down _integration/dev/down-project
.PHONY: _integration/web/up-with-image-lock _integration/web/up _integration/web/status
.PHONY: _integration/web/down-with-runtime-lock _integration/web/down _integration/web/down-project
.PHONY: _integration/dev-local/up-with-npm-lock _integration/dev-local/up _integration/dev/up-with-npm-lock
.PHONY: _integration/dev/up
.PHONY: integration/dev-local/prepare integration/dev/prepare integration/web/prepare
.PHONY: _integration/dev-local/prepare _integration/dev/prepare _integration/web/prepare

integration/dev-local/prepare integration/dev/prepare integration/web/prepare:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_$@)

_integration/dev-local/prepare _integration/dev/prepare: private INTEGRATION_PREPARE_IMAGES = $(DOCKER_BASE_IMAGES_NPM_DEPS)
_integration/web/prepare: private INTEGRATION_PREPARE_IMAGES = $(sort $(DOCKER_BASE_IMAGES_NPM_DEPS) $(DOCKER_BASE_IMAGES_WEB))
_integration/dev-local/prepare _integration/dev/prepare _integration/web/prepare:
	@$(MAKE) --no-print-directory host-tools/prepare
	@$(MAKE) --no-print-directory docker/base-images/prepare DOCKER_BASE_IMAGES="$(INTEGRATION_PREPARE_IMAGES)"
	@$(MAKE) --no-print-directory npm-deps/image/ensure-built-from-package-lock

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

guard-integration-web-deployment-inputs: guard-integration-npm-deps-inputs
	@dirty="$$(git status --porcelain --untracked-files=all)"; \
	if [ -n "$$dirty" ]; then \
		printf '%s\n' 'Edge-wizard web deployment requires a clean checkout.' >&2; \
		printf '%s\n' "$$dirty" >&2; \
		exit 2; \
	fi; \
	$(MAKE) --no-print-directory guard-docker-base-images/web-present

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

tests/integration-runtime:
	$(API_CONTRACT_ENV) tests/integration/rehearse-runtime.sh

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
	@$(MAKE) --no-print-directory _integration/$(1)/check-api-contract; \
	$(MAKE) --no-print-directory integration/$(1)/check; \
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

integration/dev-local/up:
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-local-runtime,_integration/dev-local/up-with-npm-lock)

integration/dev/up:
	$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-runtime,_integration/dev/up-with-npm-lock)

_integration/dev-local/up-with-npm-lock:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_integration/dev-local/up)

_integration/dev/up-with-npm-lock:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_integration/dev/up)

_integration/dev-local/up:
	$(call CONVERGE_INTEGRATION_VITE,dev-local,$(DEV_LOCAL_COMPOSE),$(DEV_LOCAL_STOP_REQUEST_DIR))

_integration/dev/up:
	$(call CONVERGE_INTEGRATION_VITE,dev,$(DEV_COMPOSE),$(DEV_STOP_REQUEST_DIR))

integration/web/up:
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
