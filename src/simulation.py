"""Simulasi AI e-Library: Sistem Rekomendasi Berbasis Competency Gap.

Menyediakan data tetap 3 profil karyawan untuk demonstrasi:
1. User 1: 1 Competency Gap (Junior Data Scientist -> Pratama Data Scientist)
2. User 2: 3 Competency Gap dengan prioritas 3, 2, 1 (Junior Data Analyst -> Pratama Data Scientist)
3. User 3: 0 Gap / Upskilling Materi Lanjutan (Pratama Data Scientist)
"""
from __future__ import annotations
from typing import Any, Callable
from src.personalized_learning import calculate_gaps, merge_learning_recommendations
from src.job_roles import get_registered_simulation_profile

SIMULATION_PROFILES: list[dict[str, Any]] = [
    {
        "id": "user_1",
        "name": "User 1",
        "current_role": "Staf Manajemen Aset",
        "target_role": "Standar Staf Manajemen Aset (BPJS Kesehatan)",
        "scenario_type": "single_gap",
        "scenario_badge": "1 Gap · Procurement",
        "scenario_title": "Satu Competency Gap (Procurement — Staf Manajemen Aset)",
        "top_gap_summary": "Kesenjangan Utama Anda: Procurement (Gap 2) — Standar target jabatan Staf Manajemen Aset adalah level 2.",
        "narrative": "Staf Manajemen Aset sudah menguasai Legal Drafting (level 1/1) dan Inventory Management (level 2/2), namun belum menguasai Procurement (aktual 0 dari target 2, Gap = 2). Sistem merekomendasikan buku pengadaan (Procurement) berbasis BGE-M3.",
        "assessments": [
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "current_level": 0.0,
                "required_level": 2.0,
                "importance": 3.0,
                "gap": 2.0,
                "priority_label": "Perlu (Important · Gap 2)",
                "notes": "Standar jabatan Staf Manajemen Aset membutuhkan penguasaan Procurement level 2."
            },
            {
                "competency_id": "C028",
                "competency_name": "Legal Drafting",
                "current_level": 1.0,
                "required_level": 1.0,
                "importance": 3.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
                "notes": "Sudah dikuasai sesuai standar Staf Manajemen Aset (level 1)."
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "current_level": 2.0,
                "required_level": 2.0,
                "importance": 3.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
                "notes": "Sudah dikuasai sesuai standar Staf Manajemen Aset (level 2)."
            }
        ]
    },
    {
        "id": "user_2",
        "name": "User 2",
        "current_role": "Asisten Deputi Komunikasi Publik dan Hubungan Masyarakat",
        "target_role": "Standar Asisten Deputi Komunikasi Publik (BPJS Kesehatan)",
        "scenario_type": "multi_gap",
        "scenario_badge": "3 Gaps · Komunikasi Publik",
        "scenario_title": "Tiga Competency Gap Mutlak (Multi-Gap Berbobot)",
        "top_gap_summary": "Gap tertinggi Anda: Negotiation Skill (Gap 3) — Disusul Public Relations (Gap 2) dan Event Management (Gap 1).",
        "narrative": "Asisten Deputi Komunikasi Publik dan Hubungan Masyarakat memiliki 3 kompetensi wajib berstatus Mutlak (target 4): Negotiation Skill (Gap 3), Public Relations (Gap 2), dan Event Management (Gap 1). Sistem mengurutkan rekomendasi sesuai bobot gap terbesar.",
        "assessments": [
            {
                "competency_id": "C037",
                "competency_name": "Negotiation Skill",
                "current_level": 1.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 3.0,
                "priority_label": "Mutlak (Essensial · Gap 3)",
                "notes": "Kemampuan negosiasi lintas pemangku kepentingan pada level strategis (target 4)."
            },
            {
                "competency_id": "C038",
                "competency_name": "Public Relations",
                "current_level": 2.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 2.0,
                "priority_label": "Mutlak (Essensial · Gap 2)",
                "notes": "Pengelolaan komunikasi publik dan citra korporat BPJS Kesehatan (target 4)."
            },
            {
                "competency_id": "C039",
                "competency_name": "Event Management",
                "current_level": 3.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 1.0,
                "priority_label": "Mutlak (Essensial · Gap 1)",
                "notes": "Penyempurnaan manajemen agenda resmi dan acara eksternal organisasi (target 4)."
            }
        ]
    },
    {
        "id": "user_3",
        "name": "User 3",
        "current_role": "Kepala Bagian Rumah Tangga Corporate University",
        "target_role": "Standar Kepala Bagian Rumah Tangga Corpu (Pengayaan)",
        "scenario_type": "zero_gap",
        "scenario_badge": "0 Gap · Upskilling Corpu",
        "scenario_title": "Tidak Ada Gap (Pengayaan / Upskilling Jabatan)",
        "top_gap_summary": "Seluruh kompetensi Kepala Bagian Rumah Tangga Corporate University terpenuhi (Gap 0) — Program Aktif: Upskilling Financial Accounting, Procurement & Inventory Management.",
        "narrative": "Kepala Bagian Rumah Tangga Corporate University telah memenuhi seluruh standar kompetensi jabatannya (Financial Accounting, Procurement, Inventory Management masing-masing level 3/3, Gap = 0). Sistem merekomendasikan bacaan pengayaan lanjutan sesuai bidang tugasnya.",
        "assessments": [
            {
                "competency_id": "C034",
                "competency_name": "Financial Accounting",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Pelaporan dan pengendalian akuntansi operasional unit telah sesuai target level 3."
            },
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Pengelolaan proses pengadaan barang dan jasa Corporate University telah terpenuhi."
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Tata kelola inventaris dan sarana prasarana Corporate University telah memenuhi target."
            }
        ],
        "upskilling_tracks": [
            {
                "competency_id": "C034",
                "competency_name": "Financial Accounting",
                "topic": "Akuntansi Manajerial & Pengendalian Biaya Lanjutan",
                "description": "Pendalaman tata kelola laporan keuangan, audit biaya operasional, dan akuntabilitas anggaran unit."
            },
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "topic": "Strategi Pengadaan & Manajemen Rantai Pasok",
                "description": "Pengayaan strategi negosiasi vendor, efisiensi sourcing, dan kepatuhan pengadaan."
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "topic": "Optimalisasi Inventaris & Manajemen Aset",
                "description": "Pendalaman kontrol stok, efisiensi penyimpanan, dan siklus aset fasilitas pembelajaran."
            }
        ]
    },
    {
        "id": "user_4",
        "name": "User 4",
        "current_role": "Data Scientist Specialist Pratama",
        "target_role": "Standar Data Scientist Specialist Pratama (BPJS Kesehatan)",
        "scenario_type": "single_gap",
        "scenario_badge": "1 Gap · Fokus Data Management",
        "scenario_title": "Satu Competency Gap: Fondasi Data Management",
        "top_gap_summary": "Kesenjangan Utama: Data Management (Gap 3) — Seluruh kompetensi Data Science lainnya terpenuhi (Gap 0); sistem merekomendasikan bacaan terstruktur untuk tata kelola data.",
        "narrative": "Data Scientist Specialist Pratama telah memenuhi target Database Design and Development (3/3), Data Analytics (3/3), dan Data Visualization (2/2), namun Data Management masih bernilai 0 dari target 3 (Gap = 3). Sistem memilihkan buku terbaik untuk mulai menguasai Data Management.",
        "assessments": [
            {
                "competency_id": "C065",
                "competency_name": "Data Management",
                "current_level": 0.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 3.0,
                "priority_label": "Penting (Very Important · Gap 3)",
                "notes": "Memerlukan pemahaman komprehensif mulai dari data governance, master data, hingga arsitektur pengelolaan data."
            },
            {
                "competency_id": "C056",
                "competency_name": "Database Design and Development",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
                "notes": "Perancangan dan pengembangan basis data telah memenuhi standar Pratama (level 3)."
            },
            {
                "competency_id": "C066",
                "competency_name": "Data Analytics",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
                "notes": "Penguasaan analisis data statistik dan pemodelan telah memenuhi standar Pratama (level 3)."
            },
            {
                "competency_id": "C067",
                "competency_name": "Data Visualization",
                "current_level": 2.0,
                "required_level": 2.0,
                "importance": 3.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
                "notes": "Kemampuan visualisasi data dan pelaporan dashboard telah sesuai standar jabatan (level 2)."
            }
        ]
    }
]

def get_simulation_profile(user_id: str) -> dict[str, Any] | None:
    """Mengambil satu profil simulasi berdasarkan id (demo preset atau akun terdaftar)."""
    for p in SIMULATION_PROFILES:
        if p["id"] == user_id:
            return p
    return get_registered_simulation_profile(user_id)

def run_simulation_recommendation(
    user_id: str,
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    names: dict[str, str],
    *,
    top_k: int = 8,
    retrieval_mode: str = "dense"
) -> dict[str, Any]:
    """Menjalankan rekomendasi buku berbasis gap untuk simulasi profil yang dipilih."""
    profile = get_simulation_profile(user_id)
    if not profile:
        raise ValueError(f"Profil simulasi tidak ditemukan: {user_id}")

    scenario_type = profile["scenario_type"]

    # Skenario 1 & 2: Ada gap kompetensi
    if scenario_type in ("single_gap", "multi_gap"):
        raw_items = [
            {
                "competency_id": a["competency_id"],
                "current_level": a["current_level"],
                "required_level": a["required_level"],
                "importance": a["importance"]
            }
            for a in profile["assessments"]
        ]
        gaps = calculate_gaps(raw_items, names, scale_max=5.0)
        books = merge_learning_recommendations(gaps, fetch_books, top_k=top_k)

        # Perjelas alasan rekomendasi untuk masing-masing kompetensi
        for b in books:
            comp_id = b.get("target_competency_id", "")
            comp_name = names.get(comp_id, comp_id)
            if comp_id == "C057":
                comp_display = "Machine Learning (IT Software Dev)"
            elif comp_id == "C065":
                comp_display = "Data Management"
            else:
                comp_display = comp_name

            # Temukan gap info
            gap_item = next((g for g in gaps if g.competency_id == comp_id), None)
            if gap_item:
                if user_id == "user_4" and comp_id == "C065":
                    b["reason"] = (
                        f"Rekomendasi prioritas untuk mulai mempelajari Data Management: "
                        f"nilai aktual {gap_item.current_level:g} menuju target {gap_item.required_level:g} "
                        f"(selisih gap {gap_item.gap:g}, bobot prioritas {gap_item.priority:.2f}). "
                        f"Buku ini dipilih untuk membantu membangun pemahaman tata kelola data (data governance), arsitektur data, dan master data management dari dasar."
                    )
                else:
                    b["reason"] = (
                        f"Rekomendasi prioritas untuk menutup gap kompetensi {comp_display}: "
                        f"nilai aktual {gap_item.current_level:g} menuju target {gap_item.required_level:g} "
                        f"(selisih gap {gap_item.gap:g}, bobot prioritas {gap_item.priority:.2f})."
                    )
            b["target_competency_name"] = comp_display
            b["retrieval_mode"] = retrieval_mode
            if retrieval_mode == "hybrid":
                rrf_val = float(b.get('rrf_score') or 0.032)
                raw_sc = float(b.get('raw_score') or b.get('score') or 0.0)
                b["score_label"] = "Skor Hybrid RRF"
                b["score_detail"] = f"RRF Score: {rrf_val:.5f} | Cosine Semantik: {raw_sc:.3f}"
            else:
                raw_sc = float(b.get('raw_score') or b.get('score') or 0.0)
                b["score_label"] = "Skor BGE-M3 (Semantik)"
                b["score_detail"] = f"Cosine Similarity: {raw_sc:.3f} (Kemiripan semantik representasi profil)"

        return {
            "status": "success",
            "profile": profile,
            "scenario_type": scenario_type,
            "is_upskilling": False,
            "retrieval_mode": retrieval_mode,
            "gap_count": len(gaps),
            "top_gap_summary": profile.get("top_gap_summary", ""),
            "gaps": [
                {
                    "competency_id": g.competency_id,
                    "competency_name": "Machine Learning (IT Software Dev)" if g.competency_id == "C057" else g.competency_name,
                    "current_level": g.current_level,
                    "required_level": g.required_level,
                    "gap": g.gap,
                    "priority": g.priority
                }
                for g in gaps
            ],
            "books": books,
            "summary_note": f"Berhasil menghitung {len(gaps)} kesenjangan kompetensi dan merekomendasikan {len(books)} buku terkait."
        }

    # Skenario 3: Zero Gap (Upskilling & Materi Lanjutan)
    else:
        upskilling_tracks = profile.get("upskilling_tracks", [])
        all_books = []
        seen_bids = set()
        per_track = max(3, top_k // len(upskilling_tracks)) if upskilling_tracks else top_k

        for track in upskilling_tracks:
            cid = track["competency_id"]
            comp_name = track["competency_name"]
            topic_name = track.get("topic", comp_name)
            desc = track.get("description", "")
            fetched = fetch_books(cid, per_track + 2)
            for b in fetched:
                bid = str(b["book_id"])
                if bid not in seen_bids:
                    seen_bids.add(bid)
                    rec = dict(b)
                    rec["target_competency_id"] = cid
                    rec["target_competency_name"] = f"{comp_name}"
                    rec["topic_label"] = topic_name
                    rec["reason"] = (
                        f"Program Pengayaan Lanjutan (Upskilling): Seluruh standar kompetensi jabatan telah terpenuhi (Gap = 0). "
                        f"Buku ini direkomendasikan secara khusus untuk pendalaman topik lanjutan '{topic_name}': {desc}"
                    )
                    raw_sc = round(float(b.get("score", 0.6)), 4)
                    rec["raw_score"] = raw_sc
                    rec["cosine_similarity"] = raw_sc
                    rec["rrf_score"] = round(float(b.get("rrf_score", 0.0)), 5) if 'rrf_score' in b else None
                    rec["personalized_score"] = raw_sc
                    rec["retrieval_mode"] = retrieval_mode
                    if retrieval_mode == "hybrid":
                        rec["score_label"] = "Skor Hybrid RRF"
                        rec["score_detail"] = f"RRF: {rec.get('rrf_score', 0.032):.5f} | Cosine: {raw_sc:.3f}"
                    else:
                        rec["score_label"] = "Skor BGE-M3 (Semantik)"
                        rec["score_detail"] = f"Cosine Similarity: {raw_sc:.3f} (Kemiripan semantik materi)"
                    all_books.append(rec)

        # Urutkan berdasarkan skor
        if retrieval_mode == "hybrid":
            all_books.sort(key=lambda x: -float(x.get("rrf_score") or x.get("raw_score") or 0))
        else:
            all_books.sort(key=lambda x: -float(x.get("raw_score") or 0))

        selected_books = [{**b, "rank": idx} for idx, b in enumerate(all_books[:top_k], 1)]

        track_names = ", ".join(t["competency_name"] for t in upskilling_tracks) if upskilling_tracks else "Kompetensi Terkait"
        return {
            "status": "success",
            "profile": profile,
            "scenario_type": "zero_gap",
            "is_upskilling": True,
            "retrieval_mode": retrieval_mode,
            "gap_count": 0,
            "top_gap_summary": profile.get("top_gap_summary", ""),
            "gaps": [
                {
                    "competency_id": a["competency_id"],
                    "competency_name": a["competency_name"],
                    "current_level": a["current_level"],
                    "required_level": a["required_level"],
                    "gap": 0.0,
                    "priority": 0.0
                }
                for a in profile["assessments"]
            ],
            "books": selected_books,
            "summary_note": f"Semua standar kompetensi telah terpenuhi (Gap = 0). Menampilkan rekomendasi upskilling materi lanjutan {track_names}."
        }
