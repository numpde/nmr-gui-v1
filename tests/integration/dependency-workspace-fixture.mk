include $(REPO_ROOT)/Makefile

override NPM_DEPS_UPDATE_COMPOSE := docker compose -p $(NPM_DEPS_UPDATE_PROJECT) -f docker/compose/npm-deps.shared-egress.yml -f docker/compose/npm-deps.update-package-lock.yml

override define SELECT_HOST_OUTPUT_IDENTITY
	container_uid=1000; container_gid=1000
endef

override define ASSERT_PROJECT_OWNERSHIP
	[ "$${FAKE_OWNERSHIP_STATUS:-0}" -eq 0 ]
endef

__npm-deps/update-package-lock: export PATH := $(FAKE_BIN):$(PATH)

.PHONY: test-npm-deps-build
test-npm-deps-build: private override DOCKER_COMPOSE := docker compose
test-npm-deps-build: export PATH := $(FAKE_BIN):$(PATH)
test-npm-deps-build:
	@$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)
