#!/usr/bin/env bash
# Observe only the selected Compose project's resources; never remove them.
set -eu -o pipefail
project=${1:?Compose project name is required}
if [[ ! $project =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  printf '%s\n' 'Compose project name is invalid for retirement inspection.' >&2
  exit 2
fi
if ! containers=$(docker ps --all --quiet --filter "label=com.docker.compose.project=$project") || \
   ! networks=$(docker network ls --quiet --filter "label=com.docker.compose.project=$project") || \
   ! volumes=$(docker volume ls --quiet --filter "label=com.docker.compose.project=$project"); then
  printf '%s\n' "Cannot inspect Compose project $project for retirement." >&2
  exit 2
fi
if [[ -n $containers || -n $networks || -n $volumes ]]; then
  printf '%s\n' "Cannot confirm Compose project $project is empty: containers, networks, or volumes remain." >&2
  exit 2
fi
