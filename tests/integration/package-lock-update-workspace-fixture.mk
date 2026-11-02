include $(REPO_ROOT)/Makefile

override define SELECT_HOST_OUTPUT_IDENTITY
	container_uid=1000; container_gid=1000
endef

override define ASSERT_PROJECT_OWNERSHIP
	[ "$${FAKE_OWNERSHIP_STATUS:-0}" -eq 0 ]
endef

__npm-deps/update-package-lock: export PATH := $(FAKE_BIN):$(PATH)
