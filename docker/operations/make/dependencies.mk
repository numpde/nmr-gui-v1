.PHONY: guard-npm-deps-update-worktree guard-npm-deps-build-fingerprint-valid
.PHONY: npm-deps/image/build-from-package-lock npm-deps/image/ensure-built-from-package-lock
.PHONY: npm-deps/update-package-lock _npm-deps/update-package-lock __npm-deps/update-package-lock
.PHONY: _npm-deps/image/build-from-package-lock _npm-deps/image/ensure-built-from-package-lock
.PHONY: cleanup/images/preview cleanup/images/apply _cleanup/images/preview _cleanup/images/apply
.PHONY: __cleanup/images/preview __cleanup/images/apply tests/dependency-versions _tests/dependency-versions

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

guard-npm-deps-build-fingerprint-valid:
	@if [[ ! "$(NPM_DEPS_BUILD_FINGERPRINT)" =~ ^[0-9a-f]{64}$$ ]]; then \
		printf '%s\n' 'Cannot derive the dependency image identity from its governed inputs.' >&2; \
		exit 2; \
	fi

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
	work_dir=; input_dir=; output_dir=; oneoff_receipts=; \
	publish_tmp=; \
	compose_started=0; \
	cleanup() { \
		status="$$?"; \
		cleanup_status=0; \
		workspace_retired=1; \
		trap - EXIT; trap '' INT TERM; \
		if [ "$$compose_started" -eq 1 ]; then \
			if ! ( $(call ASSERT_PROJECT_OWNERSHIP,$(NPM_DEPS_UPDATE_PROJECT)) ); then cleanup_status=2; \
			elif ! $(RUNTIME_OWNER_ENV) $(COMPOSE_HOST_IDENTITY) \
				$(DOCKER_BASE_IMAGE_ENV) \
				$(FINAL_IMAGE_ENV) \
				NPM_DEPS_INPUT_DIR="$$input_dir" \
				NPM_DEPS_OUTPUT_DIR="$$output_dir" \
				$(NPM_DEPS_UPDATE_COMPOSE) down --remove-orphans >/dev/null; then cleanup_status=2; fi; \
			if ! ( $(call ASSERT_PROJECT_RETIRED,,$(NPM_DEPS_UPDATE_PROJECT)) ); then workspace_retired=0; fi; \
		fi; \
		if [ -n "$$oneoff_receipts" ] && { ! outstanding_receipt="$$(find "$$oneoff_receipts" -mindepth 1 -print -quit)" || [ -n "$$outstanding_receipt" ]; }; then workspace_retired=0; fi; \
		if [ -n "$$publish_tmp" ] && ! rm -f "$$publish_tmp"; then \
			printf '%s\n' "Package-lock publication file cleanup failed: $$publish_tmp" >&2 || true; cleanup_status=2; \
		fi; \
		if [ "$$workspace_retired" -eq 0 ]; then \
			printf '%s\n' "Package-lock workspace retained because teardown is unconfirmed: $$work_dir" >&2; cleanup_status=2; \
		elif [ -n "$$work_dir" ] && ! rm -rf "$$work_dir"; then \
			printf '%s\n' "Package-lock workspace cleanup failed: $$work_dir" >&2 || true; cleanup_status=2; \
		fi; \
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
	oneoff_receipts="$$work_dir/oneoffs"; \
	mkdir "$$input_dir" "$$output_dir" "$$oneoff_receipts"; \
	cp app/package.json "$$input_dir/package.json"; \
	if [ -f app/package-lock.json ]; then \
		cp app/package-lock.json "$$input_dir/package-lock.json"; \
	fi; \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$$output_dir); \
	$(call ASSERT_PROJECT_RETIRED,,$(NPM_DEPS_UPDATE_PROJECT)); \
	compose_started=1; \
	TMPDIR="$$oneoff_receipts" $(RUNTIME_OWNER_ENV) LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		$(DOCKER_BASE_IMAGE_ENV) \
		$(FINAL_IMAGE_ENV) \
		NPM_DEPS_INPUT_DIR="$$input_dir" \
		NPM_DEPS_OUTPUT_DIR="$$output_dir" \
		$(NPM_DEPS_UPDATE_COMPOSE) run --build --rm npm-deps-update-package-lock; \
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

# BuildKit sessions and unresolved one-offs independently retain these inputs.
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
	oneoff_receipts=; \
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
		if [ -n "$$oneoff_receipts" ] && { ! outstanding_receipt="$$(find "$$oneoff_receipts" -mindepth 1 -print -quit)" || [ -n "$$outstanding_receipt" ]; }; then workspace_retired=0; fi; \
		if [ "$$workspace_retired" -eq 0 ]; then \
			printf '%s\n' "Dependency build workspace retained because teardown is unconfirmed: $$work_dir" >&2; cleanup_status=2; \
		elif [ -n "$$work_dir" ] && ! rm -rf "$$work_dir"; then cleanup_status=2; fi; \
		if [ "$$publication_committed" -eq 1 ]; then \
			if [ "$$cleanup_status" -ne 0 ]; then \
				printf '%s\n' 'Dependency image was published, but build cleanup was incomplete.' "Build workspace: $$work_dir" >&2; \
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
	oneoff_receipts="$$work_dir/oneoffs"; \
	mkdir -p \
		"$$oneoff_receipts" \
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
	build_uncertain=1; \
	$(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_SNAPSHOT_COMPOSE) build npm-deps-egress-proxy; \
	build_uncertain=0; \
	compose_started=1; \
	$(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_SNAPSHOT_COMPOSE) up --detach --wait --no-build --pull never npm-deps-egress-proxy; \
	TMPDIR="$$oneoff_receipts" $(NPM_DEPS_BUILD_COMPOSE_ENV) \
		$(NPM_DEPS_SNAPSHOT_COMPOSE) run --no-deps --rm npm-deps-stage-node-modules; \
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

define REQUIRE_NPM_DEPS_IMAGE
	$(call READ_NPM_DEPS_IMAGE_LABEL,) \
	if [ "$$label" != "$(NPM_DEPS_BUILD_FINGERPRINT)" ]; then \
		printf '%s\n' "GUI dependency image is missing or stale: $(NPM_DEPS_IMAGE)." \
			"Run make $(1) DOCKER_CONTEXT=$${NMR_GUI_DOCKER_CONTEXT_NAME:-<context>} before starting the GUI." >&2; \
		exit 2; \
	fi
endef

define RUN_WITH_NPM_DEPS_IMAGE_LOCK
	@$(LOCAL_DOCKER_LOCK) npm-deps -- \
		$(MAKE) --no-print-directory $(1)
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
tests/dependency-versions:
	$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_tests/dependency-versions)

_tests/dependency-versions:
	@$(DOCKER_BASE_IMAGE_ENV) $(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps python-policy-tests python3 tests/integration/test_dependency_versions.py
