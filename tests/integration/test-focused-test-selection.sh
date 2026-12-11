#!/usr/bin/env bash
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
workspace=$(mktemp -d)
trap 'rm -rf -- "$workspace"' EXIT
export FOCUSED_SELECTION_MAKEFILE="$workspace/selection.mk"
cat >"$FOCUSED_SELECTION_MAKEFILE" <<'MAKE'
.PHONY: selection-outer selection-inner browser-selection-outer browser-selection-inner capture-name-outer capture-name-inner
selection-outer:
	@$(MAKE) --no-print-directory -f Makefile -f "$$FOCUSED_SELECTION_MAKEFILE" selection-inner
selection-inner:
	@python3 -c 'import os; print(os.environ["NMR_GUI_TEST_FILES"])'
browser-selection-outer:
	@$(MAKE) --no-print-directory -f Makefile -f "$$FOCUSED_SELECTION_MAKEFILE" browser-selection-inner
browser-selection-inner:
	@python3 docker/operations/browser-test-arguments.py python3 -c 'import json, sys; print(json.dumps(sys.argv[1:]))'
capture-name-outer:
	@$(MAKE) --no-print-directory -f Makefile -f "$$FOCUSED_SELECTION_MAKEFILE" capture-name-inner
capture-name-inner:
	@python3 -c 'import os; print(os.environ["UI_REVIEW_CAPTURE_NAME"])'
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

browser_selection='--test-name-pattern="card surfaces|modifier shortcut" "$(shell touch '
browser_selection+="$workspace/browser-make-expanded"
browser_selection+=')" "`touch '
browser_selection+="$workspace/browser-shell-expanded"
browser_selection+='`" tests/e2e/example.test.mjs'
actual=$(make --no-print-directory -s -f Makefile -f "$FOCUSED_SELECTION_MAKEFILE" browser-selection-outer "BROWSER_TEST_ARGUMENTS=$browser_selection")
expected=$(python3 -c 'import json, sys; print(json.dumps(["--test-name-pattern=card surfaces|modifier shortcut", "$(shell touch " + sys.argv[1] + "/browser-make-expanded)", "`touch " + sys.argv[1] + "/browser-shell-expanded`", "tests/e2e/example.test.mjs"]))' "$workspace")
[[ "$actual" == "$expected" ]] || { printf '%s\n' 'Recursive Make changed the browser-test arguments.' >&2; exit 1; }
[[ ! -e "$workspace/browser-make-expanded" && ! -e "$workspace/browser-shell-expanded" ]] || { printf '%s\n' 'Browser-test arguments executed as code.' >&2; exit 1; }
actual=$(NMR_GUI_BROWSER_TEST_ARGUMENTS=ambient make --no-print-directory -s -f Makefile -f "$FOCUSED_SELECTION_MAKEFILE" browser-selection-inner BROWSER_TEST_ARGUMENTS=)
[[ "$actual" == '[]' ]] || { printf '%s\n' 'An empty browser selection did not replace the ambient arguments.' >&2; exit 1; }
if make --no-print-directory -s -f Makefile -f "$FOCUSED_SELECTION_MAKEFILE" browser-selection-inner 'BROWSER_TEST_ARGUMENTS="unterminated' >"$workspace/malformed.out" 2>&1; then
  printf '%s\n' 'Malformed browser-test quoting was accepted.' >&2
  exit 1
fi
grep -q 'Cannot select browser tests' "$workspace/malformed.out"

actual=$(make --no-print-directory -s -f Makefile -f "$FOCUSED_SELECTION_MAKEFILE" capture-name-outer "UI_REVIEW_NAME=$selection")
[[ "$actual" == "$selection" ]] || { printf '%s\n' 'Recursive Make changed the UI capture name.' >&2; exit 1; }
[[ ! -e "$workspace/make-expanded" && ! -e "$workspace/shell-expanded" ]] || { printf '%s\n' 'UI capture name executed as code.' >&2; exit 1; }
