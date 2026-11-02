include $(REPO_ROOT)/Makefile

override define ASSERT_WEB_IMAGE_RECEIPT
	:
endef

_web/test/runtime: export PATH := $(FAKE_BIN):$(PATH)
