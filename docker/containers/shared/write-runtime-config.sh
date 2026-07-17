#!/bin/sh
set -eu

output_path="${1:?write-runtime-config requires an output path.}"
origin="${NMR_API_ORIGIN:?missing_NMR_API_ORIGIN}"
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
"$script_dir/validate-runtime-origin.sh"

cat > "$output_path" <<EOF_RUNTIME_CONFIG
window.__NMR_GUI_RUNTIME_CONFIG__ = {"nmrApiOrigin":"$origin"};
EOF_RUNTIME_CONFIG
