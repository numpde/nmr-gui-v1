#!/bin/sh
set -eu

label="${WEB_ADMITTED_REVISION_LABEL:?missing_WEB_ADMITTED_REVISION_LABEL}"
publication_label="${WEB_PUBLICATION_LABEL:?missing_WEB_PUBLICATION_LABEL}"
prefix="${WEB_ADMITTED_IMAGE_PREFIX:?missing_WEB_ADMITTED_IMAGE_PREFIX}"
image="${WEB_ADMITTED_IMAGE:?missing_WEB_ADMITTED_IMAGE}"
revision="${WEB_ADMITTED_REVISION:?missing_WEB_ADMITTED_REVISION}"
expected_image_id="${WEB_ADMITTED_IMAGE_ID:?missing_WEB_ADMITTED_IMAGE_ID}"

[ "$image" = "$prefix$revision" ] || {
  printf '%s\n' "Refusing to remove admitted web image '$image': it is not this checkout's publication for revision '$revision'." >&2
  exit 2
}

listed_image_id="$(docker image ls --no-trunc --quiet "$image")"
[ -n "$listed_image_id" ] || exit 0
actual_revision="$(docker image inspect --format "{{index .Config.Labels \"$label\"}}" "$image")"
actual_publication="$(docker image inspect --format "{{index .Config.Labels \"$publication_label\"}}" "$image")"
if [ "$actual_revision" != "$revision" ]; then
  printf '%s\n' "Refusing to remove admitted web image '$image': its revision receipt does not match its tag." >&2
  exit 2
fi
if [ "$actual_publication" != "$image" ]; then
  printf '%s\n' "Refusing to remove admitted web image '$image': its publication receipt does not match its tag." >&2
  exit 2
fi
[ "$listed_image_id" = "$expected_image_id" ] || {
  printf '%s\n' "Refusing to remove admitted web image '$image': its tag no longer identifies the consumed image." >&2
  exit 2
}
users="$(docker container ls --all --quiet --filter "ancestor=$expected_image_id")"
[ -z "$users" ] || exit 0
docker image rm --no-prune "$image" >/dev/null
