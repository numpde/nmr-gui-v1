#!/bin/sh
set -eu

topology="${1:?check-gui-health requires dev-local, dev, or web}"
max_text_bytes=65536
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
temporary_directory="$(mktemp -d)"
expected_path="$temporary_directory/expected-runtime-config.js"
download_path="$temporary_directory/download"
download_status_path="$temporary_directory/download-status"
cleanup() {
  status="$?"
  cleanup_status=0
  trap - EXIT
  trap '' INT TERM

  rm -rf "$temporary_directory" || cleanup_status="$?"
  if [ "$cleanup_status" -ne 0 ]; then
    printf '%s\n' 'GUI health check cleanup failed: the temporary workspace could not be removed.' >&2 || true
    if [ "$status" -eq 0 ]; then
      status="$cleanup_status"
    fi
  fi

  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$script_dir/write-runtime-config.sh" "$expected_path"
expected_config="$(cat "$expected_path")"

download_bounded() {
  url="$1"
  max_bytes="$2"
  rm -f -- "$download_status_path"
  (
    set +e
    wget -q -O - "$url"
    printf '%s\n' "$?" > "$download_status_path"
  ) | head -c "$((max_bytes + 1))" > "$download_path"
  byte_count="$(wc -c < "$download_path")"
  if [ "$byte_count" -gt "$max_bytes" ]; then
    printf '%s\n' "GUI web health check failed: $url exceeded $max_bytes bytes." >&2
    exit 1
  fi
  download_status="$(cat "$download_status_path")"
  if [ "$download_status" -ne 0 ]; then
    printf '%s\n' "GUI web health check failed: could not read $url." >&2
    exit 1
  fi
}

case "$topology" in
  dev-local|dev)
    node -e '
      const expected = process.argv[1];
      const maxBytes = Number(process.argv[2]);
      const topology = process.argv[3];
      async function readBounded(response, path) {
        const reader = response.body?.getReader();
        if (reader === undefined) throw new Error(`bodyless ${path}`);
        const chunks = [];
        let length = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > maxBytes) {
            await reader.cancel();
            throw new Error(`oversized ${path}`);
          }
          chunks.push(value);
        }
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      }
      Promise.all(["/", "/runtime-config.js", "/src/main.tsx"].map(async (path) => {
        const response = await fetch(`http://127.0.0.1:5177${path}`);
        if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
        const body = await readBounded(response, path);
        return {
          body,
          contentType: response.headers.get("content-type") ?? "",
          topology: response.headers.get("x-nmr-gui-topology") ?? ""
        };
      })).then(([index, config, entry]) => {
        const markers = [index, config, entry].map((response) => response.topology);
        if (!markers.every((marker) => marker === topology)) {
          throw new Error(
            `responses exposed topology markers ${JSON.stringify(markers)}; ` +
            `every response must expose ${JSON.stringify(topology)}`
          );
        }
        const healthy = index.contentType.startsWith("text/html") &&
          index.body.includes("<div id=\"root\"></div>") &&
          index.body.includes("src=\"/runtime-config.js\"") &&
          config.contentType.includes("javascript") &&
          config.body.trim() === expected &&
          entry.contentType.includes("javascript") &&
          !entry.body.trimStart().startsWith("<!doctype html");
        if (!healthy) {
          throw new Error("responses did not contain the expected GUI documents and runtime config");
        }
      }).catch((error) => {
        const detail = error instanceof Error ? error.message : String(error);
        console.error(`GUI ${topology} health check failed: ${detail}`);
        process.exit(1);
      });
    ' "$expected_config" "$max_text_bytes" "$topology"
    ;;
  web)
    origin="http://127.0.0.1:8080"
    if ! index_headers="$(wget -S --spider "$origin/" 2>&1)"; then
      printf '%s\n' 'GUI web health check failed: could not read headers from /.' >&2
      exit 1
    fi
    if ! printf '%s\n' "$index_headers" |
      grep -i '^[[:space:]]*X-Nmr-Gui-Topology:[[:space:]]*web[[:space:]]*$' \
        >/dev/null; then
      printf '%s\n' \
        'GUI web health check failed: / must expose X-Nmr-Gui-Topology: web.' >&2
      exit 1
    fi
    download_bounded "$origin/" "$max_text_bytes"
    index="$(cat "$download_path")"
    download_bounded "$origin/runtime-config.js" 4096
    config="$(cat "$download_path")"
    [ "$(printf '%s' "$config" | tr -d '\r\n')" = "$expected_config" ]
    printf '%s\n' "$index" | grep -F '<div id="root"></div>' >/dev/null
    printf '%s\n' "$index" | grep -F 'src="/runtime-config.js"' >/dev/null
    entries="$(printf '%s\n' "$index" | sed -n '/<script[^>]*type="module"/s/.*src="\([^"]*\)".*/\1/p')"
    set -- $entries
    [ "$#" -eq 1 ]
    case "$1" in
      /assets/*-*.js) ;;
      *) exit 1 ;;
    esac
    if ! asset_headers="$(wget -S --spider "$origin$1" 2>&1)"; then
      printf '%s\n' \
        "GUI web health check failed: could not read headers from $1." >&2
      exit 1
    fi
    if ! printf '%s\n' "$asset_headers" |
      grep -i 'content-type:.*\(javascript\|ecmascript\)' >/dev/null; then
      printf '%s\n' \
        "GUI web health check failed: $1 is not served as JavaScript." >&2
      exit 1
    fi
    ;;
  *)
    printf '%s\n' 'check-gui-health topology must be dev-local, dev, or web.' >&2
    exit 2
    ;;
esac
