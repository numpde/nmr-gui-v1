.PHONY: ui-review/welcome _ui-review/welcome ui-review/references _ui-review/references _ui-review/capture _ui-review/export _ui-review/retire

UI_REVIEW_DIRECTORY =
UI_REVIEW_NAME = welcome
UI_REVIEW_KIND = welcome
ui-review/references _ui-review/references: UI_REVIEW_KIND = references
ui-review/references _ui-review/references: UI_REVIEW_NAME = round-01
override export UI_REVIEW_REQUESTED_DIRECTORY = $(value UI_REVIEW_DIRECTORY)
export UI_REVIEW_KIND
override export UI_REVIEW_CAPTURE_NAME = $(value UI_REVIEW_NAME)
UI_REVIEW_COMPOSE := $(DOCKER_COMPOSE) -p nmr-gui-ui-review -f docker/compose/ui-review.welcome.yml

ui-review/welcome ui-review/references: guard-non-root-host-writes guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_$@)

_ui-review/welcome _ui-review/references: guard-docker-base-images/browser-present
	@$(ENSURE_NPM_DEPS_IMAGE)
	@python3 -B docker/operations/review-output.py

_ui-review/capture:
	@UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) build capture; \
	UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) up --detach --no-build --pull never output-store; \
	UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) run --rm --no-deps --entrypoint node capture app/scripts/capture-$$UI_REVIEW_KIND.mjs "$$UI_REVIEW_CAPTURE_NAME"

_ui-review/export:
	@UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) run --rm --no-deps -T export

_ui-review/retire:
	@$(call ASSERT_PROJECT_OWNERSHIP,nmr-gui-ui-review); \
	UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) down --remove-orphans --volumes >/dev/null; \
	$(call ASSERT_PROJECT_RETIRED,,nmr-gui-ui-review)
