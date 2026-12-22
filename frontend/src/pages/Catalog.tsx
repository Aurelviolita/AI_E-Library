import {
  ArrowDownUp,
  ArrowRight,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileText,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  catalogPageSize,
  fromCatalog,
  searchCatalog,
  type CatalogSort,
  type Competency,
} from "../api";
import { BookCard } from "../components/BookCard";
import { GroupFilters } from "../components/GroupFilters";
import { Empty, Skeleton } from "../components/LibraryStates";
import { Heading } from "../components/PageHeading";
import type { CatalogGroup } from "../data/categories";
import {
  deletePdfModule,
  listPdfModules,
  pdfModuleToBook,
  uploadPdfModule,
  type PdfModule,
} from "../pdfStore";
import type { OpenBook, ReadBook } from "../types";

type Result = Awaited<ReturnType<typeof searchCatalog>>;
const size = catalogPageSize;

export function Catalog({
  open,
  readBook,
  competencies = [],
  query,
  setQuery,
  total,
}: {
  open: OpenBook;
  readBook?: ReadBook;
  competencies?: Competency[];
  query: string;
  setQuery: (value: string) => void;
  total?: number;
}) {
  const [activeTab, setActiveTab] = useState<"books" | "pdf">("books");
  const [group, setGroup] = useState<CatalogGroup | "Semua">("Semua");
  const [sort, setSort] = useState<CatalogSort>("newest");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([query.trim(), group, sort, page, attempt]);
  const [outcome, setOutcome] = useState<{ key: string; result?: Result; error?: string } | null>(null);

  // Internal PDF modules state
  const [pdfModules, setPdfModules] = useState<PdfModule[]>([]);
  const [pdfLoading, setPdfLoading] = useState(true);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadAuthor, setUploadAuthor] = useState("");
  const [uploadYear, setUploadYear] = useState(String(new Date().getFullYear()));
  const [uploadCompId, setUploadCompId] = useState("");
  const [uploadDesc, setUploadDesc] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<PdfModule | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setPdfLoading(true);
    listPdfModules(controller.signal)
      .then((mods) => {
        if (!controller.signal.aborted) {
          setPdfModules(mods);
          setPdfLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setPdfLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchCatalog(query.trim(), group, (page - 1) * size, sort, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) setOutcome({ key, result });
        })
        .catch((error: Error) => {
          if (!controller.signal.aborted) setOutcome({ key, error: error.message });
        });
    }, query ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, group, sort, page, key]);

  function updateQuery(value: string) {
    setPage(1);
    setQuery(value);
  }

  async function handleUploadSubmit(event: FormEvent) {
    event.preventDefault();
    if (!uploadFile) {
      setUploadError("Pilih file PDF (.pdf) terlebih dahulu.");
      return;
    }
    setUploadBusy(true);
    setUploadError(null);
    setUploadSuccess(null);
    try {
      const compObj = competencies.find((c) => c.competency_id === uploadCompId);
      const created = await uploadPdfModule({
        file: uploadFile,
        title: uploadTitle,
        author: uploadAuthor,
        year: uploadYear,
        category: "Modul PDF Internal",
        competency_id: compObj?.competency_id || "",
        competency_name: compObj?.competency_name || "",
        description: uploadDesc,
      });
      setPdfModules((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
      setUploadSuccess(created);
      setUploadFile(null);
      setUploadTitle("");
      setUploadAuthor("");
      setUploadCompId("");
      setUploadDesc("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowUploadForm(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Gagal mengunggah modul PDF.");
    } finally {
      setUploadBusy(false);
    }
  }

  async function handleDeletePdf(mod: PdfModule) {
    try {
      await deletePdfModule(mod.id);
      setPdfModules((prev) => prev.filter((item) => item.id !== mod.id));
      if (uploadSuccess?.id === mod.id) setUploadSuccess(null);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Gagal menghapus modul PDF.");
    }
  }

  const result = outcome?.key === key ? outcome.result : undefined;
  const issue = outcome?.key === key ? outcome.error : undefined;
  const pages = Math.max(1, Math.ceil((result?.total_matched ?? 0) / size));
  const currentPage = Math.min(page, pages);
  const firstButton = Math.max(1, Math.min(currentPage - 1, pages - 2));
  const visiblePages = Array.from({ length: Math.min(3, pages) }, (_, index) => firstButton + index);

  const filteredPdfModules = query.trim()
    ? pdfModules.filter((m) => {
        const needle = query.trim().toLowerCase();
        return (
          m.title.toLowerCase().includes(needle) ||
          m.author.toLowerCase().includes(needle) ||
          m.competency_name.toLowerCase().includes(needle) ||
          m.description.toLowerCase().includes(needle)
        );
      })
    : pdfModules;

  return (
    <>
      <div className="catalog-heading">
        <Heading eyebrow="JELAJAHI RAK PENGETAHUAN" title="Katalog Buku">
          Koleksi bacaan Google Books dan modul PDF internal yang bisa dibaca langsung di aplikasi.
        </Heading>
        <div className="catalog-total">
          <strong>
            {activeTab === "books"
              ? (total?.toLocaleString("id-ID") ?? "973")
              : pdfModules.length}
            <span> {activeTab === "books" ? "buku" : "modul PDF"}</span>
          </strong>
          <p>{activeTab === "books" ? "Total katalog" : "Siap dibaca penuh"}</p>
        </div>
      </div>

      <div className="catalog-source-tabs" role="tablist" aria-label="Sumber koleksi bacaan">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "books"}
          className={`catalog-source-tab ${activeTab === "books" ? "active" : ""}`}
          onClick={() => setActiveTab("books")}
        >
          <BookOpenText size={16} />
          <span>Katalog Buku</span>
          <span className="catalog-tab-count">{total?.toLocaleString("id-ID") ?? "973"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pdf"}
          className={`catalog-source-tab ${activeTab === "pdf" ? "active" : ""}`}
          onClick={() => setActiveTab("pdf")}
        >
          <FileText size={16} />
          <span>Modul PDF Internal</span>
          <span className="catalog-tab-count">{pdfModules.length}</span>
        </button>
      </div>

      {activeTab === "pdf" ? (
        <section className="pdf-modules-section" aria-label="Modul PDF Internal">
          <div className="pdf-section-toolbar">
            <div className="pdf-section-copy">
              <h3>Baca Penuh Tanpa Batas Pratinjau</h3>
              <p>
                Buka modul PDF resmi di bawah ini atau unggah file PDF internal Anda sendiri untuk dibaca langsung di pembaca layar penuh.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setShowUploadForm((prev) => !prev);
                setUploadError(null);
              }}
            >
              {showUploadForm ? <X size={16} /> : <Plus size={16} />}
              {showUploadForm ? "Tutup Form" : "Unggah Modul PDF"}
            </button>
          </div>

          {uploadSuccess && (
            <div className="pdf-upload-banner" role="status">
              <div>
                <strong>Modul PDF berhasil ditambahkan:</strong> {uploadSuccess.title}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => {
                  const book = pdfModuleToBook(uploadSuccess);
                  if (readBook) readBook(book);
                  else open(book);
                }}
              >
                Baca Sekarang
              </button>
            </div>
          )}

          {showUploadForm && (
            <form className="pdf-upload-card" onSubmit={handleUploadSubmit}>
              <div className="pdf-upload-grid">
                <label className="pdf-field pdf-field-full">
                  <span>File PDF (.pdf, maks. 20 MB)</span>
                  <div className="pdf-file-drop">
                    <Upload size={18} />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={(e) => {
                        const chosen = e.target.files?.[0] || null;
                        setUploadFile(chosen);
                        setUploadError(null);
                        if (chosen && !uploadTitle.trim()) {
                          setUploadTitle(chosen.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "));
                        }
                      }}
                    />
                    <span>{uploadFile ? `${uploadFile.name} (${Math.max(1, Math.round(uploadFile.size / 1024))} KB)` : "Pilih file PDF dari perangkat Anda"}</span>
                  </div>
                </label>

                <label className="pdf-field">
                  <span>Judul Modul</span>
                  <input
                    type="text"
                    placeholder="Contoh: Panduan Analisis Data Operasional"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    required
                  />
                </label>

                <label className="pdf-field">
                  <span>Penulis / Unit Pembuat</span>
                  <input
                    type="text"
                    placeholder="Contoh: Divisi Pembelajaran"
                    value={uploadAuthor}
                    onChange={(e) => setUploadAuthor(e.target.value)}
                  />
                </label>

                <label className="pdf-field">
                  <span>Tahun</span>
                  <input
                    type="text"
                    placeholder="2026"
                    value={uploadYear}
                    onChange={(e) => setUploadYear(e.target.value)}
                  />
                </label>

                <label className="pdf-field">
                  <span>Kompetensi Terkait (Opsional)</span>
                  <select value={uploadCompId} onChange={(e) => setUploadCompId(e.target.value)}>
                    <option value="">Umum / Lintas Kompetensi</option>
                    {competencies.map((c) => (
                      <option key={c.competency_id} value={c.competency_id}>
                        {c.competency_id} · {c.competency_name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="pdf-field pdf-field-full">
                  <span>Ringkasan Singkat (Opsional)</span>
                  <textarea
                    rows={2}
                    placeholder="Jelaskan secara singkat isi modul atau target pembaca..."
                    value={uploadDesc}
                    onChange={(e) => setUploadDesc(e.target.value)}
                  />
                </label>
              </div>

              {uploadError && (
                <p className="pdf-upload-error" role="alert">
                  {uploadError}
                </p>
              )}

              <div className="pdf-upload-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowUploadForm(false)}
                  disabled={uploadBusy}
                >
                  Batal
                </button>
                <button type="submit" className="btn btn-primary" disabled={uploadBusy}>
                  <Upload size={16} />
                  {uploadBusy ? "Menyimpan..." : "Simpan & Tambahkan Modul"}
                </button>
              </div>
            </form>
          )}

          {pdfLoading ? (
            <Skeleton count={2} />
          ) : filteredPdfModules.length > 0 ? (
            <div className="pdf-module-grid">
              {filteredPdfModules.map((mod) => {
                const asBook = pdfModuleToBook(mod);
                return (
                  <article key={mod.id} className="pdf-module-card">
                    <div className="pdf-module-top">
                      <span className="pdf-module-badge">
                        <FileText size={13} /> PDF Penuh
                      </span>
                      {mod.competency_name && (
                        <span className="sim-comp-badge">{mod.competency_name}</span>
                      )}
                      <span className="pdf-module-size">
                        {mod.file_size_kb} KB · {mod.year}
                      </span>
                    </div>
                    <h4>{mod.title}</h4>
                    <p className="pdf-module-author">{mod.author}</p>
                    <p className="pdf-module-desc">{mod.description}</p>
                    <div className="pdf-module-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        onClick={() => (readBook ? readBook(asBook) : open(asBook))}
                      >
                        <BookOpenText size={14} /> Baca Penuh
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => open(asBook)}
                      >
                        Info Modul
                      </button>
                      {!mod.is_builtin && (
                        <button
                          type="button"
                          className="pdf-delete-btn"
                          onClick={() => void handleDeletePdf(mod)}
                          aria-label={`Hapus modul ${mod.title}`}
                          title="Hapus modul unggahan"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <Empty title="Belum ada modul PDF yang cocok">
              Klik tombol Unggah Modul PDF untuk menambahkan dokumen pembelajaran internal.
            </Empty>
          )}
        </section>
      ) : (
        <>
          <section className="catalog-tools">
            <div className="catalog-search-row">
              <div className="input-with-icon">
                <Search size={18} />
                <input
                  aria-label="Cari judul atau penulis di katalog"
                  placeholder="Cari judul atau penulis…"
                  value={query}
                  onChange={(e) => updateQuery(e.target.value)}
                />
                {query && (
                  <button onClick={() => updateQuery("")} aria-label="Hapus pencarian katalog">
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className="sort-control">
                <ArrowDownUp size={15} />
                <select
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as CatalogSort);
                    setPage(1);
                  }}
                  aria-label="Urutkan buku"
                >
                  <option value="newest">Terbaru</option>
                  <option value="oldest">Tahun terlama</option>
                  <option value="title">Judul A–Z</option>
                </select>
              </div>
            </div>
            <GroupFilters
              value={group}
              onChange={(value) => {
                setGroup(value);
                setPage(1);
              }}
            />
          </section>
          <div className="catalog-count">
            <p>
              <strong>{result?.total_matched.toLocaleString("id-ID") ?? "–"}</strong> buku
              {query && <> untuk “{query}”</>}
            </p>
            <button
              type="button"
              className="text-link catalog-pdf-shortcut"
              onClick={() => setActiveTab("pdf")}
            >
              <FileText size={14} /> Lihat {pdfModules.length} Modul PDF Penuh
            </button>
          </div>
          {issue ? (
            <Empty title="Katalog belum dapat dimuat">
              <span role="alert">{issue}</span>
              <button className="text-link" onClick={() => setAttempt((value) => value + 1)}>
                <RefreshCw size={15} /> Coba lagi
              </button>
            </Empty>
          ) : !result ? (
            <Skeleton count={4} />
          ) : result.books.length ? (
            <div className="book-grid catalog-grid">
              {result.books.map(fromCatalog).map((book) => (
                <BookCard key={book.id} book={book} open={open} />
              ))}
            </div>
          ) : (
            <Empty title="Buku belum ditemukan">
              Coba kata kunci yang lebih singkat atau jelajahi kategori lain.
              <button
                className="text-link"
                onClick={() => {
                  updateQuery("");
                  setGroup("Semua");
                }}
              >
                Atur ulang pencarian <ArrowRight size={15} />
              </button>
            </Empty>
          )}
          {result && (
            <div className="pagination">
              <p>
                {result.total_matched
                  ? `Menampilkan ${(currentPage - 1) * size + 1}–${Math.min(currentPage * size, result.total_matched)} dari ${result.total_matched.toLocaleString("id-ID")} buku`
                  : "Tidak ada buku ditampilkan"}
              </p>
              <div>
                <button
                  aria-label="Halaman sebelumnya"
                  disabled={currentPage === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                {visiblePages.map((i) => (
                  <button
                    key={i}
                    className={currentPage === i ? "active" : ""}
                    aria-label={`Halaman ${i}`}
                    aria-current={currentPage === i ? "page" : undefined}
                    onClick={() => setPage(i)}
                  >
                    {i}
                  </button>
                ))}
                <button
                  aria-label="Halaman berikutnya"
                  disabled={currentPage === pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
          <div className="library-note">
            <CircleHelp size={15} />
            <p>
              Klik buku untuk melihat ringkasan atau buka langsung di pembaca layar penuh aplikasi.
            </p>
          </div>
        </>
      )}
    </>
  );
}
