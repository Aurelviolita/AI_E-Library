"""Perbandingan independen (satu per satu, non-hybrid) untuk seluruh model NLP.

Memungkinkan pengujian dan pembandingan hasil rekomendasi Top-K buku secara
terpisah untuk 6 pendekatan yang telah dievaluasi:
- BGE Reranker v2 M3 (bge_reranker)
- BGE-M3 (bge_m3)
- Multilingual E5 (e5)
- TF-IDF (tfidf)
- Okapi BM25 (bm25)
- FastText (fasttext)
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

import pandas as pd

STANDALONE_ALGORITHMS: tuple[str, ...] = (
    "bge_reranker",
    "bge_m3",
    "e5",
    "tfidf",
    "bm25",
    "fasttext",
)

ALGORITHM_LABELS: dict[str, str] = {
    "bge_reranker": "BGE Reranker v2 M3 (Cross-Encoder Reranker)",
    "bge_m3": "BGE-M3 (Dense Multilingual Bi-Encoder)",
    "e5": "Multilingual E5 (Semantic Bi-Encoder)",
    "tfidf": "TF-IDF (Statistical Sublinear + N-Gram)",
    "bm25": "BM25 (Okapi Probabilistic Ranking)",
    "fasttext": "FastText (Subword Embedding)",
}

SCORE_FILES: dict[str, str] = {
    "bge_reranker": "skor_semua_pasangan_bge_reranker.csv",
    "bge_m3": "skor_semua_pasangan_bge_m3.csv",
    "e5": "skor_semua_pasangan_e5.csv",
    "tfidf": "skor_semua_pasangan_tfidf.csv",
    "bm25": "skor_semua_pasangan_bm25.csv",
    "fasttext": "skor_semua_pasangan_fasttext.csv",
}


class StandaloneModelComparator:
    """Memuat metrik evaluasi dan rekomendasi Top-K independen per algoritma NLP."""

    def __init__(self, recommender: Any, outputs_dir: str | Path = "outputs"):
        self.recommender = recommender
        self.outputs_dir = Path(outputs_dir)
        self._score_cache: dict[str, pd.DataFrame] = {}

    def _load_scores_df(self, algorithm: str) -> pd.DataFrame:
        if algorithm not in SCORE_FILES:
            raise ValueError(
                f"Algoritma tidak dikenal: '{algorithm}'. Pilihan: {', '.join(STANDALONE_ALGORITHMS)}"
            )
        if algorithm not in self._score_cache:
            path = self.outputs_dir / SCORE_FILES[algorithm]
            if not path.exists():
                raise FileNotFoundError(f"Berkas skor tidak ditemukan: {path}")
            self._score_cache[algorithm] = pd.read_csv(
                path,
                dtype={"competency_id": str, "book_id": str},
            )
        return self._score_cache[algorithm]

    def _catalog_lookup(self) -> dict[str, dict[str, Any]]:
        cat = self.recommender.catalog
        if cat is None or len(cat) == 0:
            return {}
        out: dict[str, dict[str, Any]] = {}
        for row in cat.to_dict(orient="records"):
            out[str(row["book_id"])] = row
        return out

    def _competency_name(self, competency_id: str) -> str:
        profiles = self.recommender.profiles
        match = profiles.loc[profiles["competency_id"] == str(competency_id)]
        if match.empty:
            raise KeyError(f"ID Kompetensi tidak ditemukan: {competency_id}")
        return str(match.iloc[0]["competency_name"])

    def get_evaluation_summary(self) -> dict[str, Any]:
        """Mengembalikan tabel perbandingan resmi 6 model NLP independen."""
        eval_path = self.outputs_dir / "evaluasi_metrik_perbandingan.csv"
        ops_path = self.outputs_dir / "evaluasi_operasional.csv"
        metrics = (
            pd.read_csv(eval_path).to_dict(orient="records")
            if eval_path.exists()
            else []
        )
        operational = (
            pd.read_csv(ops_path).to_dict(orient="records")
            if ops_path.exists()
            else []
        )
        return {
            "status": "success",
            "comparison_mode": "standalone_independent_non_hybrid",
            "total_models": len(metrics),
            "nlp_metrics": metrics,
            "operational_metrics": operational,
        }

    def recommend_for_algorithm(
        self,
        competency_id: str,
        algorithm: str,
        *,
        top_k: int = 10,
    ) -> list[dict[str, Any]]:
        """Mengambil Top-K buku dari satu algoritma NLP secara berdiri sendiri."""
        comp_name = self._competency_name(competency_id)
        df = self._load_scores_df(algorithm)
        sub = df.loc[df["competency_id"] == str(competency_id)].copy()
        if sub.empty:
            return []

        sub = sub.sort_values(by=["skor_asli", "book_id"], ascending=[False, True]).head(top_k)
        catalog = self._catalog_lookup()
        results = []
        for rank, row in enumerate(sub.to_dict(orient="records"), start=1):
            bid = str(row["book_id"])
            meta = catalog.get(bid, {})
            results.append(
                {
                    "rank": rank,
                    "book_id": bid,
                    "judul": str(meta.get("judul", "")),
                    "author": str(meta.get("author", "")),
                    "tahun": str(meta.get("tahun", "")),
                    "kategori": str(meta.get("kategori_buku", "")),
                    "abstrak": str(meta.get("abstrak", "")),
                    "kompetensi": comp_name,
                    "competency_id": competency_id,
                    "score": round(float(row["skor_asli"]), 4),
                    "percentile": round(float(row.get("skor_relatif_0_100", 0.0)), 2),
                    "algorithm": algorithm,
                }
            )
        return results

    def compare_for_competency(
        self,
        competency_id: str,
        *,
        top_k: int = 10,
        algorithms: list[str] | None = None,
    ) -> dict[str, Any]:
        """Menghasilkan Top-K rekomendasi terpisah untuk setiap algoritma (tanpa Hybrid)."""
        comp_name = self._competency_name(competency_id)
        chosen = algorithms or list(STANDALONE_ALGORITHMS)
        per_model: dict[str, Any] = {}
        for algo in chosen:
            books = self.recommend_for_algorithm(competency_id, algo, top_k=top_k)
            per_model[algo] = {
                "label": ALGORITHM_LABELS.get(algo, algo),
                "total_books": len(books),
                "books": books,
            }
        return {
            "status": "success",
            "comparison_mode": "standalone_independent_one_by_one",
            "competency_id": competency_id,
            "competency_name": comp_name,
            "top_k": top_k,
            "models": per_model,
        }
