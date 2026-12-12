.PHONY: ui-review/welcome _ui-review/welcome ui-review/references _ui-review/references _ui-review/create

UI_REVIEW_DIRECTORY =
_ui-review/welcome _ui-review/references: private export UI_REVIEW_KIND = $(@F)
override export UI_REVIEW_REQUESTED_DIRECTORY = $(value UI_REVIEW_DIRECTORY)
export UI_REVIEW_KIND
override export UI_REVIEW_CAPTURE_NAME = $(value UI_REVIEW_NAME)
export UI_REVIEW_ROOT := $(CURDIR)
export UI_REVIEW_PROJECT
UI_REVIEW_COMPOSE := $(DOCKER_COMPOSE) -f docker/compose/ui-review.welcome.yml

ui-review/welcome ui-review/references: guard-non-root-host-writes guard-npm-deps-build-fingerprint-valid
	$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_$@)

_ui-review/welcome _ui-review/references: guard-docker-base-images/browser-present
	@$(ENSURE_NPM_DEPS_IMAGE)
	@UI_REVIEW_PROJECT=nmr-gui-review-build UI_REVIEW_CAPTURE_NAME=build UI_REVIEW_BASE_COMMIT=build \
		$(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) build capture
	@UI_REVIEW_BASE_COMMIT="$$(git rev-parse HEAD)" $(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) \
		python3 -B docker/operations/review-output.py

# This subprocess can create stopped objects only. Starting immutable IDs belongs
# to the Python owner, so a surviving creator cannot launch work after owner death.
_ui-review/create:
	@$(RUNTIME_OWNER_ENV) $(TESTS_BROWSER_ENV) $(UI_REVIEW_COMPOSE) \
		create --no-build --no-recreate capture output-store
