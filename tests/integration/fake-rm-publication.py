#!/usr/bin/env python3
from __future__ import annotations

import os
import sys


if any(".api-contract-prior." in argument for argument in sys.argv[1:]):
    raise SystemExit(1)

real_rm = os.environ["REAL_RM"]
os.execv(real_rm, [real_rm, *sys.argv[1:]])
