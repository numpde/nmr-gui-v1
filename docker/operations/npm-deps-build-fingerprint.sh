#!/bin/sh
set -eu

root="${1:?npm-deps-build-fingerprint requires an input root}"
node_image="${2:?npm-deps-build-fingerprint requires the pinned Node image}"

manifest="$(mktemp)"
trap 'rm -f "$manifest"' EXIT

for relative_path in \
  app/package.json \
  app/package-lock.json \
  docker/operations/npm-deps-build-fingerprint.sh \
  docker/containers/npm-deps/Dockerfile \
  docker/compose/npm-deps.build-from-package-lock.yml \
  docker/compose/npm-deps.shared-egress.yml
do
  test -f "$root/$relative_path"
  digest_line="$(sha256sum "$root/$relative_path")"
  digest="${digest_line%% *}"
  printf '%s  %s\n' "$digest" "$relative_path" >>"$manifest"
done
printf '%s  %s\n' "$node_image" 'DOCKER_BASE_IMAGE_NODE' >>"$manifest"
manifest_digest_line="$(sha256sum "$manifest")"
printf '%s\n' "${manifest_digest_line%% *}"
