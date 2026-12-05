"""Simulasi AI e-Library: Sistem Rekomendasi Berbasis Competency Gap.

Menyediakan 4 skenario profil karyawan (masing-masing menghasilkan 10 buku rekomendasi):
1. User 1 (Raka Pratama): Naik 1 jabatan (Staf -> Analis Pratama), 10 buku khusus Gap 2 (Procurement).
2. User 2 (Siti Rahmawati): Roadmap lengkap sampai puncak (Staf -> Asisten Deputi), 10 buku khusus Gap 3 (Negotiation Skill).
3. User 3 (Hendra Wijaya): 0 Gap jabatan saat ini -> Opsi B: 10 buku (6 Pengayaan Inti + 4 Pengayaan Strategis).
4. User 4 (Nabila Putri): 0 Gap jabatan saat ini -> Pindah/naik lintas bidang Target Level 5 (default ROLE_173), 10 buku otomatis.
"""
from __future__ import annotations

from typing import Any, Callable

from src.job_roles import get_registered_simulation_profile, load_job_roles
from src.personalized_learning import calculate_gaps, merge_learning_recommendations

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
        "scenario_type": "single_gap",
        "career_mode": "single_step",
        "focus_gap_level": 2,
        "scenario_badge": "Naik 1 Jabatan · Gap 2",
        "scenario_title": "Naik 1 Tingkat Jabatan (Gap 2 Procurement)",
        "top_gap_summary": "Target naik 1 tingkat ke Analis Manajemen Aset Pratama dengan Gap 2 pada Procurement (aktual 1 dari 3).",
        "recommendation_focus_note": "Rekomendasi diarahkan untuk menutup Gap 2 (Procurement) menuju jabatan Analis Manajemen Aset Pratama.",
        "narrative": "Raka Pratama (Staf Manajemen Aset) ingin naik 1 tingkat ke Analis Manajemen Aset Pratama. Legal Drafting (2/2) dan Inventory Management (3/3) sudah terpenuhi, sehingga rekomendasi difokuskan pada Procurement (Gap 2).",
        "career_roadmap": [
            {
                "step": 1,
                "role_id": "ROLE_286",
                "jabatan": "Staf Manajemen Aset",
                "pangkat": "Pelaksana",
                "level_summary": "Aktual: 1 (Procurement)",
                "connector_label": "Gap 2",
                "is_current": True,
                "is_target": False,
            },
            {
                "step": 2,
                "role_id": "ROLE_280",
                "jabatan": "Analis Manajemen Aset Pratama",
                "pangkat": "Asisten Manager",
                "level_summary": "Naik ke 3 (Procurement)",
                "is_current": False,
                "is_target": True,
            },
        ],
        "assessments": [
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "current_level": 1.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 2.0,
                "priority_label": "Gap 2",
                "notes": "Standar Analis Manajemen Aset Pratama membutuhkan penguasaan Procurement level 3 (aktual level 1, Gap 2).",
            },
            {
                "competency_id": "C028",
                "competency_name": "Legal Drafting",
                "current_level": 2.0,
                "required_level": 2.0,
                "importance": 3.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
                "notes": "Sudah memenuhi standar Analis Manajemen Aset Pratama (level 2/2).",
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Sudah Terpenuhi (Gap 0)",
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
        "target_role": "Deputi Direksi Bidang Komunikasi Organisasi",
        "target_role_id": "ROLE_044",
        "scenario_type": "multi_gap",
        "career_mode": "full_roadmap",
        "focus_gap_level": 3,
        "scenario_badge": "Roadmap 5 Tahap · Gap 3",
        "scenario_title": "Roadmap Jabatan Lengkap 5 Tahap hingga Puncak (Gap 3)",
        "top_gap_summary": "Roadmap penuh 5 tahap dari Staf hingga Deputi Direksi Komunikasi Organisasi. Prioritas utama: Gap 3 pada Negotiation Skill.",
        "recommendation_focus_note": "Rekomendasi diprioritaskan pada Gap 3 (Negotiation Skill) sebelum menutup Gap 2 (Public Relations) dan Gap 1 (Event Management).",
        "narrative": "Siti Rahmawati (Staf Komunikasi Publik dan Hubungan Masyarakat) memetakan jenjang penuh 5 tahap hingga puncak. Terdapat 3 gap (Gap 3, Gap 2, Gap 1), dan rekomendasi difokuskan terlebih dahulu pada Gap 3 (Negotiation Skill).",
        "career_roadmap": [
            {
                "step": 1,
                "role_id": "ROLE_012",
                "jabatan": "Staf Komunikasi Publik dan Hubungan Masyarakat",
                "pangkat": "Pelaksana",
                "level_summary": "Aktual: 1 (Negotiation)",
                "connector_label": "Gap 2",
                "is_current": True,
                "is_target": False,
            },
            {
                "step": 2,
                "role_id": "ROLE_005",
                "jabatan": "Analis Komunikasi Publik dan Hubungan Masyarakat Pratama",
                "pangkat": "Asisten Manager",
                "level_summary": "Naik ke 3",
                "connector_label": "Gap 3",
                "is_current": False,
                "is_target": False,
            },
            {
                "step": 3,
                "role_id": "ROLE_006",
                "jabatan": "Analis Komunikasi Publik dan Hubungan Masyarakat Muda",
                "pangkat": "Manager",
                "level_summary": "Naik ke 4",
                "connector_label": "Gap 4",
                "is_current": False,
                "is_target": False,
            },
            {
                "step": 4,
                "role_id": "ROLE_002",
                "jabatan": "Asisten Deputi Komunikasi Publik dan Hubungan Masyarakat",
                "pangkat": "Senior Manager",
                "level_summary": "Naik ke 4",
                "connector_label": "Gap 5",
                "is_current": False,
                "is_target": False,
            },
            {
                "step": 5,
                "role_id": "ROLE_044",
                "jabatan": "Deputi Direksi Bidang Komunikasi Organisasi",
                "pangkat": "General Manager",
                "level_summary": "Naik ke 5",
                "is_current": False,
                "is_target": True,
            },
        ],
        "assessments": [
            {
                "competency_id": "C037",
                "competency_name": "Negotiation Skill",
                "current_level": 1.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 3.0,
                "priority_label": "Gap 3",
                "notes": "Prioritas utama: negosiasi lintas pemangku kepentingan pada level strategis (aktual 1 dari target 4).",
            },
            {
                "competency_id": "C038",
                "competency_name": "Public Relations",
                "current_level": 2.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 2.0,
                "priority_label": "Gap 2",
                "notes": "Tahap lanjutan setelah Gap 3: pengelolaan komunikasi publik dan citra korporat (target 4).",
            },
            {
                "competency_id": "C039",
                "competency_name": "Event Management",
                "current_level": 3.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 1.0,
                "priority_label": "Gap 1",
                "notes": "Tahap penyempurnaan: manajemen agenda resmi dan acara eksternal organisasi (target 4).",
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
        "target_role": "Mode Pengayaan Inti & Strategis (Gap 0)",
        "target_role_id": "ROLE_276",
        "scenario_type": "zero_gap",
        "career_mode": "enrichment",
        "focus_gap_level": None,
        "scenario_badge": "Asdep · Gap 0 · Pengayaan & Strategis",
        "scenario_title": "Asisten Deputi · Seluruh Kompetensi Terpenuhi (Gap 0)",
        "top_gap_summary": "Seluruh kompetensi Asisten Deputi Manajemen Aset dan Rumah Tangga terpenuhi (Gap 0). Rekomendasi mencakup pengayaan inti dan pengayaan strategis.",
        "recommendation_focus_note": "Semua kompetensi jabatan Asisten Deputi telah terpenuhi (Gap 0). Rekomendasi mencakup pendalaman kompetensi inti jabatan dan pengayaan strategis lintas fungsi.",
        "narrative": "Hendra Wijaya (Asisten Deputi Manajemen Aset dan Rumah Tangga) telah menguasai seluruh standar jabatannya (Legal Drafting 3/3, Procurement 4/4, Inventory Management 4/4, Gap 0). Rekomendasi mencakup pendalaman kompetensi inti dan kompetensi strategis (Risk Management dan Strategy Management).",
        "career_roadmap": [
            {
                "step": 1,
                "role_id": "ROLE_276",
                "jabatan": "Asisten Deputi Manajemen Aset dan Rumah Tangga",
                "pangkat": "Asisten Deputi",
                "level_summary": "Aktual: 4 (Gap 0)",
                "connector_label": "Gap 0",
                "is_current": True,
                "is_target": False,
            },
            {
                "step": 2,
                "role_id": "ENRICHMENT_OPT_B",
                "jabatan": "Pengayaan Inti & Strategis",
                "pangkat": "Pengembangan Lanjutan",
                "level_summary": "Pendalaman Inti · Wawasan Strategis",
                "is_current": False,
                "is_target": True,
            },
        ],
        "assessments": [
            {
                "competency_id": "C028",
                "competency_name": "Legal Drafting",
                "current_level": 3.0,
                "required_level": 3.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Penyusunan naskah hukum dan kontrak pengelolaan aset telah memenuhi target level 3.",
            },
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Pengelolaan proses pengadaan barang dan jasa strategis telah memenuhi target level 4.",
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Tata kelola inventaris dan manajemen aset organisasi telah memenuhi target level 4.",
            },
        ],
        "upskilling_tracks": [
            {
                "competency_id": "C028",
                "competency_name": "Legal Drafting",
                "group": "Pengayaan Inti",
                "quota": 2,
                "topic": "Perancangan Kontrak & Regulasi Pengelolaan Aset",
                "description": "Pendalaman legal drafting untuk perjanjian kerja sama, kontrak pengadaan, dan kepatuhan regulasi.",
            },
            {
                "competency_id": "C053",
                "competency_name": "Procurement",
                "group": "Pengayaan Inti",
                "quota": 2,
                "topic": "Strategi Pengadaan & Manajemen Rantai Pasok",
                "description": "Pengayaan strategi negosiasi vendor, efisiensi sourcing, dan kepatuhan pengadaan.",
            },
            {
                "competency_id": "C054",
                "competency_name": "Inventory Management",
                "group": "Pengayaan Inti",
                "quota": 2,
                "topic": "Optimalisasi Inventaris & Manajemen Aset",
                "description": "Pendalaman kontrol stok, efisiensi penyimpanan, dan siklus aset organisasi.",
            },
            {
                "competency_id": "C023",
                "competency_name": "Risk Management",
                "group": "Pengayaan Strategis",
                "quota": 2,
                "topic": "Manajemen Risiko Operasional & Tata Kelola",
                "description": "Pengayaan strategis untuk mitigasi risiko operasional, kepatuhan, dan pengambilan keputusan eksekutif.",
            },
            {
                "competency_id": "C011",
                "competency_name": "Strategy Management",
                "group": "Pengayaan Strategis",
                "quota": 2,
                "topic": "Manajemen Strategis & Perencanaan Korporat",
                "description": "Perluasan wawasan penyelarasan strategi unit dengan sasaran jangka panjang organisasi.",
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
        "suggested_target_role_ids": ["ROLE_173", "ROLE_204", "ROLE_195", "ROLE_038"],
        "scenario_type": "zero_gap",
        "career_mode": "cross_role",
        "focus_gap_level": None,
        "scenario_badge": "Asdep · Gap 0 · Naik Lintas Bidang",
        "scenario_title": "Asisten Deputi (Gap 0) · Naik Lintas Bidang",
        "top_gap_summary": "Seluruh kompetensi Asisten Deputi Perencanaan dan Tata Kelola Data sudah terpenuhi (Gap 0). Pilih target jabatan lintas bidang untuk melihat gap baru dan rekomendasi otomatis.",
        "recommendation_focus_note": "Semua kompetensi jabatan Asisten Deputi saat ini sudah terpenuhi (Gap 0). Sistem menghitung gap terhadap jabatan tujuan lintas bidang dan menyusun rekomendasi otomatis.",
        "narrative": "Nabila Putri telah menguasai seluruh kompetensi Asisten Deputi Perencanaan dan Tata Kelola Data (Database Design 4/4, Data Management 4/4, Data Analytics 4/4, Data Visualization 4/4). Untuk berpindah/naik ke jabatan lintas bidang, sistem memetakan gap baru dan menyusun rekomendasi secara otomatis.",
        "assessments": [
            {
                "competency_id": "C056",
                "competency_name": "Database Design and Development",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Perancangan dan pengembangan basis data telah memenuhi standar Asisten Deputi (level 4/4).",
            },
            {
                "competency_id": "C065",
                "competency_name": "Data Management",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Tata kelola data, master data, dan arsitektur data telah memenuhi standar Asisten Deputi (level 4/4).",
            },
            {
                "competency_id": "C066",
                "competency_name": "Data Analytics",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 5.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Penguasaan analisis data strategis telah memenuhi standar Asisten Deputi (level 4/4).",
            },
            {
                "competency_id": "C067",
                "competency_name": "Data Visualization",
                "current_level": 4.0,
                "required_level": 4.0,
                "importance": 4.0,
                "gap": 0.0,
                "priority_label": "Standar Terpenuhi (Gap 0)",
                "notes": "Kemampuan visualisasi data eksekutif dan pelaporan dashboard telah sesuai standar Asisten Deputi (level 4/4).",
            },
        ],
    },
]


def get_simulation_profile(user_id: str) -> dict[str, Any] | None:
    """Mengambil satu profil simulasi berdasarkan id (preset atau akun terdaftar)."""
    for p in SIMULATION_PROFILES:
        if p["id"] == user_id:
            return p
    return get_registered_simulation_profile(user_id)


def _format_score_fields(book: dict[str, Any], retrieval_mode: str) -> None:
    raw_sc = round(float(book.get("raw_score") or book.get("score") or 0.6), 4)
    book["raw_score"] = raw_sc
    book["cosine_similarity"] = raw_sc
    book["retrieval_mode"] = retrieval_mode
    if retrieval_mode == "hybrid":
        rrf_val = float(book.get("rrf_score") or 0.032)
        book["rrf_score"] = round(rrf_val, 5)
        book["score_label"] = "Skor Kesesuaian Gabungan"
        book["score_detail"] = f"Skor Gabungan: {rrf_val:.5f} | Semantik: {raw_sc:.3f}"
    else:
        book["score_label"] = "Skor Kesesuaian Makna"
        book["score_detail"] = f"Kemiripan Makna: {raw_sc:.3f}"


def _build_enrichment_books(
    tracks: list[dict[str, Any]],
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    *,
    top_k: int,
    retrieval_mode: str,
) -> list[dict[str, Any]]:
    """Mengambil buku pengayaan dengan kuota proporsional (Opsi B: 6 Inti + 4 Strategis = 10 buku)."""
    if not tracks:
        return []

    total_quota = sum(int(t.get("quota", 2)) for t in tracks) or len(tracks)
    # Tentukan kuota per track sesuai top_k
    quotas: list[int] = []
    if top_k == total_quota:
        quotas = [int(t.get("quota", 2)) for t in tracks]
    else:
        base = [max(1, round(int(t.get("quota", 2)) * top_k / total_quota)) for t in tracks]
        while sum(base) > top_k:
            idx = max(range(len(base)), key=lambda i: base[i])
            if base[idx] > 1:
                base[idx] -= 1
            else:
                break
        while sum(base) < top_k:
            for i in range(len(base)):
                if sum(base) >= top_k:
                    break
                base[i] += 1
        quotas = base

    selected: list[dict[str, Any]] = []
    overflow_pool: list[dict[str, Any]] = []
    seen_bids: set[str] = set()

    for track, target_n in zip(tracks, quotas):
        cid = track["competency_id"]
        comp_name = track["competency_name"]
        group_label = track.get("group", "Pengayaan Inti")
        topic_name = track.get("topic", comp_name)
        desc = track.get("description", "")
        fetched = fetch_books(cid, max(target_n + 6, 10))
        taken = 0
        for b in fetched:
            bid = str(b["book_id"])
            if bid in seen_bids:
                continue
            rec = dict(b)
            rec["target_competency_id"] = cid
            rec["target_competency_name"] = comp_name
            rec["enrichment_group"] = group_label
            rec["topic_label"] = topic_name
            rec["reason"] = (
                f"{group_label} (Gap 0): Rekomendasi pendalaman topik '{topic_name}' pada kompetensi {comp_name}. {desc}"
            ).strip()
            raw_sc = round(float(b.get("score", 0.6)), 4)
            rec["raw_score"] = raw_sc
            rec["personalized_score"] = raw_sc
            _format_score_fields(rec, retrieval_mode)
            if taken < target_n and len(selected) < top_k:
                seen_bids.add(bid)
                selected.append(rec)
                taken += 1
            else:
                overflow_pool.append(rec)

    for rec in overflow_pool:
        if len(selected) >= top_k:
            break
        bid = str(rec["book_id"])
        if bid not in seen_bids:
            seen_bids.add(bid)
            selected.append(rec)

    return [{**b, "rank": idx} for idx, b in enumerate(selected[:top_k], 1)]


def _run_cross_role_recommendation(
    profile: dict[str, Any],
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    names: dict[str, str],
    *,
    top_k: int,
    retrieval_mode: str,
    target_role_id: str | None = None,
) -> dict[str, Any]:
    """Menghitung gap lintas bidang terhadap jabatan tujuan (default Target Level 5) dan mengambil 10 buku."""
    roles = load_job_roles()
    chosen_id = (target_role_id or profile.get("default_target_role_id") or "").strip()
    target_role = next((r for r in roles if r["role_id"] == chosen_id), None)
    if target_role is None:
        target_role = next((r for r in roles if r["role_id"] == profile.get("default_target_role_id")), None)
    if target_role is None:
        target_role = next((r for r in roles if r.get("skills")), None)
    if target_role is None:
        raise ValueError("Jabatan tujuan lintas bidang tidak ditemukan.")

    current_levels = {
        str(a["competency_id"]): float(a.get("current_level", 0.0))
        for a in profile.get("assessments", [])
    }

    target_assessments: list[dict[str, Any]] = []
    raw_items: list[dict[str, Any]] = []
    for skill in target_role.get("skills", []):
        cid = str(skill["competency_id"])
        cname = str(skill.get("competency_name") or names.get(cid, cid))
        req_lvl = float(skill.get("required_level", 5.0))
        cur_lvl = current_levels.get(cid, 0.0)
        gap_val = max(req_lvl - cur_lvl, 0.0)
        imp = float(skill.get("importance", 5.0))
        target_assessments.append(
            {
                "competency_id": cid,
                "competency_name": cname,
                "current_level": cur_lvl,
                "required_level": req_lvl,
                "importance": imp,
                "gap": gap_val,
                "priority_label": (
                    f"Gap {gap_val:g}"
                    if gap_val > 0
                    else "Sudah Terpenuhi (Gap 0)"
                ),
                "notes": (
                    f"Kompetensi lintas bidang untuk {target_role['jabatan']} (aktual {cur_lvl:g} menuju target {req_lvl:g})."
                    if gap_val > 0
                    else f"Kompetensi {cname} sudah memenuhi standar {target_role['jabatan']} ({cur_lvl:g}/{req_lvl:g})."
                ),
            }
        )
        raw_items.append(
            {
                "competency_id": cid,
                "current_level": cur_lvl,
                "required_level": req_lvl,
                "importance": imp,
            }
        )

    target_assessments.sort(key=lambda item: (-item["gap"], -item["required_level"], item["competency_name"]))
    gaps = calculate_gaps(raw_items, names, scale_max=5.0)

    if gaps:
        books = merge_learning_recommendations(gaps, fetch_books, top_k=top_k)
        for b in books:
            comp_id = b.get("target_competency_id", "")
            comp_name = names.get(comp_id, comp_id)
            gap_item = next((g for g in gaps if g.competency_id == comp_id), None)
            if gap_item:
                b["reason"] = (
                    f"Rekomendasi lintas bidang menuju {target_role['jabatan']} untuk kompetensi {comp_name}: "
                    f"aktual {gap_item.current_level:g} menuju target {gap_item.required_level:g} (Gap {gap_item.gap:g})."
                )
            b["target_competency_name"] = comp_name
            _format_score_fields(b, retrieval_mode)
    else:
        # Jika jabatan yang dipilih juga sudah 0 gap, tetap berikan 10 buku pengayaan dari skill jabatan tujuan
        fallback_tracks = [
            {
                "competency_id": a["competency_id"],
                "competency_name": a["competency_name"],
                "group": "Pengayaan Jabatan Tujuan",
                "quota": max(2, top_k // max(len(target_assessments), 1)),
                "topic": a["competency_name"],
                "description": f"Pendalaman materi lanjutan untuk {target_role['jabatan']}.",
            }
            for a in target_assessments
        ]
        books = _build_enrichment_books(
            fallback_tracks, fetch_books, top_k=top_k, retrieval_mode=retrieval_mode
        )

    max_gap = max((int(a["gap"]) for a in target_assessments), default=0)
    max_req = max((int(a["required_level"]) for a in target_assessments), default=5)
    roadmap = [
        {
            "step": 1,
            "role_id": profile.get("job_role_id", "ROLE_327"),
            "jabatan": profile["current_role"],
            "pangkat": "Asisten Deputi",
            "level_summary": "Aktual: 4 (Gap 0)",
            "connector_label": f"Gap {max_gap}",
            "is_current": True,
            "is_target": False,
        },
        {
            "step": 2,
            "role_id": target_role["role_id"],
            "jabatan": target_role["jabatan"],
            "pangkat": target_role.get("pangkat", "General Manager"),
            "level_summary": f"Naik ke {max_req} ({len(gaps)} Kompetensi)" if gaps else "Terpenuhi (Gap 0)",
            "is_current": False,
            "is_target": True,
        },
    ]

    profile_copy = dict(profile)
    profile_copy["target_role"] = target_role["jabatan"]
    profile_copy["target_role_id"] = target_role["role_id"]
    profile_copy["career_roadmap"] = roadmap
    profile_copy["top_gap_summary"] = (
        f"Jabatan saat ini sudah Gap 0. Target lintas bidang aktif: {target_role['jabatan']} "
        f"(Gap {max_gap} pada {len(gaps)} kompetensi baru)."
    )
    profile_copy["recommendation_focus_note"] = (
        f"Rekomendasi disusun untuk menutup Gap {max_gap} menuju jabatan tujuan "
        f"{target_role['jabatan']}."
    )

    return {
        "status": "success",
        "profile": profile_copy,
        "scenario_type": "zero_gap",
        "career_mode": "cross_role",
        "is_upskilling": False,
        "retrieval_mode": retrieval_mode,
        "gap_count": len(gaps),
        "focus_gap_level": None,
        "recommendation_focus_note": profile_copy["recommendation_focus_note"],
        "top_gap_summary": profile_copy["top_gap_summary"],
        "target_role_detail": {
            "role_id": target_role["role_id"],
            "jabatan": target_role["jabatan"],
            "pangkat": target_role.get("pangkat", ""),
            "unit_kerja": target_role.get("unit_kerja", ""),
            "direktorat": target_role.get("direktorat", ""),
        },
        "target_assessments": target_assessments,
        "gaps": [
            {
                "competency_id": g.competency_id,
                "competency_name": g.competency_name,
                "current_level": g.current_level,
                "required_level": g.required_level,
                "gap": g.gap,
                "priority": g.priority,
            }
            for g in gaps
        ],
        "books": books,
        "summary_note": (
            f"Seluruh kompetensi {profile['current_role']} terpenuhi (Gap 0). "
            f"Menampilkan {len(books)} buku prioritas menuju {target_role['jabatan']}."
        ),
    }


def run_simulation_recommendation(
    user_id: str,
    fetch_books: Callable[[str, int], list[dict[str, Any]]],
    names: dict[str, str],
    *,
    top_k: int = 10,
    retrieval_mode: str = "dense",
    target_role_id: str | None = None,
) -> dict[str, Any]:
    """Menjalankan rekomendasi buku berbasis gap untuk simulasi profil yang dipilih."""
    profile = get_simulation_profile(user_id)
    if not profile:
        raise ValueError(f"Profil simulasi tidak ditemukan: {user_id}")

    career_mode = profile.get("career_mode")
    scenario_type = profile["scenario_type"]

    # Skenario 4: 0 Gap jabatan saat ini -> Pindah / Naik Jabatan Lintas Bidang (Target Level 5)
    if career_mode == "cross_role":
        return _run_cross_role_recommendation(
            profile,
            fetch_books,
            names,
            top_k=top_k,
            retrieval_mode=retrieval_mode,
            target_role_id=target_role_id,
        )

    # Skenario 1 & 2 (dan akun registrasi baru yang punya gap):
    if scenario_type in ("single_gap", "multi_gap"):
        raw_items = [
            {
                "competency_id": a["competency_id"],
                "current_level": a["current_level"],
                "required_level": a["required_level"],
                "importance": a["importance"],
            }
            for a in profile["assessments"]
        ]
        gaps = calculate_gaps(raw_items, names, scale_max=5.0)

        # Terapkan filter fokus gap jika didefinisikan (User 1 = Gap 2 saja; User 2 = Gap 3 saja)
        focus_gap_level = profile.get("focus_gap_level")
        book_gaps = gaps
        if focus_gap_level is not None:
            focused = [g for g in gaps if round(float(g.gap), 2) == float(focus_gap_level)]
            if focused:
                book_gaps = focused

        books = merge_learning_recommendations(book_gaps, fetch_books, top_k=top_k)

        for b in books:
            comp_id = b.get("target_competency_id", "")
            comp_name = names.get(comp_id, comp_id)
            gap_item = next((g for g in gaps if g.competency_id == comp_id), None)
            if gap_item:
                b["reason"] = (
                    f"Rekomendasi prioritas untuk menutup Gap {gap_item.gap:g} pada kompetensi {comp_name}: "
                    f"nilai aktual {gap_item.current_level:g} menuju target {gap_item.required_level:g}."
                )
            b["target_competency_name"] = comp_name
            _format_score_fields(b, retrieval_mode)

        return {
            "status": "success",
            "profile": profile,
            "scenario_type": scenario_type,
            "career_mode": career_mode or ("full_roadmap" if scenario_type == "multi_gap" else "single_step"),
            "is_upskilling": False,
            "retrieval_mode": retrieval_mode,
            "gap_count": len(gaps),
            "focus_gap_level": focus_gap_level,
            "recommendation_focus_note": profile.get("recommendation_focus_note", ""),
            "top_gap_summary": profile.get("top_gap_summary", ""),
            "gaps": [
                {
                    "competency_id": g.competency_id,
                    "competency_name": g.competency_name,
                    "current_level": g.current_level,
                    "required_level": g.required_level,
                    "gap": g.gap,
                    "priority": g.priority,
                }
                for g in gaps
            ],
            "books": books,
            "summary_note": f"Berhasil menghitung {len(gaps)} kesenjangan kompetensi dan merekomendasikan {len(books)} buku prioritas.",
        }

    # Skenario 3: 0 Gap (Opsi B: 6 Pengayaan Inti + 4 Pengayaan Strategis = 10 buku)
    upskilling_tracks = profile.get("upskilling_tracks", [])
    selected_books = _build_enrichment_books(
        upskilling_tracks,
        fetch_books,
        top_k=top_k,
        retrieval_mode=retrieval_mode,
    )
    track_names = ", ".join(t["competency_name"] for t in upskilling_tracks) if upskilling_tracks else "Kompetensi Terkait"
    return {
        "status": "success",
        "profile": profile,
        "scenario_type": "zero_gap",
        "career_mode": career_mode or "enrichment",
        "is_upskilling": True,
        "retrieval_mode": retrieval_mode,
        "gap_count": 0,
        "focus_gap_level": None,
        "recommendation_focus_note": profile.get("recommendation_focus_note", ""),
        "top_gap_summary": profile.get("top_gap_summary", ""),
        "gaps": [
            {
                "competency_id": a["competency_id"],
                "competency_name": a["competency_name"],
                "current_level": a["current_level"],
                "required_level": a["required_level"],
                "gap": 0.0,
                "priority": 0.0,
            }
            for a in profile["assessments"]
        ],
        "books": selected_books,
        "summary_note": (
            f"Seluruh standar kompetensi telah terpenuhi (Gap 0). "
            f"Menampilkan {len(selected_books)} buku pengayaan inti dan strategis ({track_names})."
        ),
    }
