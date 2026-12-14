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
. "$(dirname "$0")/image-tag-publication.sh"

label_value=
cleanup_signal=0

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

report_unconfirmed_candidate_cleanup() {
  printf '%s\n' \
    "Web image publication succeeded. Candidate cleanup remains unconfirmed: $candidate_image." \
    "Run make cleanup/images/preview DOCKER_CONTEXT=${NMR_GUI_DOCKER_CONTEXT_NAME:-<context>} to review retained images." >&2
}

cleanup() {
  status="$?"
  cleanup_status=0
  trap - EXIT
  trap 'cleanup_signal=130' INT
  trap 'cleanup_signal=143' TERM

  image_tag_publication_rollback || cleanup_status=2

  if [ -n "$image_tag_publication_candidate_id" ]; then
    if image_tag_publication_read_reference "$candidate_image"; then
      current_candidate_id="$image_tag_publication_reference_id"
      if [ "$current_candidate_id" = "$image_tag_publication_candidate_id" ]; then
        if ! docker image rm --no-prune "$candidate_image" >/dev/null; then
          if [ "$image_tag_publication_committed" -eq 1 ]; then
            report_unconfirmed_candidate_cleanup
          else
            cleanup_status=2
          fi
        fi
      elif [ -n "$current_candidate_id" ]; then
        printf '%s\n' \
          'Web image candidate tag changed; refusing to remove its replacement.' >&2
        if [ "$image_tag_publication_committed" -eq 0 ]; then cleanup_status=2; fi
      fi
    else
      if [ "$image_tag_publication_committed" -eq 1 ]; then
        report_unconfirmed_candidate_cleanup
      else
        cleanup_status=2
      fi
    fi
  fi

  if ! rm -rf -- "$work_dir"; then
    if [ "$image_tag_publication_committed" -eq 1 ]; then
      printf '%s\n' \
        "Web image publication succeeded. Source cleanup remains unconfirmed: $work_dir." \
        'Resolve the removal error before removing this private source workspace.' >&2
    else
      cleanup_status=2
    fi
  fi

  if [ "$cleanup_signal" -ne 0 ]; then status="$cleanup_signal"; fi
  if [ "$image_tag_publication_committed" -eq 1 ] && \
    { [ "$status" -eq 130 ] || [ "$status" -eq 143 ]; }; then
    status=0
  fi

  if [ "$cleanup_status" -ne 0 ]; then
    printf '%s\n' 'Admitted web image transaction cleanup failed.' \
      "Candidate image: $candidate_image" "Source workspace: $work_dir" >&2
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

if ! image_tag_publication_begin "$candidate_image" "$final_image"; then
  printf '%s\n' 'Web image candidate is unavailable.' >&2
  exit 2
fi
revision_label="${WEB_ADMITTED_REVISION_LABEL:?missing_WEB_ADMITTED_REVISION_LABEL}"
publication_label="${WEB_PUBLICATION_LABEL:?missing_WEB_PUBLICATION_LABEL}"
verify_receipt "$image_tag_publication_candidate_id"

if ! image_tag_publication_capture_prior; then
  printf '%s\n' 'Prior admitted web image state could not be read.' >&2
  exit 2
fi

if ! image_tag_publication_publish; then
  printf '%s\n' 'Admitted web image publication failed.' >&2
  exit 2
fi
image_tag_publication_commit
