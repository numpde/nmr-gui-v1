SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

# Make 4.4 exports command-line variables to $(shell ...) during parsing.
# Forward literal operator inputs through their owned environment values only.
unexport TEST_FILES BROWSER_TEST_ARGUMENTS UI_REVIEW_NAME NMR_API_REPO
# An omitted optional selector must remain undefined for pinned-source admission.
ifneq ($(origin CANDIDATE_API_REVISION),undefined)
unexport CANDIDATE_API_REVISION
endif

# Root Make targets are the operator entrypoint. JavaScript metadata stays under
# app/, and later targets must call app-owned scripts through Docker lanes rather
# than turning the repository root into an npm workspace.

# Resolve modules beside this entrypoint even when a fixture includes it from elsewhere.
override NMR_GUI_MAKE_ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/configuration.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/host-policy.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/dependencies.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/verification.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/ui-review.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/integration.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/runtime.mk
include $(NMR_GUI_MAKE_ROOT)docker/operations/make/api-contract.mk

.PHONY: help

help:
	@printf '%s\n' \
		'NMR GUI v1' \
		'  Docker commands require DOCKER_CONTEXT=<local-context>.' \
		'  make integration/dev-local/prepare           Prepare missing GUI dependencies. Choose dev-local, dev or web.' \
		'' \
		'Development:' \
		'  make dev/api                                 Run only the disposable API and loopback TLS gateway; Ctrl-C cleans up.' \
		'  make dev/solo/up NMR_API_ORIGIN=https://...  Run Vite in the foreground on loopback; the default host port is 5177.' \
		'  make dev/solo/down                           Stop the loopback runtime.' \
		'  make dev/up NMR_API_ORIGIN=https://... NMR_GUI_EDGE_NETWORK=...' \
		'                                                Run Vite in the foreground on an existing edge network.' \
		'  make dev/down                                Stop the edge-routed Vite runtime.' \
		'' \
		'Web runtime:' \
		'  make web/up NMR_API_ORIGIN=https://... NMR_GUI_EDGE_NETWORK=...' \
		'                                                Build and run nginx in the foreground on an existing edge network.' \
		'  make web/down                                Stop the edge-routed nginx runtime.' \
		'  make web/test/runtime                        Smoke-test the production web process.' \
		'' \
		'Edge-wizard interface (replace {topology} with dev-local, dev, or web):' \
		'  make integration/{topology}/check            Check configuration, build inputs, and existing GUI resources; make no changes.' \
		'  make integration/{topology}/up               Build if needed; start or update the GUI in the background; wait until healthy.' \
		'  make integration/{topology}/status           Verify GUI containers, networks, volumes, and image identity; make no changes.' \
		'  make integration/{topology}/down             Remove GUI containers, networks, and volumes; safe to repeat.' \
		'  The edge wizard calls these with the inputs declared by integration/nmr_edge.v1.json.' \
		'' \
		'Validation:' \
		'  make tests                                   Run unit and repository checks.' \
		'  make tests/unit                              Typecheck the app and run unit tests.' \
		'    TEST_FILES="tests/unit/normative/column-filter.test.tsx" selects files; typechecking stays full.' \
		'  make tests/repo-checks                       Run repository posture checks.' \
		'  make messages/inventory                     Print GUI message definitions, consumers and guideline findings as JSON.' \
		'  make ui-review/welcome                       Capture the actual welcome with bounded automatic tmp retention.' \
		'                                                Capture actual welcome light/dark PNGs headlessly; no live API or browser profile.' \
		'  make ui-review/references                    Capture reference treatments with actual job cards; review-only styles.' \
		'  make tests/review-output                     Verify native capture limits, cancellation and recovery on the selected engine.' \
		'  make tests/browser                           Exercise production browser boundaries and dev/web molecule rendering.' \
		'  make tests/browser/startup                   Load both workspaces through the real Vite source graph.' \
		'  make tests/signed-invitation-projects CANDIDATE_API_REVISION=<commit>  Qualify native Project create/join invitations and rejection.' \
		'  make tests/signed-job-lifecycle              Exercise one real signed Job lifecycle in Chromium against an ephemeral API.' \
		'  make tests/signed-upload-lifecycle           Prove browser Upload transfer and recovery against a disposable API and store.' \
		'  Candidate API: add CANDIDATE_API_REVISION=<commit> NMR_API_REPO=<path> to a signed lifecycle target.' \
		'  Without CANDIDATE_API_REVISION, signed lifecycle tests use the pinned API submodule.' \
		'  make tests/api-source/check                 Verify the pinned API source dependency.' \
		'  make api-source/update NMR_API_REPO=<path> CANDIDATE_API_REVISION=<full-commit>' \
		'                                                Prepare a local API pin/client update for review and commit.' \
		'  make tests/depiction-references/update       Regenerate browser-rendered molecule images for review.' \
		'  make tests/integration-runtime               Rehearse all edge-wizard lanes on Docker.' \
		'  make api-contract/check-generated            Check generated client contract artifacts.' \
		'  make runtime/compose/check                    Check rendered runtime Compose lanes.' \
		'' \
		'Inputs and images:' \
		'  make host-tools/prepare                      Prepare pinned tooling for host output updates.' \
		'  make docker/base-images/pull                 Pull pinned base images.' \
		'  make npm-deps/update-package-lock            Refresh app/package-lock.json through the npm proxy.' \
		'  make api-contract/generate                   Refresh generated client contract artifacts.' \
		'  make npm-deps/image/build-from-package-lock  Build $(NPM_DEPS_IMAGE).' \
		'  make tests/image-cleanup                     Check image cleanup and publication without Docker.' \
		'  make tests/images/shared-browser-layers      Compare built GUI/API browser OS, Node and license layers; no builds or pulls.' \
		'  make cleanup/images/preview                  Emit the GUI-owned image cleanup plan as JSON.' \
		'  make cleanup/images/apply CLEANUP_PLAN=path   Apply an unchanged reviewed cleanup plan.' \
		'  make web/image/build-from-source             Build the local web image $(WEB_IMAGE).'
