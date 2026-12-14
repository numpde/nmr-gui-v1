.PHONY: runtime/compose/check tests tests/unit tests/repo-checks tests/browser tests/signed-job-lifecycle
.PHONY: tests/depiction-references/update guard-molecule-reference-receipt _tests/browser
.PHONY: _tests/browser/production _tests/browser/depiction _tests/signed-job-lifecycle
.PHONY: _tests/depiction-references/update _tests/unit _tests/repo-checks messages/inventory
.PHONY: _messages/inventory tests/browser/startup _tests/browser/startup tests/signed-upload-lifecycle
.PHONY: _tests/signed-upload-lifecycle tests/api-source/check tests/signed-invitation-projects
.PHONY: _tests/signed-invitation-projects tests/image-cleanup
.PHONY: tests/images/shared-browser-layers _tests/images/shared-browser-layers
.PHONY: tests/review-output _tests/review-output _tests/review-output/concurrent
.PHONY: guard-api-candidate-input

tests/review-output: guard-non-root-host-writes guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/review-output)
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_tests/review-output/concurrent)

_tests/review-output:
	python3 -I -B tests/integration/review_output_native.py

# Public capture commands acquire their own shared dependency lease. Launch this
# phase after releasing the fault lane lease so both commands can contend for it.
_tests/review-output/concurrent:
	python3 -I -B tests/integration/review_output_native.py --concurrent

tests/images/shared-browser-layers:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_tests/images/shared-browser-layers)

_tests/images/shared-browser-layers: private export NMR_GUI_SHARED_BROWSER_IMAGE := $(BROWSER_TESTS_IMAGE)
_tests/images/shared-browser-layers: private export NMR_API_SHARED_BROWSER_IMAGE := $(API_BROWSER_TESTS_IMAGE)
_tests/images/shared-browser-layers:
	python3 -I -B tests/integration/shared-browser-layers.py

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
			printf '%s\n' 'Compose check cleanup failed: rendered configuration files could not be removed.' \
				"Rendered configurations: $$rendered_configs" >&2 || true; \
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
	UI_REVIEW_BASE_COMMIT=compose-shape UI_REVIEW_KIND=welcome UI_REVIEW_CAPTURE_NAME=compose-shape \
	UI_REVIEW_PROJECT=nmr-gui-ui-review UI_REVIEW_ROOT="$(CURDIR)" \
		$(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) \
		$(UI_REVIEW_COMPOSE) config --format json >"$$rendered_configs/ui-review.json"; \
	for scenario in job upload invitation; do \
		NMR_SIGNED_JOB_LIFECYCLE_NETWORK=nmr_gui_signed_probe \
		NMR_SIGNED_JOB_LIFECYCLE_ORIGIN=https://nmr-lifecycle.test:8443 \
		NMR_SIGNED_JOB_LIFECYCLE_CERTIFICATE="$$rendered_configs/tls.crt" \
		NMR_SIGNED_JOB_LIFECYCLE_PRIVATE_KEY="$$rendered_configs/tls.key" \
		NMR_SIGNED_JOB_LIFECYCLE_INVITATION="$$rendered_configs/invitation.txt" \
		NMR_SIGNED_JOB_LIFECYCLE_USER_CREDENTIAL="$$rendered_configs/user.json" \
		NMR_SIGNED_JOB_LIFECYCLE_PROVIDER_CREDENTIAL="$$rendered_configs/provider.json" \
		NMR_SIGNED_JOB_LIFECYCLE_SIGN_REQUEST_EXAMPLE="$$rendered_configs/sign-request.js" \
		$(API_CONTRACT_ENV) $(TESTS_BROWSER_ENV) $(DOCKER_COMPOSE) -p nmr-gui-signed-lifecycle-shape \
			-f docker/compose/tests.signed-job-lifecycle.yml \
			-f "docker/compose/tests.signed-$$scenario-browser.yml" \
			config --format json >"$$rendered_configs/signed-$$scenario.json"; \
	done; \
	NMR_GUI_RENDERED_COMPOSE_DIR="$$rendered_configs" \
		python3 tests/repo-checks/test_runtime_compose_shape.py -v

# Keep public aggregate targets folder-shaped. `make tests` means the tests/
# inventory; deploy-image checks stay explicit so operators can see when a
# target builds or runs production-like containers.
# Preserve caller text through recursive Make and the container environment.
# Selectors are data: the app-owned runner validates them and builds argv.
override TEST_FILES := $(value TEST_FILES)
override export NMR_GUI_TEST_FILES := $(value TEST_FILES)
override BROWSER_TEST_ARGUMENTS := $(value BROWSER_TEST_ARGUMENTS)
override export NMR_GUI_BROWSER_TEST_ARGUMENTS := $(value BROWSER_TEST_ARGUMENTS)

tests: tests/unit tests/repo-checks tests/host-tools

tests/unit: guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/unit)

_tests/unit:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(TESTS_UNIT_COMPOSE) run --rm --no-deps unit-tests

tests/repo-checks: guard-reviewed-top-level runtime/compose/check api-contract/check-generated guard-npm-deps-build-fingerprint-valid
	@tests/integration/test-api-contract-mount-guard.sh
	@tests/integration/test-molecule-reference-receipt.sh
	@tests/integration/test-npm-deps-build-fingerprint.sh
	@bash tests/integration/test-focused-test-selection.sh
	@tests/integration/test-package-lock-update-workspace.sh
	@tests/integration/test-project-inspection-workspaces.sh
	@bash tests/integration/test-owned-container-cleanup.sh
	@bash tests/integration/test-web-smoke-cleanup.sh
	@bash tests/integration/test-signed-lifecycle-cleanup.sh
	@python3 -I -B tests/integration/host_tools_lifecycle.py
	@python3 -I -B tests/integration/integration_preparation.py
	@python3 -I -B tests/integration/review_output_lifecycle.py
	# Recursive Make endpoint pinning belongs to the host operator preflights.
	python3 -I -B tests/integration/local_docker_lock.py -v
	python3 -I -B tests/integration/rehearsal_preflight.py -v
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/repo-checks)

messages/inventory: guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_messages/inventory)

_messages/inventory:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(DOCKER_BASE_IMAGE_ENV) $(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks \
		node tests/repo-checks/user-message-inventory.mjs

_tests/repo-checks:
	python3 -I -B tests/integration/api-source-import-proof.py
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(DOCKER_BASE_IMAGE_ENV) $(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks; \
	$(DOCKER_BASE_IMAGE_ENV) $(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps python-policy-tests

tests/browser: guard-molecule-reference-receipt
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/browser)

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

tests/api-source/check:
	python3 -I -B docker/operations/api-source.py select

tests/signed-upload-lifecycle:
	$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/signed-upload-lifecycle)

tests/signed-job-lifecycle tests/signed-upload-lifecycle tests/signed-invitation-projects dev/api: guard-api-candidate-input
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects _dev/api: guard-api-candidate-input

guard-api-candidate-input: private override export NMR_API_CANDIDATE_REVISION := $(value CANDIDATE_API_REVISION)
guard-api-candidate-input:
	@if [ "$(origin CANDIDATE_API_REVISION)" != undefined ] && { [ "$(origin CANDIDATE_API_REVISION)" != 'command line' ] || [ -z "$$NMR_API_CANDIDATE_REVISION" ]; }; then \
		printf '%s\n' 'CANDIDATE_API_REVISION must be a nonempty Make command-line assignment.' >&2; exit 2; \
	fi

_tests/signed-invitation-projects: SIGNED_LIFECYCLE_SCENARIO = invitations
_tests/signed-job-lifecycle: SIGNED_LIFECYCLE_SCENARIO = job
_tests/signed-upload-lifecycle: SIGNED_LIFECYCLE_SCENARIO = upload
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects _dev/api: private override export NMR_API_CANDIDATE_REVISION := $(value CANDIDATE_API_REVISION)
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects _dev/api: private override export NMR_API_CANDIDATE_REPOSITORY := $(value NMR_API_REPO)
_tests/signed-job-lifecycle _tests/signed-upload-lifecycle _tests/signed-invitation-projects: guard-docker-base-images/browser-present
	@test "$(SIGNED_LIFECYCLE_SCENARIO)" != invitations || test -n "$$NMR_API_CANDIDATE_REVISION" || { echo 'Native Project invitation qualification requires CANDIDATE_API_REVISION=<commit>.' >&2; exit 2; }
	$(MAKE) --no-print-directory _web/image/build-from-source
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(API_CONTRACT_ENV) \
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
	$(TESTS_BROWSER_ENV) python3 docker/operations/browser-test-arguments.py \
		$(TESTS_PRODUCTION_BROWSER_COMPOSE) run --rm --no-deps browser-tests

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


tests/image-cleanup:
	@python3 -I -B -m unittest discover -s tests/integration -p 'test*image*.py' -v

# Foreground manual API lane shares the browser harness's setup and retirement.
.PHONY: dev/api _dev/api
dev/api:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_dev/api)

_dev/api: guard-docker-base-images/nginx-present
	DOCKER_BASE_IMAGE_NGINX='$(DOCKER_BASE_IMAGE_NGINX)' \
		tests/system/rehearse-signed-job-lifecycle.sh api
