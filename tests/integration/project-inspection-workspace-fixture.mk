include $(REPO_ROOT)/Makefile

.PHONY: test-project-ownership test-integration-status

test-project-ownership test-integration-status: export PATH := $(FAKE_BIN):$(PATH)

test-project-ownership:
	$(call ASSERT_PROJECT_OWNERSHIP,test-project)

test-integration-status:
	$(call CHECK_INTEGRATION_STATUS,docker compose,test-project,dev,test-alias,dev-local,receipt-label,receipt-value)
