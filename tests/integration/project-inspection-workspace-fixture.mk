include $(REPO_ROOT)/Makefile

.PHONY: \
	guard-project-ownership/test-project \
	test-integration-admission \
	test-project-ownership \
	test-integration-status \
	test-project-down \
	test-project-retired \
	test-temp-allocation

guard-project-ownership/test-project:
	@:

test-integration-admission \
test-project-ownership \
test-integration-status \
test-project-down \
test-project-retired: export PATH := $(FAKE_BIN):$(PATH)

test-integration-admission:
	$(call CHECK_INTEGRATION_ADMISSION,test-project,docker compose,test-project,dev,test-alias,dev-local)

test-project-ownership:
	$(call ASSERT_PROJECT_OWNERSHIP,test-project)

test-integration-status:
	$(call CHECK_INTEGRATION_STATUS,docker compose,test-project,dev,test-alias,dev-local,receipt-label,receipt-value)

test-project-down:
	$(call DOWN_OWNED_PROJECT,,test-project,test-project,docker compose)

test-project-retired:
	@$(call ASSERT_PROJECT_RETIRED,,test-project)

test-temp-allocation:
	@workspace=; \
	cleanup() { status="$$?"; trap - EXIT; trap '' INT TERM; \
		if [ -n "$$workspace" ]; then rm -rf -- "$$workspace"; fi; exit "$$status"; }; \
	trap cleanup EXIT; \
	$(ARM_TEMP_ALLOCATION_SIGNALS); \
	$(call ALLOCATE_OWNED_TEMP,workspace,-d); \
	exit 0
