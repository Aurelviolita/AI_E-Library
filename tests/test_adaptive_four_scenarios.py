"""Pengujian menyeluruh 4 skenario wajib BPJS Kesehatan menggunakan akun baru dinamis.

Memverifikasi:
1. Case 1 (Single Gap level 1) pada akun baru.
2. Case 2 (Multiple Gap 3, 2, dan 1) pada akun baru: SELURUH gap aktif mendapatkan buku secara bersamaan & adaptif.
3. Case 3 (Zero Gap) pada akun baru: pengayaan inti & strategis adaptif tanpa kuota tetap 6:4.
4. Case 4 (Mutasi Jabatan) pada akun baru: perbandingan kompetensi aktual vs standar jabatan baru,
   kompetensi belum diasesmen tidak otomatis dianggap level 0, dan pergantian jabatan memperbarui rekomendasi.
5. Tidak ada duplikat buku & seluruh buku berasal dari katalog resmi.
6. Pipeline BGE-M3 + BGE Reranker v2 M3 aktif, serta CRUD Profil, Aktivitas, dan Admin berjalan penuh.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import api
from src.activity_store import DEFAULT_ACTIVITY_PATH
from src.catalog_store import DEFAULT_CUSTOM_CATALOG_PATH
from src.job_roles import DEFAULT_CUSTOM_ROLES_PATH, DEFAULT_PROFILE_OVERRIDES, DEFAULT_USERS_STORE


def _catalog_id_set() -> set[str]:
    assert api.recommender.catalog is not None
    return set(api.recommender.catalog["book_id"].astype(str).tolist())


def _backup_file(path: Path) -> str | None:
    return path.read_text(encoding="utf-8") if path.exists() else None


def _restore_file(path: Path, backup: str | None) -> None:
    if backup is not None:
        path.write_text(backup, encoding="utf-8")
    elif path.exists():
        path.unlink()


def test_four_mandatory_scenarios_with_new_accounts():
    client = TestClient(api.app)
    catalog_ids = _catalog_id_set()

    users_bak = _backup_file(DEFAULT_USERS_STORE)
    act_bak = _backup_file(DEFAULT_ACTIVITY_PATH)
    ov_bak = _backup_file(DEFAULT_PROFILE_OVERRIDES)

    try:
        # =====================================================================
        # CASE 1: SINGLE GAP (1 kompetensi gap level 1) menggunakan akun baru
        # Jabatan target: ROLE_280 (Analis Manajemen Aset Pratama):
        #   C028 Legal Drafting (req 2), C053 Procurement (req 3), C054 Inventory Management (req 3)
        # Pegawai: C028=2, C054=3, C053=2 -> tepat 1 gap level 1 pada C053
        # =====================================================================
        r_c1 = client.post(
            "/api/v1/auth/register",
            json={
                "name": "Pegawai Uji Case 1",
                "username": "uji_case1@bpjs.test",
                "password": "password123",
                "job_role_id": "ROLE_286",
                "development_goal": "promotion",
                "target_role_id": "ROLE_280",
                "skills": [
                    {"competency_id": "C028", "current_level": 2, "assessment_status": "assessed"},
                    {"competency_id": "C053", "current_level": 2, "assessment_status": "assessed"},
                    {"competency_id": "C054", "current_level": 3, "assessment_status": "assessed"},
                ],
            },
        )
        assert r_c1.status_code == 201
        uid1 = r_c1.json()["user"]["id"]

        rec1 = client.get(f"/api/v1/recommendations/personal/{uid1}?top_k=10").json()
        assert rec1["detected_case"] == "single_gap"
        assert rec1["gap_count"] == 1
        assert rec1["gaps"][0]["competency_id"] == "C053"
        assert rec1["gaps"][0]["gap"] == 1.0
        assert len(rec1["books"]) == 10
        assert len({str(b["book_id"]) for b in rec1["books"]}) == 10  # tidak ada duplikat
        assert all(str(b["book_id"]) in catalog_ids for b in rec1["books"])  # dari katalog resmi
        assert all(b["target_competency_id"] == "C053" for b in rec1["books"])
        assert all(bool(b.get("reason")) for b in rec1["books"])
        assert rec1["ai_pipeline"]["stage_2_reranker"] == "BGE Reranker v2 M3"

        # =====================================================================
        # CASE 2: MULTIPLE GAP (gap level 3, 2, dan 1 sekaligus) pada akun baru
        # Target: ROLE_006 (Analis Komunikasi Publik Muda: C037=4, C038=4, C039=4)
        # Pegawai: C037=1 (gap 3), C038=2 (gap 2), C039=3 (gap 1)
        # =====================================================================
        r_c2 = client.post(
            "/api/v1/auth/register",
            json={
                "name": "Pegawai Uji Case 2",
                "username": "uji_case2@bpjs.test",
                "password": "password123",
                "job_role_id": "ROLE_012",
                "development_goal": "promotion",
                "target_role_id": "ROLE_006",
                "skills": [
                    {"competency_id": "C037", "current_level": 1, "assessment_status": "assessed"},
                    {"competency_id": "C038", "current_level": 2, "assessment_status": "assessed"},
                    {"competency_id": "C039", "current_level": 3, "assessment_status": "assessed"},
                ],
            },
        )
        assert r_c2.status_code == 201
        uid2 = r_c2.json()["user"]["id"]

        rec2 = client.get(f"/api/v1/recommendations/personal/{uid2}?top_k=10").json()
        assert rec2["detected_case"] == "multi_gap"
        assert rec2["gap_count"] == 3
        assert len(rec2["books"]) == 10
        assert len({str(b["book_id"]) for b in rec2["books"]}) == 10
        assert all(str(b["book_id"]) in catalog_ids for b in rec2["books"])

        # SELURUH gap aktif (3, 2, dan 1) WAJIB tercakup secara bersamaan!
        covered_cids = {b["target_competency_id"] for b in rec2["books"]}
        assert covered_cids == {"C037", "C038", "C039"}
        counts = {cid: sum(1 for b in rec2["books"] if b["target_competency_id"] == cid) for cid in covered_cids}
        assert counts["C037"] >= counts["C038"] >= counts["C039"] >= 1

        # =====================================================================
        # CASE 3: ZERO GAP -> pengayaan inti & strategis adaptif (tanpa kuota tetap 6:4)
        # Jabatan: ROLE_276 (C028=3, C053=4, C054=4) — semua terpenuhi
        # =====================================================================
        r_c3 = client.post(
            "/api/v1/auth/register",
            json={
                "name": "Pegawai Uji Case 3",
                "username": "uji_case3@bpjs.test",
                "password": "password123",
                "job_role_id": "ROLE_276",
                "development_goal": "enrichment",
                "skills": [
                    {"competency_id": "C028", "current_level": 3, "assessment_status": "assessed"},
                    {"competency_id": "C053", "current_level": 4, "assessment_status": "assessed"},
                    {"competency_id": "C054", "current_level": 4, "assessment_status": "assessed"},
                ],
            },
        )
        assert r_c3.status_code == 201
        uid3 = r_c3.json()["user"]["id"]

        rec3 = client.get(f"/api/v1/recommendations/personal/{uid3}?top_k=10").json()
        assert rec3["detected_case"] == "zero_gap"
        assert rec3["gap_count"] == 0
        assert rec3["is_upskilling"] is True
        assert len(rec3["books"]) == 10
        assert len({str(b["book_id"]) for b in rec3["books"]}) == 10
        assert all(str(b["book_id"]) in catalog_ids for b in rec3["books"])
        groups3 = {b.get("enrichment_group") for b in rec3["books"]}
        assert "Pengayaan Inti" in groups3
        assert "Pengayaan Strategis" in groups3

        # =====================================================================
        # CASE 4: MUTASI JABATAN + KOMPETENSI BELUM DIASESMEN != LEVEL 0
        # Pegawai sudah memenuhi seluruh standar jabatan saat ini (ROLE_327: C056/C065/C066/C067 = 4/4)
        # Lalu memilih mutasi ke ROLE_173, dan berpindah ke ROLE_204 -> rekomendasi harus berubah!
        # =====================================================================
        r_c4 = client.post(
            "/api/v1/auth/register",
            json={
                "name": "Pegawai Uji Case 4",
                "username": "uji_case4@bpjs.test",
                "password": "password123",
                "job_role_id": "ROLE_327",
                "development_goal": "mutation",
                "target_role_id": "ROLE_173",
                "skills": [
                    {"competency_id": "C056", "current_level": 4, "assessment_status": "assessed"},
                    {"competency_id": "C065", "current_level": 4, "assessment_status": "assessed"},
                    {"competency_id": "C066", "current_level": 4, "assessment_status": "assessed"},
                    {"competency_id": "C067", "current_level": 4, "assessment_status": "assessed"},
                ],
            },
        )
        assert r_c4.status_code == 201
        uid4 = r_c4.json()["user"]["id"]

        rec4_a = client.get(f"/api/v1/recommendations/personal/{uid4}?development_goal=mutation&target_role_id=ROLE_173&top_k=10").json()
        assert rec4_a["detected_case"] == "mutation"
        assert rec4_a["target_role_detail"]["role_id"] == "ROLE_173"
        assert len(rec4_a["books"]) == 10
        assert len({str(b["book_id"]) for b in rec4_a["books"]}) == 10
        # Kompetensi baru jabatan tujuan yang belum pernah diasesmen WAJIB current_level=None (BUKAN 0!)
        unassessed_items = [a for a in rec4_a["target_assessments"] if a["assessment_status"] == "unassessed"]
        assert len(unassessed_items) >= 1
        assert all(a["current_level"] is None and a["gap"] is None for a in unassessed_items)

        # Ganti jabatan tujuan ke ROLE_204 -> rekomendasi harus otomatis berubah!
        rec4_b = client.get(f"/api/v1/recommendations/personal/{uid4}?development_goal=mutation&target_role_id=ROLE_204&top_k=10").json()
        assert rec4_b["target_role_detail"]["role_id"] == "ROLE_204"
        ids_a = [str(b["book_id"]) for b in rec4_a["books"]]
        ids_b = [str(b["book_id"]) for b in rec4_b["books"]]
        assert ids_a != ids_b

        # =====================================================================
        # PEMBARUAN PROFIL KOMPETENSI & RIWAYAT AKTIVITAS
        # Ubah C053 milik uid1 dari 2 menjadi 3 -> berubah dari Single Gap menjadi Zero Gap!
        # =====================================================================
        upd = client.put(
            f"/api/v1/profile/{uid1}",
            json={
                "development_goal": "enrichment",
                "assessments": [
                    {"competency_id": "C028", "current_level": 2, "assessment_status": "assessed"},
                    {"competency_id": "C053", "current_level": 3, "assessment_status": "assessed"},
                    {"competency_id": "C054", "current_level": 3, "assessment_status": "assessed"},
                ],
            },
        )
        assert upd.status_code == 200
        rec1_after = client.get(f"/api/v1/recommendations/personal/{uid1}?top_k=10").json()
        assert rec1_after["detected_case"] == "zero_gap"
        assert rec1_after["gap_count"] == 0

        # Catat dan cek riwayat aktivitas
        act_post = client.post(
            f"/api/v1/activity/{uid1}",
            json={"event_type": "read_book", "title": "Membaca Buku Uji", "book_id": str(rec1["books"][0]["book_id"])},
        )
        assert act_post.status_code == 201
        act_list = client.get(f"/api/v1/activity/{uid1}").json()["activities"]
        assert len(act_list) >= 2
    finally:
        _restore_file(DEFAULT_USERS_STORE, users_bak)
        _restore_file(DEFAULT_ACTIVITY_PATH, act_bak)
        _restore_file(DEFAULT_PROFILE_OVERRIDES, ov_bak)


def test_admin_crud_roles_and_catalog():
    client = TestClient(api.app)
    roles_bak = _backup_file(DEFAULT_CUSTOM_ROLES_PATH)
    cat_bak = _backup_file(DEFAULT_CUSTOM_CATALOG_PATH)
    try:
        # 1. Tambah & hapus jabatan baru oleh Admin
        r_role = client.post(
            "/api/v1/admin/job-roles",
            json={
                "jabatan": "Analis AI Uji",
                "unit_kerja": "Unit Uji",
                "direktorat": "Direktorat TI",
                "pangkat": "Manager",
                "skills": [{"competency_id": "C066", "required_level": 4, "importance": 5}],
            },
        )
        assert r_role.status_code == 201
        rid = r_role.json()["role"]["role_id"]
        assert client.delete(f"/api/v1/admin/job-roles/{rid}").status_code == 200

        # 2. Tambah, cari, dan hapus buku katalog oleh Admin
        r_book = client.post(
            "/api/v1/admin/catalog",
            json={
                "judul": "Panduan Uji Manajemen Risiko BPJS",
                "author": "Tim Penguji",
                "tahun": "2026",
                "kategori_buku": "Manajemen Risiko",
                "abstrak": "Ringkasan uji manajemen risiko operasional dan tata kelola.",
                "competencies": ["C023"],
            },
        )
        assert r_book.status_code == 201
        bid = r_book.json()["book"]["book_id"]

        search_res = client.get("/api/v1/catalog?q=Panduan%20Uji%20Manajemen%20Risiko%20BPJS")
        assert search_res.status_code == 200
        assert any(b["book_id"] == bid for b in search_res.json()["books"])

        assert client.delete(f"/api/v1/admin/catalog/{bid}").status_code == 200
    finally:
        _restore_file(DEFAULT_CUSTOM_ROLES_PATH, roles_bak)
        _restore_file(DEFAULT_CUSTOM_CATALOG_PATH, cat_bak)
