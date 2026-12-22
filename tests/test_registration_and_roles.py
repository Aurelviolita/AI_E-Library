"""Uji endpoint kamus 490 jabatan BPJS Kesehatan, registrasi, login, dan 4 skenario adaptif."""
from __future__ import annotations

import json
from pathlib import Path
import sys

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import api
from src.job_roles import (
    DEFAULT_USERS_STORE,
    DuplicateUsernameError,
    load_job_roles,
    register_user_account,
)


def test_job_roles_json_loaded():
    roles = load_job_roles()
    assert len(roles) >= 490
    ds_pratama = next((r for r in roles if r["jabatan"] == "Data Scientist Specialist Pratama"), None)
    assert ds_pratama is not None
    skill_ids = {s["competency_id"] for s in ds_pratama["skills"]}
    assert {"C056", "C065", "C066", "C067"}.issubset(skill_ids)


def test_register_user_account_gap_calculation(tmp_path):
    store = tmp_path / "registered_users.json"
    auth_user, profile = register_user_account(
        name="Tester Satu",
        username="tester_satu",
        password="secret",
        job_role_id="ROLE_373",
        skill_selections=[
            {"competency_id": "C056", "current_level": 3, "assessment_status": "assessed"},
            {"competency_id": "C065", "current_level": 3, "assessment_status": "assessed"},
            {"competency_id": "C066", "current_level": 1, "assessment_status": "assessed"},
            {"competency_id": "C067", "current_level": 3, "assessment_status": "assessed"},
        ],
        reserved_usernames={"user1", "user4"},
        store_path=store,
    )
    assert auth_user["current_role"] == "Data Scientist Specialist Pratama"
    assert profile["scenario_type"] == "single_gap"
    gaps = [a for a in profile["assessments"] if a["gap"] is not None and a["gap"] > 0]
    assert len(gaps) == 1
    assert gaps[0]["competency_id"] == "C066"
    assert gaps[0]["gap"] == 2.0

    # Kompetensi tanpa nilai asesmen TIDAK dianggap level 0
    _, prof_unassessed = register_user_account(
        name="Tester Unassessed",
        username="tester_unassessed",
        password="secret",
        job_role_id="ROLE_373",
        skill_selections=[{"competency_id": "C056", "current_level": 3, "assessment_status": "assessed"}],
        reserved_usernames={"user1", "user4"},
        store_path=store,
    )
    unassessed = [a for a in prof_unassessed["assessments"] if a["assessment_status"] == "unassessed"]
    assert len(unassessed) == 3
    assert all(a["current_level"] is None and a["gap"] is None for a in unassessed)

    # Duplicate username rejected
    try:
        register_user_account(
            name="Tester Ulang",
            username="tester_satu",
            password="secret",
            job_role_id="ROLE_373",
            skill_selections=[],
            reserved_usernames={"user1", "user4"},
            store_path=store,
        )
        assert False, "Harusnya menolak username ganda"
    except DuplicateUsernameError:
        pass


def test_api_register_login_and_recommend_cleanup():
    client = TestClient(api.app)

    roles_res = client.get("/api/v1/job-roles?q=Data%20Scientist")
    assert roles_res.status_code == 200
    assert roles_res.json()["total_roles"] >= 3

    demo_roles = set()
    for demo in (
        "raka.pratama@gmail.com",
        "siti.rahmawati@gmail.com",
        "hendra.wijaya@gmail.com",
        "nabila.putri@gmail.com",
    ):
        r_login = client.post("/api/v1/auth/login", json={"username": demo, "password": "password"})
        assert r_login.status_code == 200
        u = r_login.json()["user"]
        assert u["username"] == demo
        demo_roles.add(u["current_role"])
        r_sim = client.get(f"/api/v1/simulation/recommend/{u['id']}?top_k=4")
        assert r_sim.status_code == 200
        assert len(r_sim.json()["books"]) >= 1
    assert len(demo_roles) == 4

    uname = "__pytest_temp_user__"
    backup = DEFAULT_USERS_STORE.read_text(encoding="utf-8") if DEFAULT_USERS_STORE.exists() else None
    try:
        reg_res = client.post(
            "/api/v1/auth/register",
            json={
                "name": "Pytest Candidate",
                "username": uname,
                "password": "password123",
                "job_role_id": "ROLE_373",
                "development_goal": "enrichment",
                "skills": [
                    {"competency_id": "C056", "current_level": 3, "assessment_status": "assessed"},
                    {"competency_id": "C065", "current_level": 1, "assessment_status": "assessed"},
                    {"competency_id": "C066", "current_level": 3, "assessment_status": "assessed"},
                    {"competency_id": "C067", "current_level": 3, "assessment_status": "assessed"},
                ],
            },
        )
        assert reg_res.status_code == 201
        reg_body = reg_res.json()
        reg_user_id = reg_body["user"]["id"]
        assert reg_body["user"]["scenario_type"] == "single_gap"

        login_res = client.post("/api/v1/auth/login", json={"username": uname, "password": "password123"})
        assert login_res.status_code == 200
        assert login_res.json()["user"]["id"] == reg_user_id

        bad_pass = client.post("/api/v1/auth/login", json={"username": uname, "password": "wrong"})
        assert bad_pass.status_code == 401

        rec_res = client.get(f"/api/v1/simulation/recommend/{reg_user_id}?top_k=4")
        assert rec_res.status_code == 200
        rec_body = rec_res.json()
        assert rec_body["gap_count"] == 1
        assert rec_body["gaps"][0]["competency_id"] == "C065"
        assert len(rec_body["books"]) >= 1

        match_res = client.post("/api/v1/job-roles/match", json={"skill_ids": ["C028", "C054"], "top_k": 3})
        assert match_res.status_code == 200
        matches = match_res.json()["matches"]
        assert len(matches) >= 1
        assert any("C053" in [s["competency_id"] for s in m["missing_skills"]] for m in matches)

        no_role_res = client.post(
            "/api/v1/auth/register",
            json={
                "name": "Mandiri Tester",
                "username": "__pytest_no_role__",
                "password": "password123",
                "job_role_id": "CUSTOM_NO_ROLE",
                "skills": [
                    {"competency_id": "C028", "current_level": 3, "required_level": 3, "assessment_status": "assessed"},
                    {"competency_id": "C053", "current_level": 1, "required_level": 3, "assessment_status": "assessed"},
                ],
            },
        )
        assert no_role_res.status_code == 201
        nr_user = no_role_res.json()["user"]
        assert "Tanpa Jabatan" in nr_user["current_role"]
        nr_rec = client.get(f"/api/v1/simulation/recommend/{nr_user['id']}?top_k=3")
        assert nr_rec.status_code == 200
        assert nr_rec.json()["gaps"][0]["competency_id"] == "C053"
    finally:
        if backup is not None:
            DEFAULT_USERS_STORE.write_text(backup, encoding="utf-8")
        elif DEFAULT_USERS_STORE.exists():
            data = json.loads(DEFAULT_USERS_STORE.read_text(encoding="utf-8"))
            data.get("users", {}).pop(uname, None)
            data.get("users", {}).pop("__pytest_no_role__", None)
            if not data.get("users"):
                DEFAULT_USERS_STORE.unlink()
            else:
                DEFAULT_USERS_STORE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def test_four_user_ten_book_scenarios():
    client = TestClient(api.app)

    # Case 1 (Single Gap level 1): 10 buku unik pada C053 Procurement
    r1 = client.get("/api/v1/simulation/recommend/user_1")
    assert r1.status_code == 200
    b1 = r1.json()
    assert b1["detected_case"] == "single_gap"
    assert b1["gap_count"] == 1
    assert len(b1["books"]) == 10
    assert {bk["target_competency_id"] for bk in b1["books"]} == {"C053"}

    # Case 2 (Multiple Gap 3, 2, 1): SELURUH 3 gap aktif tercakup bersamaan secara adaptif!
    r2 = client.get("/api/v1/simulation/recommend/user_2")
    assert r2.status_code == 200
    b2 = r2.json()
    assert b2["detected_case"] == "multi_gap"
    assert b2["gap_count"] == 3
    assert len(b2["books"]) == 10
    assert {bk["target_competency_id"] for bk in b2["books"]} == {"C037", "C038", "C039"}

    # Case 3 (Zero Gap): Pengayaan inti & strategis adaptif tanpa kuota tetap 6:4
    r3 = client.get("/api/v1/simulation/recommend/user_3")
    assert r3.status_code == 200
    b3 = r3.json()
    assert b3["detected_case"] == "zero_gap"
    assert b3["gap_count"] == 0
    assert len(b3["books"]) == 10
    core_count = sum(1 for bk in b3["books"] if bk.get("enrichment_group") == "Pengayaan Inti")
    strat_count = sum(1 for bk in b3["books"] if bk.get("enrichment_group") == "Pengayaan Strategis")
    assert core_count >= 1 and strat_count >= 1 and (core_count + strat_count == 10)

    # Case 4 (Mutasi Jabatan): 10 buku & pergantian jabatan tujuan memperbarui rekomendasi
    r4 = client.get("/api/v1/simulation/recommend/user_4")
    assert r4.status_code == 200
    b4 = r4.json()
    assert b4["detected_case"] == "mutation"
    assert b4["target_role_detail"]["role_id"] == "ROLE_173"
    assert len(b4["books"]) == 10
    assert {bk["target_competency_id"] for bk in b4["books"]}.issubset({"C022", "C023", "C024"})

    r4_alt = client.get("/api/v1/simulation/recommend/user_4?target_role_id=ROLE_204")
    assert r4_alt.status_code == 200
    b4_alt = r4_alt.json()
    assert b4_alt["target_role_detail"]["role_id"] == "ROLE_204"
    assert len(b4_alt["books"]) == 10
    assert {bk["target_competency_id"] for bk in b4_alt["books"]}.issubset({"C016", "C017", "C019"})
