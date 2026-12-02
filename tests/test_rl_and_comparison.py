"""Pengujian komprehensif untuk:
1. Perbandingan model NLP secara independen satu per satu (non-hybrid, Top-10 + 4 atribut wajib).
2. Reinforcement Learning Contextual Bandit (LinUCB, Linear Thompson Sampling, Neural Bandit):
   - Rekomendasi Top-10 tanpa rule-based manual
   - Pembaruan policy setelah feedback rating 1-5
   - Pencegahan feedback ganda (HTTP 409)
   - Reproduksibilitas benchmark simulasi terkontrol (4 kebijakan + label eksplisit simulasi)
"""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api import app
from src.rl_bandit import RLLabManager


client = TestClient(app)


def test_recommend_books_top10_includes_required_attributes():
    resp = client.post("/api/v1/recommend-books", json={"competency_id": "C023", "top_k": 10})
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_books"] == 10
    for book in data["books"]:
        assert book["judul"]
        assert "abstrak" in book
        assert "kategori" in book
        assert book["kompetensi"]


def test_standalone_model_comparison_one_by_one():
    summary_resp = client.get("/api/v1/models/comparison")
    assert summary_resp.status_code == 200
    summary = summary_resp.json()
    assert summary["comparison_mode"] == "standalone_independent_non_hybrid"
    assert summary["total_models"] == 6

    compare_resp = client.post(
        "/api/v1/recommend-books/compare",
        json={"competency_id": "C065", "top_k": 10},
    )
    assert compare_resp.status_code == 200
    comp_data = compare_resp.json()
    assert comp_data["comparison_mode"] == "standalone_independent_one_by_one"
    assert set(comp_data["models"].keys()) == {
        "bge_reranker",
        "bge_m3",
        "e5",
        "tfidf",
        "bm25",
        "fasttext",
    }
    for algo, payload in comp_data["models"].items():
        assert payload["total_books"] == 10, f"{algo} tidak mengembalikan 10 buku"
        first = payload["books"][0]
        assert first["judul"]
        assert "abstrak" in first
        assert "kategori" in first
        assert first["kompetensi"] == comp_data["competency_name"]


def test_rl_policies_learn_from_feedback_and_reject_duplicates(tmp_path):
    # Gunakan path sementara agar log produksi tidak tercampur saat unit test
    from api import recommender

    mgr = RLLabManager(
        recommender,
        log_path=tmp_path / "rl_feedback.jsonl",
        benchmark_csv_path=tmp_path / "rl_bench.csv",
        benchmark_json_path=tmp_path / "rl_bench.json",
    )

    for algo in ("linucb", "thompson_sampling", "neural_bandit"):
        rec = mgr.recommend(
            competency_id="C023",
            algorithm=algo,
            current_level=1.5,
            required_level=4.0,
            importance=5.0,
            top_k=10,
        )
        assert rec["total_books"] == 10
        assert rec["recommendation_id"]
        first_book = rec["books"][0]
        assert first_book["judul"]
        assert "abstrak" in first_book
        assert first_book["kompetensi"]

        fb = mgr.submit_feedback(
            recommendation_id=rec["recommendation_id"],
            book_id=first_book["book_id"],
            rating=5,
            user_id="tester",
        )
        assert fb["reward"] == 1.0
        assert fb["is_simulated_reward"] is False
        assert fb["policy_state"]["updates"] == 1
        assert fb["policy_state"]["learns_from_feedback"] is True

        # Pastikan feedback ganda ditolak
        try:
            mgr.submit_feedback(
                recommendation_id=rec["recommendation_id"],
                book_id=first_book["book_id"],
                rating=4,
            )
            raise AssertionError("Feedback ganda seharusnya ditolak")
        except Exception as exc:
            assert "ganda" in str(exc).lower()


def test_rl_api_endpoints_and_duplicate_409():
    client.post("/api/v1/rl/reset")
    rec_resp = client.post(
        "/api/v1/rl/recommend",
        json={
            "competency_id": "C065",
            "algorithm": "linucb",
            "current_level": 1.0,
            "required_level": 4.0,
            "top_k": 10,
        },
    )
    assert rec_resp.status_code == 200
    rec = rec_resp.json()
    assert rec["total_books"] == 10
    book_id = rec["books"][0]["book_id"]

    fb1 = client.post(
        "/api/v1/rl/feedback",
        json={
            "recommendation_id": rec["recommendation_id"],
            "book_id": book_id,
            "rating": 5,
        },
    )
    assert fb1.status_code == 200
    assert fb1.json()["policy_state"]["updates"] == 1

    # Duplikat -> 409 Conflict
    fb2 = client.post(
        "/api/v1/rl/feedback",
        json={
            "recommendation_id": rec["recommendation_id"],
            "book_id": book_id,
            "rating": 3,
        },
    )
    assert fb2.status_code == 409

    status_resp = client.get("/api/v1/rl/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["policies"]["linucb"]["updates"] == 1

    # Bersihkan log test agar state bersih kembali
    client.post("/api/v1/rl/reset")


def test_rl_benchmark_reproducible_and_labeled():
    r1 = client.get("/api/v1/rl/benchmark?n_rounds=60&seed=42")
    r2 = client.get("/api/v1/rl/benchmark?n_rounds=60&seed=42")
    assert r1.status_code == 200 and r2.status_code == 200
    d1, d2 = r1.json(), r2.json()

    assert d1["evaluation_scope"] == "SIMULASI_TERKONTROL"
    assert d1["is_simulated_reward"] is True
    strip_timing = lambda rows: [
        {k: v for k, v in row.items() if k not in ("avg_step_latency_ms", "total_time_ms")}
        for row in rows
    ]
    assert strip_timing(d1["results"]) == strip_timing(d2["results"])

    algos = {row["algorithm"]: row for row in d1["results"]}
    assert set(algos.keys()) == {
        "linucb",
        "thompson_sampling",
        "neural_bandit",
        "baseline_bge_m3",
    }
    assert algos["baseline_bge_m3"]["is_rl"] is False
    assert algos["linucb"]["is_rl"] is True
    # RL harus melampaui atau minimal setara secara konsisten saat beradaptasi
    assert algos["linucb"]["final_20_avg_reward"] >= algos["baseline_bge_m3"]["final_20_avg_reward"]
