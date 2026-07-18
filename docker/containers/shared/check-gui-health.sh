#!/bin/sh
set -eu

lane="${1:?check-gui-health requires dev or web}"
expected_config="window.__NMR_GUI_RUNTIME_CONFIG__ = {\"nmrApiOrigin\":\"${NMR_API_ORIGIN:?missing_NMR_API_ORIGIN}\"};"

case "$lane" in
  dev)
    node -e '
      const expected = process.argv[1];
      Promise.all(["/", "/runtime-config.js", "/src/main.tsx"].map(async (path) => {
        const response = await fetch(`http://127.0.0.1:5177${path}`);
        if (!response.ok) throw new Error(`unhealthy ${path}`);
        return response.text();
      })).then(([index, config, entry]) => {
        process.exit(index.length > 0 && config.trim() === expected && entry.length > 0 ? 0 : 1);
      }).catch(() => process.exit(1));
    ' "$expected_config"
    ;;
  web)
    origin="http://127.0.0.1:8080"
    index="$(wget -q -O - "$origin/")"
    config="$(wget -q -O - "$origin/runtime-config.js")"
    [ "$(printf '%s' "$config" | tr -d '\r\n')" = "$expected_config" ]
    entries="$(printf '%s\n' "$index" | sed -n '/<script[^>]*type="module"/s/.*src="\([^"]*\)".*/\1/p')"
    set -- $entries
    [ "$#" -eq 1 ]
    entry="$(wget -q -O - "$origin$1")"
    [ -n "$entry" ]
    ;;
  *)
    printf '%s\n' 'check-gui-health lane must be dev or web.' >&2
    exit 2
    ;;
esac
