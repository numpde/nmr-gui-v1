#!/bin/sh
set -eu

printf 'called\n' > "${FAKE_DOCKER_CALLED:?missing_FAKE_DOCKER_CALLED}"
exit 99
