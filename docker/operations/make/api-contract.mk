.PHONY: api-contract/generate api-contract/check-generated guard-api-contract-generated-output
.PHONY: _api-contract/generate _api-contract/check-generated guard-api-contract-unmounted
.PHONY: api-source/update _api-source/update _api-source/update-with-npm-lock integration/dev-local/api-source/update
.PHONY: integration/dev/api-source/update integration/web/api-source/update
.PHONY: _integration/dev-local/check-api-contract _integration/dev/check-api-contract _integration/web/check-api-contract
.PHONY: _api-contract/generate-with-npm-lock

integration/dev-local/api-source/update integration/dev/api-source/update integration/web/api-source/update: api-source/update

api-source/update _api-source/update-with-npm-lock _api-source/update: private override export NMR_GUI_API_UPDATE_REVISION := $(value CANDIDATE_API_REVISION)
api-source/update _api-source/update-with-npm-lock _api-source/update: private override export NMR_GUI_API_UPDATE_REPOSITORY := $(value NMR_API_REPO)
api-source/update:
	@if [ "$(origin CANDIDATE_API_REVISION)" != 'command line' ] || [ -z "$$NMR_GUI_API_UPDATE_REVISION" ] || \
		[ "$(origin NMR_API_REPO)" != 'command line' ] || [ -z "$$NMR_GUI_API_UPDATE_REPOSITORY" ]; then \
		printf '%s\n' 'API source update requires nonempty CANDIDATE_API_REVISION and NMR_API_REPO Make command-line assignments.' >&2; exit 2; \
	fi
	@$(LOCAL_DOCKER_LOCK) npm-deps-worktree -- \
		$(MAKE) --no-print-directory _api-source/update-with-npm-lock

_api-source/update-with-npm-lock: guard-non-root-host-writes guard-api-contract-generated-output guard-npm-deps-build-fingerprint-valid guard-host-output-tools
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_api-source/update)

_api-source/update:
	@python3 -I -B docker/operations/api-source.py update \
		--repository="$$NMR_GUI_API_UPDATE_REPOSITORY" --revision="$$NMR_GUI_API_UPDATE_REVISION"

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
	@$(LOCAL_DOCKER_LOCK) npm-deps-worktree -- \
		$(MAKE) --no-print-directory _api-contract/generate-with-npm-lock

_api-contract/generate-with-npm-lock:
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_api-contract/generate)

_api-contract/generate: guard-api-contract-unmounted
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$(CURDIR)/app/src/generated/nmr-api); \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate

api-contract/check-generated: guard-api-contract-generated-output guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_api-contract/check-generated)

define CHECK_API_CONTRACT_GENERATED
	$(COMPOSE_HOST_IDENTITY) \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate \
			npm run check:api-contract-generated
endef

_api-contract/check-generated:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(CHECK_API_CONTRACT_GENERATED)

# Integration consumes prepared inputs even if dependency sources change mid-run.
_integration/dev-local/check-api-contract _integration/dev/check-api-contract _integration/web/check-api-contract: guard-api-contract-generated-output guard-npm-deps-build-fingerprint-valid
	@$(call REQUIRE_NPM_DEPS_IMAGE,$(patsubst _integration/%/check-api-contract,integration/%/prepare,$@)); \
	$(CHECK_API_CONTRACT_GENERATED)

# Generated sources must not change under a running GUI consumer.
guard-api-contract-unmounted:
	@consumers="$$(docker ps --quiet --filter "volume=$$(realpath app/src)")"; \
	if [ -n "$$consumers" ]; then \
		printf '%s\n' 'API contract generation cannot change sources used by active containers.' \
			'Run the owning GUI lane down, generate the contracts, then bring that lane up again.' \
			"Containers retaining the generated sources: $$consumers" >&2; \
		exit 2; \
	fi
