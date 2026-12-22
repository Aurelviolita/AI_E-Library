"""Penyimpanan overlay CRUD katalog buku untuk Admin (terpisah dari dataset resmi 973 buku)."""
from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from src.runtime_paths import writable_data_dir

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CUSTOM_CATALOG_PATH = writable_data_dir() / "custom_catalog_books.json"
_CATALOG_LOCK = threading.Lock()


def _read_overlay(path: Path | None = None) -> dict[str, Any]:
    target = path or DEFAULT_CUSTOM_CATALOG_PATH
    if not target.exists():
        return {"upserts": {}, "deleted": []}
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
        return {
            "upserts": raw.get("upserts", {}) if isinstance(raw.get("upserts"), dict) else {},
            "deleted": raw.get("deleted", []) if isinstance(raw.get("deleted"), list) else [],
        }
    except Exception:
        return {"upserts": {}, "deleted": []}


def _write_overlay(data: dict[str, Any], path: Path | None = None) -> None:
    target = path or DEFAULT_CUSTOM_CATALOG_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def merge_catalog_dataframe(base_df: pd.DataFrame | None, path: Path | None = None) -> pd.DataFrame:
    """Menggabungkan DataFrame katalog resmi dengan penambahan/edit/hapus dari Admin."""
    if base_df is None:
        df = pd.DataFrame(columns=["book_id", "judul", "author", "tahun", "kategori_buku", "abstrak", "source_url"])
    else:
        df = base_df.copy()

    overlay = _read_overlay(path)
    deleted = {str(bid) for bid in overlay.get("deleted", [])}
    upserts: dict[str, dict[str, Any]] = overlay.get("upserts", {})

    if deleted and not df.empty:
        df = df[~df["book_id"].astype(str).isin(deleted)].copy()

    if upserts:
        existing_ids = set(df["book_id"].astype(str).tolist()) if not df.empty else set()
        new_rows: list[dict[str, Any]] = []
        for bid, rec in upserts.items():
            if bid in deleted:
                continue
            if bid in existing_ids:
                mask = df["book_id"].astype(str) == bid
                for col in ("judul", "author", "tahun", "kategori_buku", "abstrak"):
                    if col in df.columns and col in rec:
                        df.loc[mask, col] = str(rec[col])
            else:
                new_rows.append(
                    {
                        "book_id": str(rec["book_id"]),
                        "judul": str(rec.get("judul", "")),
                        "author": str(rec.get("author", "")),
                        "tahun": str(rec.get("tahun", "")),
                        "kategori_buku": str(rec.get("kategori_buku", "Manajemen")),
                        "abstrak": str(rec.get("abstrak", "")),
                    }
                )
        if new_rows:
            df = pd.concat([pd.DataFrame(new_rows), df], ignore_index=True)
    return df


def get_custom_book_source_url(book_id: str, path: Path | None = None) -> str | None:
    overlay = _read_overlay(path)
    rec = overlay.get("upserts", {}).get(str(book_id))
    if isinstance(rec, dict) and rec.get("source_url"):
        return str(rec["source_url"])
    return None


def upsert_catalog_book(
    *,
    book_id: str | None,
    judul: str,
    author: str,
    tahun: str,
    kategori_buku: str,
    abstrak: str,
    source_url: str | None = None,
    competencies: list[str] | None = None,
    path: Path | None = None,
) -> dict[str, Any]:
    clean_title = judul.strip()
    if len(clean_title) < 2:
        raise ValueError("Judul buku minimal 2 karakter.")
    bid = (book_id or "").strip() or f"BKADM{uuid.uuid4().hex[:6].upper()}"
    record = {
        "book_id": bid,
        "judul": clean_title,
        "author": author.strip() or "Tim Penyusun",
        "tahun": tahun.strip() or str(datetime.now(timezone.utc).year),
        "kategori_buku": kategori_buku.strip() or "Manajemen",
        "abstrak": abstrak.strip(),
        "source_url": source_url.strip() if isinstance(source_url, str) and source_url.strip() else None,
        "competencies": [str(c).strip() for c in (competencies or []) if str(c).strip()],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    with _CATALOG_LOCK:
        overlay = _read_overlay(path)
        overlay["upserts"][bid] = record
        overlay["deleted"] = [d for d in overlay["deleted"] if d != bid]
        _write_overlay(overlay, path)
    return record


def delete_catalog_book(book_id: str, path: Path | None = None) -> bool:
    bid = str(book_id).strip()
    if not bid:
        return False
    with _CATALOG_LOCK:
        overlay = _read_overlay(path)
        was_custom = bid in overlay["upserts"]
        if was_custom:
            del overlay["upserts"][bid]
        if bid.startswith("BKADM"):
            _write_overlay(overlay, path)
            return was_custom
        if bid not in overlay["deleted"]:
            overlay["deleted"].append(bid)
        _write_overlay(overlay, path)
        return True
