# AI e-Library BPJS Kesehatan

Sistem rekomendasi buku berbasis AI yang adaptif terhadap profil jabatan, kompetensi aktual, dan tujuan pengembangan karier pegawai BPJS Kesehatan (490 standar jabatan, 67 kompetensi fungsional, dan 973 buku katalog).

## Arsitektur AI & Skenario Utama

- **Tahap 1 (Semantic Retrieval):** BGE-M3 dense embeddings (`models/best_model/`).
- **Tahap 2 (Cross-Encoder Reranking):** BGE Reranker v2 M3 (`outputs/skor_semua_pasangan_bge_reranker.csv`, nDCG@5 `0.9145`, Precision@1 `0.9667`).
- **Tahap 3 (Adaptive Learning Planner):** `src/learning_planner.py` menangani 4 skenario dinamis pada seluruh akun tanpa hardcoding:
  1. **Single Gap** (1 kompetensi aktif)
  2. **Multiple Gap** (distribusi proporsional adaptif mencakup seluruh gap aktif bersamaan)
  3. **Zero Gap** (pengayaan kompetensi inti dan strategis adaptif tanpa kuota tetap 6:4)
  4. **Mutasi Jabatan** (perbandingan kompetensi aktual terhadap standar jabatan tujuan; kompetensi belum diasesmen tidak dianggap level 0)

Lihat rincian audit, revisi, dan hasil evaluasi sebelum vs sesudah di [EVALUASI_DAN_REVISI_AI_ELIBRARY.md](EVALUASI_DAN_REVISI_AI_ELIBRARY.md).

## Menjalankan Secara Lokal

Gunakan Python 3.11+ dan Node.js 22+:

```powershell
py -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.\.venv\Scripts\python server.py
```

- Aplikasi Web: `http://localhost:8000/`
- Dokumentasi API (Swagger): `http://localhost:8000/docs`
- Mode pengembangan frontend: `npm.cmd --prefix frontend run dev`

## Deployment Full-Stack di Vercel (Frontend + FastAPI Backend)

- Konfigurasi full-stack tersedia di [vercel.json](vercel.json): frontend Vite dibangun dengan `VITE_STATIC_MODE=false` sementara seluruh endpoint `/api/*`, `/health`, `/docs`, dan `/openapi.json` dijalankan langsung oleh backend FastAPI (`api/index.py` -> `server.py`) pada Vercel Python Functions (Fluid Compute).
- Untuk deployment Docker mandiri, lihat [deploy/Dockerfile](deploy/Dockerfile) dan [deploy/PANDUAN_DEPLOYMENT_API.md](deploy/PANDUAN_DEPLOYMENT_API.md).

## Struktur Proyek

| Lokasi | Isi |
| --- | --- |
| `server.py`, `api/`, `src/` | REST API FastAPI (termasuk entrypoint Vercel `api/index.py`), mesin BGE-M3 + BGE Reranker v2 M3, perencana adaptif, CRUD pegawai/jabatan/katalog |
| `frontend/` | Aplikasi web React, TypeScript, Vite (Dashboard, Profil & Aktivitas, Rekomendasi, Katalog, Admin Hub) |
| `data/` | Dataset resmi 973 buku, 67 kompetensi, 490 standar jabatan, dan ground truth benchmark |
| `models/` | Artefak model produksi `best_model` (BGE-M3) dan `candidates/tfidf` (fallback) |
| `outputs/` | Skor precomputed BGE Reranker v2 M3 & perbandingan resmi 6 model |
| `supabase/` | Skema database Supabase opsional |
| `deploy/` | Dockerfile, docker-compose, skrip ekspor data statis, panduan deployment |
| `tests/` | Pengujian otomatis 4 skenario adaptif, API, akses buku, cover, PDF, dan Admin CRUD |

## Pengujian

```powershell
$env:HF_HUB_OFFLINE="1"
$env:ELIBRARY_DOWNLOAD_MODEL="0"
python -m pytest tests/test_adaptive_four_scenarios.py tests/test_registration_and_roles.py tests/test_personalized_learning.py tests/test_admin_and_charts.py tests/test_pdf_modules.py tests/test_rl_and_comparison.py tests/test_book_access_v23.py tests/test_cover_v24.py -q
npm.cmd --prefix frontend run build
```
