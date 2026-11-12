.PHONY: guard-api-contract-update-worktree api-contract/update-from-api-repo api-contract/check-from-api-repo
.PHONY: api-contract/generate api-contract/check-generated guard-api-contract-generated-output
.PHONY: _api-contract/generate _api-contract/check-generated _api-contract/update-from-api-repo
.PHONY: __api-contract/update-from-api-repo guard-api-contract-unmounted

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
