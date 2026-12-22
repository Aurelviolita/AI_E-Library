"""Vercel Python Serverless Function entrypoint untuk backend FastAPI AI e-Library BPJS Kesehatan."""
from __future__ import annotations

import os
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("ELIBRARY_DOWNLOAD_MODEL", "0")

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import app  # noqa: E402, F401
