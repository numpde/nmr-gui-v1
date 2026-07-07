SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

# Root Make targets are the operator entrypoint. JavaScript metadata stays under
# app/, and later targets must call app-owned scripts through Docker lanes rather
# than turning the repository root into an npm workspace.
.PHONY: help

help:
	@printf '%s\n' \
		'NMR GUI v1' \
		'' \
		'Implemented targets:' \
		'  make help  Show this operator map.' \
		'' \
		'Planned lanes from notes/002_nmr_gui_implementation_checklist_20260707.txt:' \
		'  make npm-deps/update-package-lock' \
		'  make npm-deps/build-from-package-lock' \
		'  make tests' \
		'  make tests/unit' \
		'  make tests/repo-checks' \
		'  make dev/up' \
		'  make web/build-from-source' \
		'  make web/up'
