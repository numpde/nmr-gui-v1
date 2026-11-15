.PHONY: ui-review/welcome _ui-review/welcome ui-review/references _ui-review/references

UI_REVIEW_DIRECTORY = ui-review/welcome
UI_REVIEW_NAME = welcome
ui-review/references _ui-review/references: UI_REVIEW_DIRECTORY = ui-review/references
ui-review/references _ui-review/references: UI_REVIEW_NAME = round-01
override export UI_REVIEW_OUTPUT_DIR = $(abspath $(UI_REVIEW_DIRECTORY))
override export UI_REVIEW_CAPTURE_NAME = $(value UI_REVIEW_NAME)
UI_REVIEW_COMPOSE := $(DOCKER_COMPOSE) -p nmr-gui-ui-review -f docker/compose/ui-review.welcome.yml

ui-review/welcome ui-review/references: guard-non-root-host-writes guard-host-output-tools guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_$@)

_ui-review/welcome _ui-review/references: guard-docker-base-images/browser-present
	@$(ENSURE_NPM_DEPS_IMAGE)
	@mkdir -p "$$UI_REVIEW_OUTPUT_DIR"
	@$(call SELECT_HOST_OUTPUT_IDENTITY,$$UI_REVIEW_OUTPUT_DIR); \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
	UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) build capture; \
	LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid" \
	UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) run --rm --no-deps --entrypoint node capture app/scripts/$(if $(filter _ui-review/references,$@),capture-references,capture-welcome).mjs "$$UI_REVIEW_CAPTURE_NAME"
