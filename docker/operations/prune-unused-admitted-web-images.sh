#!/bin/sh
set -eu

revision_label="${WEB_ADMITTED_REVISION_LABEL:?missing_WEB_ADMITTED_REVISION_LABEL}"
publication_label="${WEB_PUBLICATION_LABEL:?missing_WEB_PUBLICATION_LABEL}"
prefix="${WEB_ADMITTED_IMAGE_PREFIX:?missing_WEB_ADMITTED_IMAGE_PREFIX}"
candidate_prefix="${WEB_CANDIDATE_IMAGE_PREFIX:?missing_WEB_CANDIDATE_IMAGE_PREFIX}"
cleaner="$(dirname "$0")/remove-unused-admitted-web-image.sh"

references="$(docker image ls --filter "label=$publication_label" --format '{{.Repository}}:{{.Tag}}')"
while IFS= read -r reference; do
  [ -n "$reference" ] || continue
  case "$reference" in
    "$candidate_prefix"*)
      docker image rm "$reference" >/dev/null
      continue
      ;;
    "$prefix"*) ;;
    *) continue ;;
  esac
  revision="$(docker image inspect --format "{{index .Config.Labels \"$revision_label\"}}" "$reference")"
  image_id="$(docker image inspect --format '{{.Id}}' "$reference")"
  WEB_ADMITTED_REVISION_LABEL="$revision_label" \
    WEB_PUBLICATION_LABEL="$publication_label" \
    WEB_ADMITTED_IMAGE_PREFIX="$prefix" \
    WEB_ADMITTED_IMAGE="$reference" \
    WEB_ADMITTED_REVISION="$revision" \
    WEB_ADMITTED_IMAGE_ID="$image_id" \
    "$cleaner"
done <<EOF
$references
EOF
