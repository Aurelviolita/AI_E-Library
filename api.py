"""REST API Produksi: BPJS Kesehatan AI e-Library Recommender Service.

Layanan backend siap deploy (FastAPI) untuk integrasi langsung ke portal
AI e-Library dan Human Capital Management (HCM) BPJS Kesehatan.

Fitur Utama:
1. Pemetaan Buku Baru ke Multikompetensi (Katalogisasi Otomatis e-Library)
2. Rekomendasi Buku Katalog untuk Menutup Competency Gap Karyawan
3. Penjelajahan Kamus 67 Kompetensi Kerja BPJS Kesehatan
4. Pencarian Koleksi 973 Buku Katalog e-Library
5. Dokumentasi Interaktif Swagger UI (/docs) & ReDoc (/redoc)
6. Dasbor Pengujian Web Interaktif di Root (/)
"""
from __future__ import annotations
import os
import re
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional
from urllib.parse import urlparse, parse_qs, quote
from urllib.request import urlopen, Request
import json
from functools import lru_cache

import pandas as pd
import numpy as np
from sklearn.metrics.pairwise import cosine_similarity
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

# Pastikan workspace root ada di path
ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.recommender import BookRecommender
from src.simulation import SIMULATION_PROFILES, run_simulation_recommendation
from src.job_roles import (
    DuplicateUsernameError,
    JobRoleNotFoundError,
    delete_registered_user,
    get_registered_auth_user,
    list_registered_users,
    load_job_roles,
    match_job_roles_by_skills,
    register_user_account,
)

# Inisialisasi Model Produksi
MODEL_DIR = ROOT / "models" / "best_model"
FALLBACK_MODEL_DIR = ROOT / "models" / "candidates" / "tfidf"
DASHBOARD_DIR = ROOT / "frontend" / "dist"

# Katalog embedding sengaja ringkas; metadata tautan disimpan dalam dataset asal.
@lru_cache(maxsize=1)
def book_source_index() -> dict[str, str]:
    source_file = ROOT / "data" / "dataset_buku_2000.csv"
    if not source_file.exists():
        return {}
    df = pd.read_csv(source_file, usecols=["book_id", "source_url"], dtype=str).fillna("")
    return {str(row.book_id): url for row in df.itertuples(index=False)
            if (url := safe_google_books_url(row.source_url))}

try:
    # Muat model terbaik (BGE-M3 dengan transparansi fallback jika resource terbatas)
    recommender = BookRecommender.load(MODEL_DIR, allow_fallback=True,
                                      local_files_only=os.environ.get('ELIBRARY_DOWNLOAD_MODEL', '0') != '1')
    print(f"[*] AI e-Library Engine Loaded: {recommender.model_name} (Aktual: {recommender.actual_model_name})")
except Exception as e:
    print(f"[!] Warning: Gagal memuat best_model ({e}), beralih ke TF-IDF candidate...")
    recommender = BookRecommender.load(FALLBACK_MODEL_DIR)

app = FastAPI(
    title="AI e-Library Recommendation API",
    description=(
        "API Layanan Rekomendasi Buku & Pemetaan Kompetensi Kerja. "
        "Dirancang untuk integrasi sistem Human Capital Management (HCM), Corporate University, "
        "dan portal perpustakaan digital (AI e-Library)."
    ),
    version="2.4.0",
    contact={
        "name": "Tim NLP & AI Kediklatan",
        "email": "learning@elibrary.local"
    }
)

# Aktifkan CORS agar frontend (React, Vue, Flutter, Next.js) dapat langsung memanggil API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount(
    "/dashboard-assets",
    StaticFiles(directory=DASHBOARD_DIR / "dashboard-assets", check_dir=False),
    name="dashboard-assets",
)
app.mount(
    "/sample-pdfs",
    StaticFiles(directory=DASHBOARD_DIR / "sample-pdfs", check_dir=False),
    name="sample-pdfs",
)


@app.get("/{asset_name}.png", include_in_schema=False)
def serve_public_png(asset_name: str):
    if asset_name not in {"logo", "favicon", "apple-touch-icon", "og-image", "og-logo"}:
        raise HTTPException(status_code=404, detail="Not found")
    file_path = DASHBOARD_DIR / f"{asset_name}.png"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(file_path, media_type="image/png")


# =============================================================================
# PYDANTIC SCHEMAS (REQUEST & RESPONSE MODELS)
# =============================================================================

class CompetencyItem(BaseModel):
    rank: int = Field(..., description="Urutan peringkat relevansi (1 = teratas)")
    competency_id: str = Field(..., description="Kode unik kompetensi BPJS (e.g. C023)")
    competency_name: str = Field(..., description="Nama resmi kompetensi kerja")
    score: float = Field(..., description="Skor kecocokan semantik (0.0 - 1.0)")
    confidence: str = Field(..., description="Tingkat keyakinan: SANGAT_TINGGI, TINGGI, SEDANG, INDIKATIF")
    model: str = Field(..., description="Nama model inferensi yang mengeksekusi")
    model_type: str = Field(..., description="Tipe arsitektur model (dense_biencoder / lexical)")
    is_fallback: bool = Field(..., description="Apakah inferensi menggunakan mode fallback")
    latency_breakdown_ms: dict[str, float] = Field(..., description="Rincian waktu inferensi per tahap (ms)")


class BookToCompetenciesRequest(BaseModel):
    title: str = Field(..., min_length=2, example="Healthcare Risk Mitigation Handbook", description="Judul buku (Bahasa Indonesia atau Inggris)")
    abstract: str = Field(..., min_length=5, example="This handbook discusses operational risk identification, clinical safety assessment, and compliance in hospital facilities.", description="Abstrak atau sinopsis buku")
    top_k: int = Field(5, ge=1, le=10, description="Jumlah maksimal rekomendasi kompetensi")
    min_score: Optional[float] = Field(None, ge=0.0, le=1.0, description="Ambang batas skor minimum (opsional, default adaptif)")


class BookToCompetenciesResponse(BaseModel):
    status: str = "success"
    query_title: str
    total_recommendations: int
    execution_time_ms: float
    recommendations: list[CompetencyItem]


class BookItem(BaseModel):
    rank: int
    book_id: str
    judul: str
    author: str
    tahun: str
    kategori: str
    abstrak: str = ""
    kompetensi: str = ""
    score: float
    skor_model: float
    model: str
    is_fallback: bool
    query_latency_ms: float


class CompetencyToBooksRequest(BaseModel):
    competency_id: str = Field(..., example="C023", description="ID Kompetensi BPJS (e.g. C023 untuk Risk Management)")
    top_k: int = Field(5, ge=1, le=20, description="Jumlah rekomendasi buku yang diinginkan")
    categories: list[str] | None = Field(None, description="Nama kategori katalog yang disertakan sebelum menentukan peringkat")


class CompetencyToBooksResponse(BaseModel):
    status: str = "success"
    competency_id: str
    competency_name: str
    total_books: int
    query_time_ms: float
    books: list[BookItem]


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    active_model: str
    model_type: str
    is_fallback: bool
    catalog_books_count: int
    competencies_count: int
    uptime_seconds: float
    embedding_dimension: int | None = None
    new_book_model_ready: bool = False
    catalog_embeddings_ready: bool = False
    catalog_exported_at: str | None = None


START_TIME = time.time()


# =============================================================================
# ENDPOINTS
# =============================================================================

@app.get("/", response_class=HTMLResponse, tags=["Dashboard"])
def home_dashboard():
    """Dasbor visual interaktif Pusat Wawasan Pembelajaran AI e-Library BPJS Kesehatan."""
    index = DASHBOARD_DIR / "index.html"
    if not index.is_file():
        return HTMLResponse(
            "<h1>Dasbor belum dibangun</h1><p>Jalankan npm ci dan npm run build di folder frontend.</p>",
            status_code=503,
        )
    return FileResponse(index, media_type="text/html")


@app.get("/health", response_model=HealthResponse, tags=["Sistem"])
def health_check():
    """Pengecekan status kesehatan layanan backend dan model inferensi aktif."""
    model_type_str = (
        "dense_biencoder" if (recommender.model_name in ("bge_m3", "e5") and not recommender.is_fallback_active)
        else "lexical_tfidf_fallback" if recommender.is_fallback_active
        else "lexical_tfidf" if recommender.model_name == "tfidf"
        else "lexical_bm25"
    )
    # Precomputed katalog tersedia untuk pencarian, tetapi belum tentu tersedia
    # bobot neural untuk encoding judul/abstrak buku yang baru.
    from importlib.util import find_spec
    weights_present = any((ROOT / 'local_models' / 'bge-m3').glob('*.safetensors')) if (ROOT / 'local_models' / 'bge-m3').exists() else False
    encoder_ready = recommender._encoder is not None or (find_spec('sentence_transformers') is not None and weights_present)
    catalog_ready = (MODEL_DIR / 'catalog_vectors.npy').exists()
    return {
        "status": "healthy",
        "new_book_model_ready": bool(encoder_ready or recommender._fallback_vectorizer is not None),
        "catalog_embeddings_ready": bool(catalog_ready),
        "service": "AI e-Library Recommendation API",
        "version": "2.3.0",
        "active_model": recommender.actual_model_name,
        "model_type": model_type_str,
        "is_fallback": recommender.is_fallback_active,
        "catalog_books_count": len(recommender.catalog) if recommender.catalog is not None else 0,
        "competencies_count": len(recommender.profiles),
        "uptime_seconds": round(time.time() - START_TIME, 2),
        "embedding_dimension": recommender.manifest.get("embedding_dimension") if model_type_str == "dense_biencoder" else None,
        "catalog_exported_at": recommender.manifest.get("export_timestamp"),
    }


@app.post("/api/v1/recommend-competencies", response_model=BookToCompetenciesResponse, tags=["Rekomendasi e-Library"])
def map_book_to_competencies(req: BookToCompetenciesRequest):
    """
    Fungsi 1: Pemetaan Buku Baru ke Multikompetensi (Katalogisasi Otomatis AI e-Library).
    
    Menerima judul dan abstrak buku baru (Bahasa Indonesia atau Inggris), lalu
    menghasilkan 1 hingga 5 kompetensi kerja BPJS Kesehatan yang paling relevan
    menggunakan kalibrasi ambang dinamis (Dynamic Score Margin).
    """
    t0 = time.perf_counter()
    try:
        results = recommender.map_book(
            title=req.title,
            abstract=req.abstract,
            top_k=req.top_k,
            min_score=req.min_score
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))

    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    return {
        "status": "success",
        "query_title": req.title,
        "total_recommendations": len(results),
        "execution_time_ms": round(elapsed_ms, 2),
        "recommendations": results
    }


@app.post("/api/v1/recommend-books", response_model=CompetencyToBooksResponse, tags=["Rekomendasi e-Library"])
def recommend_books_for_competency(req: CompetencyToBooksRequest):
    """
    Fungsi 2: Rekomendasi Buku Katalog untuk Menutup Competency Gap Pegawai.
    
    Menerima ID Kompetensi BPJS (misal C023 - Risk Management), lalu mengambil
    daftar buku katalog terbaik yang paling sesuai untuk dipelajari pegawai.
    Beroperasi secara super cepat (~3.8 ms) menggunakan matriks vektor terkomputasi.
    """
    t0 = time.perf_counter()
    try:
        books = recommender.recommend_books_for_competency(
            competency_id=req.competency_id,
            top_k=req.top_k,
            categories=req.categories,
        )
    except KeyError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e))

    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    # Cari nama kompetensi
    comp_row = recommender.profiles[recommender.profiles["competency_id"] == req.competency_id]
    comp_name = comp_row.iloc[0]["competency_name"] if len(comp_row) > 0 else req.competency_id

    return {
        "status": "success",
        "competency_id": req.competency_id,
        "competency_name": comp_name,
        "total_books": len(books),
        "query_time_ms": round(elapsed_ms, 2),
        "books": books
    }


@app.get("/api/v1/competencies", tags=["Data Referensi"])
def list_competencies():
    """Mengambil daftar lengkap 67 profil kompetensi kerja BPJS Kesehatan."""
    comps = recommender.profiles[["competency_id", "competency_name"]].to_dict(orient="records")
    return {
        "status": "success",
        "total": len(comps),
        "competencies": comps
    }


@app.get("/api/v1/catalog", tags=["Data Referensi"])
def list_catalog_books(
    q: Optional[str] = Query(None, description="Kata kunci pencarian judul atau penulis"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    category: Optional[list[str]] = Query(None, description="Kategori buku yang dicari"),
    sort: Optional[Literal["newest", "oldest", "title"]] = Query(None, description="Urutan tahun terbit atau judul"),
):
    """Mencari atau menampilkan daftar koleksi katalog buku e-Library internal BPJS."""
    if recommender.catalog is None:
        raise HTTPException(status_code=503, detail="Katalog buku belum dimuat")

    df = recommender.catalog
    if q:
        q_lower = q.lower()
        matching_titles = df["judul"].str.lower().str.contains(q_lower, regex=False, na=False)
        matching_authors = df["author"].str.lower().str.contains(q_lower, regex=False, na=False)
        df = df[matching_titles | matching_authors]
    if category:
        df = df[df["kategori_buku"].isin(category)]
    if sort in ("newest", "oldest"):
        df = df.sort_values("tahun", ascending=sort == "oldest", key=lambda years: pd.to_numeric(years, errors="coerce"), kind="stable")
    elif sort == "title":
        df = df.sort_values("judul", key=lambda titles: titles.str.strip().str.casefold(), kind="stable")

    total_matched = len(df)
    subset = df.iloc[offset:offset+limit]
    cols = [c for c in ["book_id", "judul", "author", "tahun", "kategori_buku"] if c in subset.columns]
    books = subset[cols].to_dict(orient="records")

    return {
        "status": "success",
        "total_matched": total_matched,
        "limit": limit,
        "offset": offset,
        "books": books
    }


class CatalogBookDetail(BaseModel):
    book_id: str
    abstrak: str
    source_url: str | None = None


def safe_google_books_url(raw: object) -> str | None:
    """Hanya izinkan tautan HTTPS/HTTP dari host Google Books resmi."""
    if not isinstance(raw, str) or not raw.strip():
        return None
    parsed = urlparse(raw.strip())
    allowed = {"books.google.co.id", "books.google.com", "play.google.com"}
    if parsed.scheme not in ("https", "http") or parsed.hostname not in allowed:
        return None
    return parsed._replace(scheme="https").geturl()


def google_books_volume_id(source_url: str | None) -> str | None:
    if not source_url:
        return None
    parsed = urlparse(source_url)
    volume_id = parse_qs(parsed.query).get("id", [None])[0]
    if volume_id and len(volume_id) <= 80 and all(c.isalnum() or c in "_-" for c in volume_id):
        return volume_id
    return None


@lru_cache(maxsize=1)
def book_identity_index() -> dict[str, dict[str, str]]:
    """Identitas buku dari katalog sumber untuk verifikasi cover asli."""
    source_file = ROOT / "data" / "dataset_buku_2000.csv"
    if not source_file.exists():
        return {}
    df = pd.read_csv(source_file, usecols=["book_id", "judul", "author", "isbn"], dtype=str).fillna("")
    return {str(row.book_id): {"title": str(row.judul), "author": str(row.author),
                               "isbn": str(row.isbn)} for row in df.itertuples(index=False)}


@lru_cache(maxsize=1024)
def google_books_volume(volume_id: str) -> dict:
    """Lookup Google Books berdasarkan volume ID asli; tidak mencari gambar berdasarkan kata kunci."""
    endpoint = f"https://www.googleapis.com/books/v1/volumes/{quote(volume_id, safe='')}"
    request = Request(endpoint, headers={"User-Agent": "AI-eLibrary-Prototype/2.4"})
    with urlopen(request, timeout=4) as response:
        return json.load(response)


def normalized_title(value: str) -> str:
    import re
    import unicodedata
    value = unicodedata.normalize("NFKD", value).casefold()
    return " ".join(re.findall(r"[a-z0-9]+", value))


def verified_cover_url(payload: dict, identity: dict[str, str]) -> tuple[str | None, str]:
    """Tolak thumbnail ketika identitas volume tidak cocok dengan katalog."""
    from difflib import SequenceMatcher
    volume = payload.get("volumeInfo") or {}
    expected_title = normalized_title(identity.get("title", ""))
    actual_title = normalized_title(str(volume.get("title") or ""))
    isbn = "".join(c for c in identity.get("isbn", "") if c.isdigit() or c.upper() == "X")
    isbn_match = bool(isbn and isbn in {
        "".join(c for c in str(item.get("identifier", "")) if c.isdigit() or c.upper() == "X")
        for item in volume.get("industryIdentifiers", []) if item.get("type") in ("ISBN_10", "ISBN_13")
    })
    title_match = bool(expected_title and actual_title and
                       (expected_title == actual_title or
                        SequenceMatcher(None, expected_title, actual_title).ratio() >= 0.88))
    if not (isbn_match or title_match):
        return None, "identity_mismatch"
    images = volume.get("imageLinks") or {}
    raw = images.get("thumbnail") or images.get("smallThumbnail")
    if not isinstance(raw, str):
        return None, "no_official_thumbnail"
    url = urlparse(raw)
    hostname = (url.hostname or "").lower()
    allowed = (hostname in ("books.google.com", "books.google.co.id", "books.googleusercontent.com")
               or hostname.endswith(".googleusercontent.com") or hostname.endswith(".ggpht.com"))
    if url.scheme not in ("http", "https") or not allowed:
        return None, "unsafe_thumbnail_url"
    return url._replace(scheme="https").geturl(), "verified_google_books"


@app.get("/api/v1/catalog/{book_id}/cover", tags=["Data Referensi"])
def get_catalog_cover(book_id: str):
    """Hanya cover Google Books yang terverifikasi identitasnya, selain itu placeholder UI."""
    identity = book_identity_index().get(book_id)
    if identity is None:
        raise HTTPException(status_code=404, detail="Buku tidak ditemukan")
    volume_id = google_books_volume_id(book_source_index().get(book_id))
    if not volume_id:
        return {"book_id": book_id, "cover_url": None, "status": "source_unavailable"}
    try:
        cover_url, status_code = verified_cover_url(google_books_volume(volume_id), identity)
        return {"book_id": book_id, "cover_url": cover_url, "status": status_code}
    except Exception:
        return {"book_id": book_id, "cover_url": None, "status": "metadata_unavailable"}


@lru_cache(maxsize=1024)
def google_books_access(volume_id: str) -> dict:
    """Metadata akses Google Books, diminta saat pengguna membuka detail buku.

    Tidak perlu API key untuk lookup publik; bila jaringan/rate limit gagal,
    caller tetap memperoleh source_url yang tersimpan pada katalog.
    """
    payload = google_books_volume(volume_id)
    access = payload.get("accessInfo") or {}
    volume = payload.get("volumeInfo") or {}
    viewability = access.get("viewability", "UNKNOWN")
    return {
        "viewability": viewability,
        "is_full_readable": bool(access.get("accessViewStatus") == "FULL_PUBLIC_DOMAIN" or viewability == "ALL_PAGES"),
        "preview_url": safe_google_books_url(volume.get("previewLink")) if viewability in ("PARTIAL", "ALL_PAGES") else None,
        "web_reader_url": safe_google_books_url(access.get("webReaderLink")) if viewability in ("PARTIAL", "ALL_PAGES") else None,
    }


@app.get("/api/v1/catalog/{book_id}", response_model=CatalogBookDetail, tags=["Data Referensi"])
def get_catalog_book(book_id: str):
    """Mengambil ringkasan buku dari data katalog."""
    catalog = recommender.catalog
    if catalog is None:
        raise HTTPException(status_code=503, detail="Katalog buku belum dimuat")

    matches = catalog.loc[catalog["book_id"] == book_id]
    if matches.empty:
        raise HTTPException(status_code=404, detail="Buku tidak ditemukan")

    row = matches.iloc[0]
    return {"book_id": book_id, "abstrak": str(row.get("abstrak", "")),
            "source_url": book_source_index().get(str(book_id))}


@app.get("/api/v1/catalog/{book_id}/access", tags=["Akses Buku"])
def get_book_access(book_id: str):
    """Cek ketersediaan preview secara on-demand; tidak menyediakan file buku penuh."""
    catalog = recommender.catalog
    if catalog is None:
        raise HTTPException(status_code=503, detail="Katalog belum dimuat")
    matches = catalog.loc[catalog["book_id"] == book_id]
    if matches.empty:
        raise HTTPException(status_code=404, detail="Buku tidak ditemukan")
    source_url = book_source_index().get(str(book_id))
    result = {"book_id": book_id, "source_url": source_url,
              "preview_url": None, "web_reader_url": None,
              "viewability": "UNKNOWN", "is_full_readable": False,
              "verification": "unavailable"}
    volume_id = google_books_volume_id(source_url)
    if volume_id:
        try:
            result.update(google_books_access(volume_id))
            result["verification"] = "google_books_api"
        except Exception:
            result["verification"] = "metadata_unavailable"
    return result


# =============================================================================
# PERSONALIZED LEARNING (ASSESSMENT DRIVEN; NO EMPLOYEE DATA PERSISTENCE)
# =============================================================================
from src.personalized_learning import calculate_gaps, merge_learning_recommendations
from src.hybrid_retrieval import HybridCatalogRetriever
from src.rl_bandit import (
    DuplicateFeedbackError,
    RLAlgorithm,
    RLLabManager,
    RecommendationNotFoundError,
)
from src.standalone_comparison import StandaloneModelComparator
from functools import lru_cache

@lru_cache(maxsize=1)
def get_hybrid_retriever():
    return HybridCatalogRetriever(recommender, FALLBACK_MODEL_DIR)


@lru_cache(maxsize=1)
def get_standalone_comparator():
    return StandaloneModelComparator(recommender, outputs_dir=ROOT / "outputs")


@lru_cache(maxsize=1)
def get_rl_manager():
    return RLLabManager(
        recommender,
        log_path=ROOT / "outputs" / "rl_feedback_log.jsonl",
        benchmark_csv_path=ROOT / "outputs" / "rl_benchmark_comparison.csv",
        benchmark_json_path=ROOT / "outputs" / "rl_benchmark_summary.json",
    )


class StandaloneCompareRequest(BaseModel):
    competency_id: str = Field(..., examples=["C023"], description="ID Kompetensi BPJS")
    top_k: int = Field(10, ge=1, le=20, description="Jumlah buku Top-K per algoritma")
    algorithms: list[str] | None = Field(
        None,
        description="Daftar algoritma independen (bm25, tfidf, fasttext, e5, bge_m3, bge_reranker). Kosong = semua.",
    )


@app.get("/api/v1/models/comparison", tags=["Perbandingan Model Independen"])
def get_models_comparison():
    """Ringkasan perbandingan resmi 6 model NLP independen (tanpa penggabungan hybrid) dan hasil benchmark RL."""
    comp = get_standalone_comparator()
    summary = comp.get_evaluation_summary()
    rl_bench_path = ROOT / "outputs" / "rl_benchmark_summary.json"
    if rl_bench_path.exists():
        summary["rl_benchmark"] = json.loads(rl_bench_path.read_text(encoding="utf-8"))
    return summary


@app.post("/api/v1/recommend-books/compare", tags=["Perbandingan Model Independen"])
def compare_standalone_models(req: StandaloneCompareRequest):
    """Membandingkan hasil rekomendasi Top-K buku per algoritma NLP secara satu per satu (non-hybrid)."""
    comp = get_standalone_comparator()
    try:
        return comp.compare_for_competency(
            req.competency_id,
            top_k=req.top_k,
            algorithms=req.algorithms,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class RLRecommendRequest(BaseModel):
    competency_id: str = Field(..., examples=["C023"])
    algorithm: RLAlgorithm = Field("linucb", description="linucb, thompson_sampling, neural_bandit, atau baseline_bge_m3")
    current_level: float = Field(2.0, ge=0.0, le=100.0)
    required_level: float = Field(4.0, ge=0.0, le=100.0)
    importance: float = Field(4.0, ge=1.0, le=5.0)
    scale_max: float = Field(5.0, gt=0.0, le=100.0)
    top_k: int = Field(10, ge=1, le=20)
    categories: list[str] | None = None


class RLFeedbackRequest(BaseModel):
    recommendation_id: str = Field(..., min_length=3)
    book_id: str = Field(..., min_length=1)
    rating: int = Field(..., ge=1, le=5, description="Rating pengguna 1 (tidak relevan) hingga 5 (sangat relevan)")
    user_id: str | None = None


class RLBenchmarkRequest(BaseModel):
    competency_ids: list[str] | None = None
    n_rounds: int = Field(80, ge=10, le=500)
    candidate_pool: int = Field(20, ge=5, le=50)
    seed: int = Field(42)


@app.post("/api/v1/rl/recommend", tags=["Reinforcement Learning"])
def rl_recommend(req: RLRecommendRequest):
    """Rekomendasi Top-K buku menggunakan Contextual Bandit RL (tanpa aturan manual rule-based)."""
    mgr = get_rl_manager()
    try:
        return mgr.recommend(
            competency_id=req.competency_id,
            algorithm=req.algorithm,
            current_level=req.current_level,
            required_level=req.required_level,
            importance=req.importance,
            scale_max=req.scale_max,
            top_k=req.top_k,
            categories=req.categories,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/v1/rl/feedback", tags=["Reinforcement Learning"])
def rl_feedback(req: RLFeedbackRequest):
    """Menerima rating 1-5 dari pengguna dan langsung memperbarui bobot policy RL (menolak feedback ganda)."""
    mgr = get_rl_manager()
    try:
        return mgr.submit_feedback(
            recommendation_id=req.recommendation_id,
            book_id=req.book_id,
            rating=req.rating,
            user_id=req.user_id,
        )
    except DuplicateFeedbackError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RecommendationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class RLDirectRatingRequest(BaseModel):
    competency_id: str = Field(..., min_length=2)
    book_id: str = Field(..., min_length=1)
    rating: int = Field(..., ge=1, le=5)
    current_level: float = Field(1.0, ge=0.0, le=5.0)
    required_level: float = Field(4.0, ge=0.0, le=5.0)
    importance: float = Field(4.0, ge=1.0, le=5.0)
    user_id: str | None = None
    algorithm: RLAlgorithm = "linucb"


@app.post("/api/v1/rl/rate", tags=["Reinforcement Learning"])
def rl_direct_rate(req: RLDirectRatingRequest):
    """Mencatat rating buku 1-5 langsung dari dashboard/simulasi dan memperbarui bobot policy RL."""
    mgr = get_rl_manager()
    try:
        return mgr.record_direct_rating(
            competency_id=req.competency_id,
            book_id=req.book_id,
            rating=req.rating,
            current_level=req.current_level,
            required_level=req.required_level,
            importance=req.importance,
            user_id=req.user_id,
            algorithm=req.algorithm,
        )
    except DuplicateFeedbackError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (RecommendationNotFoundError, KeyError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/v1/rl/status", tags=["Reinforcement Learning"])
def rl_status():
    """Status policy Reinforcement Learning aktif (LinUCB, Thompson Sampling, Neural Bandit, Baseline)."""
    return get_rl_manager().status()


@app.post("/api/v1/rl/reset", tags=["Reinforcement Learning"])
def rl_reset():
    """Mengatur ulang state policy RL dan log feedback lokal."""
    return get_rl_manager().reset()


@app.get("/api/v1/rl/benchmark", tags=["Reinforcement Learning"])
def rl_benchmark_get(n_rounds: int = Query(80, ge=10, le=500), seed: int = Query(42)):
    """Menjalankan atau mengambil hasil benchmark simulasi terkontrol 3 RL vs Baseline BGE-M3."""
    try:
        return get_rl_manager().run_comparative_benchmark(n_rounds=n_rounds, seed=seed)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/v1/rl/benchmark", tags=["Reinforcement Learning"])
def rl_benchmark_post(req: RLBenchmarkRequest):
    """Menjalankan benchmark simulasi terkontrol 4 kebijakan (LinUCB, Thompson Sampling, Neural Bandit, Baseline BGE-M3)."""
    try:
        return get_rl_manager().run_comparative_benchmark(
            competency_ids=req.competency_ids,
            n_rounds=req.n_rounds,
            candidate_pool=req.candidate_pool,
            seed=req.seed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

class AssessmentCompetency(BaseModel):
    competency_id: str = Field(..., examples=['C023'])
    current_level: float = Field(..., ge=0, description='Nilai hasil asesmen')
    required_level: float = Field(..., ge=0, description='Standar jabatan')
    importance: float = Field(3, ge=1, le=5, description='Prioritas jabatan; asumsi 1–5')

class PersonalizedRequest(BaseModel):
    assessment_source: Literal["simulasi", "hasil_asesmen_resmi"] = "simulasi"
    assessments: list[AssessmentCompetency] = Field(..., min_length=1, max_length=67)
    scale_max: float = Field(5, gt=0, le=100)
    top_k: int = Field(10, ge=1, le=20)
    categories: list[str] | None = None
    retrieval_mode: Literal["dense", "hybrid"] = "dense"

@app.post('/api/v1/personalized-learning', tags=['Rekomendasi e-Library'])
def personalized_learning(req: PersonalizedRequest):
    """Identifikasi gap skor aktual-target dan peringkat buku lintas kompetensi.

    Tidak menggunakan/menyimpan nama, NIP, atau data personal. Skema skor adalah
    asumsi demonstrasi sampai standar asesmen organisasi disepakati.
    """
    names = dict(zip(recommender.profiles['competency_id'], recommender.profiles['competency_name']))
    try:
        gaps = calculate_gaps([x.model_dump() for x in req.assessments], names, scale_max=req.scale_max)
        if req.retrieval_mode == 'hybrid':
            if recommender.model_name != 'bge_m3':
                raise ValueError('Hybrid RRF membutuhkan artefak BGE-M3 sebagai model utama')
            hybrid = get_hybrid_retriever()
            fetch = lambda cid, top_k: hybrid.search(cid, top_k=top_k, categories=req.categories)
        else:
            fetch = lambda cid, top_k: recommender.recommend_books_for_competency(
                cid, top_k=top_k, categories=req.categories)
        books = merge_learning_recommendations(
            gaps, fetch,
            top_k=req.top_k,
        )
        for book in books:
            book['source_url'] = book_source_index().get(str(book['book_id']))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {'status': 'success', 'gap_count': len(gaps),
            'gaps': [vars(x) for x in gaps], 'books': books,
            'method': 'weighted_competency_gap_and_' + req.retrieval_mode + '_retrieval',
            'assessment_source': req.assessment_source,
            'assessment_note': ('Simulasi ilustratif, bukan hasil asesmen organisasi.' if req.assessment_source == 'simulasi' else 'Angka diinput pengguna dari dokumen asesmen; sistem tidak memvalidasi keaslian atau standar jabatan.'),
            'disclaimer': ('Rekomendasi berbasis relevansi semantik dan skor kebutuhan belajar, '
                           'bukan bukti peningkatan kompetensi. Periksa kesesuaian bahan bacaan.')}


# =============================================================================
# SIMULASI COMPETENCY GAP (USER 1, USER 2, USER 3 DEMONSTRATION)
# =============================================================================

@app.get('/api/v1/simulation/profiles', tags=['Simulasi Competency Gap'])
def get_simulation_profiles():
    """Mengambil daftar 3 profil dummy karyawan untuk simulasi demonstrasi."""
    return {"status": "success", "profiles": SIMULATION_PROFILES}


@app.get('/api/v1/simulation/recommend/{user_id}', tags=['Simulasi Competency Gap'])
def get_simulation_recommendation(
    user_id: str,
    retrieval_mode: Literal["dense", "hybrid"] = Query("dense", description="Mode retrieval AI (dense atau hybrid)"),
    top_k: int = Query(10, ge=1, le=20),
    target_role_id: Optional[str] = Query(None, description="Opsional: ID jabatan tujuan lintas bidang"),
):
    """Menjalankan rekomendasi 10 buku berbasis skenario kompetensi untuk profil user terpilih."""
    names = dict(zip(recommender.profiles['competency_id'], recommender.profiles['competency_name']))
    names['C057'] = "Machine Learning (IT Software Dev)"
    names['C065'] = "Data Management"
    names['ML_EVAL'] = "Evaluasi Model Machine Learning"
    names['MLOPS'] = "MLOps & Arsitektur AI Lanjutan"

    # Muat vektor simulasi pra-komputasi untuk ML, Evaluasi Model, dan MLOps
    sim_dense_path = ROOT / "models" / "simulation_vectors.npz"
    sim_tfidf_path = ROOT / "models" / "simulation_tfidf_vectors.npz"
    sim_dense = np.load(sim_dense_path) if sim_dense_path.exists() else None
    sim_tfidf = np.load(sim_tfidf_path) if sim_tfidf_path.exists() else None
    cat_vecs = np.load(recommender.artifact_dir / "catalog_vectors.npy")

    key_map = {"C057": "ML_FOUNDATION", "ML_EVAL": "ML_EVAL", "MLOPS": "MLOPS"}

    if retrieval_mode == 'hybrid':
        if recommender.model_name != 'bge_m3':
            raise HTTPException(status_code=400, detail='Hybrid RRF membutuhkan model utama BGE-M3')
        hybrid = get_hybrid_retriever()

        def fetch(cid, top_k=10):
            if sim_dense and sim_tfidf and cid in key_map:
                k = key_map[cid]
                dense = np.dot(cat_vecs, sim_dense[k])
                lexical = cosine_similarity(hybrid.catalog_vectors, sim_tfidf[k].reshape(1, -1)).ravel()
                dense_order = np.argsort(-dense)
                lex_order = np.argsort(-lexical)
                rrf = np.zeros(len(recommender.catalog))
                for o in (dense_order, lex_order):
                    for rank, idx in enumerate(o, 1):
                        rrf[idx] += 1 / (60 + rank)
                top_indices = np.argsort(-rrf)[:top_k]
                res = []
                for rank, idx in enumerate(top_indices, 1):
                    row = recommender.catalog.iloc[idx]
                    res.append({
                        'rank': rank,
                        'book_id': str(row['book_id']),
                        'judul': str(row['judul']),
                        'author': str(row.get('author', '')),
                        'tahun': str(row.get('tahun', '')),
                        'kategori': str(row.get('kategori_buku', '')),
                        'score': round(float(dense[idx]), 4),
                        'skor_model': round(float(dense[idx]), 4),
                        'rrf_score': round(float(rrf[idx]), 5),
                        'lexical_score': round(float(lexical[idx]), 4),
                        'model': 'hybrid_rrf_bge_m3_tfidf'
                    })
                return res
            return hybrid.search(cid, top_k=top_k)
    else:
        def fetch(cid, top_k=10):
            if sim_dense and cid in key_map:
                k = key_map[cid]
                dense = np.dot(cat_vecs, sim_dense[k])
                top_indices = np.argsort(-dense)[:top_k]
                res = []
                for rank, idx in enumerate(top_indices, 1):
                    row = recommender.catalog.iloc[idx]
                    res.append({
                        'rank': rank,
                        'book_id': str(row['book_id']),
                        'judul': str(row['judul']),
                        'author': str(row.get('author', '')),
                        'tahun': str(row.get('tahun', '')),
                        'kategori': str(row.get('kategori_buku', '')),
                        'score': round(float(dense[idx]), 4),
                        'skor_model': round(float(dense[idx]), 4),
                        'model': 'bge_m3_precomputed'
                    })
                return res
            return recommender.recommend_books_for_competency(cid, top_k=top_k)

    try:
        res = run_simulation_recommendation(
            user_id,
            fetch,
            names,
            top_k=top_k,
            retrieval_mode=retrieval_mode,
            target_role_id=target_role_id,
        )
        for book in res['books']:
            book_id = str(book['book_id'])
            book['source_url'] = book_source_index().get(book_id)
            vol_id = google_books_volume_id(book['source_url'])
            if vol_id:
                book['google_id'] = vol_id
                book['embed_url'] = f"https://books.google.com/books?id={vol_id}&printsec=frontcover&output=embed"
                book['reader_url'] = f"https://books.google.com/books?id={vol_id}&printsec=frontcover"
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    res['retrieval_mode'] = retrieval_mode
    return res


# =============================================================================
# AUTENTIKASI SESI PENGGUNA (USER 1, USER 2, USER 3, USER 4)
# =============================================================================
AUTH_USERS = {
    "raka.pratama@gmail.com": {
        "id": "user_1",
        "username": "raka.pratama@gmail.com",
        "aliases": ["user1"],
        "password": "password",
        "name": "Raka Pratama",
        "job_role_id": "ROLE_286",
        "current_role": "Staf Manajemen Aset",
        "unit_kerja": "Kedeputian Bidang Sumber Daya Sarana dan Umum",
        "direktorat": "Direktorat Sumber Daya Manusia Dan Umum",
        "target_role": "Analis Manajemen Aset Pratama",
        "scenario_type": "single_gap",
        "career_mode": "single_step",
        "scenario_badge": "Naik 1 Jabatan · Gap 2",
        "top_gap_summary": "Target naik 1 tingkat ke Analis Manajemen Aset Pratama dengan Gap 2 pada Procurement (aktual 1 dari 3)."
    },
    "siti.rahmawati@gmail.com": {
        "id": "user_2",
        "username": "siti.rahmawati@gmail.com",
        "aliases": ["user2"],
        "password": "password",
        "name": "Siti Rahmawati",
        "job_role_id": "ROLE_012",
        "current_role": "Staf Komunikasi Publik dan Hubungan Masyarakat",
        "unit_kerja": "Kedeputian Bidang Komunikasi Organisasi",
        "direktorat": "Direktorat Utama",
        "target_role": "Deputi Direksi Bidang Komunikasi Organisasi",
        "scenario_type": "multi_gap",
        "career_mode": "full_roadmap",
        "scenario_badge": "Roadmap 5 Tahap · Gap 3",
        "top_gap_summary": "Roadmap penuh 5 tahap dari Staf hingga Deputi Direksi Komunikasi Organisasi. Prioritas utama: Gap 3 pada Negotiation Skill."
    },
    "hendra.wijaya@gmail.com": {
        "id": "user_3",
        "username": "hendra.wijaya@gmail.com",
        "aliases": ["user3"],
        "password": "password",
        "name": "Hendra Wijaya",
        "job_role_id": "ROLE_276",
        "current_role": "Asisten Deputi Manajemen Aset dan Rumah Tangga",
        "unit_kerja": "Kedeputian Bidang Sumber Daya Sarana dan Umum",
        "direktorat": "Direktorat Sumber Daya Manusia Dan Umum",
        "target_role": "Mode Pengayaan Inti & Strategis (Gap 0)",
        "scenario_type": "zero_gap",
        "career_mode": "enrichment",
        "scenario_badge": "Asdep · Gap 0 · Pengayaan & Strategis",
        "top_gap_summary": "Seluruh kompetensi Asisten Deputi Manajemen Aset dan Rumah Tangga terpenuhi (Gap 0). Rekomendasi mencakup pengayaan inti dan pengayaan strategis."
    },
    "nabila.putri@gmail.com": {
        "id": "user_4",
        "username": "nabila.putri@gmail.com",
        "aliases": ["user4"],
        "password": "password",
        "name": "Nabila Putri",
        "job_role_id": "ROLE_327",
        "current_role": "Asisten Deputi Perencanaan dan Tata Kelola Data",
        "unit_kerja": "Kedeputian Bidang Manajemen Data dan Informasi",
        "direktorat": "Direktorat Teknologi Informasi",
        "target_role": "Deputi Direksi Bidang Tata Kelola, Risiko, dan Kepatuhan Internal",
        "default_target_role_id": "ROLE_173",
        "scenario_type": "zero_gap",
        "career_mode": "cross_role",
        "scenario_badge": "Asdep · Gap 0 · Naik Lintas Bidang",
        "top_gap_summary": "Seluruh kompetensi Asisten Deputi Perencanaan dan Tata Kelola Data terpenuhi (Gap 0). Target lintas bidang aktif dengan rekomendasi otomatis."
    },
    "admin.sdm@gmail.com": {
        "id": "admin",
        "username": "admin.sdm@gmail.com",
        "aliases": ["admin"],
        "password": "admin123",
        "name": "Dimas Mahendra",
        "role": "admin",
        "current_role": "Administrator SDM & Corporate University",
        "unit_kerja": "Kedeputian Bidang Manajemen Talenta dan Budaya",
        "direktorat": "Direktorat Sumber Daya Manusia Dan Umum",
        "target_role": "Tata Kelola Kompetensi & Analitik Perpustakaan",
        "scenario_type": "zero_gap",
        "scenario_badge": "SUPER ADMIN",
        "top_gap_summary": "Pusat Kendali Jabatan, Pemetaan 973 Buku, Statistik Gap Karyawan, dan Evaluasi Rekomendasi."
    }
}

class SkillSelectionInput(BaseModel):
    competency_id: str = Field(..., min_length=2)
    mastered: bool = False
    current_level: Optional[float] = Field(None, ge=0.0, le=5.0)
    required_level: Optional[float] = Field(None, ge=1.0, le=5.0)


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=4, max_length=64)
    job_role_id: str = Field("CUSTOM_NO_ROLE")
    skills: list[SkillSelectionInput] = Field(default_factory=list)


class JobRoleMatchRequest(BaseModel):
    skill_ids: list[str] = Field(default_factory=list)
    top_k: int = Field(5, ge=1, le=10)


class LoginRequest(BaseModel):
    username: str
    password: Optional[str] = "password"


def _sanitize_auth_user(user: dict) -> dict:
    clean = {k: v for k, v in user.items() if k not in ("password", "aliases")}
    clean["role"] = str(clean.get("role", "user"))
    return clean


@app.get('/api/v1/admin/overview', tags=['Super Admin Dashboard'])
def admin_overview():
    """Mengagregasi data KPI, sebaran gap karyawan, kamus jabatan, kategori buku, serta metrik NLP & RL untuk Super Admin."""
    roles = load_job_roles()
    reg_records = list_registered_users()
    mgr = get_rl_manager()
    rl_status_data = mgr.status()

    # Gabungkan 4 akun demo karyawan + seluruh akun registrasi baru
    unified_users: list[dict] = []
    profiles_for_stats: list[dict] = []

    auth_by_id = {u["id"]: u["username"] for u in AUTH_USERS.values()}
    for prof in SIMULATION_PROFILES:
        assessments = prof.get("assessments", [])
        gap_cnt = sum(1 for a in assessments if float(a.get("gap", 0)) > 0)
        mastered_cnt = sum(1 for a in assessments if float(a.get("gap", 0)) == 0)
        profiles_for_stats.append(prof)
        unified_users.append(
            {
                "id": prof["id"],
                "username": auth_by_id.get(prof["id"], prof["id"].replace("_", "")),
                "name": prof["name"],
                "source": "Akun Pegawai",
                "can_delete": False,
                "current_role": prof["current_role"],
                "scenario_type": prof["scenario_type"],
                "scenario_badge": prof["scenario_badge"],
                "gap_count": gap_cnt,
                "mastered_count": mastered_cnt,
                "top_gap_summary": prof.get("top_gap_summary", ""),
                "assessments": assessments,
            }
        )

    for rec in reg_records:
        auth = rec["auth"]
        prof = rec["profile"]
        assessments = prof.get("assessments", [])
        gap_cnt = sum(1 for a in assessments if float(a.get("gap", 0)) > 0)
        mastered_cnt = sum(1 for a in assessments if float(a.get("gap", 0)) == 0)
        profiles_for_stats.append(prof)
        unified_users.append(
            {
                "id": prof["id"],
                "username": auth["username"],
                "name": prof["name"],
                "source": "Registrasi Baru",
                "can_delete": True,
                "current_role": prof["current_role"],
                "scenario_type": prof["scenario_type"],
                "scenario_badge": prof["scenario_badge"],
                "gap_count": gap_cnt,
                "mastered_count": mastered_cnt,
                "top_gap_summary": prof.get("top_gap_summary", ""),
                "assessments": assessments,
            }
        )

    # Distribusi skenario
    scen_counts = {"single_gap": 0, "multi_gap": 0, "zero_gap": 0}
    comp_gap_agg: dict[str, dict] = {}
    total_active_gaps = 0
    for prof in profiles_for_stats:
        stype = str(prof.get("scenario_type", "single_gap"))
        if stype in scen_counts:
            scen_counts[stype] += 1
        for a in prof.get("assessments", []):
            gap_val = float(a.get("gap", 0))
            if gap_val > 0:
                total_active_gaps += 1
                cid = str(a["competency_id"])
                cname = str(a["competency_name"])
                bucket = comp_gap_agg.setdefault(
                    cid,
                    {"competency_id": cid, "competency_name": cname, "affected_users": 0, "gap_sum": 0.0, "max_gap": 0.0},
                )
                bucket["affected_users"] += 1
                bucket["gap_sum"] += gap_val
                bucket["max_gap"] = max(bucket["max_gap"], gap_val)

    top_gap_competencies = sorted(
        [
            {
                "competency_id": v["competency_id"],
                "competency_name": v["competency_name"],
                "affected_users": v["affected_users"],
                "avg_gap": round(v["gap_sum"] / v["affected_users"], 2),
                "max_gap": round(v["max_gap"], 2),
            }
            for v in comp_gap_agg.values()
        ],
        key=lambda item: (-item["affected_users"], -item["avg_gap"], item["competency_name"]),
    )[:10]

    # Distribusi kategori katalog buku
    catalog_categories: list[dict] = []
    if recommender.catalog is not None and "kategori_buku" in recommender.catalog.columns:
        cat_series = recommender.catalog["kategori_buku"].fillna("Lainnya").astype(str).value_counts().head(10)
        catalog_categories = [{"category": str(cat), "count": int(cnt)} for cat, cnt in cat_series.items()]

    # Distribusi jumlah skill teknis hijau di 490 jabatan Excel
    skill_hist: dict[int, int] = {}
    for role in roles:
        n_sk = len(role.get("skills", []))
        skill_hist[n_sk] = skill_hist.get(n_sk, 0) + 1
    job_skill_distribution = [
        {"label": f"{k} Skill Teknis", "skill_count": k, "roles_count": skill_hist[k]}
        for k in sorted(skill_hist.keys())
    ]

    # Perbandingan 6 model NLP + kurva belajar RL
    comp_summary = get_standalone_comparator().get_evaluation_summary()
    rl_bench_path = ROOT / "outputs" / "rl_benchmark_summary.json"
    rl_benchmark = None
    if rl_bench_path.exists():
        try:
            rl_benchmark = json.loads(rl_bench_path.read_text(encoding="utf-8"))
        except Exception:
            rl_benchmark = None
    if not rl_benchmark or "learning_curves" not in rl_benchmark:
        rl_benchmark = mgr.run_comparative_benchmark(n_rounds=80, seed=42)

    return {
        "status": "success",
        "kpis": {
            "total_users": len(unified_users),
            "demo_users": len(SIMULATION_PROFILES),
            "registered_users": len(reg_records),
            "total_job_roles": len(roles),
            "total_competencies": int(len(recommender.profiles)),
            "total_books": int(len(recommender.catalog)) if recommender.catalog is not None else 0,
            "total_rl_feedback": int(rl_status_data.get("total_feedback_events", 0)),
            "total_active_gaps": total_active_gaps,
        },
        "scenario_distribution": [
            {"key": "single_gap", "label": "Single Gap (Fokus 1 Skill)", "count": scen_counts["single_gap"]},
            {"key": "multi_gap", "label": "Multi-Gap (Prioritas Berbobot)", "count": scen_counts["multi_gap"]},
            {"key": "zero_gap", "label": "0 Gap (Siap / Upskilling)", "count": scen_counts["zero_gap"]},
        ],
        "top_gap_competencies": top_gap_competencies,
        "catalog_categories": catalog_categories,
        "job_skill_distribution": job_skill_distribution,
        "users": unified_users,
        "model_comparison": comp_summary,
        "rl_status": rl_status_data,
        "rl_recent_feedback": mgr.recent_feedback(limit=25),
        "rl_benchmark": rl_benchmark,
    }


@app.delete('/api/v1/admin/users/{user_id}', tags=['Super Admin Dashboard'])
def admin_delete_user(user_id: str):
    """Menghapus akun pengguna hasil registrasi baru dari penyimpanan."""
    deleted = delete_registered_user(user_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Akun registrasi tidak ditemukan atau merupakan akun demo bawaan.")
    return {"status": "success", "deleted_user_id": user_id}


@app.get('/api/v1/job-roles', tags=['Autentikasi Sesi'])
def list_job_roles(q: str = Query("", description="Filter nama jabatan atau unit kerja")):
    """Mengambil kamus 490 jabatan BPJS Kesehatan beserta skill fungsional teknis (kolom hijau Excel)."""
    roles = load_job_roles()
    term = q.strip().lower()
    if term:
        roles = [
            r for r in roles
            if term in str(r.get("display_label", "")).lower()
            or term in str(r.get("jabatan", "")).lower()
            or term in str(r.get("unit_kerja", "")).lower()
            or term in str(r.get("direktorat", "")).lower()
        ]
    return {
        "status": "success",
        "total_roles": len(roles),
        "roles": roles,
    }


@app.post('/api/v1/job-roles/match', tags=['Autentikasi Sesi'])
def match_job_roles(req: JobRoleMatchRequest):
    """Mencocokkan daftar skill yang dimiliki user ke jabatan BPJS Kesehatan paling relevan."""
    matches = match_job_roles_by_skills(req.skill_ids, top_k=req.top_k)
    return {
        "status": "success",
        "total_matched": len(matches),
        "matches": matches,
    }


@app.post('/api/v1/auth/register', tags=['Autentikasi Sesi'], status_code=status.HTTP_201_CREATED)
def register(req: RegisterRequest):
    """Mendaftarkan akun baru berdasarkan jabatan BPJS Kesehatan dan skill yang sudah dikuasai."""
    reserved = set(AUTH_USERS.keys())
    for cand in AUTH_USERS.values():
        reserved.update(cand.get("aliases", []))
    try:
        auth_user, profile = register_user_account(
            name=req.name,
            username=req.username,
            password=req.password,
            job_role_id=req.job_role_id,
            skill_selections=[s.model_dump() for s in req.skills],
            reserved_usernames=reserved,
        )
    except DuplicateUsernameError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except JobRoleNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {
        "status": "success",
        "session_token": f"session-{auth_user['id']}",
        "user": _sanitize_auth_user(auth_user),
        "profile": profile,
    }


@app.post('/api/v1/auth/login', tags=['Autentikasi Sesi'])
def login(req: LoginRequest):
    u = req.username.strip().lower()
    user = AUTH_USERS.get(u)
    is_preset = user is not None
    if not user:
        for cand in AUTH_USERS.values():
            if cand['id'] == u or cand['name'].lower() == u or u in cand.get('aliases', []):
                user = cand
                is_preset = True
                break
    if not user:
        user = get_registered_auth_user(u)

    if not user:
        raise HTTPException(
            status_code=401,
            detail="Akun tidak ditemukan. Periksa kembali username Anda atau daftar akun pegawai baru.",
        )

    if is_preset:
        if (req.password or "") != user["password"]:
            raise HTTPException(status_code=401, detail="Password salah. Periksa kembali username dan password Anda.")
    else:
        if (req.password or "") != user.get("password"):
            raise HTTPException(status_code=401, detail="Password salah. Periksa kembali username dan password Anda.")

    return {
        "status": "success",
        "session_token": f"session-{user['id']}",
        "user": _sanitize_auth_user(user),
    }


# =============================================================================
# MODUL PDF INTERNAL (UNGGAH, DAFTAR, BACA LANGSUNG, HAPUS)
# =============================================================================

PDF_MODULES_DIR = ROOT / "data" / "pdf_modules"
PDF_MODULES_INDEX = PDF_MODULES_DIR / "index.json"
MAX_PDF_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB


def _read_pdf_modules_index() -> list[dict]:
    if not PDF_MODULES_INDEX.exists():
        return []
    try:
        data = json.loads(PDF_MODULES_INDEX.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_pdf_modules_index(items: list[dict]) -> None:
    PDF_MODULES_DIR.mkdir(parents=True, exist_ok=True)
    PDF_MODULES_INDEX.write_text(
        json.dumps(items, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


@app.get("/api/v1/pdf-modules", tags=["Modul PDF Internal"])
def list_pdf_modules_endpoint():
    """Daftar modul PDF internal yang diunggah agar dapat dibaca penuh di dalam aplikasi."""
    items = _read_pdf_modules_index()
    visible = []
    for item in items:
        fname = item.get("filename")
        if fname and (PDF_MODULES_DIR / fname).exists():
            visible.append(
                {
                    "id": item["id"],
                    "title": item["title"],
                    "author": item["author"],
                    "year": item["year"],
                    "category": item.get("category", "Modul PDF Internal"),
                    "competency_id": item.get("competency_id", ""),
                    "competency_name": item.get("competency_name", ""),
                    "description": item.get("description", ""),
                    "pdf_url": f"/api/v1/pdf-modules/{item['id']}/file",
                    "is_builtin": False,
                    "file_size_kb": item.get("file_size_kb", 1),
                    "created_at": item.get("created_at", ""),
                }
            )
    return {"status": "success", "modules": visible}


@app.post("/api/v1/pdf-modules", tags=["Modul PDF Internal"], status_code=status.HTTP_201_CREATED)
async def upload_pdf_module_endpoint(
    file: UploadFile = File(...),
    title: str = Form(""),
    author: str = Form("Tim Internal"),
    year: str = Form("2026"),
    category: str = Form("Modul PDF Internal"),
    competency_id: str = Form(""),
    competency_name: str = Form(""),
    description: str = Form(""),
):
    """Mengunggah file PDF internal untuk dibaca langsung di Fullscreen Reader."""
    orig_name = (file.filename or "modul.pdf").strip()
    if not orig_name.lower().endswith(".pdf") and file.content_type != "application/pdf":
        raise HTTPException(status_code=422, detail="Format file harus PDF (.pdf).")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="File PDF kosong.")
    if len(content) > MAX_PDF_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran file PDF maksimal 20 MB.")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=422, detail="Isi file bukan dokumen PDF yang valid.")

    module_id = f"PDF-{uuid.uuid4().hex[:10].upper()}"
    filename = f"{module_id}.pdf"
    PDF_MODULES_DIR.mkdir(parents=True, exist_ok=True)
    (PDF_MODULES_DIR / filename).write_bytes(content)

    clean_title = title.strip() or re.sub(r"\.pdf$", "", orig_name, flags=re.IGNORECASE)
    clean_author = author.strip() or "Tim Internal"
    clean_year = year.strip() or str(datetime.now(timezone.utc).year)
    clean_category = category.strip() or "Modul PDF Internal"
    clean_desc = (
        description.strip()
        or f'Modul PDF internal "{clean_title}" yang dapat dibaca penuh langsung di dalam aplikasi.'
    )
    record = {
        "id": module_id,
        "filename": filename,
        "title": clean_title,
        "author": clean_author,
        "year": clean_year,
        "category": clean_category,
        "competency_id": competency_id.strip(),
        "competency_name": competency_name.strip(),
        "description": clean_desc,
        "file_size_kb": max(1, round(len(content) / 1024)),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    items = _read_pdf_modules_index()
    items.insert(0, record)
    _write_pdf_modules_index(items)

    return {
        "status": "success",
        "module": {
            "id": record["id"],
            "title": record["title"],
            "author": record["author"],
            "year": record["year"],
            "category": record["category"],
            "competency_id": record["competency_id"],
            "competency_name": record["competency_name"],
            "description": record["description"],
            "pdf_url": f"/api/v1/pdf-modules/{record['id']}/file",
            "is_builtin": False,
            "file_size_kb": record["file_size_kb"],
            "created_at": record["created_at"],
        },
    }


@app.get("/api/v1/pdf-modules/{module_id}/file", tags=["Modul PDF Internal"])
def serve_pdf_module_file(module_id: str):
    """Menyajikan file PDF modul internal secara inline untuk pembaca aplikasi."""
    if not re.fullmatch(r"PDF-[A-Z0-9_-]{4,40}", module_id):
        raise HTTPException(status_code=404, detail="Modul PDF tidak ditemukan.")
    items = _read_pdf_modules_index()
    match = next((item for item in items if item.get("id") == module_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="Modul PDF tidak ditemukan.")
    file_path = PDF_MODULES_DIR / match["filename"]
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File PDF modul tidak ditemukan.")
    return FileResponse(
        path=file_path,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{module_id}.pdf"'},
    )


@app.delete("/api/v1/pdf-modules/{module_id}", tags=["Modul PDF Internal"])
def delete_pdf_module_endpoint(module_id: str):
    """Menghapus modul PDF internal yang diunggah."""
    items = _read_pdf_modules_index()
    match = next((item for item in items if item.get("id") == module_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="Modul PDF tidak ditemukan.")
    file_path = PDF_MODULES_DIR / match.get("filename", "")
    if file_path.exists():
        try:
            file_path.unlink()
        except OSError:
            pass
    remaining = [item for item in items if item.get("id") != module_id]
    _write_pdf_modules_index(remaining)
    return {"status": "success", "deleted_id": module_id}


# Jalankan server setelah SEMUA endpoint didaftarkan (penting saat python api.py).
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"),
                port=int(os.environ.get("PORT", "8000")), reload=False)
