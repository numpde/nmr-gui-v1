#!/bin/sh
set -eu

lane="${1:?check-gui-health requires dev or web}"
max_text_bytes=65536
expected_path="$(mktemp)"
cleanup() { rm -f "$expected_path"; }
trap cleanup EXIT INT TERM
/runtime/write-runtime-config.sh "$expected_path"
expected_config="$(cat "$expected_path")"

case "$lane" in
  dev)
    node -e '
      const expected = process.argv[1];
      const maxBytes = Number(process.argv[2]);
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
        if (!response.ok) throw new Error(`unhealthy ${path}`);
        const body = await readBounded(response, path);
        return { body, contentType: response.headers.get("content-type") ?? "" };
      })).then(([index, config, entry]) => {
        const healthy = index.contentType.startsWith("text/html") &&
          index.body.includes("<div id=\"root\"></div>") &&
          index.body.includes("src=\"/runtime-config.js\"") &&
          config.contentType.includes("javascript") &&
          config.body.trim() === expected &&
          entry.contentType.includes("javascript") &&
          !entry.body.trimStart().startsWith("<!doctype html");
        process.exit(healthy ? 0 : 1);
      }).catch(() => process.exit(1));
    ' "$expected_config" "$max_text_bytes"
    ;;
  web)
    origin="http://127.0.0.1:8080"
    index="$(wget -q -O - "$origin/" | head -c "$((max_text_bytes + 1))")"
    [ "$(printf '%s' "$index" | wc -c)" -le "$max_text_bytes" ]
    config="$(wget -q -O - "$origin/runtime-config.js" | head -c 4097)"
    [ "$(printf '%s' "$config" | wc -c)" -le 4096 ]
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
    asset_headers="$(wget -S --spider "$origin$1" 2>&1)"
    printf '%s\n' "$asset_headers" |
      grep -i 'content-type:.*\(javascript\|ecmascript\)' >/dev/null
    ;;
  *)
    printf '%s\n' 'check-gui-health lane must be dev or web.' >&2
    exit 2
    ;;
esac
