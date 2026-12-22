"""Mesin Perencanaan Pembelajaran Adaptif berbasis BGE-M3 + BGE Reranker v2 M3.

Menjalankan rekomendasi dinamis untuk setiap akun pegawai tanpa hardcoded user ID,
daftar buku tetap, atau pembagian kuota 6:4 statis:
- Stage 1 (Semantic Retrieval): BGE-M3 dense cosine similarity atas katalog resmi.
- Stage 2 (Cross-Encoder Reranking): BGE Reranker v2 M3 untuk mengurutkan relevansi buku.
- Stage 3 (Adaptive Learning Planner): Menangani 4 skenario wajib BPJS Kesehatan:
  1. Single Gap (1 kompetensi aktif)
  2. Multiple Gap (seluruh gap aktif bersamaan dengan alokasi proporsional adaptif)
  3. Zero Gap (pengayaan inti & strategis adaptif tanpa kuota tetap 6:4)
  4. Mutasi Jabatan (perbandingan kompetensi aktual terhadap standar jabatan tujuan)

Aturan Integritas Data:
- Kompetensi yang belum diasesmen disimpan dengan current_level=None dan
  assessment_status="unassessed" (tidak pernah otomatis dianggap level 0).
- AI tidak mengarang standar kompetensi, level pegawai, ataupun judul buku.
"""
from __future__ import annotations

import json
import math
import os
import time
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable
from urllib.request import Request, urlopen

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RERANKER_SCORES_PATH = ROOT / "outputs" / "skor_semua_pasangan_bge_reranker.csv"

DevelopmentGoal = str  # "promotion" | "enrichment" | "mutation"
VALID_GOALS = {"promotion", "enrichment", "mutation"}

GOAL_LABELS: dict[str, str] = {
    "promotion": "Kenaikan Jabatan",
    "enrichment": "Pengayaan Kompetensi Jabatan Saat Ini",
    "mutation": "Mutasi ke Jabatan Lain",
}

STRATEGIC_PILLAR_COMPETENCIES: tuple[str, ...] = (
    "C023",  # Risk Management
    "C011",  # Strategy Management
    "C066",  # Data Analytics
    "C024",  # Governance / Compliance / Audit
    "C012",  # Organization & Change Management
    "C065",  # Data Management
)

PANGKAT_RANK: dict[str, int] = {
    "pelaksana": 1,
    "staf": 1,
    "asisten manager": 2,
    "pratama": 2,
    "manager": 3,
    "muda": 3,
    "senior manager": 4,
    "madya": 4,
    "asisten deputi": 4,
    "general manager": 5,
    "deputi direksi": 5,
    "utama": 5,
}


def _pangkat_order(role: dict[str, Any]) -> int:
    text = f"{role.get('pangkat', '')} {role.get('jabatan', '')}".lower()
    if "deputi direksi" in text or "general manager" in text or "sekretaris badan" in text:
        return 5
    if "asisten deputi" in text or "senior manager" in text or "madya" in text:
        return 4
    if "muda" in text or ("manager" in text and "asisten" not in text):
        return 3
    if "pratama" in text or "asisten manager" in text or "analis" in text or "specialist" in text:
        return 2
    if "staf" in text or "pelaksana" in text:
        return 1
    skills = role.get("skills") or []
    if skills:
        return int(round(max(float(s.get("required_level", 3)) for s in skills)))
    return 2


@lru_cache(maxsize=2)
def load_bge_reranker_lookup(csv_path_str: str = "") -> dict[str, dict[str, float]]:
    """Memuat matriks skor BGE Reranker v2 M3 (67 kompetensi x 973 buku) sekali ke memori."""
    path = Path(csv_path_str) if csv_path_str else RERANKER_SCORES_PATH
    if not path.exists():
        return {}
    df = pd.read_csv(
        path,
        usecols=["competency_id", "book_id", "skor_asli"],
        dtype={"competency_id": str, "book_id": str},
    )
    lookup: dict[str, dict[str, float]] = {}
    for row in df.itertuples(index=False):
        cid = str(row.competency_id).strip()
        bid = str(row.book_id).strip()
        score = float(row.skor_asli)
        lookup.setdefault(cid, {})[bid] = score
    return lookup


class TwoStageSemanticReranker:
    """Stage 1: BGE-M3 semantic search -> Stage 2: BGE Reranker v2 M3 reranking."""

    def __init__(
        self,
        recommender: Any,
        *,
        hybrid_retriever: Any | None = None,
        reranker_csv_path: Path | None = None,
    ):
        self.recommender = recommender
        self.hybrid_retriever = hybrid_retriever
        self.reranker_csv_path = reranker_csv_path or RERANKER_SCORES_PATH
        self._reranker_lookup = load_bge_reranker_lookup(str(self.reranker_csv_path))

    @property
    def reranker_ready(self) -> bool:
        return len(self._reranker_lookup) > 0

    def fetch_books(
        self,
        competency_id: str,
        top_k: int = 15,
        *,
        retrieval_mode: str = "reranker",
        categories: list[str] | None = None,
        candidate_pool: int = 35,
    ) -> list[dict[str, Any]]:
        """Mengambil Top-K buku katalog via BGE-M3 lalu mengurutkan ulang dengan BGE Reranker v2 M3."""
        t0 = time.perf_counter()
        pool_size = max(candidate_pool, top_k + 15)

        if retrieval_mode == "hybrid" and self.hybrid_retriever is not None:
            candidates = self.hybrid_retriever.search(
                competency_id, top_k=pool_size, categories=categories
            )
            stage1_model = "hybrid_rrf_bge_m3_tfidf"
        else:
            candidates = self.recommender.recommend_books_for_competency(
                competency_id, top_k=pool_size, categories=categories
            )
            stage1_model = "bge_m3_precomputed"

        comp_rerank = self._reranker_lookup.get(str(competency_id), {})
        use_reranker = retrieval_mode != "dense" and bool(comp_rerank)

        enriched: list[dict[str, Any]] = []
        for item in candidates:
            bid = str(item["book_id"])
            bge_score = round(float(item.get("skor_model") or item.get("score") or 0.0), 4)
            rerank_raw = comp_rerank.get(bid)
            rerank_score = round(float(rerank_raw), 4) if rerank_raw is not None else None

            if use_reranker and rerank_score is not None:
                # Gabungkan urutan BGE Reranker v2 M3 sebagai pengurut utama dengan BGE-M3 sebagai penyeimbang
                # ketika skor cross-encoder nol/rendah pada ekor kandidat.
                if rerank_score > 0.0:
                    blended = round(0.78 * rerank_score + 0.22 * bge_score, 4)
                else:
                    blended = round(0.22 * bge_score, 4)
                effective_score = blended
                active_model = (
                    "bge_m3_hybrid_reranker_v2_m3"
                    if retrieval_mode == "hybrid"
                    else "bge_m3_bge_reranker_v2_m3"
                )
            else:
                effective_score = bge_score
                active_model = stage1_model

            rec = dict(item)
            rec["bge_m3_score"] = bge_score
            rec["reranker_score"] = rerank_score
            rec["score"] = effective_score
            rec["raw_score"] = rerank_score if (use_reranker and rerank_score and rerank_score > 0) else bge_score
            rec["skor_model"] = effective_score
            rec["model"] = active_model
            rec["retrieval_stage"] = stage1_model
            rec["rerank_stage"] = "bge_reranker_v2_m3" if (use_reranker and rerank_score is not None) else None
            enriched.append(rec)

        if use_reranker:
            enriched.sort(
                key=lambda b: (
                    -(b["reranker_score"] if (b["reranker_score"] is not None and b["reranker_score"] > 0) else -1.0),
                    -b["score"],
                    -b["bge_m3_score"],
                    str(b["book_id"]),
                )
            )
        else:
            enriched.sort(key=lambda b: (-b["score"], str(b["book_id"])))

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        out: list[dict[str, Any]] = []
        for idx, rec in enumerate(enriched[:top_k], start=1):
            rec["rank"] = idx
            rec["query_latency_ms"] = elapsed_ms
            out.append(rec)
        return out


def infer_next_promotion_role(
    current_role: dict[str, Any] | None,
    roles: list[dict[str, Any]],
) -> dict[str, Any] | None:
    """Memilih jabatan tujuan kenaikan pangkat otomatis dari dataset resmi BPJS."""
    if not current_role:
        return None
    cur_id = str(current_role.get("role_id", ""))
    cur_rank = _pangkat_order(current_role)
    cur_unit = str(current_role.get("unit_kerja", "")).strip().lower()
    cur_dir = str(current_role.get("direktorat", "")).strip().lower()
    cur_cids = {str(s["competency_id"]) for s in current_role.get("skills", [])}

    best_role: dict[str, Any] | None = None
    best_key: tuple[float, ...] = (-1.0,)

    for role in roles:
        if str(role.get("role_id", "")) == cur_id or not role.get("skills"):
            continue
        r_rank = _pangkat_order(role)
        if r_rank <= cur_rank:
            continue
        r_cids = {str(s["competency_id"]) for s in role.get("skills", [])}
        overlap = len(cur_cids & r_cids)
        same_unit = 1.0 if (cur_unit and str(role.get("unit_kerja", "")).strip().lower() == cur_unit) else 0.0
        same_dir = 1.0 if (cur_dir and str(role.get("direktorat", "")).strip().lower() == cur_dir) else 0.0
        step_closeness = 1.0 / (1.0 + abs((r_rank - cur_rank) - 1))
        score = same_unit * 4.0 + same_dir * 1.5 + overlap * 2.5 + step_closeness * 2.0
        key = (score, overlap, same_unit, -abs(r_rank - cur_rank - 1))
        if key > best_key:
            best_key = key
            best_role = role

    return best_role


def infer_default_mutation_role(
    current_role: dict[str, Any] | None,
    roles: list[dict[str, Any]],
    assessed_levels: dict[str, float],
) -> dict[str, Any] | None:
    """Memilih contoh jabatan tujuan mutasi lintas bidang dari dataset resmi BPJS."""
    cur_id = str(current_role.get("role_id", "")) if current_role else ""
    cur_unit = str(current_role.get("unit_kerja", "")).strip().lower() if current_role else ""

    best_role: dict[str, Any] | None = None
    best_score = -1.0
    for role in roles:
        if str(role.get("role_id", "")) == cur_id or not role.get("skills"):
            continue
        skills = role.get("skills", [])
        if len(skills) < 2:
            continue
        different_unit = 1.0 if (cur_unit and str(role.get("unit_kerja", "")).strip().lower() != cur_unit) else 0.5
        new_skills = sum(1 for s in skills if str(s["competency_id"]) not in assessed_levels)
        gap_skills = sum(
            1 for s in skills
            if str(s["competency_id"]) in assessed_levels
            and float(s["required_level"]) > assessed_levels[str(s["competency_id"])]
        )
        if new_skills + gap_skills == 0:
            continue
        score = different_unit * 3.0 + min(len(skills), 4) + (1.5 if gap_skills > 0 else 0.0)
        if score > best_score:
            best_score = score
            best_role = role
    return best_role


def analyze_competency_assessments(
    *,
    actual_assessments: list[dict[str, Any]],
    target_skills: list[dict[str, Any]],
    names: dict[str, str],
    target_role_name: str,
    goal: str,
) -> list[dict[str, Any]]:
    """Membandingkan kompetensi aktual pegawai dengan standar kompetensi target secara akurat.

    Kompetensi yang belum diasesmen TIDAK otomatis dianggap level 0:
    current_level=None, assessment_status='unassessed', gap=None.
    """
    actual_map: dict[str, dict[str, Any]] = {}
    for item in actual_assessments:
        cid = str(item.get("competency_id", "")).strip()
        if not cid:
            continue
        raw_status = str(item.get("assessment_status", "")).strip().lower()
        raw_level = item.get("current_level")
        is_unassessed = (
            raw_status == "unassessed"
            or raw_level is None
            or (isinstance(raw_level, str) and raw_level.strip() == "")
        )
        if is_unassessed:
            actual_map[cid] = {
                "current_level": None,
                "assessment_status": "unassessed",
                "importance": float(item.get("importance") or 4.0),
            }
        else:
            lvl = round(max(0.0, min(5.0, float(raw_level))), 2)
            actual_map[cid] = {
                "current_level": lvl,
                "assessment_status": "assessed",
                "importance": float(item.get("importance") or 4.0),
            }

    evaluated: list[dict[str, Any]] = []
    seen: set[str] = set()

    for skill in target_skills:
        cid = str(skill.get("competency_id", "")).strip()
        if not cid or cid in seen:
            continue
        seen.add(cid)
        cname = str(skill.get("competency_name") or names.get(cid, cid))
        req_level = round(max(1.0, min(5.0, float(skill.get("required_level", 3.0)))), 2)
        importance = round(max(1.0, min(5.0, float(skill.get("importance", 4.0)))), 2)

        actual_entry = actual_map.get(cid)
        if actual_entry is None or actual_entry["assessment_status"] == "unassessed" or actual_entry["current_level"] is None:
            # Kompetensi belum diasesmen: JANGAN paksa menjadi level 0!
            learning_need = round((req_level / 5.0) * importance * 0.72, 4)
            evaluated.append(
                {
                    "competency_id": cid,
                    "competency_name": cname,
                    "current_level": None,
                    "required_level": req_level,
                    "importance": importance,
                    "assessment_status": "unassessed",
                    "status": "unassessed",
                    "gap": None,
                    "priority": learning_need,
                    "priority_label": "Belum Diasesmen",
                    "notes": (
                        f"Kompetensi {cname} dipersyaratkan pada {target_role_name} (target level {req_level:g}/5), "
                        "namun belum memiliki hasil asesmen (tidak dianggap level 0). Disarankan asesmen awal dan bacaan pengantar."
                    ),
                }
            )
        else:
            cur_level = float(actual_entry["current_level"])
            gap_val = round(max(req_level - cur_level, 0.0), 4)
            priority = round((gap_val / 5.0) * importance, 4) if gap_val > 0 else 0.0
            if gap_val > 0:
                status_str = "gap"
                if gap_val >= 3:
                    p_label = f"Prioritas Tinggi (Gap {gap_val:g})"
                elif gap_val >= 2:
                    p_label = f"Prioritas Menengah (Gap {gap_val:g})"
                else:
                    p_label = f"Gap {gap_val:g}"
                note = (
                    f"Level aktual {cur_level:g}/5, target {target_role_name} level {req_level:g}/5 "
                    f"(perlu peningkatan {gap_val:g} level)."
                )
            else:
                status_str = "met"
                p_label = "Terpenuhi"
                note = f"Sudah memenuhi standar {target_role_name} (aktual {cur_level:g}/5, target {req_level:g}/5)."

            evaluated.append(
                {
                    "competency_id": cid,
                    "competency_name": cname,
                    "current_level": cur_level,
                    "required_level": req_level,
                    "importance": importance,
                    "assessment_status": "assessed",
                    "status": status_str,
                    "gap": gap_val,
                    "priority": priority,
                    "priority_label": p_label,
                    "notes": note,
                }
            )

    # Urutkan: gap terbesar -> belum diasesmen (kebutuhan target) -> sudah terpenuhi
    evaluated.sort(
        key=lambda item: (
            0 if item["status"] == "gap" else (1 if item["status"] == "unassessed" else 2),
            -(item["gap"] if item["gap"] is not None else -1.0),
            -item["priority"],
            -item["required_level"],
            item["competency_name"],
        )
    )
    return evaluated


def allocate_books_proportionally(
    needs: list[dict[str, Any]],
    total_slots: int,
) -> dict[str, int]:
    """Membagi slot buku secara adaptif dan proporsional (metode Hamilton) agar SELURUH gap aktif tercakup."""
    if not needs or total_slots <= 0:
        return {}
    selected_needs = needs[:total_slots]
    n = len(selected_needs)
    if n == 1:
        return {selected_needs[0]["competency_id"]: total_slots}

    # Bobot urgensi: untuk gap terasesmen gunakan gap * bobot kepentingan; untuk belum diasesmen gunakan priority
    weights: list[tuple[str, float]] = []
    for item in selected_needs:
        if item["status"] == "gap" and item["gap"] is not None:
            w = float(item["gap"]) * (0.75 + 0.25 * (float(item["importance"]) / 5.0))
        else:
            w = max(0.65, float(item.get("priority", 1.0)) * 0.55)
        weights.append((item["competency_id"], max(0.1, w)))

    total_weight = sum(w for _, w in weights)
    # Minimal 1 buku untuk setiap kompetensi aktif, lalu bagikan sisa slot secara proporsional
    alloc = {cid: 1 for cid, _ in weights}
    remaining = total_slots - n
    if remaining <= 0:
        return alloc

    exact_extra = [(cid, (w / total_weight) * remaining) for cid, w in weights]
    for cid, val in exact_extra:
        alloc[cid] += int(math.floor(val))

    leftover = total_slots - sum(alloc.values())
    if leftover > 0:
        remainders = sorted(
            exact_extra,
            key=lambda pair: (-(pair[1] - math.floor(pair[1])), -dict(weights)[pair[0]], pair[0]),
        )
        for cid, _ in remainders[:leftover]:
            alloc[cid] += 1

    return alloc


def _select_strategic_enrichment_competencies(
    *,
    core_cids: set[str],
    current_role: dict[str, Any] | None,
    roles: list[dict[str, Any]],
    names: dict[str, str],
    limit: int = 3,
) -> list[dict[str, str]]:
    """Menentukan kompetensi pengayaan strategis secara adaptif dari jenjang lebih tinggi/lintas fungsi."""
    chosen: list[dict[str, str]] = []
    seen = set(core_cids)

    if current_role:
        cur_unit = str(current_role.get("unit_kerja", "")).strip().lower()
        cur_dir = str(current_role.get("direktorat", "")).strip().lower()
        cur_rank = _pangkat_order(current_role)

        # Cari kompetensi dari jabatan jenjang lebih tinggi di unit/direktorat yang sama
        freq: dict[str, float] = {}
        for role in roles:
            if not role.get("skills"):
                continue
            r_rank = _pangkat_order(role)
            if r_rank < cur_rank:
                continue
            same_unit = cur_unit and str(role.get("unit_kerja", "")).strip().lower() == cur_unit
            same_dir = cur_dir and str(role.get("direktorat", "")).strip().lower() == cur_dir
            if not (same_unit or same_dir):
                continue
            weight = 2.0 if same_unit else 1.0
            for sk in role["skills"]:
                cid = str(sk["competency_id"])
                if cid not in seen and cid in names:
                    freq[cid] = freq.get(cid, 0.0) + weight * (float(sk.get("required_level", 3)) / 5.0)

        for cid, _ in sorted(freq.items(), key=lambda kv: (-kv[1], kv[0])):
            if len(chosen) >= limit:
                break
            seen.add(cid)
            chosen.append(
                {
                    "competency_id": cid,
                    "competency_name": names[cid],
                    "group": "Pengayaan Strategis",
                    "source": "adjacent_higher_role",
                }
            )

    for pillar_cid in STRATEGIC_PILLAR_COMPETENCIES:
        if len(chosen) >= limit:
            break
        if pillar_cid not in seen and pillar_cid in names:
            seen.add(pillar_cid)
            chosen.append(
                {
                    "competency_id": pillar_cid,
                    "competency_name": names[pillar_cid],
                    "group": "Pengayaan Strategis",
                    "source": "strategic_pillar",
                }
            )

    return chosen


def _build_adaptive_enrichment_recommendations(
    *,
    assessed_core: list[dict[str, Any]],
    current_role: dict[str, Any] | None,
    target_role_name: str,
    roles: list[dict[str, Any]],
    names: dict[str, str],
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    top_k: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Menyusun pengayaan kompetensi inti dan strategis secara adaptif TANPA kuota tetap 6:4."""
    core_tracks = [
        {
            "competency_id": a["competency_id"],
            "competency_name": a["competency_name"],
            "group": "Pengayaan Inti",
            "current_level": a["current_level"],
            "required_level": a["required_level"],
            "topic": f"Pendalaman {a['competency_name']}",
            "description": f"Pengayaan lanjutan kompetensi inti pada {target_role_name}.",
        }
        for a in assessed_core
    ]
    core_cids = {t["competency_id"] for t in core_tracks}
    strategic_tracks = _select_strategic_enrichment_competencies(
        core_cids=core_cids,
        current_role=current_role,
        roles=roles,
        names=names,
        limit=3,
    )
    for st in strategic_tracks:
        st["topic"] = f"Wawasan Strategis {st['competency_name']}"
        st["description"] = "Pengayaan kompetensi strategis lintas fungsi untuk kesiapan peran berikutnya."

    all_tracks = core_tracks + strategic_tracks
    if not all_tracks:
        return [], []

    # Hitung bobot afinitas adaptif berdasarkan kedalaman penguasaan aktual pegawai (bukan rasio tetap 6:4).
    assessed_levels = [float(a["current_level"]) for a in assessed_core if a["current_level"] is not None]
    avg_mastery = (sum(assessed_levels) / len(assessed_levels) / 5.0) if assessed_levels else 0.7
    # Semakin tinggi penguasaan aktual (mis. level 4-5), semakin besar bobot pengayaan strategis secara alami,
    # namun jumlah akhir buku tetap ditentukan oleh relevansi BGE-M3 + BGE Reranker v2 M3 tiap buku!
    strategic_affinity = round(0.88 + 0.24 * avg_mastery, 4)
    core_affinity = round(1.06 - 0.14 * avg_mastery, 4)

    pool_by_track: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    for track in all_tracks:
        books = fetch_books(track["competency_id"], max(top_k + 4, 14))
        pool_by_track.append((track, books))

    selected: list[dict[str, Any]] = []
    seen_bids: set[str] = set()
    per_comp_count: dict[str, int] = {}
    max_per_comp = max(2, min(4, math.ceil(top_k / max(len(all_tracks), 1)) + 1))

    def _make_enrichment_entry(track: dict[str, Any], book: dict[str, Any], adaptive_score: float) -> dict[str, Any]:
        cid = track["competency_id"]
        cname = track["competency_name"]
        group = track["group"]
        if group == "Pengayaan Inti":
            cur_lvl = track.get("current_level")
            req_lvl = track.get("required_level")
            lvl_note = f" (level {cur_lvl:g}/{req_lvl:g} terpenuhi)" if cur_lvl is not None and req_lvl is not None else ""
            reason = (
                f"Pengayaan inti pada {cname}{lvl_note} untuk memperdalam penerapan praktis "
                f"pada jabatan {target_role_name}."
            )
        else:
            reason = (
                f"Pengayaan strategis lintas fungsi pada {cname} untuk memperluas wawasan "
                f"pengambilan keputusan dan kesiapan jenjang karier berikutnya."
            )
        return {
            **book,
            "target_competency_id": cid,
            "target_competency_name": cname,
            "enrichment_group": group,
            "topic_label": track["topic"],
            "personalized_score": round(adaptive_score, 4),
            "reason": reason,
        }

    # Langkah 1: Pastikan minimal 1 buku Pengayaan Inti dan 1 buku Pengayaan Strategis masuk terlebih dahulu (jika tersedia)
    for required_group in ("Pengayaan Inti", "Pengayaan Strategis"):
        best_choice: tuple[float, dict[str, Any], dict[str, Any]] | None = None
        for track, books in pool_by_track:
            if track["group"] != required_group:
                continue
            aff = core_affinity if required_group == "Pengayaan Inti" else strategic_affinity
            for b in books:
                bid = str(b["book_id"])
                if bid in seen_bids:
                    continue
                sc = float(b.get("score", 0.5)) * aff
                if best_choice is None or sc > best_choice[0]:
                    best_choice = (sc, track, b)
                break
        if best_choice is not None and len(selected) < top_k:
            sc, track, b = best_choice
            bid = str(b["book_id"])
            seen_bids.add(bid)
            per_comp_count[track["competency_id"]] = per_comp_count.get(track["competency_id"], 0) + 1
            selected.append(_make_enrichment_entry(track, b, sc))

    # Langkah 2: Kumpulkan seluruh kandidat dari Inti + Strategis dan pilih secara adaptif berdasarkan skor reranker x afinitas
    ranked_candidates: list[tuple[float, dict[str, Any], dict[str, Any]]] = []
    for track, books in pool_by_track:
        aff = core_affinity if track["group"] == "Pengayaan Inti" else strategic_affinity
        for rank_idx, b in enumerate(books):
            # Penalti ringan untuk kedalaman ranking dalam kompetensi yang sama agar beragam
            diversity_decay = 1.0 / (1.0 + 0.08 * rank_idx)
            sc = float(b.get("score", 0.5)) * aff * diversity_decay
            ranked_candidates.append((sc, track, b))

    ranked_candidates.sort(key=lambda item: (-item[0], str(item[2]["book_id"])))

    for sc, track, b in ranked_candidates:
        if len(selected) >= top_k:
            break
        bid = str(b["book_id"])
        cid = track["competency_id"]
        if bid in seen_bids or per_comp_count.get(cid, 0) >= max_per_comp:
            continue
        seen_bids.add(bid)
        per_comp_count[cid] = per_comp_count.get(cid, 0) + 1
        selected.append(_make_enrichment_entry(track, b, sc))

    # Fallback jika slot masih kurang dari top_k (longgarkan batas per kompetensi)
    if len(selected) < top_k:
        for sc, track, b in ranked_candidates:
            if len(selected) >= top_k:
                break
            bid = str(b["book_id"])
            if bid in seen_bids:
                continue
            seen_bids.add(bid)
            selected.append(_make_enrichment_entry(track, b, sc))

    selected.sort(key=lambda item: (-float(item["personalized_score"]), str(item["book_id"])))
    books_out = [{**b, "rank": idx} for idx, b in enumerate(selected[:top_k], start=1)]
    return books_out, all_tracks


def _optional_llm_refine_plan(
    *,
    employee_name: str,
    current_role_name: str,
    target_role_name: str,
    goal: str,
    assessments: list[dict[str, Any]],
    books: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Opsional: Gunakan LLM eksternal hanya jika ELIBRARY_LLM_API_KEY dikonfigurasi.

    LLM dibatasi secara ketat hanya untuk memperhalus teks alasan rekomendasi atas
    book_id yang sudah dipilih BGE-M3 + BGE Reranker v2 M3. Tidak boleh mengubah judul,
    book_id, level aktual, target, atau gap.
    """
    api_key = os.environ.get("ELIBRARY_LLM_API_KEY", "").strip()
    if not api_key or not books:
        return books, {
            "planner_engine": "deterministic_adaptive_planner",
            "llm_used": False,
            "reason": "Mode deterministik aktif (tanpa ketergantungan API eksternal; nol risiko halusinasi dan latensi rendah).",
        }

    base_url = os.environ.get("ELIBRARY_LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model_name = os.environ.get("ELIBRARY_LLM_MODEL", "gpt-4o-mini")
    payload = {
        "model": model_name,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": (
                    "Anda adalah AI Learning Planner BPJS Kesehatan. Tulis alasan singkat berbahasa Indonesia "
                    "(maksimal 1 kalimat per buku) hanya berdasarkan data kompetensi dan book_id yang diberikan. "
                    "Jangan mengarang judul, level, atau standar baru. Jawab JSON: {\"reasons\": {\"BOOK_ID\": \"alasan\"}}."
                ),
            },
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "employee": employee_name,
                        "current_role": current_role_name,
                        "target_role": target_role_name,
                        "goal": GOAL_LABELS.get(goal, goal),
                        "assessments": [
                            {
                                "competency": a["competency_name"],
                                "actual": a["current_level"],
                                "target": a["required_level"],
                                "status": a["status"],
                                "gap": a["gap"],
                            }
                            for a in assessments
                        ],
                        "books": [
                            {
                                "book_id": str(b["book_id"]),
                                "title": b["judul"],
                                "competency": b.get("target_competency_name", ""),
                                "default_reason": b.get("reason", ""),
                            }
                            for b in books
                        ],
                    },
                    ensure_ascii=False,
                ),
            },
        ],
    }
    try:
        req = Request(
            f"{base_url}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        with urlopen(req, timeout=8) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        content = body["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        reasons_map = parsed.get("reasons", {})
        if isinstance(reasons_map, dict):
            for b in books:
                custom = reasons_map.get(str(b["book_id"]))
                if isinstance(custom, str) and 12 <= len(custom.strip()) <= 260:
                    b["reason"] = custom.strip()
        return books, {
            "planner_engine": f"llm_assisted_planner ({model_name})",
            "llm_used": True,
            "reason": "Alasan rekomendasi diperhalus oleh LLM dengan batasan ketat katalog resmi.",
        }
    except Exception as exc:
        return books, {
            "planner_engine": "deterministic_adaptive_planner",
            "llm_used": False,
            "reason": f"Fallback ke perencana deterministik karena layanan LLM tidak terjangkau ({exc}).",
        }


def plan_adaptive_recommendations(
    *,
    profile: dict[str, Any],
    roles: list[dict[str, Any]],
    names: dict[str, str],
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    development_goal: str | None = None,
    target_role_id: str | None = None,
    top_k: int = 10,
    retrieval_mode: str = "reranker",
) -> dict[str, Any]:
    """Menjalankan analisis gap dinamis dan rekomendasi buku personal (maks 10 buku) untuk SEMUA akun."""
    top_k = max(1, min(10, int(top_k)))
    roles_by_id = {str(r["role_id"]): r for r in roles}

    cur_role_id = str(profile.get("job_role_id") or "").strip()
    current_role = roles_by_id.get(cur_role_id)

    # Tentukan tujuan pengembangan (default dinamis dari profil jika tidak dikirim ulang)
    raw_goal = (development_goal or profile.get("development_goal") or "").strip().lower()
    if raw_goal not in VALID_GOALS:
        cm = str(profile.get("career_mode") or "").lower()
        if cm == "cross_role":
            raw_goal = "mutation"
        elif cm == "enrichment":
            raw_goal = "enrichment"
        else:
            raw_goal = "promotion"
    goal: str = raw_goal

    # Ambil daftar level aktual pegawai
    base_assessments = list(profile.get("assessments") or [])
    assessed_levels_map = {
        str(a["competency_id"]): float(a["current_level"])
        for a in base_assessments
        if a.get("current_level") is not None and str(a.get("assessment_status", "assessed")).lower() != "unassessed"
    }

    # Tentukan jabatan tujuan berdasarkan goal + pilihan user
    chosen_target_id = (target_role_id or "").strip()
    target_role: dict[str, Any] | None = None
    if goal == "enrichment":
        target_role = current_role
    elif goal == "mutation":
        if chosen_target_id and chosen_target_id in roles_by_id:
            target_role = roles_by_id[chosen_target_id]
        else:
            saved_tid = str(profile.get("target_role_id") or profile.get("default_target_role_id") or "").strip()
            if saved_tid and saved_tid in roles_by_id and saved_tid != cur_role_id:
                target_role = roles_by_id[saved_tid]
            else:
                target_role = infer_default_mutation_role(current_role, roles, assessed_levels_map)
    else:  # promotion
        if chosen_target_id and chosen_target_id in roles_by_id:
            target_role = roles_by_id[chosen_target_id]
        else:
            saved_tid = str(profile.get("target_role_id") or "").strip()
            if saved_tid and saved_tid in roles_by_id:
                target_role = roles_by_id[saved_tid]
            else:
                target_role = infer_next_promotion_role(current_role, roles) or current_role

    # Susun standar kompetensi target yang dievaluasi
    current_role_name = str(profile.get("current_role") or (current_role["jabatan"] if current_role else "Pengembangan Mandiri"))
    if target_role and target_role.get("skills"):
        target_role_name = str(target_role["jabatan"])
        target_skills = list(target_role["skills"])
    elif base_assessments:
        target_role_name = str(profile.get("target_role") or current_role_name)
        target_skills = [
            {
                "competency_id": a["competency_id"],
                "competency_name": a.get("competency_name") or names.get(str(a["competency_id"]), str(a["competency_id"])),
                "required_level": a.get("required_level", 3.0),
                "importance": a.get("importance", 4.0),
            }
            for a in base_assessments
        ]
    else:
        target_role_name = current_role_name
        target_skills = []

    evaluated = analyze_competency_assessments(
        actual_assessments=base_assessments,
        target_skills=target_skills,
        names=names,
        target_role_name=target_role_name,
        goal=goal,
    )

    active_gaps = [a for a in evaluated if a["status"] == "gap"]
    unassessed_items = [a for a in evaluated if a["status"] == "unassessed"]
    met_items = [a for a in evaluated if a["status"] == "met"]

    # Kebutuhan belajar: seluruh gap terasesmen + kompetensi target yang belum diasesmen (untuk mutasi/promosi)
    learning_needs = active_gaps + unassessed_items

    # Tentukan skenario aktif secara otomatis
    is_mutation = goal == "mutation" and target_role is not None and str(target_role.get("role_id", "")) != cur_role_id
    is_enrichment_only = (len(learning_needs) == 0) or (goal == "enrichment" and len(active_gaps) == 0)

    allocation_summary: dict[str, int] = {}
    upskilling_tracks: list[dict[str, Any]] = []

    if is_enrichment_only:
        scenario_type = "zero_gap"
        career_mode = "enrichment"
        is_upskilling = True
        books, upskilling_tracks = _build_adaptive_enrichment_recommendations(
            assessed_core=met_items if met_items else evaluated,
            current_role=current_role or target_role,
            target_role_name=target_role_name,
            roles=roles,
            names=names,
            fetch_books=fetch_books,
            top_k=top_k,
        )
        for b in books:
            cid = str(b.get("target_competency_id", ""))
            allocation_summary[cid] = allocation_summary.get(cid, 0) + 1
    else:
        is_upskilling = False
        if is_mutation:
            scenario_type = "mutation"
            career_mode = "cross_role"
        elif len(active_gaps) == 1 and len(unassessed_items) == 0:
            scenario_type = "single_gap"
            career_mode = "single_step"
        else:
            scenario_type = "multi_gap" if len(learning_needs) > 1 else "single_gap"
            career_mode = "full_roadmap" if len(learning_needs) > 1 else "single_step"

        allocation_summary = allocate_books_proportionally(learning_needs, top_k)

        # Ambil kandidat buku via BGE-M3 + BGE Reranker v2 M3 untuk setiap kompetensi aktif
        fetched_by_cid: dict[str, list[dict[str, Any]]] = {}
        for item in learning_needs:
            cid = item["competency_id"]
            quota = allocation_summary.get(cid, 0)
            if quota <= 0:
                continue
            fetched_by_cid[cid] = fetch_books(cid, max(quota + 10, 18))

        selected_books: list[dict[str, Any]] = []
        seen_bids: set[str] = set()
        overflow_pool: list[tuple[float, dict[str, Any], dict[str, Any]]] = []

        max_priority = max((float(x["priority"]) for x in learning_needs), default=1.0) or 1.0

        for item in learning_needs:
            cid = item["competency_id"]
            cname = item["competency_name"]
            quota = allocation_summary.get(cid, 0)
            if quota <= 0:
                continue
            candidates = fetched_by_cid.get(cid, [])
            taken = 0
            for cand in candidates:
                bid = str(cand["book_id"])
                rel_score = float(cand.get("score", 0.5))
                prio_norm = float(item["priority"]) / max_priority
                combined = round(0.72 * rel_score + 0.28 * prio_norm, 4)

                if item["status"] == "unassessed":
                    reason = (
                        f"Materi pengantar {cname} untuk {target_role_name} (standar target level {item['required_level']:g}/5; "
                        "kompetensi ini belum diasesmen sehingga disarankan sebagai persiapan awal)."
                    )
                elif is_mutation:
                    reason = (
                        f"Mendukung mutasi ke {target_role_name} pada kompetensi {cname}: "
                        f"level aktual {item['current_level']:g}/5 menuju target {item['required_level']:g}/5 "
                        f"(gap {item['gap']:g} level)."
                    )
                else:
                    reason = (
                        f"Menutup gap kompetensi {cname} (aktual {item['current_level']:g}/5, "
                        f"target {item['required_level']:g}/5, gap {item['gap']:g} level) "
                        f"untuk {GOAL_LABELS.get(goal, goal).lower()}."
                    )

                rec = {
                    **cand,
                    "target_competency_id": cid,
                    "target_competency_name": cname,
                    "personalized_score": combined,
                    "gap_priority": item["priority"],
                    "reason": reason,
                }
                if bid not in seen_bids and taken < quota and len(selected_books) < top_k:
                    seen_bids.add(bid)
                    selected_books.append(rec)
                    taken += 1
                else:
                    overflow_pool.append((combined, item, rec))

        # Jika ada kekurangan karena dedup, isi dari pool overflow dengan tetap menjaga tidak ada duplikat
        if len(selected_books) < top_k:
            overflow_pool.sort(key=lambda t: (-t[0], str(t[2]["book_id"])))
            for _, _, rec in overflow_pool:
                if len(selected_books) >= top_k:
                    break
                bid = str(rec["book_id"])
                if bid not in seen_bids:
                    seen_bids.add(bid)
                    selected_books.append(rec)

        # Urutkan buku akhir: prioritas gap tertinggi lalu skor relevansi reranker
        need_rank = {item["competency_id"]: idx for idx, item in enumerate(learning_needs)}
        selected_books.sort(
            key=lambda b: (
                need_rank.get(str(b.get("target_competency_id", "")), 99),
                -float(b.get("personalized_score", 0.0)),
                str(b["book_id"]),
            )
        )
        books = [{**b, "rank": idx} for idx, b in enumerate(selected_books[:top_k], start=1)]

    # Opsional: refinement alasan via LLM jika dikonfigurasi
    books, planner_meta = _optional_llm_refine_plan(
        employee_name=str(profile.get("name", "Pegawai")),
        current_role_name=current_role_name,
        target_role_name=target_role_name,
        goal=goal,
        assessments=evaluated,
        books=books,
    )

    # Susun ringkasan narasi & badge
    if is_enrichment_only:
        core_cnt = sum(1 for b in books if b.get("enrichment_group") == "Pengayaan Inti")
        strat_cnt = sum(1 for b in books if b.get("enrichment_group") == "Pengayaan Strategis")
        top_gap_summary = (
            f"Seluruh standar kompetensi {target_role_name} telah terpenuhi ({len(met_items)}/{len(evaluated)}). "
            f"Sistem menyusun {len(books)} buku pengayaan adaptif ({core_cnt} inti, {strat_cnt} strategis)."
        )
        scenario_badge = "Terpenuhi · Pengayaan Adaptif"
    elif is_mutation:
        top_gap_summary = (
            f"Mutasi ke {target_role_name}: {len(met_items)} kompetensi terpenuhi, "
            f"{len(active_gaps)} memiliki gap, dan {len(unassessed_items)} belum diasesmen."
        )
        scenario_badge = f"Mutasi · {len(learning_needs)} Fokus Kompetensi"
    elif len(active_gaps) == 1 and len(unassessed_items) == 0:
        g = active_gaps[0]
        top_gap_summary = (
            f"Fokus tunggal pada {g['competency_name']} (aktual {g['current_level']:g}/5, "
            f"target {g['required_level']:g}/5, gap {g['gap']:g} level)."
        )
        scenario_badge = f"Single Gap · {g['competency_name']}"
    else:
        names_preview = ", ".join(a["competency_name"] for a in learning_needs[:3])
        top_gap_summary = (
            f"Terdapat {len(active_gaps)} gap aktif"
            + (f" dan {len(unassessed_items)} kompetensi belum diasesmen" if unassessed_items else "")
            + f" ({names_preview}). Rekomendasi didistribusikan secara adaptif ke seluruh kompetensi tersebut."
        )
        scenario_badge = f"Multi Gap · {len(learning_needs)} Kompetensi"

    roadmap: list[dict[str, Any]] = []
    if target_role and str(target_role.get("role_id", "")) != cur_role_id:
        roadmap = [
            {
                "step": 1,
                "role_id": cur_role_id or "CURRENT",
                "jabatan": current_role_name,
                "pangkat": str(current_role.get("pangkat", "")) if current_role else "",
                "level_summary": f"{len(met_items)} Terpenuhi",
                "connector_label": GOAL_LABELS.get(goal, ""),
                "is_current": True,
                "is_target": False,
            },
            {
                "step": 2,
                "role_id": str(target_role["role_id"]),
                "jabatan": target_role_name,
                "pangkat": str(target_role.get("pangkat", "")),
                "level_summary": f"{len(learning_needs)} Kompetensi Fokus" if learning_needs else "Semua Terpenuhi",
                "is_current": False,
                "is_target": True,
            },
        ]
    elif current_role:
        roadmap = [
            {
                "step": 1,
                "role_id": str(current_role["role_id"]),
                "jabatan": current_role_name,
                "pangkat": str(current_role.get("pangkat", "")),
                "level_summary": f"{len(met_items)}/{len(evaluated)} Terpenuhi",
                "connector_label": GOAL_LABELS.get(goal, ""),
                "is_current": True,
                "is_target": goal == "enrichment",
            }
        ]

    profile_copy = dict(profile)
    profile_copy["current_role"] = current_role_name
    profile_copy["target_role"] = target_role_name
    profile_copy["target_role_id"] = str(target_role["role_id"]) if target_role else cur_role_id
    profile_copy["development_goal"] = goal
    profile_copy["development_goal_label"] = GOAL_LABELS.get(goal, goal)
    profile_copy["scenario_type"] = "zero_gap" if is_enrichment_only else ("single_gap" if scenario_type == "single_gap" else "multi_gap")
    profile_copy["detected_case"] = scenario_type
    profile_copy["career_mode"] = career_mode
    profile_copy["scenario_badge"] = scenario_badge
    profile_copy["top_gap_summary"] = top_gap_summary
    profile_copy["career_roadmap"] = roadmap
    profile_copy["assessments"] = evaluated
    profile_copy["upskilling_tracks"] = upskilling_tracks

    return {
        "status": "success",
        "profile": profile_copy,
        "development_goal": goal,
        "development_goal_label": GOAL_LABELS.get(goal, goal),
        "scenario_type": profile_copy["scenario_type"],
        "detected_case": scenario_type,
        "career_mode": career_mode,
        "is_upskilling": is_upskilling,
        "retrieval_mode": retrieval_mode,
        "ai_pipeline": {
            "stage_1_retrieval": "BGE-M3" if retrieval_mode != "hybrid" else "BGE-M3 + TF-IDF RRF",
            "stage_2_reranker": "BGE Reranker v2 M3" if retrieval_mode != "dense" else "Tidak aktif (dense only)",
            **planner_meta,
        },
        "gap_count": len(active_gaps),
        "met_count": len(met_items),
        "unassessed_count": len(unassessed_items),
        "total_competencies_evaluated": len(evaluated),
        "allocation_by_competency": allocation_summary,
        "focus_gap_level": None,
        "recommendation_focus_note": top_gap_summary,
        "top_gap_summary": top_gap_summary,
        "target_role_detail": (
            {
                "role_id": str(target_role["role_id"]),
                "jabatan": str(target_role["jabatan"]),
                "pangkat": str(target_role.get("pangkat", "")),
                "unit_kerja": str(target_role.get("unit_kerja", "")),
                "direktorat": str(target_role.get("direktorat", "")),
            }
            if target_role
            else None
        ),
        "target_assessments": evaluated,
        "gaps": [
            {
                "competency_id": g["competency_id"],
                "competency_name": g["competency_name"],
                "current_level": g["current_level"],
                "required_level": g["required_level"],
                "assessment_status": g["assessment_status"],
                "status": g["status"],
                "gap": g["gap"],
                "priority": g["priority"],
            }
            for g in learning_needs
        ],
        "books": books,
        "summary_note": top_gap_summary,
    }
