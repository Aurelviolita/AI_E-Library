"""Penyimpanan riwayat aktivitas pegawai (baca buku, detail buku, ubah profil/tujuan, rating)."""
from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.runtime_paths import writable_data_dir

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ACTIVITY_PATH = writable_data_dir() / "activity_log.json"
_ACTIVITY_LOCK = threading.Lock()
MAX_EVENTS_PER_USER = 100


def _read_all(path: Path) -> dict[str, list[dict[str, Any]]]:
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _write_all(path: Path, data: dict[str, list[dict[str, Any]]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def record_activity(
    user_id: str,
    *,
    event_type: str,
    title: str,
    detail: str = "",
    book_id: str | None = None,
    competency_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    store_path: Path | None = None,
) -> dict[str, Any]:
    """Mencatat satu aktivitas pegawai dan mengembalikan entri yang tersimpan."""
    uid = str(user_id).strip().lower()
    if not uid:
        raise ValueError("user_id wajib diisi.")
    entry = {
        "id": f"act_{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "user_id": uid,
        "event_type": str(event_type).strip() or "info",
        "title": str(title).strip(),
        "detail": str(detail).strip(),
        "book_id": str(book_id).strip() if book_id else None,
        "competency_id": str(competency_id).strip() if competency_id else None,
        "metadata": metadata or {},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    path = store_path or DEFAULT_ACTIVITY_PATH
    with _ACTIVITY_LOCK:
        all_data = _read_all(path)
        items = all_data.get(uid, [])
        items.insert(0, entry)
        all_data[uid] = items[:MAX_EVENTS_PER_USER]
        _write_all(path, all_data)
    return entry


def list_user_activities(
    user_id: str,
    *,
    limit: int = 30,
    store_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Mengambil riwayat aktivitas terbaru untuk satu pegawai."""
    uid = str(user_id).strip().lower()
    if not uid:
        return []
    path = store_path or DEFAULT_ACTIVITY_PATH
    with _ACTIVITY_LOCK:
        all_data = _read_all(path)
        return list(all_data.get(uid, [])[: max(1, min(limit, MAX_EVENTS_PER_USER))])
