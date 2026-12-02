"""Manajemen kamus jabatan BPJS Kesehatan (490 jabatan dari Excel) dan registrasi pengguna."""
from __future__ import annotations

import csv
import json
import re
import threading
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ROLES_PATH = ROOT / "data" / "job_roles_green.json"
DEFAULT_COMPETENCIES_PATH = ROOT / "data" / "competencies_green.csv"
DEFAULT_USERS_STORE = ROOT / "data" / "registered_users.json"
CUSTOM_NO_ROLE_ID = "CUSTOM_NO_ROLE"

_STORE_LOCK = threading.Lock()


class DuplicateUsernameError(ValueError):
    """Dilempar ketika username yang didaftarkan sudah digunakan."""


class JobRoleNotFoundError(KeyError):
    """Dilempar ketika jabatan BPJS Kesehatan tidak ditemukan."""


@lru_cache(maxsize=4)
def _load_roles_cached(path_str: str) -> list[dict[str, Any]]:
    path = Path(path_str)
    if not path.exists():
        return []
    payload = json.loads(path.read_text(encoding="utf-8"))
    roles = payload.get("roles", [])
    return roles if isinstance(roles, list) else []


@lru_cache(maxsize=4)
def _load_green_competencies_cached(path_str: str) -> dict[str, str]:
    path = Path(path_str)
    if not path.exists():
        return {}
    mapping: dict[str, str] = {}
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            cid = str(row.get("competency_id", "")).strip()
            cname = str(row.get("competency_name", "")).strip()
            if cid and cname:
                mapping[cid] = cname
    return mapping


def load_green_competencies(comp_path: Path | None = None) -> dict[str, str]:
    """Memuat kamus 67 kompetensi fungsional teknis (hijau) dalam bentuk id -> nama."""
    path = (comp_path or DEFAULT_COMPETENCIES_PATH).resolve()
    return _load_green_competencies_cached(str(path))


def match_job_roles_by_skills(
    skill_ids: list[str],
    *,
    top_k: int = 5,
    roles_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Mencocokkan daftar skill yang dikuasai user ke 490 jabatan BPJS Kesehatan."""
    owned = {str(cid).strip() for cid in skill_ids if str(cid).strip()}
    if not owned:
        return []

    matches: list[dict[str, Any]] = []
    for role in load_job_roles(roles_path):
        skills = role.get("skills", [])
        if not skills:
            continue
        matched = [s for s in skills if s["competency_id"] in owned]
        if not matched:
            continue
        missing = [s for s in skills if s["competency_id"] not in owned]
        ratio = len(matched) / len(skills)
        matches.append(
            {
                "role_id": role["role_id"],
                "jabatan": role["jabatan"],
                "display_label": role.get("display_label", role["jabatan"]),
                "unit_kerja": role.get("unit_kerja", ""),
                "direktorat": role.get("direktorat", ""),
                "match_pct": round(ratio * 100),
                "matched_count": len(matched),
                "total_role_skills": len(skills),
                "matched_skills": [s["competency_name"] for s in matched],
                "missing_skills": [
                    {
                        "competency_id": s["competency_id"],
                        "competency_name": s["competency_name"],
                        "required_level": s["required_level"],
                    }
                    for s in missing
                ],
                "_score": (ratio, len(matched), -len(missing)),
            }
        )

    matches.sort(key=lambda item: item["_score"], reverse=True)
    for item in matches[:top_k]:
        item.pop("_score", None)
    return matches[:top_k]


def load_job_roles(roles_path: Path | None = None) -> list[dict[str, Any]]:
    """Memuat daftar jabatan BPJS Kesehatan beserta kompetensi fungsional teknis (hijau)."""
    path = (roles_path or DEFAULT_ROLES_PATH).resolve()
    return _load_roles_cached(str(path))


def get_job_role(identifier: str, roles_path: Path | None = None) -> dict[str, Any] | None:
    """Mencari satu jabatan berdasarkan role_id, display_label, atau nama jabatan."""
    needle = identifier.strip().lower()
    if not needle:
        return None
    roles = load_job_roles(roles_path)
    for role in roles:
        if str(role.get("role_id", "")).lower() == needle:
            return role
    for role in roles:
        if str(role.get("display_label", "")).lower() == needle:
            return role
    for role in roles:
        if str(role.get("jabatan", "")).lower() == needle:
            return role
    return None


def _read_store(store_path: Path) -> dict[str, dict[str, Any]]:
    if not store_path.exists():
        return {}
    try:
        raw = json.loads(store_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    users = raw.get("users", {})
    return users if isinstance(users, dict) else {}


def _write_store(store_path: Path, users: dict[str, dict[str, Any]]) -> None:
    store_path.parent.mkdir(parents=True, exist_ok=True)
    store_path.write_text(
        json.dumps({"users": users}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def get_registered_auth_user(
    username_or_id: str,
    store_path: Path | None = None,
) -> dict[str, Any] | None:
    """Mengambil data auth user terdaftar berdasarkan username atau user id."""
    needle = username_or_id.strip().lower()
    if not needle:
        return None
    path = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(path)
        for uname, record in users.items():
            auth = record.get("auth", {})
            if uname == needle or str(auth.get("id", "")).lower() == needle:
                return dict(auth)
    return None


def get_registered_simulation_profile(
    user_id: str,
    store_path: Path | None = None,
) -> dict[str, Any] | None:
    """Mengambil profil simulasi/gap user terdaftar untuk rekomendasi dashboard."""
    needle = user_id.strip().lower()
    if not needle:
        return None
    path = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(path)
        for uname, record in users.items():
            profile = record.get("profile", {})
            if str(profile.get("id", "")).lower() == needle or uname == needle:
                return dict(profile)
    return None


def list_registered_users(store_path: Path | None = None) -> list[dict[str, Any]]:
    """Mengembalikan seluruh pengguna terdaftar (tanpa password) beserta profil gap-nya."""
    path = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(path)
        rows: list[dict[str, Any]] = []
        for _, record in users.items():
            auth = {k: v for k, v in record.get("auth", {}).items() if k != "password"}
            profile = dict(record.get("profile", {}))
            if auth and profile:
                rows.append({"auth": auth, "profile": profile})
        return rows


def delete_registered_user(user_id_or_username: str, store_path: Path | None = None) -> bool:
    """Menghapus akun hasil registrasi berdasarkan user_id atau username."""
    needle = user_id_or_username.strip().lower()
    if not needle:
        return False
    path = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(path)
        target_key = None
        for uname, record in users.items():
            uid = str(record.get("auth", {}).get("id", "")).lower()
            if uname == needle or uid == needle:
                target_key = uname
                break
        if target_key is None:
            return False
        del users[target_key]
        _write_store(path, users)
        return True


def register_user_account(
    *,
    name: str,
    username: str,
    password: str,
    job_role_id: str,
    skill_selections: list[dict[str, Any]],
    reserved_usernames: set[str] | None = None,
    roles_path: Path | None = None,
    store_path: Path | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Mendaftarkan pengguna baru, menghitung gap berdasarkan jabatan Excel, dan menyimpan profil."""
    clean_name = name.strip()
    clean_username = username.strip().lower()
    if not clean_name:
        raise ValueError("Nama lengkap wajib diisi.")
    if not re.fullmatch(r"[a-z0-9_.-]{3,32}", clean_username):
        raise ValueError("Username harus 3-32 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).")
    if not password or len(password) < 4:
        raise ValueError("Password minimal 4 karakter.")

    reserved = {u.lower() for u in (reserved_usernames or set())}
    if clean_username in reserved:
        raise DuplicateUsernameError(f"Username '{clean_username}' sudah dipakai akun bawaan. Pilih username lain.")

    is_custom_no_role = (not job_role_id.strip()) or (job_role_id.strip().upper() == CUSTOM_NO_ROLE_ID)
    if is_custom_no_role:
        comp_names = load_green_competencies()
        assessments: list[dict[str, Any]] = []
        seen_cids: set[str] = set()
        for item in skill_selections:
            cid = str(item.get("competency_id", "")).strip()
            if not cid or cid in seen_cids or cid not in comp_names:
                continue
            seen_cids.add(cid)
            cname = comp_names[cid]
            mastered = bool(item.get("mastered", False))
            req_lvl = float(max(1.0, min(5.0, float(item.get("required_level") or 3.0))))
            explicit_level = item.get("current_level")
            if explicit_level is not None:
                cur_lvl = float(max(0.0, min(5.0, float(explicit_level))))
            elif mastered:
                cur_lvl = req_lvl
            else:
                cur_lvl = 0.0
            gap = round(max(req_lvl - cur_lvl, 0.0), 4)
            assessments.append(
                {
                    "competency_id": cid,
                    "competency_name": cname,
                    "current_level": cur_lvl,
                    "required_level": req_lvl,
                    "importance": 4.0,
                    "gap": gap,
                    "priority_label": "Sudah Dikuasai (Upskilling)" if gap == 0 else f"Target Belajar Mandiri (Gap {gap:g})",
                    "notes": (
                        f"Skill {cname} ditandai sudah dikuasai untuk pengayaan lanjutan."
                        if gap == 0
                        else f"Skill {cname} dipilih untuk dipelajari (Target level {int(req_lvl)})."
                    ),
                }
            )
        if not assessments:
            raise ValueError("Jika mendaftar tanpa jabatan, pilih minimal 1 kompetensi/skill.")

        role = {
            "role_id": CUSTOM_NO_ROLE_ID,
            "jabatan": "Pengembangan Mandiri (Tanpa Jabatan)",
            "unit_kerja": "Kustom Skill Mandiri",
            "direktorat": "BPJS Kesehatan",
        }
    else:
        role = get_job_role(job_role_id, roles_path=roles_path)
        if role is None:
            raise JobRoleNotFoundError(f"Jabatan '{job_role_id}' tidak ditemukan pada matriks kompetensi.")

        selection_map = {
            str(item.get("competency_id", "")).strip(): item
            for item in skill_selections
            if item.get("competency_id")
        }

        assessments = []
        for skill in role.get("skills", []):
            cid = str(skill["competency_id"])
            cname = str(skill["competency_name"])
            required_level = float(skill["required_level"])
            importance = float(skill.get("importance", 4.0))
            status_label = str(skill.get("status_label", "Penting (Very Important)"))

            picked = selection_map.get(cid, {})
            mastered = bool(picked.get("mastered", False))
            explicit_level = picked.get("current_level")
            if explicit_level is not None:
                current_level = float(max(0.0, min(5.0, float(explicit_level))))
            elif mastered:
                current_level = required_level
            else:
                current_level = 0.0

            gap = round(max(required_level - current_level, 0.0), 4)
            assessments.append(
                {
                    "competency_id": cid,
                    "competency_name": cname,
                    "current_level": current_level,
                    "required_level": required_level,
                    "importance": importance,
                    "gap": gap,
                    "priority_label": "Sudah Terpenuhi" if gap == 0 else status_label,
                    "notes": (
                        f"Sudah dikuasai sesuai standar jabatan {role['jabatan']}."
                        if gap == 0
                        else f"Belum terpenuhi untuk standar jabatan {role['jabatan']} (Target level {int(required_level)})."
                    ),
                }
            )

    gap_items = sorted(
        [a for a in assessments if a["gap"] > 0],
        key=lambda item: (-item["gap"], -item["importance"]),
    )
    mastered_names = [a["competency_name"] for a in assessments if a["gap"] == 0]
    jabatan_name = str(role["jabatan"])
    unit_info = str(role.get("unit_kerja") or role.get("direktorat") or "BPJS Kesehatan")

    upskilling_tracks: list[dict[str, str]] = []
    if not assessments:
        scenario_type = "zero_gap"
        scenario_badge = "0 Skill Teknis Khusus · Upskilling"
        top_gap_summary = (
            f"Jabatan {jabatan_name} tidak mensyaratkan skill fungsional teknis khusus di matriks hijau — "
            "Program Aktif: Pengayaan Data & Analitik Dasar."
        )
        narrative = (
            f"{clean_name} terdaftar sebagai {jabatan_name} ({unit_info}). "
            "Sistem mengaktifkan materi pengayaan dasar agar tetap relevan dengan kebutuhan organisasi."
        )
        upskilling_tracks = [
            {
                "competency_id": "C065",
                "competency_name": "Data Management",
                "topic": "Pengayaan Tata Kelola Data",
                "description": f"Penguatan literasi data untuk jabatan {jabatan_name}.",
            },
            {
                "competency_id": "C066",
                "competency_name": "Data Analytics",
                "topic": "Pengayaan Analitik Data",
                "description": f"Penguatan pengambilan keputusan berbasis data untuk jabatan {jabatan_name}.",
            },
        ]
    elif len(gap_items) == 0:
        scenario_type = "zero_gap"
        scenario_badge = "0 Gap · Upskilling Jabatan"
        skill_list = ", ".join(a["competency_name"] for a in assessments)
        top_gap_summary = (
            f"Seluruh kompetensi fungsional teknis {jabatan_name} telah dikuasai (Gap 0) — "
            f"Program Aktif: Pengayaan lanjutan ({skill_list})."
        )
        narrative = (
            f"{clean_name} terdaftar sebagai {jabatan_name} ({unit_info}) dan telah menguasai seluruh "
            f"skill fungsional teknis wajib ({skill_list}). Sistem merekomendasikan bacaan pengayaan lanjutan."
        )
        upskilling_tracks = [
            {
                "competency_id": a["competency_id"],
                "competency_name": a["competency_name"],
                "topic": f"Pendalaman {a['competency_name']}",
                "description": f"Materi pengayaan lanjutan sesuai standar jabatan {jabatan_name}.",
            }
            for a in assessments[:3]
        ]
    elif len(gap_items) == 1:
        top = gap_items[0]
        scenario_type = "single_gap"
        scenario_badge = f"1 Gap · {top['competency_name']}"
        top_gap_summary = (
            f"Kesenjangan Utama: {top['competency_name']} (Gap {top['gap']:g}) — "
            f"Standar target jabatan {jabatan_name} adalah level {top['required_level']:g}."
        )
        mastered_text = f"Skill yang sudah dikuasai: {', '.join(mastered_names)}. " if mastered_names else ""
        narrative = (
            f"{clean_name} terdaftar sebagai {jabatan_name} ({unit_info}). {mastered_text}"
            f"Kompetensi yang perlu ditingkatkan: {top['competency_name']} (Aktual {top['current_level']:g} → Target {top['required_level']:g})."
        )
    else:
        scenario_type = "multi_gap"
        scenario_badge = f"{len(gap_items)} Competency Gaps"
        top = gap_items[0]
        others = ", ".join(f"{g['competency_name']} (Gap {g['gap']:g})" for g in gap_items[1:])
        top_gap_summary = (
            f"Gap tertinggi Anda: {top['competency_name']} (Gap {top['gap']:g}) — Disusul {others}."
        )
        mastered_text = f"Skill yang sudah dikuasai: {', '.join(mastered_names)}. " if mastered_names else "Belum ada skill teknis wajib yang dikuasai. "
        narrative = (
            f"{clean_name} terdaftar sebagai {jabatan_name} ({unit_info}). {mastered_text}"
            "Rekomendasi buku diurutkan otomatis sesuai prioritas gap jabatan dari matriks BPJS Kesehatan."
        )

    user_id = f"reg_{uuid.uuid4().hex[:8]}"
    auth_user = {
        "id": user_id,
        "username": clean_username,
        "password": password,
        "name": clean_name,
        "current_role": jabatan_name,
        "target_role": f"Standar {jabatan_name} (BPJS Kesehatan)",
        "scenario_type": scenario_type,
        "scenario_badge": scenario_badge,
        "top_gap_summary": top_gap_summary,
        "job_role_id": role["role_id"],
        "unit_kerja": unit_info,
    }
    profile = {
        "id": user_id,
        "name": clean_name,
        "current_role": jabatan_name,
        "target_role": f"Standar {jabatan_name} (BPJS Kesehatan)",
        "scenario_type": scenario_type,
        "scenario_badge": scenario_badge,
        "scenario_title": f"Profil Jabatan: {jabatan_name}",
        "top_gap_summary": top_gap_summary,
        "narrative": narrative,
        "assessments": assessments,
        "upskilling_tracks": upskilling_tracks,
    }

    target_store = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(target_store)
        if clean_username in users:
            raise DuplicateUsernameError(f"Username '{clean_username}' sudah terdaftar. Silakan gunakan username lain.")
        users[clean_username] = {"auth": auth_user, "profile": profile}
        _write_store(target_store, users)

    return auth_user, profile
