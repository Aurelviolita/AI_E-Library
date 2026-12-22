"""Ekspor data precomputed (BGE-M3 + BGE Reranker v2 M3 + Hybrid RRF, 973 buku, 490 jabatan, 67 kompetensi)
ke frontend/public/static-data/ agar pratinjau statis menggunakan peringkat BGE Reranker v2 M3 yang asli.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("ELIBRARY_DOWNLOAD_MODEL", "0")

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import api
from src.job_roles import load_job_roles
from src.simulation import SIMULATION_PROFILES

OUT_DIR = ROOT / "frontend" / "public" / "static-data"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def _extract_keywords(text: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9]{3,}", text.lower())
    stop = {
        "and", "the", "for", "with", "from", "that", "this", "are", "was", "were",
        "dan", "yang", "untuk", "dalam", "dari", "pada", "atau", "dengan", "serta",
    }
    seen: list[str] = []
    for tok in tokens:
        if tok not in stop and tok not in seen:
            seen.append(tok)
    return seen[:30]


def main() -> None:
    rec = api.recommender
    hybrid = api.get_hybrid_retriever()
    two_stage = api.get_two_stage_reranker()
    source_idx = api.book_source_index()
    roles = load_job_roles()

    # 1. Competencies + keywords (hanya digunakan sebagai fallback leksikal eksplisit di mode offline)
    competencies = []
    comp_keywords: dict[str, list[str]] = {}
    for row in rec.profiles.to_dict(orient="records"):
        cid = str(row["competency_id"])
        cname = str(row["competency_name"])
        competencies.append({"competency_id": cid, "competency_name": cname})
        profile_text = " ".join(
            str(row.get(col, "") or "")
            for col in ("competency_name", "profile_text", "description", "search_query", "keywords", "teks_profil_lengkap")
            if col in row
        )
        comp_keywords[cid] = _extract_keywords(profile_text or cname)

    # 2. Catalog (973 books)
    catalog_rows = []
    assert rec.catalog is not None
    for row in rec.catalog.fillna("").to_dict(orient="records"):
        bid = str(row["book_id"])
        catalog_rows.append(
            {
                "book_id": bid,
                "judul": str(row.get("judul", "")),
                "author": str(row.get("author", "")),
                "tahun": str(row.get("tahun", "")),
                "kategori_buku": str(row.get("kategori_buku", "")),
                "abstrak": str(row.get("abstrak", "")),
                "source_url": source_idx.get(bid),
            }
        )

    # 3. Precomputed Top-25 rankings: reranker (BGE-M3 + BGE Reranker v2 M3), dense (BGE-M3), hybrid
    reranker_rankings: dict[str, list[list[object]]] = {}
    dense_rankings: dict[str, list[list[object]]] = {}
    hybrid_rankings: dict[str, list[list[object]]] = {}
    for c in competencies:
        cid = c["competency_id"]
        rr_books = two_stage.fetch_books(cid, top_k=25, retrieval_mode="reranker")
        reranker_rankings[cid] = [
            [
                str(b["book_id"]),
                round(float(b.get("score", 0.0)), 4),
                round(float(b.get("bge_m3_score", 0.0)), 4),
                round(float(b.get("reranker_score") or 0.0), 4),
            ]
            for b in rr_books
        ]
        d_books = rec.recommend_books_for_competency(cid, top_k=25)
        dense_rankings[cid] = [
            [str(b["book_id"]), round(float(b["score"]), 4)]
            for b in d_books
        ]
        h_books = hybrid.search(cid, top_k=25)
        hybrid_rankings[cid] = [
            [
                str(b["book_id"]),
                round(float(b.get("score", 0.0)), 4),
                round(float(b.get("rrf_score", 0.0)), 5),
            ]
            for b in h_books
        ]

    # 4. Preset auth accounts (tanpa plaintext password di file statis publik; simpan hash SHA-256)
    import hashlib

    auth_users = []
    for u in api.AUTH_USERS.values():
        raw_pass = str(u.get("password", "password"))
        pass_hash = hashlib.sha256(raw_pass.encode("utf-8")).hexdigest()
        auth_users.append(
            {
                **{k: v for k, v in u.items() if k != "password"},
                "role": str(u.get("role", "user")),
                "pass_hash": pass_hash,
            }
        )

    # 5. Health & Admin Overview
    health_data = api.health_check()
    admin_data = api.admin_overview()

    files = {
        "bootstrap.json": {
            "health": health_data,
            "competencies": competencies,
            "competency_keywords": comp_keywords,
            "auth_users": auth_users,
            "simulation_profiles": SIMULATION_PROFILES,
        },
        "catalog.json": catalog_rows,
        "job_roles.json": roles,
        "rankings.json": {
            "reranker": reranker_rankings,
            "dense": dense_rankings,
            "hybrid": hybrid_rankings,
        },
        "admin_overview.json": admin_data,
    }

    for fname, payload in files.items():
        path = OUT_DIR / fname
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        path.write_text(text, encoding="utf-8")
        print(f"Wrote {path.relative_to(ROOT)} ({len(text) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
