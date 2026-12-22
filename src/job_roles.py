"""Manajemen kamus jabatan BPJS Kesehatan (490 jabatan resmi + overlay admin) dan profil pegawai."""
from __future__ import annotations

import csv
import json
import re
import threading
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from src.runtime_paths import writable_data_dir

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ROLES_PATH = ROOT / "data" / "job_roles_green.json"
DEFAULT_CUSTOM_ROLES_PATH = writable_data_dir() / "custom_job_roles.json"
DEFAULT_COMPETENCIES_PATH = ROOT / "data" / "competencies_green.csv"
DEFAULT_USERS_STORE = writable_data_dir() / "registered_users.json"
DEFAULT_PROFILE_OVERRIDES = writable_data_dir() / "user_profile_updates.json"
CUSTOM_NO_ROLE_ID = "CUSTOM_NO_ROLE"

_STORE_LOCK = threading.Lock()


class DuplicateUsernameError(ValueError):
    """Dilempar ketika username yang didaftarkan sudah digunakan."""


class JobRoleNotFoundError(KeyError):
    """Dilempar ketika jabatan BPJS Kesehatan tidak ditemukan."""


@lru_cache(maxsize=4)
def _load_base_roles_cached(path_str: str) -> list[dict[str, Any]]:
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
    """Memuat kamus 67 kompetensi fungsional teknis dalam bentuk id -> nama."""
    path = (comp_path or DEFAULT_COMPETENCIES_PATH).resolve()
    return _load_green_competencies_cached(str(path))


def _read_custom_roles(path: Path | None = None) -> dict[str, Any]:
    target = path or DEFAULT_CUSTOM_ROLES_PATH
    if not target.exists():
        return {"upserts": {}, "deleted": []}
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
        return {
            "upserts": raw.get("upserts", {}) if isinstance(raw.get("upserts"), dict) else {},
            "deleted": raw.get("deleted", []) if isinstance(raw.get("deleted"), list) else [],
        }
    except Exception:
        return {"upserts": {}, "deleted": []}


def _write_custom_roles(data: dict[str, Any], path: Path | None = None) -> None:
    target = path or DEFAULT_CUSTOM_ROLES_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def load_job_roles(roles_path: Path | None = None) -> list[dict[str, Any]]:
    """Memuat 490 jabatan resmi digabung dengan perubahan/tambahan dari Admin."""
    path = (roles_path or DEFAULT_ROLES_PATH).resolve()
    base_roles = [dict(r) for r in _load_base_roles_cached(str(path))]
    if roles_path is not None:
        return base_roles

    overlay = _read_custom_roles()
    deleted_set = {str(rid) for rid in overlay.get("deleted", [])}
    upserts: dict[str, dict[str, Any]] = overlay.get("upserts", {})

    merged: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for role in base_roles:
        rid = str(role["role_id"])
        if rid in deleted_set:
            continue
        if rid in upserts:
            merged.append(dict(upserts[rid]))
        else:
            merged.append(role)
        seen_ids.add(rid)

    for rid, custom_role in upserts.items():
        if rid not in seen_ids and rid not in deleted_set:
            merged.append(dict(custom_role))
    return merged


def upsert_custom_job_role(
    *,
    role_id: str | None,
    jabatan: str,
    unit_kerja: str,
    direktorat: str,
    pangkat: str,
    skills: list[dict[str, Any]],
    custom_path: Path | None = None,
) -> dict[str, Any]:
    """Menambah atau memperbarui standar jabatan dan kompetensinya oleh Admin."""
    clean_jabatan = jabatan.strip()
    if not clean_jabatan:
        raise ValueError("Nama jabatan wajib diisi.")

    comp_names = load_green_competencies()
    clean_skills: list[dict[str, Any]] = []
    seen_cids: set[str] = set()
    for sk in skills:
        cid = str(sk.get("competency_id", "")).strip()
        if not cid or cid in seen_cids or cid not in comp_names:
            continue
        seen_cids.add(cid)
        req_lvl = int(round(max(1.0, min(5.0, float(sk.get("required_level", 3))))))
        imp = float(max(1.0, min(5.0, float(sk.get("importance", 4.0)))))
        clean_skills.append(
            {
                "competency_id": cid,
                "competency_name": comp_names[cid],
                "required_level": req_lvl,
                "importance": imp,
                "status_label": str(sk.get("status_label") or "Standar Jabatan"),
            }
        )

    rid = (role_id or "").strip().upper() or f"ROLE_ADM_{uuid.uuid4().hex[:6].upper()}"
    record = {
        "role_id": rid,
        "no": 0,
        "kode_satker": "ADM",
        "direktorat": direktorat.strip() or "Organisasi",
        "unit_kerja": unit_kerja.strip() or "Unit Kerja",
        "jabatan": clean_jabatan,
        "pangkat": pangkat.strip() or "Fungsional",
        "skills": clean_skills,
        "display_label": clean_jabatan,
        "is_custom": True,
    }
    with _STORE_LOCK:
        overlay = _read_custom_roles(custom_path)
        overlay["upserts"][rid] = record
        overlay["deleted"] = [d for d in overlay["deleted"] if d != rid]
        _write_custom_roles(overlay, custom_path)
    return record


def delete_custom_job_role(role_id: str, custom_path: Path | None = None) -> bool:
    """Menghapus jabatan tambahan atau mengembalikan jabatan bawaan yang diubah."""
    rid = role_id.strip().upper()
    if not rid:
        return False
    with _STORE_LOCK:
        overlay = _read_custom_roles(custom_path)
        existed = rid in overlay["upserts"]
        if existed:
            del overlay["upserts"][rid]
        if rid.startswith("ROLE_ADM_"):
            _write_custom_roles(overlay, custom_path)
            return existed
        # Untuk jabatan bawaan, hanya reset override jika ada, atau tandai dihapus bila diminta
        if rid not in overlay["deleted"]:
            overlay["deleted"].append(rid)
        _write_custom_roles(overlay, custom_path)
        return True


def match_job_roles_by_skills(
    skill_ids: list[str],
    *,
    top_k: int = 5,
    roles_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Mencocokkan daftar skill yang dikuasai user ke kamus jabatan BPJS Kesehatan."""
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


def _read_overrides(path: Path | None = None) -> dict[str, dict[str, Any]]:
    target = path or DEFAULT_PROFILE_OVERRIDES
    if not target.exists():
        return {}
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _write_overrides(data: dict[str, dict[str, Any]], path: Path | None = None) -> None:
    target = path or DEFAULT_PROFILE_OVERRIDES
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def get_profile_override(user_id: str, path: Path | None = None) -> dict[str, Any] | None:
    needle = user_id.strip().lower()
    if not needle:
        return None
    with _STORE_LOCK:
        overrides = _read_overrides(path)
        item = overrides.get(needle)
        return dict(item) if isinstance(item, dict) else None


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


def _build_assessments_for_role(
    role: dict[str, Any] | None,
    skill_selections: list[dict[str, Any]],
    comp_names: dict[str, str],
) -> list[dict[str, Any]]:
    """Membangun daftar asesmen kompetensi tanpa pernah memaksa kompetensi belum diasesmen ke level 0."""
    assessments: list[dict[str, Any]] = []
    if role is None:
        seen_cids: set[str] = set()
        for item in skill_selections:
            cid = str(item.get("competency_id", "")).strip()
            if not cid or cid in seen_cids or cid not in comp_names:
                continue
            seen_cids.add(cid)
            cname = comp_names[cid]
            req_lvl = float(max(1.0, min(5.0, float(item.get("required_level") or 3.0))))
            raw_status = str(item.get("assessment_status", "")).strip().lower()
            explicit_level = item.get("current_level")
            mastered = item.get("mastered")

            if raw_status == "unassessed":
                cur_lvl: float | None = None
                status_str = "unassessed"
            elif explicit_level is not None and str(explicit_level).strip() != "":
                cur_lvl = float(max(0.0, min(5.0, float(explicit_level))))
                status_str = "assessed"
            elif mastered is True:
                cur_lvl = req_lvl
                status_str = "assessed"
            elif mastered is False:
                # Jika user memilih "+ Pelajari" secara eksplisit tanpa angka level, tandai belum diasesmen
                cur_lvl = None
                status_str = "unassessed"
            else:
                cur_lvl = None
                status_str = "unassessed"

            gap = round(max(req_lvl - cur_lvl, 0.0), 4) if cur_lvl is not None else None
            assessments.append(
                {
                    "competency_id": cid,
                    "competency_name": cname,
                    "current_level": cur_lvl,
                    "required_level": req_lvl,
                    "importance": float(item.get("importance") or 4.0),
                    "assessment_status": status_str,
                    "status": "unassessed" if cur_lvl is None else ("gap" if (gap or 0) > 0 else "met"),
                    "gap": gap,
                    "priority_label": (
                        "Belum Diasesmen"
                        if cur_lvl is None
                        else ("Terpenuhi" if (gap or 0) == 0 else f"Gap {gap:g}")
                    ),
                    "notes": (
                        f"Kompetensi {cname} belum memiliki hasil asesmen (tidak dianggap level 0)."
                        if cur_lvl is None
                        else (
                            f"Sudah memenuhi target level {req_lvl:g}/5."
                            if (gap or 0) == 0
                            else f"Aktual {cur_lvl:g}/5 menuju target {req_lvl:g}/5 (gap {gap:g} level)."
                        )
                    ),
                }
            )
        return assessments

    selection_map = {
        str(item.get("competency_id", "")).strip(): item
        for item in skill_selections
        if item.get("competency_id")
    }
    for skill in role.get("skills", []):
        cid = str(skill["competency_id"])
        cname = str(skill["competency_name"])
        required_level = float(skill["required_level"])
        importance = float(skill.get("importance", 4.0))

        picked = selection_map.get(cid)
        if picked is None:
            # Tidak dikirim di form -> belum diasesmen (BUKAN level 0!)
            cur_lvl = None
            status_str = "unassessed"
        else:
            raw_status = str(picked.get("assessment_status", "")).strip().lower()
            explicit_level = picked.get("current_level")
            mastered = picked.get("mastered")
            if raw_status == "unassessed":
                cur_lvl = None
                status_str = "unassessed"
            elif explicit_level is not None and str(explicit_level).strip() != "":
                cur_lvl = float(max(0.0, min(5.0, float(explicit_level))))
                status_str = "assessed"
            elif mastered is True:
                cur_lvl = required_level
                status_str = "assessed"
            else:
                cur_lvl = None
                status_str = "unassessed"

        gap = round(max(required_level - cur_lvl, 0.0), 4) if cur_lvl is not None else None
        assessments.append(
            {
                "competency_id": cid,
                "competency_name": cname,
                "current_level": cur_lvl,
                "required_level": required_level,
                "importance": importance,
                "assessment_status": status_str,
                "status": "unassessed" if cur_lvl is None else ("gap" if (gap or 0) > 0 else "met"),
                "gap": gap,
                "priority_label": (
                    "Belum Diasesmen"
                    if cur_lvl is None
                    else ("Terpenuhi" if (gap or 0) == 0 else f"Gap {gap:g}")
                ),
                "notes": (
                    f"Kompetensi {cname} pada standar {role['jabatan']} belum diasesmen (tidak dianggap level 0)."
                    if cur_lvl is None
                    else (
                        f"Sudah dikuasai sesuai standar jabatan {role['jabatan']} ({cur_lvl:g}/{required_level:g})."
                        if (gap or 0) == 0
                        else f"Aktual {cur_lvl:g}/5 menuju target {role['jabatan']} level {required_level:g}/5."
                    )
                ),
            }
        )
    return assessments


def _summarize_profile_state(
    name: str,
    role: dict[str, Any],
    assessments: list[dict[str, Any]],
    development_goal: str,
    target_role: dict[str, Any] | None,
) -> dict[str, Any]:
    gap_items = [a for a in assessments if a["gap"] is not None and a["gap"] > 0]
    unassessed_items = [a for a in assessments if a["assessment_status"] == "unassessed"]
    jabatan_name = str(role["jabatan"])
    target_name = str(target_role["jabatan"]) if target_role else jabatan_name
    unit_info = str(role.get("unit_kerja") or role.get("direktorat") or "Organisasi")

    if development_goal == "mutation" and target_role:
        scenario_type = "multi_gap"
        career_mode = "cross_role"
        scenario_badge = f"Mutasi · {target_name}"
        top_gap_summary = f"Tujuan mutasi ke {target_name} berdasarkan perbandingan kompetensi aktual."
    elif len(gap_items) == 0 and len(unassessed_items) == 0:
        scenario_type = "zero_gap"
        career_mode = "enrichment"
        scenario_badge = "Terpenuhi · Pengayaan Adaptif"
        top_gap_summary = f"Seluruh kompetensi {jabatan_name} telah terpenuhi. Rekomendasi pengayaan adaptif aktif."
    elif len(gap_items) == 1 and len(unassessed_items) == 0:
        top = gap_items[0]
        scenario_type = "single_gap"
        career_mode = "single_step"
        scenario_badge = f"Single Gap · {top['competency_name']}"
        top_gap_summary = (
            f"Fokus utama: {top['competency_name']} (aktual {top['current_level']:g}/5, target {top['required_level']:g}/5)."
        )
    else:
        scenario_type = "multi_gap"
        career_mode = "full_roadmap"
        need_count = len(gap_items) + len(unassessed_items)
        scenario_badge = f"{need_count} Kompetensi Fokus"
        top_gap_summary = (
            f"{len(gap_items)} kompetensi memiliki gap"
            + (f" dan {len(unassessed_items)} belum diasesmen." if unassessed_items else ".")
        )

    return {
        "scenario_type": scenario_type,
        "career_mode": career_mode,
        "scenario_badge": scenario_badge,
        "top_gap_summary": top_gap_summary,
        "target_role": target_name,
        "target_role_id": str(target_role["role_id"]) if target_role else str(role["role_id"]),
        "unit_kerja": unit_info,
        "narrative": f"{name} ({jabatan_name}, {unit_info}). {top_gap_summary}",
    }


def register_user_account(
    *,
    name: str,
    username: str,
    password: str,
    job_role_id: str,
    skill_selections: list[dict[str, Any]],
    development_goal: str = "promotion",
    target_role_id: str | None = None,
    reserved_usernames: set[str] | None = None,
    roles_path: Path | None = None,
    store_path: Path | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Mendaftarkan pengguna baru dengan level aktual/belum diasesmen & tujuan pengembangan."""
    clean_name = name.strip()
    clean_username = username.strip().lower()
    if not clean_name:
        raise ValueError("Nama lengkap wajib diisi.")
    if not re.fullmatch(r"[a-z0-9_.+-]{3,40}(@[a-z0-9.-]+\.[a-z]{2,})?", clean_username) or len(clean_username) > 64:
        raise ValueError("Username atau email harus 3-64 karakter (format username atau nama@gmail.com).")
    if not password or len(password) < 4:
        raise ValueError("Password minimal 4 karakter.")

    reserved = {u.lower() for u in (reserved_usernames or set())}
    if clean_username in reserved:
        raise DuplicateUsernameError(f"Username '{clean_username}' sudah dipakai akun bawaan. Pilih username lain.")

    goal = (development_goal or "promotion").strip().lower()
    if goal not in {"promotion", "enrichment", "mutation"}:
        goal = "promotion"

    comp_names = load_green_competencies()
    is_custom_no_role = (not job_role_id.strip()) or (job_role_id.strip().upper() == CUSTOM_NO_ROLE_ID)
    if is_custom_no_role:
        assessments = _build_assessments_for_role(None, skill_selections, comp_names)
        if not assessments:
            raise ValueError("Jika mendaftar tanpa jabatan, pilih minimal 1 kompetensi/skill.")
        role = {
            "role_id": CUSTOM_NO_ROLE_ID,
            "jabatan": "Pengembangan Mandiri (Tanpa Jabatan)",
            "unit_kerja": "Kustom Skill Mandiri",
            "direktorat": "Organisasi",
            "skills": [],
        }
    else:
        role = get_job_role(job_role_id, roles_path=roles_path)
        if role is None:
            raise JobRoleNotFoundError(f"Jabatan '{job_role_id}' tidak ditemukan pada matriks kompetensi.")
        assessments = _build_assessments_for_role(role, skill_selections, comp_names)

    target_role = get_job_role(target_role_id, roles_path=roles_path) if target_role_id else None
    summary = _summarize_profile_state(clean_name, role, assessments, goal, target_role)

    user_id = f"reg_{uuid.uuid4().hex[:8]}"
    auth_user = {
        "id": user_id,
        "username": clean_username,
        "password": password,
        "name": clean_name,
        "role": "user",
        "current_role": str(role["jabatan"]),
        "target_role": summary["target_role"],
        "target_role_id": summary["target_role_id"],
        "development_goal": goal,
        "scenario_type": summary["scenario_type"],
        "career_mode": summary["career_mode"],
        "scenario_badge": summary["scenario_badge"],
        "top_gap_summary": summary["top_gap_summary"],
        "job_role_id": role["role_id"],
        "unit_kerja": summary["unit_kerja"],
    }
    profile = {
        "id": user_id,
        "name": clean_name,
        "job_role_id": role["role_id"],
        "current_role": str(role["jabatan"]),
        "unit_kerja": summary["unit_kerja"],
        "target_role": summary["target_role"],
        "target_role_id": summary["target_role_id"],
        "development_goal": goal,
        "scenario_type": summary["scenario_type"],
        "career_mode": summary["career_mode"],
        "scenario_badge": summary["scenario_badge"],
        "scenario_title": f"Profil Jabatan: {role['jabatan']}",
        "top_gap_summary": summary["top_gap_summary"],
        "narrative": summary["narrative"],
        "assessments": assessments,
        "upskilling_tracks": [],
    }

    target_store = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(target_store)
        if clean_username in users:
            raise DuplicateUsernameError(f"Username '{clean_username}' sudah terdaftar. Silakan gunakan username lain.")
        users[clean_username] = {"auth": auth_user, "profile": profile}
        _write_store(target_store, users)

    return auth_user, profile


def update_user_profile(
    user_id: str,
    *,
    name: str | None = None,
    job_role_id: str | None = None,
    development_goal: str | None = None,
    target_role_id: str | None = None,
    assessments: list[dict[str, Any]] | None = None,
    base_profile: dict[str, Any] | None = None,
    store_path: Path | None = None,
    overrides_path: Path | None = None,
) -> dict[str, Any]:
    """Memperbarui profil kompetensi, jabatan, tujuan pengembangan, atau jabatan tujuan pegawai."""
    needle = user_id.strip().lower()
    comp_names = load_green_competencies()

    # Cek apakah user terdaftar di registered_users.json
    reg_store_path = store_path or DEFAULT_USERS_STORE
    with _STORE_LOCK:
        users = _read_store(reg_store_path)
        found_uname: str | None = None
        for uname, rec in users.items():
            if uname == needle or str(rec.get("profile", {}).get("id", "")).lower() == needle:
                found_uname = uname
                break

        if found_uname is not None:
            record = users[found_uname]
            prof = dict(record.get("profile", {}))
            auth = dict(record.get("auth", {}))
        elif base_profile is not None:
            overrides = _read_overrides(overrides_path)
            existing_ov = overrides.get(needle, {})
            prof = {**base_profile, **existing_ov}
            auth = None
        else:
            raise KeyError(f"Profil pegawai tidak ditemukan: {user_id}")

        next_name = name.strip() if (name and name.strip()) else str(prof.get("name", ""))
        next_role_id = job_role_id.strip() if (job_role_id and job_role_id.strip()) else str(prof.get("job_role_id", ""))
        next_goal = (
            development_goal.strip().lower()
            if (development_goal and development_goal.strip().lower() in {"promotion", "enrichment", "mutation"})
            else str(prof.get("development_goal") or "promotion")
        )
        next_target_id = (
            target_role_id.strip()
            if target_role_id is not None
            else str(prof.get("target_role_id") or "")
        )

        role_obj = get_job_role(next_role_id) if next_role_id and next_role_id != CUSTOM_NO_ROLE_ID else None
        if assessments is not None:
            if role_obj is not None:
                # Gabungkan skill standar jabatan saat ini + penilaian eksplisit kompetensi tambahan
                next_assessments = _build_assessments_for_role(role_obj, assessments, comp_names)
                existing_cids = {a["competency_id"] for a in next_assessments}
                for extra in assessments:
                    cid = str(extra.get("competency_id", "")).strip()
                    if cid and cid not in existing_cids and cid in comp_names:
                        raw_lvl = extra.get("current_level")
                        raw_st = str(extra.get("assessment_status", "")).strip().lower()
                        is_unassessed = raw_st == "unassessed" or raw_lvl is None
                        req_lvl = float(extra.get("required_level") or 3.0)
                        cur_lvl = None if is_unassessed else float(max(0.0, min(5.0, float(raw_lvl))))
                        gap = None if cur_lvl is None else round(max(req_lvl - cur_lvl, 0.0), 4)
                        next_assessments.append(
                            {
                                "competency_id": cid,
                                "competency_name": comp_names[cid],
                                "current_level": cur_lvl,
                                "required_level": req_lvl,
                                "importance": float(extra.get("importance") or 4.0),
                                "assessment_status": "unassessed" if cur_lvl is None else "assessed",
                                "status": "unassessed" if cur_lvl is None else ("gap" if (gap or 0) > 0 else "met"),
                                "gap": gap,
                                "priority_label": "Belum Diasesmen" if cur_lvl is None else ("Terpenuhi" if (gap or 0) == 0 else f"Gap {gap:g}"),
                                "notes": "",
                            }
                        )
            else:
                next_assessments = _build_assessments_for_role(None, assessments, comp_names)
        else:
            next_assessments = list(prof.get("assessments") or [])

        target_role_obj = get_job_role(next_target_id) if next_target_id else None
        role_meta = role_obj or {
            "role_id": next_role_id or CUSTOM_NO_ROLE_ID,
            "jabatan": str(prof.get("current_role") or "Pengembangan Mandiri"),
            "unit_kerja": str(prof.get("unit_kerja") or "Organisasi"),
        }
        summary = _summarize_profile_state(next_name, role_meta, next_assessments, next_goal, target_role_obj)

        prof.update(
            {
                "name": next_name,
                "job_role_id": role_meta["role_id"],
                "current_role": str(role_meta["jabatan"]),
                "unit_kerja": summary["unit_kerja"],
                "development_goal": next_goal,
                "target_role_id": summary["target_role_id"],
                "target_role": summary["target_role"],
                "scenario_type": summary["scenario_type"],
                "career_mode": summary["career_mode"],
                "scenario_badge": summary["scenario_badge"],
                "top_gap_summary": summary["top_gap_summary"],
                "narrative": summary["narrative"],
                "assessments": next_assessments,
            }
        )

        if found_uname is not None and auth is not None:
            auth.update(
                {
                    "name": next_name,
                    "job_role_id": role_meta["role_id"],
                    "current_role": str(role_meta["jabatan"]),
                    "unit_kerja": summary["unit_kerja"],
                    "development_goal": next_goal,
                    "target_role_id": summary["target_role_id"],
                    "target_role": summary["target_role"],
                    "scenario_type": summary["scenario_type"],
                    "career_mode": summary["career_mode"],
                    "scenario_badge": summary["scenario_badge"],
                    "top_gap_summary": summary["top_gap_summary"],
                }
            )
            users[found_uname] = {"auth": auth, "profile": prof}
            _write_store(reg_store_path, users)
        else:
            overrides = _read_overrides(overrides_path)
            overrides[needle] = prof
            _write_overrides(overrides, overrides_path)

    return prof
