"""Helper path penyimpanan tulis-baca yang aman di lokal maupun serverless (Vercel /tmp)."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def is_serverless() -> bool:
    return bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))


def writable_data_dir() -> Path:
    """Mengembalikan direktori tulis yang aman (/tmp/elibrary_runtime di serverless, data/ di lokal)."""
    if is_serverless():
        path = Path("/tmp/elibrary_runtime")
    else:
        path = ROOT / "data"
    path.mkdir(parents=True, exist_ok=True)
    return path
