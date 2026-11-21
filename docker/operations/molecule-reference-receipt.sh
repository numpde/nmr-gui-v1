#!/usr/bin/env bash
set -euo pipefail

mode=${1:?missing_mode}
receipt=${2:?missing_receipt}
playwright_image=${3:?missing_playwright_image}

# Unit tests exercise the depiction adapter and its SVG invariants without a
# browser. Browser tests own final dimension and pixel approval. This receipt
# ties those approved images to selected high-risk inputs so changed inputs
# cannot silently reuse earlier references. The maintained update lane renders
# new candidates before writing the receipt, and reviewers must inspect any
# resulting image changes.
#
# The receipt is a conservative review trigger, not an exhaustive build
# fingerprint. Its inputs should cover credible rendering influences without
# duplicating every input already governed by the build-image fingerprints.
# The package manifest is retained because the depiction build environment uses
# it and its module or tool metadata may affect execution. The lockfile
# separately binds the installed dependency graph.
inputs=(
  app/package.json
  app/package-lock.json
  app/dependency-patches/smiles-drawer-svg-csp.mjs
  app/src/assets/fonts/inter-4.1/Inter-Regular.woff2
  app/src/assets/fonts/liberation-mono-2.1.5/LiberationMono-Regular.woff2
  app/src/features/workspace/result-presentation/MoleculeStructure.tsx
  app/src/features/workspace/result-presentation/result-presentation.css
  app/src/features/workspace/result-presentation/smiles-depiction-font.ts
  app/src/features/workspace/result-presentation/smiles-depiction-runtime.ts
  app/src/styles/base.css
  app/src/styles/palette.css
  app/depiction-fixture/main.tsx
  tests/e2e/fixtures/molecule-structure/cases.json
  tests/e2e/molecule-structure-visual.test.mts
)

write_receipt() {
  local first=1 input hash
  printf '{\n  "schema": 2,\n  "playwrightImage": "%s",\n  "inputs": {\n' "$playwright_image"
  for input in "${inputs[@]}"; do
    test -f "$input"
    hash=$(sha256sum "$input" | cut -d' ' -f1)
    if (( first == 0 )); then printf ',\n'; fi
    printf '    "%s": "%s"' "$input" "$hash"
    first=0
  done
  printf '\n  }\n}\n'
}

temporary=
deferred_signal_status=0

cleanup_temporary() {
  status=$?
  cleanup_status=0
  trap - EXIT
  trap '' INT TERM

  if [[ -n $temporary ]]; then
    rm -f -- "$temporary" || cleanup_status=$?
  fi
  if (( cleanup_status != 0 )); then
    printf '%s\n' \
      'Molecule reference receipt cleanup failed: the temporary receipt could not be removed.' >&2 || true
    if (( status == 0 )); then status=$cleanup_status; fi
  fi

  exit "$status"
}

handle_temporary_receipt_signal() {
  deferred_signal_status=$1
  if [[ -n $temporary ]]; then
    exit "$deferred_signal_status"
  fi
}

create_owned_temporary_receipt() {
  trap cleanup_temporary EXIT
  trap 'handle_temporary_receipt_signal 130' INT
  trap 'handle_temporary_receipt_signal 143' TERM

  temporary=$(mktemp "$@")
  (( deferred_signal_status == 0 )) || exit "$deferred_signal_status"
}

case "$mode" in
  --write)
    directory=$(dirname "$receipt")
    create_owned_temporary_receipt \
      "$directory/.molecule-reference-receipt.XXXXXX"
    write_receipt > "$temporary"
    mv "$temporary" "$receipt"
    trap - EXIT
    ;;
  --check)
    create_owned_temporary_receipt
    write_receipt > "$temporary"
    if ! cmp -s "$temporary" "$receipt"; then
      echo "Approved molecule references are stale because visual inputs changed." >&2
      diff -u "$receipt" "$temporary" >&2 || true
      exit 1
    fi
    ;;
  *)
    echo "usage: $0 --write|--check receipt playwright-image" >&2
    exit 2
    ;;
esac
