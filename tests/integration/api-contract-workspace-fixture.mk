include $(REPO_ROOT)/Makefile

override API_CONTRACT_GENERATE_COMPOSE := docker compose -p $(API_CONTRACT_GENERATE_PROJECT) -f docker/compose/api-contract.generate.yml
override TESTS_UNIT_COMPOSE := docker compose -p $(TESTS_UNIT_PROJECT) -f docker/compose/tests.unit.yml

override define ASSERT_PROJECT_RETIRED
	$(1) bash "$(REPO_ROOT)/docker/operations/assert-compose-project-retired.sh" "$(2)"
endef

override define ENSURE_NPM_DEPS_IMAGE
	:
endef

override define SELECT_HOST_OUTPUT_IDENTITY
	container_uid=1000; container_gid=1000
endef

__api-contract/update-from-api-repo: export PATH := $(FAKE_BIN):$(PATH)
