#!/usr/bin/env bash
set -euo pipefail
repo_root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
root=; allocating=0; pending_signal=0
cleanup() { status=$?; trap - EXIT; trap '' INT TERM; if [[ -n $root ]]; then /bin/rm -rf -- "$root"; fi; exit "$status"; }
on_signal() { pending_signal=$1; if [[ $allocating == 0 ]]; then exit "$pending_signal"; fi; }
trap cleanup EXIT
trap 'on_signal 130' INT
trap 'on_signal 143' TERM
allocating=1
root=$(trap '' INT TERM; mktemp -d)
allocating=0
if [[ $pending_signal != 0 ]]; then exit "$pending_signal"; fi
mkdir "$root/bin"
cat >"$root/bin/curl" <<'CURL'
#!/usr/bin/env bash
set -eu
printf 'curl\n' >>"$CALLS"
[[ $CASE != curl-fails && $CASE != both-fail ]] || exit 22
[[ $CASE != interrupted ]] || kill -TERM 0
while [[ $1 != -o ]]; do shift; done
: >"$2"
CURL
cat >"$root/bin/sha256sum" <<'SHA'
#!/usr/bin/env bash
set -eu
printf 'sha256sum\n' >>"$CALLS"
[[ $CASE != hash-fails ]]
SHA
cat >"$root/bin/python3" <<'PYTHON'
#!/usr/bin/env bash
set -eu
printf 'python3 %s\n' "$*" >>"$CALLS"
[[ $CASE != install-fails || $1 == -m ]]
PYTHON
cat >"$root/bin/rm" <<'RM'
#!/usr/bin/env bash
set -eu
[[ $CASE != cleanup-fails && $CASE != both-fail ]] || exit 1
exec /bin/rm "$@"
RM
chmod +x "$root/bin/"*
recipe=$(make --no-print-directory -C "$repo_root" -n host-tools/prepare)
for case_name in success curl-fails hash-fails install-fails interrupted cleanup-fails both-fail; do
  mkdir "$root/$case_name"
  set +e
  PATH="$root/bin:$PATH" TMPDIR="$root/$case_name" CASE="$case_name" CALLS="$root/$case_name.calls" \
    timeout -k 2s 10s setsid bash -eu -o pipefail -c "$recipe" >"$root/$case_name.out" 2>&1
  result=$?
  set -e
  case "$case_name" in
    success) [[ $result == 0 ]]; grep -Fq 'python3 -m venv --without-pip .make/host-tools' "$root/$case_name.calls"; grep -Fq -- '--require-hashes --only-binary=:all:' "$root/$case_name.calls" ;;
    curl-fails) [[ $result == 22 ]] ;;
    interrupted) [[ $result == 143 ]] ;;
    cleanup-fails) [[ $result == 2 ]]; grep -Fq 'Host-tool bootstrap cleanup failed:' "$root/$case_name.out" ;;
    both-fail) [[ $result == 22 ]]; grep -Fq 'Host-tool bootstrap cleanup failed:' "$root/$case_name.out" ;;
    *) [[ $result != 0 ]] ;;
  esac
  if [[ $case_name != cleanup-fails && $case_name != both-fail ]]; then
    [[ -z $(find "$root/$case_name" -mindepth 1 -print -quit) ]]
  fi
done
