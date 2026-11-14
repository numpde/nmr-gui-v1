#!/usr/bin/env bash
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
workspace=$(mktemp -d)
trap 'rm -rf -- "$workspace"' EXIT
export FOCUSED_SELECTION_MAKEFILE="$workspace/selection.mk"
cat >"$FOCUSED_SELECTION_MAKEFILE" <<'MAKE'
.PHONY: selection-outer selection-inner
selection-outer:
	@$(MAKE) --no-print-directory -f Makefile -f "$$FOCUSED_SELECTION_MAKEFILE" selection-inner
selection-inner:
	@python3 -c 'import os; print(os.environ["NMR_GUI_TEST_FILES"])'
MAKE
cd "$repo_root"
selection='$(shell touch '
selection+="$workspace/make-expanded"
selection+=') `touch '
selection+="$workspace/shell-expanded"
selection+='` tests/unit/example.test.ts'
actual=$(make --no-print-directory -s -f Makefile -f "$FOCUSED_SELECTION_MAKEFILE" selection-outer "TEST_FILES=$selection")
[[ "$actual" == "$selection" ]] || { printf '%s\n' 'Recursive Make changed the test-file selector.' >&2; exit 1; }
[[ ! -e "$workspace/make-expanded" && ! -e "$workspace/shell-expanded" ]] || { printf '%s\n' 'Test-file selector executed as code.' >&2; exit 1; }
actual=$(NMR_GUI_TEST_FILES=ambient make --no-print-directory -s -f Makefile -f "$FOCUSED_SELECTION_MAKEFILE" selection-inner TEST_FILES=)
[[ -z "$actual" ]] || { printf '%s\n' 'An empty selection did not replace the ambient runner selector.' >&2; exit 1; }
