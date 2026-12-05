"""Uji Super Admin login, agregasi data grafik dashboard, direct RL rating, dan hapus akun registrasi."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import api
from src.job_roles import DEFAULT_USERS_STORE


def test_admin_login_overview_charts_and_rl_rate():
    client = TestClient(api.app)

    # 1. Login Super Admin -> role == "admin"
    res_admin = client.post("/api/v1/auth/login", json={"username": "admin.sdm@gmail.com", "password": "admin123"})
    assert res_admin.status_code == 200
    assert res_admin.json()["user"]["role"] == "admin"

    # Login user1 -> role == "user"
    res_u1 = client.post("/api/v1/auth/login", json={"username": "raka.pratama@gmail.com", "password": "password"})
    assert res_u1.status_code == 200
    assert res_u1.json()["user"]["role"] == "user"

    # 2. Direct RL rating endpoint + duplicate guard
    client.post("/api/v1/rl/reset")
    try:
        rec_books = client.post("/api/v1/recommend-books", json={"competency_id": "C053", "top_k": 3}).json()["books"]
        book_id = str(rec_books[0]["book_id"])

        rate_res = client.post(
            "/api/v1/rl/rate",
            json={
                "competency_id": "C053",
                "book_id": book_id,
                "rating": 5,
                "user_id": "__pytest_rater__",
                "algorithm": "linucb",
            },
        )
        assert rate_res.status_code == 200
        assert rate_res.json()["reward"] == 1.0
        assert rate_res.json()["total_feedback_events"] == 1

        dup_res = client.post(
            "/api/v1/rl/rate",
            json={
                "competency_id": "C053",
                "book_id": book_id,
                "rating": 4,
                "user_id": "__pytest_rater__",
                "algorithm": "linucb",
            },
        )
        assert dup_res.status_code == 409

        # 3. Admin overview endpoint berisi KPI & semua dataset grafik
        ov_res = client.get("/api/v1/admin/overview")
        assert ov_res.status_code == 200
        ov = ov_res.json()
        assert ov["kpis"]["total_job_roles"] == 490
        assert ov["kpis"]["total_competencies"] == 67
        assert ov["kpis"]["total_books"] == 973
        assert ov["kpis"]["total_rl_feedback"] == 1
        assert len(ov["top_gap_competencies"]) >= 1
        assert len(ov["catalog_categories"]) >= 1
        assert len(ov["job_skill_distribution"]) >= 1
        assert ov["model_comparison"]["total_models"] == 6
        curves = ov["rl_benchmark"].get("learning_curves", {})
        assert set(curves.keys()) == {"linucb", "thompson_sampling", "neural_bandit", "baseline_bge_m3"}
        assert len(ov["rl_recent_feedback"]) == 1
    finally:
        client.post("/api/v1/rl/reset")


def test_admin_delete_registered_user_and_protect_demo():
    client = TestClient(api.app)

    # Akun demo tidak boleh terhapus
    del_demo = client.delete("/api/v1/admin/users/user_1")
    assert del_demo.status_code == 404

    uname = "__pytest_admin_del__"
    backup = DEFAULT_USERS_STORE.read_text(encoding="utf-8") if DEFAULT_USERS_STORE.exists() else None
    try:
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "name": "User Untuk Hapus",
                "username": uname,
                "password": "password123",
                "job_role_id": "ROLE_286",
                "skills": [{"competency_id": "C028", "mastered": True}],
            },
        )
        assert reg.status_code == 201
        uid = reg.json()["user"]["id"]

        del_reg = client.delete(f"/api/v1/admin/users/{uid}")
        assert del_reg.status_code == 200
        assert del_reg.json()["deleted_user_id"] == uid
    finally:
        if backup is not None:
            DEFAULT_USERS_STORE.write_text(backup, encoding="utf-8")
        elif DEFAULT_USERS_STORE.exists():
            data = json.loads(DEFAULT_USERS_STORE.read_text(encoding="utf-8"))
            data.get("users", {}).pop(uname, None)
            if not data.get("users"):
                DEFAULT_USERS_STORE.unlink()
            else:
                DEFAULT_USERS_STORE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
