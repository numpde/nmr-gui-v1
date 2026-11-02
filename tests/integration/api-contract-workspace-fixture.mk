include $(REPO_ROOT)/Makefile

override define ENSURE_NPM_DEPS_IMAGE
	:
endef

override define SELECT_HOST_OUTPUT_IDENTITY
	container_uid=1000; container_gid=1000
endef

__api-contract/update-from-api-repo: export PATH := $(FAKE_BIN):$(PATH)
