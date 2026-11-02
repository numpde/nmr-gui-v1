#!/usr/bin/env python3
"""Select the container identity that owns a contract staging directory."""

import os
from importlib.metadata import version
from pathlib import Path
import stat
import sys

from linux_idmap.probe import ProbeFailure, ProbeRequest, StepError, probe_identity


def main() -> int:
    if len(sys.argv) != 3:
        raise ValueError("supply the contract output directory and the local Python probe image")
    if version("linux-idmap") != "0.3.0":
        raise ValueError("run make host-tools/prepare to install linux-idmap 0.3.0")
    directory = Path(sys.argv[1])
    metadata = directory.stat(follow_symlinks=False)
    if not stat.S_ISDIR(metadata.st_mode) or metadata.st_uid != os.getuid():
        raise ValueError("contract output directory must be owned by the invoking user")
    endpoint = os.environ["DOCKER_HOST"]
    result = probe_identity(ProbeRequest(
        endpoint=endpoint,
        image=sys.argv[2],
        interpreter="/usr/local/bin/python3",
        user_uid=65532,
        user_gid=65532,
    ))
    uid = result.uid_map.translate_inverse(metadata.st_uid)
    gid = result.gid_map.translate_inverse(metadata.st_gid)
    print(f"{uid} {gid}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ProbeFailure as error:
        print(f"Cannot select contract output identity: {error.as_dict()}", file=sys.stderr)
        raise SystemExit(2)
    except (OSError, KeyError, ValueError, StepError) as error:
        print(f"Cannot select contract output identity: {error}", file=sys.stderr)
        raise SystemExit(2)
