#!/bin/sh
set -eu

[ "$#" -eq 4 ] || {
  printf '%s\n' \
    'Usage: publish-admitted-web-image.sh CANDIDATE_IMAGE FINAL_IMAGE EXPECTED_REVISION WORK_DIR' >&2
  exit 2
}

candidate_image="$1"
final_image="$2"
expected_revision="$3"
work_dir="$4"
case "$work_dir" in
  /|*'/../'*|*'/..'|../*|..)
    printf '%s\n' 'Admitted web image work directory is unsafe.' >&2
    exit 2
    ;;
  /*) ;;
  *)
    printf '%s\n' 'Admitted web image work directory must be absolute.' >&2
    exit 2
    ;;
esac
[ -d "$work_dir" ] || {
  printf '%s\n' 'Admitted web image work directory is unavailable.' >&2
  exit 2
}
[ "$0" = "$work_dir/source/docker/operations/publish-admitted-web-image.sh" ] || {
  printf '%s\n' 'Admitted web image publisher is outside its work directory.' >&2
  exit 2
}

reference_id=
label_value=
candidate_id=
prior_final_id=
publication_attempted=0
publication_committed=0
cleanup_signal=0

is_image_id() {
  value="$1"
  [ "${#value}" -eq 71 ] || return 1
  case "$value" in
    sha256:*) value="${value#sha256:}" ;;
    *) return 1 ;;
  esac
  case "$value" in
    *[!0-9a-f]*) return 1 ;;
  esac
}

read_reference_id() {
  reference="$1"
  reference_id="$(docker image ls --no-trunc --quiet "$reference")" || return 1
  [ -z "$reference_id" ] && return 0
  case "$reference_id" in
    *'
'*)
      printf '%s\n' "Docker returned multiple image IDs for '$reference'." >&2
      return 2
      ;;
  esac
  if ! is_image_id "$reference_id"; then
    printf '%s\n' "Docker returned an invalid image ID for '$reference'." >&2
    return 2
  fi
}

read_image_label() {
  image="$1"
  label="$2"
  label_value="$(docker image inspect \
    --format "{{index .Config.Labels \"$label\"}}" "$image")" || return 1
}

verify_receipt() {
  image="$1"
  if ! read_image_label "$image" "$revision_label" || \
    [ "$label_value" != "$expected_revision" ]; then
    printf '%s\n' 'Web image does not carry the expected revision receipt.' >&2
    return 2
  fi
  if ! read_image_label "$image" "$publication_label" || \
    [ "$label_value" != "$final_image" ]; then
    printf '%s\n' 'Web image does not carry the expected publication receipt.' >&2
    return 2
  fi
}

cleanup() {
  status="$?"
  cleanup_status=0
  trap - EXIT
  trap 'cleanup_signal=130' INT
  trap 'cleanup_signal=143' TERM

  if [ "$publication_attempted" -eq 1 ] && \
    [ "$publication_committed" -eq 0 ] && [ -n "$candidate_id" ]; then
    if read_reference_id "$final_image"; then
      current_final_id="$reference_id"
      if [ "$current_final_id" = "$candidate_id" ]; then
        if [ -n "$prior_final_id" ]; then
          if ! docker image tag "$prior_final_id" "$final_image"; then
            cleanup_status=2
          elif ! read_reference_id "$final_image" || \
            [ "$reference_id" != "$prior_final_id" ]; then
            cleanup_status=2
          fi
        else
          if ! docker image rm "$final_image" >/dev/null; then
            cleanup_status=2
          elif ! read_reference_id "$final_image" || \
            [ -n "$reference_id" ]; then
            cleanup_status=2
          fi
        fi
      elif [ "$current_final_id" != "$prior_final_id" ]; then
        printf '%s\n' \
          'Admitted web image changed during failed publication; refusing rollback.' >&2
        cleanup_status=2
      fi
    else
      cleanup_status=2
    fi
  fi

  if [ -n "$candidate_id" ]; then
    if read_reference_id "$candidate_image"; then
      current_candidate_id="$reference_id"
      if [ "$current_candidate_id" = "$candidate_id" ]; then
        if ! docker image rm "$candidate_image" >/dev/null; then
          if [ "$publication_committed" -eq 1 ]; then
            printf '%s\n' \
              'Admitted web image was published; candidate cleanup is deferred.' >&2
          else
            cleanup_status=2
          fi
        fi
      elif [ -n "$current_candidate_id" ]; then
        printf '%s\n' \
          'Web image candidate tag changed; refusing to remove its replacement.' >&2
        if [ "$publication_committed" -eq 0 ]; then cleanup_status=2; fi
      fi
    else
      if [ "$publication_committed" -eq 1 ]; then
        printf '%s\n' \
          'Admitted web image was published; candidate cleanup is deferred.' >&2
      else
        cleanup_status=2
      fi
    fi
  fi

  if ! rm -rf -- "$work_dir"; then
    if [ "$publication_committed" -eq 1 ]; then
      printf '%s\n' \
        'Admitted web image was published; source cleanup is deferred.' >&2
    else
      cleanup_status=2
    fi
  fi

  if [ "$cleanup_signal" -ne 0 ]; then status="$cleanup_signal"; fi
  if [ "$publication_committed" -eq 1 ] && \
    { [ "$status" -eq 130 ] || [ "$status" -eq 143 ]; }; then
    status=0
  fi

  if [ "$cleanup_status" -ne 0 ]; then
    printf '%s\n' 'Admitted web image transaction cleanup failed.' >&2
    if [ "$status" -eq 0 ]; then status="$cleanup_status"; fi
  fi
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

[ -n "$candidate_image" ] && [ -n "$final_image" ] && \
  [ -n "$expected_revision" ] && [ "$candidate_image" != "$final_image" ] || {
  printf '%s\n' 'Admitted web image publication arguments are invalid.' >&2
  exit 2
}

if ! read_reference_id "$candidate_image" || [ -z "$reference_id" ]; then
  printf '%s\n' 'Web image candidate is unavailable.' >&2
  exit 2
fi
candidate_id="$reference_id"
revision_label="${WEB_ADMITTED_REVISION_LABEL:?missing_WEB_ADMITTED_REVISION_LABEL}"
publication_label="${WEB_PUBLICATION_LABEL:?missing_WEB_PUBLICATION_LABEL}"
verify_receipt "$candidate_image"

if ! read_reference_id "$final_image"; then
  printf '%s\n' 'Prior admitted web image state could not be read.' >&2
  exit 2
fi
prior_final_id="$reference_id"

publication_attempted=1
if ! docker image tag "$candidate_id" "$final_image"; then
  printf '%s\n' 'Admitted web image tag publication failed.' >&2
  exit 2
fi
if ! read_reference_id "$final_image" || [ "$reference_id" != "$candidate_id" ]; then
  printf '%s\n' 'Admitted web image publication did not identify its candidate.' >&2
  exit 2
fi
verify_receipt "$final_image"
publication_committed=1
