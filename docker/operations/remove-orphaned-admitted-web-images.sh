#!/bin/sh
set -eu

label="${WEB_ADMITTED_REVISION_LABEL:?missing_WEB_ADMITTED_REVISION_LABEL}"
prefix="${WEB_ADMITTED_IMAGE_PREFIX:?missing_WEB_ADMITTED_IMAGE_PREFIX}"

references="$(docker image ls --filter "label=$label" --format '{{.Repository}}:{{.Tag}}')"
printf '%s\n' "$references" |
while IFS= read -r reference; do
  case "$reference" in
    "$prefix"*) ;;
    *) continue ;;
  esac
  revision="$(docker image inspect --format "{{index .Config.Labels \"$label\"}}" "$reference")"
  [ "$reference" = "$prefix$revision" ] || continue
  image_id="$(docker image inspect --format '{{.Id}}' "$reference")"
  users="$(docker container ls --all --quiet --filter "ancestor=$image_id")"
  [ -z "$users" ] || continue
  docker image rm "$reference" >/dev/null
done
