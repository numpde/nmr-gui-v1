include $(REPO_ROOT)/Makefile

.PHONY: \
	guard-project-ownership/test-project \
	test-integration-admission \
	test-project-ownership \
	test-integration-status

guard-project-ownership/test-project:
	@:

test-integration-admission \
test-project-ownership \
test-integration-status: export PATH := $(FAKE_BIN):$(PATH)

test-integration-admission:
	$(call CHECK_INTEGRATION_ADMISSION,test-project,docker compose,test-project,dev,test-alias,dev-local)

test-project-ownership:
	$(call ASSERT_PROJECT_OWNERSHIP,test-project)

test-integration-status:
	$(call CHECK_INTEGRATION_STATUS,docker compose,test-project,dev,test-alias,dev-local,receipt-label,receipt-value)
