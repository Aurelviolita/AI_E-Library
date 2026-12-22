"""Perencanaan pembelajaran dari skor asesmen; bukan prediksi peningkatan kompetensi.

Semua skor asesmen dikirim per permintaan. Modul ini mendukung:
- Perhitungan gap akurat hanya untuk kompetensi yang sudah diasesmen (kompetensi belum
  diasesmen tidak otomatis dianggap level 0).
- Distribusi adaptif dan proporsional untuk skenario multi-gap sehingga seluruh gap aktif
  mendapatkan rekomendasi buku unik dari katalog secara bersamaan.
"""
from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Gap:
    competency_id: str
    competency_name: str
    current_level: float
    required_level: float
    gap: float
    priority: float


def calculate_gaps(items: list[dict], names: dict[str, str], *, scale_max: float = 5.0) -> list[Gap]:
    """Gap=max(target-actual,0); priority=normalized gap * importance (1..5).

    Kompetensi dengan assessment_status='unassessed' atau current_level=None dilewati
    dari perhitungan gap numerik (tidak pernah dianggap level 0 secara otomatis).
    """
    if not 0 < scale_max <= 100:
        raise ValueError("scale_max harus > 0 dan <= 100")
    seen = set()
    results = []
    for item in items:
        cid = str(item["competency_id"]).strip()
        if cid not in names:
            raise ValueError(f"Kompetensi tidak ditemukan: {cid}")
        if cid in seen:
            raise ValueError(f"Kompetensi duplikat: {cid}")
        seen.add(cid)

        raw_status = str(item.get("assessment_status", "")).strip().lower()
        raw_actual = item.get("current_level")
        if raw_status == "unassessed" or raw_actual is None:
            continue

        actual, target = float(raw_actual), float(item["required_level"])
        weight = float(item.get("importance", 3))
        if not 0 <= actual <= scale_max or not 0 <= target <= scale_max:
            raise ValueError(f"Skor {cid} harus berada dalam rentang 0 sampai {scale_max}")
        if not 1 <= weight <= 5:
            raise ValueError("importance harus 1 sampai 5")
        gap = max(target - actual, 0.0)
        if gap:
            results.append(
                Gap(
                    cid,
                    names[cid],
                    actual,
                    target,
                    round(gap, 4),
                    round(gap / scale_max * weight, 4),
                )
            )
    return sorted(results, key=lambda g: (-g.priority, -g.gap, g.competency_id))


def _proportional_quotas(gaps: list[Gap], top_k: int) -> dict[str, int]:
    """Membagi kuota buku secara proporsional agar seluruh gap aktif tercakup."""
    active = gaps[:top_k]
    n = len(active)
    if n == 0:
        return {}
    if n == 1:
        return {active[0].competency_id: top_k}

    weights = [(g.competency_id, max(0.1, g.priority if g.priority > 0 else g.gap)) for g in active]
    total_w = sum(w for _, w in weights)
    quotas = {cid: 1 for cid, _ in weights}
    remaining = top_k - n
    if remaining <= 0:
        return quotas

    exact = [(cid, (w / total_w) * remaining) for cid, w in weights]
    for cid, val in exact:
        quotas[cid] += int(math.floor(val))

    leftover = top_k - sum(quotas.values())
    if leftover > 0:
        remainders = sorted(
            exact,
            key=lambda pair: (-(pair[1] - math.floor(pair[1])), -dict(weights)[pair[0]], pair[0]),
        )
        for cid, _ in remainders[:leftover]:
            quotas[cid] += 1
    return quotas


def merge_learning_recommendations(gaps: list[Gap], fetch_books, *, top_k: int = 10, per_competency: int = 12):
    """Gabungkan buku dari beberapa gap dengan cakupan penuh seluruh gap aktif & dedup book_id."""
    if not gaps:
        return []

    max_priority = max(g.priority for g in gaps) or 1.0
    quotas = _proportional_quotas(gaps, top_k)

    selected: list[dict] = []
    seen_bids: set[str] = set()
    overflow: list[dict] = []

    for gap in gaps:
        quota = quotas.get(gap.competency_id, 0)
        if quota <= 0:
            continue
        books = fetch_books(gap.competency_id, top_k=max(per_competency, quota + 6))
        if not books:
            continue
        values = [float(b["score"]) for b in books]
        lo, hi = min(values), max(values)
        taken = 0
        for book in books:
            relevance = (float(book["score"]) - lo) / (hi - lo) if hi > lo else 1.0
            priority_score = gap.priority / max_priority
            combined = round(0.7 * relevance + 0.3 * priority_score, 4)
            bid = str(book["book_id"])
            why = (
                f"Mendukung kompetensi {gap.competency_name} ({gap.competency_id}); "
                f"tingkat saat ini {gap.current_level:g}, target {gap.required_level:g}, "
                f"selisih {gap.gap:g} level."
            )
            rec = {
                **book,
                "raw_score": round(float(book.get("raw_score") or book.get("skor_model") or book.get("score", 0.0)), 4),
                "cosine_similarity": round(float(book.get("bge_m3_score") or book.get("raw_score") or book.get("score", 0.0)), 4),
                "reranker_score": book.get("reranker_score"),
                "rrf_score": round(float(book.get("rrf_score", 0.0)), 5) if "rrf_score" in book else None,
                "personalized_score": combined,
                "relevance_weight": round(relevance, 4),
                "gap_priority_weight": round(priority_score, 4),
                "reason": why,
                "target_competency_id": gap.competency_id,
                "target_competency_name": gap.competency_name,
                "gap_priority": gap.priority,
                "score_interpretation": "Skor gabungan terbobot: relevansi BGE-M3 + BGE Reranker v2 M3 & urgensi gap",
            }
            if bid not in seen_bids and taken < quota and len(selected) < top_k:
                seen_bids.add(bid)
                selected.append(rec)
                taken += 1
            else:
                overflow.append(rec)

    if len(selected) < top_k:
        overflow.sort(key=lambda b: (-b["personalized_score"], str(b["book_id"])))
        for rec in overflow:
            if len(selected) >= top_k:
                break
            bid = str(rec["book_id"])
            if bid not in seen_bids:
                seen_bids.add(bid)
                selected.append(rec)

    gap_order = {g.competency_id: idx for idx, g in enumerate(gaps)}
    selected.sort(
        key=lambda b: (
            gap_order.get(str(b["target_competency_id"]), 99),
            -b["personalized_score"],
            str(b["book_id"]),
        )
    )
    return [{**b, "rank": idx} for idx, b in enumerate(selected[:top_k], 1)]
