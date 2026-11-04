# Source-only transaction for publishing one Docker image tag.
#
# Callers own admission receipts, traps, commit evidence, and resource cleanup.
# This file owns only the shared daemon mutation and its interference-safe
# rollback state.

image_tag_publication_reference_id=
image_tag_publication_candidate=
image_tag_publication_final=
image_tag_publication_candidate_id=
image_tag_publication_prior_final_id=
image_tag_publication_prior_captured=0
image_tag_publication_attempted=0
image_tag_publication_published=0
image_tag_publication_committed=0

image_tag_publication_is_image_id() {
  [ "${#1}" -eq 71 ] || return 1
  case "$1" in sha256:*) ;; *) return 1 ;; esac
  case "${1#sha256:}" in *[!0-9a-f]*) return 1 ;; esac
}

image_tag_publication_read_reference() {
  image_tag_publication_reference="$1"
  image_tag_publication_reference_id="$(
    docker image ls --no-trunc --quiet "$image_tag_publication_reference"
  )" || return 1
  [ -z "$image_tag_publication_reference_id" ] && return 0
  case "$image_tag_publication_reference_id" in
    *'
'*)
      printf '%s\n' \
        "Docker returned multiple image IDs for '$image_tag_publication_reference'." >&2
      return 2
      ;;
  esac
  if ! image_tag_publication_is_image_id "$image_tag_publication_reference_id"; then
    printf '%s\n' \
      "Docker returned an invalid image ID for '$image_tag_publication_reference'." >&2
    return 2
  fi
}

image_tag_publication_begin() {
  [ -n "$1" ] && [ -n "$2" ] && [ "$1" != "$2" ] || return 2
  image_tag_publication_candidate="$1"
  image_tag_publication_final="$2"
  image_tag_publication_read_reference "$image_tag_publication_candidate" || return
  [ -n "$image_tag_publication_reference_id" ] || return 1
  image_tag_publication_candidate_id="$image_tag_publication_reference_id"
}

image_tag_publication_capture_prior() {
  [ -n "$image_tag_publication_final" ] || return 2
  image_tag_publication_read_reference "$image_tag_publication_final" || return
  image_tag_publication_prior_final_id="$image_tag_publication_reference_id"
  image_tag_publication_prior_captured=1
}

image_tag_publication_publish() {
  [ "$image_tag_publication_prior_captured" -eq 1 ] &&
    [ -n "$image_tag_publication_candidate_id" ] || return 2
  image_tag_publication_attempted=1
  docker image tag \
    "$image_tag_publication_candidate_id" "$image_tag_publication_final" || return
  image_tag_publication_read_reference "$image_tag_publication_final" || return
  [ "$image_tag_publication_reference_id" = \
    "$image_tag_publication_candidate_id" ] || return 2
  image_tag_publication_published=1
}

image_tag_publication_commit() {
  [ "$image_tag_publication_published" -eq 1 ] || return 2
  image_tag_publication_committed=1
}

image_tag_publication_rollback() {
  [ "$image_tag_publication_attempted" -eq 1 ] &&
    [ "$image_tag_publication_committed" -eq 0 ] &&
    [ -n "$image_tag_publication_candidate_id" ] || return 0

  image_tag_publication_read_reference "$image_tag_publication_final" || return 2
  image_tag_publication_current_final_id="$image_tag_publication_reference_id"
  if [ "$image_tag_publication_current_final_id" = \
    "$image_tag_publication_candidate_id" ]; then
    if [ -n "$image_tag_publication_prior_final_id" ]; then
      docker image tag \
        "$image_tag_publication_prior_final_id" "$image_tag_publication_final" || return 2
      image_tag_publication_read_reference "$image_tag_publication_final" || return 2
      [ "$image_tag_publication_reference_id" = \
        "$image_tag_publication_prior_final_id" ] || return 2
    else
      docker image rm --no-prune "$image_tag_publication_final" >/dev/null || return 2
      image_tag_publication_read_reference "$image_tag_publication_final" || return 2
      [ -z "$image_tag_publication_reference_id" ] || return 2
    fi
  elif [ "$image_tag_publication_current_final_id" != \
    "$image_tag_publication_prior_final_id" ]; then
    printf '%s\n' \
      "Image publication target '$image_tag_publication_final' changed during failed publication; refusing rollback." >&2
    return 2
  fi
}
