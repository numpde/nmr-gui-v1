#!/usr/bin/env python3
"""Pass browser-test options to Compose as arguments, without shell evaluation."""

import os
import shlex
import sys


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("Cannot run browser tests: supply the configured Compose command.")

    try:
        arguments = shlex.split(os.environ["NMR_GUI_BROWSER_TEST_ARGUMENTS"])
    except (KeyError, ValueError) as error:
        sys.exit(f"Cannot select browser tests: {error}")

    os.execvp(sys.argv[1], [*sys.argv[1:], *arguments])


if __name__ == "__main__":
    main()
