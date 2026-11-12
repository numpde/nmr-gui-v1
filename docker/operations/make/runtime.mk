.PHONY: dev/up dev/down dev/solo/up dev/solo/down web/image/build-from-source web/test/runtime web/up web/down
.PHONY: _web/image/build-from-source _web/test/runtime _integration/web/image/build-from-source _dev/run
.PHONY: _dev/start _dev/down _dev/down-final _dev/solo/run _dev/solo/start _dev/solo/down _dev/solo/down-final
.PHONY: __web/image/build-from-source __integration/web/image/build-from-source _web/run _web/start _web/down
.PHONY: _web/down-final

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
