#!/bin/sh
set -eu

printf '%s\n' "$*" >> "${FAKE_DOCKER_CALLS:?missing_FAKE_DOCKER_CALLS}"
cat <<'EOF'
{"name":"test-project","services":{"dev":{"environment":{"NMR_API_ORIGIN":"https://api.example.test","NMR_GUI_TOPOLOGY":"dev-local"},"healthcheck":{"test":["CMD","true"]},"networks":{"edge":{"aliases":["test-alias"]}}}},"networks":{"edge":{"external":true,"name":"edge-test"}}}
EOF
