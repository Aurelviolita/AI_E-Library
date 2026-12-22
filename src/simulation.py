"""Profil bawaan & titik masuk rekomendasi personal adaptif untuk seluruh akun.

Keempat profil bawaan hanya berfungsi sebagai data awal akun pegawai (tanpa hardcode
user ID, daftar buku tetap, focus_gap_level, ataupun kuota 6:4). Seluruh akun—baik
bawaan maupun akun baru hasil registrasi—diproses oleh mesin yang sama di
`src/learning_planner.py` (BGE-M3 + BGE Reranker v2 M3 + Adaptive Learning Planner).
"""
from __future__ import annotations

from typing import Any, Callable

from src.job_roles import (
    get_profile_override,
    get_registered_simulation_profile,
    load_job_roles,
)
from src.learning_planner import plan_adaptive_recommendations

SIMULATION_PROFILES: list[dict[str, Any]] = [
    {
        "id": "user_1",
        "name": "Raka Pratama",
        "job_role_id": "ROLE_286",
        "current_role": "Staf Manajemen Aset",
        "unit_kerja": "Kedeputian Bidang Sumber Daya Sarana dan Umum",
        "direktorat": "Direktorat Sumber Daya Manusia Dan Umum",
        "target_role": "Analis Manajemen Aset Pratama",
        "target_role_id": "ROLE_280",
        "development_goal": "promotion",
        "scenario_type": "single_gap",
        "career_mode": "single_step",
        "scenario_badge": "Single Gap · Procurement",
        "scenario_title": "Kenaikan Jabatan (Single Gap Level 1)",
        "top_gap_summary": "Target kenaikan jabatan ke Analis Manajemen Aset Pratama dengan 1 gap aktif pada Procurement (aktual 2/5, target 3/5).",
        "narrative": "Raka Pratama (Staf Manajemen Aset) menargetkan kenaikan jabatan ke Analis Manajemen Aset Pratama. Legal Drafting (2/2) dan Inventory Management (3/3) sudah terpenuhi, sedangkan Procurement memiliki gap 1 level (aktual 2/5 menuju target 3/5).",
        "assessments": [
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "current_level": 2.0,
                "required_level": 3.0,
                "importance": 4.0,
                "assessment_status": "assessed",
                "status": "gap",
                "gap": 1.0,
                "priority_label": "Gap 1",
                "notes": "Standar Analis Manajemen Aset Pratama membutuhkan Procurement level 3 (aktual level 2).",
            },
            {
                "competency_id": "C028",
                "competency_name": "Legal Drafting",
                "current_level": 2.0,
                "required_level": 2.0,
                "importance": 3.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Sudah memenuhi standar Analis Manajemen Aset Pratama (level 2/2).",
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Sudah memenuhi standar Analis Manajemen Aset Pratama (level 3/3).",
            },
        ],
    },
    {
        "id": "user_2",
        "name": "Siti Rahmawati",
        "job_role_id": "ROLE_012",
        "current_role": "Staf Komunikasi Publik dan Hubungan Masyarakat",
        "unit_kerja": "Kedeputian Bidang Komunikasi Organisasi",
        "direktorat": "Direktorat Utama",
        "target_role": "Analis Komunikasi Publik dan Hubungan Masyarakat Muda",
        "target_role_id": "ROLE_006",
        "development_goal": "promotion",
        "scenario_type": "multi_gap",
        "career_mode": "full_roadmap",
        "scenario_badge": "Multi Gap · 3 Kompetensi",
        "scenario_title": "Kenaikan Jabatan (Multiple Gap 3, 2, dan 1)",
        "top_gap_summary": "Memiliki 3 gap simultan: Negotiation Skill (gap 3), Public Relations (gap 2), dan Event Management (gap 1). Rekomendasi mencakup seluruh gap secara adaptif.",
        "narrative": "Siti Rahmawati (Staf Komunikasi Publik dan Hubungan Masyarakat) menargetkan kenaikan jabatan dengan gap level 3, 2, dan 1 secara bersamaan. AI mendistribusikan rekomendasi buku secara proporsional ke seluruh gap aktif.",
        "assessments": [
            {
                "competency_id": "C037",
                "competency_name": "Negotiation Skill",
                "current_level": 1.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "gap",
                "gap": 3.0,
                "priority_label": "Prioritas Tinggi (Gap 3)",
                "notes": "Negosiasi lintas pemangku kepentingan pada level strategis (aktual 1 dari target 4).",
            },
            {
                "competency_id": "C038",
                "competency_name": "Public Relations",
                "current_level": 2.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "gap",
                "gap": 2.0,
                "priority_label": "Prioritas Menengah (Gap 2)",
                "notes": "Pengelolaan komunikasi publik dan citra korporat (aktual 2 dari target 4).",
            },
            {
                "competency_id": "C039",
                "competency_name": "Event Management",
                "current_level": 3.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "gap",
                "gap": 1.0,
                "priority_label": "Gap 1",
                "notes": "Manajemen agenda resmi dan acara eksternal organisasi (aktual 3 dari target 4).",
            },
        ],
    },
    {
        "id": "user_3",
        "name": "Hendra Wijaya",
        "job_role_id": "ROLE_276",
        "current_role": "Asisten Deputi Manajemen Aset dan Rumah Tangga",
        "unit_kerja": "Kedeputian Bidang Sumber Daya Sarana dan Umum",
        "direktorat": "Direktorat Sumber Daya Manusia Dan Umum",
        "target_role": "Asisten Deputi Manajemen Aset dan Rumah Tangga",
        "target_role_id": "ROLE_276",
        "development_goal": "enrichment",
        "scenario_type": "zero_gap",
        "career_mode": "enrichment",
        "scenario_badge": "Terpenuhi · Pengayaan Adaptif",
        "scenario_title": "Zero Gap (Pengayaan Kompetensi Inti & Strategis)",
        "top_gap_summary": "Seluruh kompetensi Asisten Deputi Manajemen Aset dan Rumah Tangga telah terpenuhi. Rekomendasi disusun sebagai pengayaan inti dan strategis secara adaptif.",
        "narrative": "Hendra Wijaya telah memenuhi seluruh standar jabatannya (Legal Drafting 3/3, Procurement 4/4, Inventory Management 4/4). AI menyusun bacaan pengayaan inti dan strategis secara adaptif berdasarkan relevansi reranker dan kedalaman penguasaan.",
        "assessments": [
            {
                "competency_id": "C028",
                "competency_name": "Legal Drafting",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Penyusunan naskah hukum dan kontrak pengelolaan aset telah memenuhi target level 3.",
            },
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Pengelolaan proses pengadaan barang dan jasa strategis telah memenuhi target level 4.",
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Tata kelola inventaris dan manajemen aset organisasi telah memenuhi target level 4.",
            },
        ],
    },
    {
        "id": "user_4",
        "name": "Nabila Putri",
        "job_role_id": "ROLE_327",
        "current_role": "Asisten Deputi Perencanaan dan Tata Kelola Data",
        "unit_kerja": "Kedeputian Bidang Manajemen Data dan Informasi",
        "direktorat": "Direktorat Teknologi Informasi",
        "target_role": "Deputi Direksi Bidang Tata Kelola, Risiko, dan Kepatuhan Internal",
        "target_role_id": "ROLE_173",
        "default_target_role_id": "ROLE_173",
        "development_goal": "mutation",
        "scenario_type": "multi_gap",
        "career_mode": "cross_role",
        "scenario_badge": "Mutasi Jabatan",
        "scenario_title": "Mutasi ke Jabatan Lain",
        "top_gap_summary": "Seluruh kompetensi jabatan saat ini telah terpenuhi. Sistem membandingkan kompetensi aktual terhadap standar jabatan tujuan mutasi.",
        "narrative": "Nabila Putri telah menguasai seluruh kompetensi Asisten Deputi Perencanaan dan Tata Kelola Data (Database Design 4/4, Data Management 4/4, Data Analytics 4/4, Data Visualization 4/4) dan memilih mutasi ke jabatan lain.",
        "assessments": [
            {
                "competency_id": "C056",
                "competency_name": "Database Design and Development",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Perancangan dan pengembangan basis data telah memenuhi standar Asisten Deputi (level 4/4).",
            },
            {
                "competency_id": "C065",
                "competency_name": "Data Management",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Tata kelola data dan arsitektur data telah memenuhi standar Asisten Deputi (level 4/4).",
            },
            {
                "competency_id": "C066",
                "competency_name": "Data Analytics",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Penguasaan analisis data strategis telah memenuhi standar Asisten Deputi (level 4/4).",
            },
            {
                "competency_id": "C067",
                "competency_name": "Data Visualization",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 4.0,
                "assessment_status": "assessed",
                "status": "met",
                "gap": 0.0,
                "priority_label": "Terpenuhi",
                "notes": "Kemampuan visualisasi data eksekutif telah sesuai standar Asisten Deputi (level 4/4).",
            },
        ],
    },
]


def get_simulation_profile(user_id: str) -> dict[str, Any] | None:
    """Mengambil profil pegawai berdasarkan id (termasuk pembaruan profil tersimpan)."""
    for p in SIMULATION_PROFILES:
        if p["id"] == user_id:
            override = get_profile_override(user_id)
            return {**p, **override} if override else dict(p)
    return get_registered_simulation_profile(user_id)


def run_simulation_recommendation(
    user_id: str,
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    names: dict[str, str],
    *,
    top_k: int = 10,
    retrieval_mode: str = "reranker",
    target_role_id: str | None = None,
    development_goal: str | None = None,
) -> dict[str, Any]:
    """Menjalankan rekomendasi personal adaptif untuk akun apa pun tanpa hardcoding skenario."""
    profile = get_simulation_profile(user_id)
    if not profile:
        raise ValueError(f"Profil pegawai tidak ditemukan: {user_id}")

    roles = load_job_roles()
    return plan_adaptive_recommendations(
        profile=profile,
        roles=roles,
        names=names,
        fetch_books=fetch_books,
        development_goal=development_goal,
        target_role_id=target_role_id,
        top_k=top_k,
        retrieval_mode=retrieval_mode,
    )
