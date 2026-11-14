.PHONY: api-contract/generate api-contract/check-generated guard-api-contract-generated-output
.PHONY: _api-contract/generate _api-contract/check-generated guard-api-contract-unmounted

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

_api-contract/generate: guard-api-contract-unmounted
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(call SELECT_HOST_OUTPUT_IDENTITY,$(CURDIR)/app/src/generated/nmr-api); \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate

api-contract/check-generated: guard-api-contract-generated-output guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_api-contract/check-generated)

_api-contract/check-generated:
	@$(ENSURE_NPM_DEPS_IMAGE); \
	$(COMPOSE_HOST_IDENTITY) \
		API_CONTRACT_GENERATED_DIR="$(CURDIR)/app/src/generated/nmr-api" \
		$(API_CONTRACT_ENV) $(FINAL_IMAGE_ENV) $(API_CONTRACT_GENERATE_COMPOSE) \
			run --rm --no-deps api-contract-generate \
			npm run check:api-contract-generated

# Generated sources must not change under a running GUI consumer.
guard-api-contract-unmounted:
	@consumers="$$(docker ps --quiet --filter "volume=$$(realpath app/src)")"; \
	if [ -n "$$consumers" ]; then \
		printf '%s\n' 'API contract generation cannot change sources used by active containers.' \
			'Run the owning GUI lane down, generate the contracts, then bring that lane up again.' \
			"Containers retaining the generated sources: $$consumers" >&2; \
		exit 2; \
	fi
