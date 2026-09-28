#!/bin/sh
set -eu

# Serialize admission evidence rather than inferring provenance from a checkout.
# Web images supply their build receipt; Vite explicitly supplies "unadmitted".
output_path="${1:?write-runtime-config requires an output path.}"
origin="${NMR_API_ORIGIN:?missing_NMR_API_ORIGIN}"
revision="${NMR_GUI_ADMITTED_REVISION:-}"
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
"$script_dir/validate-runtime-origin.sh"

invalid_revision() {
  printf '%s\n' \
    'Cannot write GUI runtime config: NMR_GUI_ADMITTED_REVISION must be "unadmitted" or a full lowercase hexadecimal Git object ID.' >&2
  exit 2
}

case "$revision" in
  unadmitted)
    source_commit=null
    ;;
  *[!0-9a-f]* | "")
    invalid_revision
    ;;
  *)
    # Full IDs cover Git's SHA-1 and SHA-256 object formats without ambiguity.
    if [ "${#revision}" -ne 40 ] && [ "${#revision}" -ne 64 ]; then
      invalid_revision
    fi
    source_commit="\"$revision\""
    ;;
esac

# Both bootstrap and later deployment checks read the same admitted values.
config="{\"nmrApiOrigin\":\"$origin\",\"sourceCommit\":$source_commit}"
printf '%s\n' "$config" > "${output_path%.js}.json"
printf 'window.__NMR_GUI_RUNTIME_CONFIG__ = %s;\n' "$config" > "$output_path"
