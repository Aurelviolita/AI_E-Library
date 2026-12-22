import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  CheckCircle2,
  ChevronDown,
  FileSearch,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { adminAddCatalogBookApi, IS_STATIC_MODE, mapBook } from "../api";
import { Empty, Skeleton } from "../components/LibraryStates";
import { Heading } from "../components/PageHeading";
import { similarityDescription, similarityFormat } from "../data/similarity";

type Result = Awaited<ReturnType<typeof mapBook>>["recommendations"];

export function Mapping({ onMapped }: { onMapped: () => void }) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [category, setCategory] = useState("Manajemen");
  const [abstract, setAbstract] = useState("");
  const [touched, setTouched] = useState({ title: false, abstract: false });
  const [status, setStatus] = useState<"initial" | "loading" | "ready" | "error">("initial");
  const [result, setResult] = useState<Result>([]);
  const [error, setError] = useState("");
  const [analyzedTitle, setAnalyzedTitle] = useState("");
  const [savingBook, setSavingBook] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);

  const titleError = title.trim().length < 2;
  const abstractError = abstract.trim().length < 20 || abstract.length > 2000;

  async function analyze() {
    setTouched({ title: true, abstract: true });
    if (titleError || abstractError || status === "loading") return;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setStatus("loading");
    setSavedNotice(null);
    try {
      const data = await mapBook(title.trim(), abstract.trim(), controller.signal);
      if (controller.signal.aborted) return;
      setAnalyzedTitle(data.query_title);
      setResult(data.recommendations);
      setStatus("ready");
      onMapped();
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Pemetaan belum dapat dimuat.");
      setStatus("error");
    }
  }

  async function handleSaveToCatalog() {
    if (!title.trim() || result.length === 0) return;
    setSavingBook(true);
    setSavedNotice(null);
    try {
      const res = await adminAddCatalogBookApi({
        judul: title.trim(),
        author: author.trim() || "Tim Penyusun",
        tahun: year.trim() || String(new Date().getFullYear()),
        kategori_buku: category.trim() || "Manajemen",
        abstrak: abstract.trim(),
        competencies: result.map((r) => r.competency_id),
      });
      setSavedNotice(`Buku "${res.book.judul}" (${res.book.book_id}) berhasil ditambahkan ke katalog.`);
      onMapped();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan buku ke katalog.");
    } finally {
      setSavingBook(false);
    }
  }

  const isFallbackResult = result.some((r) => r.is_fallback);
  const activeModelName = result[0]?.model || (IS_STATIC_MODE ? "lexical_keyword_offline_preview" : "bge_m3");

  return (
    <>
      <Heading eyebrow="PEMETAAN KOMPETENSI BUKU BARU" title="Pemetaan Buku Baru dengan AI">
        Masukkan judul dan abstrak buku baru untuk memetakan kompetensi kerja BPJS Kesehatan lalu simpan langsung ke katalog.
      </Heading>

      {(IS_STATIC_MODE || isFallbackResult) && (
        <div className="mapping-honesty-banner" role="note">
          <AlertTriangle size={17} aria-hidden="true" />
          <div>
            <strong>Mode Fallback Leksikal Aktif ({activeModelName})</strong>
            <p>
              {IS_STATIC_MODE
                ? "Aplikasi sedang berjalan dalam mode statis tanpa backend FastAPI. Pemetaan buku baru memakai pencocokan kata kunci lokal sebagai pratinjau (bukan inferensi neural BGE-M3). Hubungkan backend FastAPI lewat VITE_API_BASE_URL untuk inferensi BGE-M3 langsung."
                : "Bobot neural BGE-M3 belum tersedia secara lokal di server, sehingga pemetaan buku baru memakai TF-IDF fallback secara transparan."}
            </p>
          </div>
        </div>
      )}

      <div className="mapping-workspace">
        <section className="paper manuscript">
          <div className="panel-top">
            <span className="step-label">01 / INFORMASI BUKU</span>
            <BookOpenText size={19} />
          </div>
          <h2>Mulai dari ringkasan buku.</h2>
          <p className="muted">Masukkan judul, metadata, dan ringkasan untuk memetakan kompetensi.</p>
          <button
            type="button"
            className="preset"
            disabled={status === "loading"}
            onClick={() => {
              setTitle("Enterprise Risk Management");
              setAuthor("COSO Framework Editorial");
              setYear("2025");
              setCategory("Manajemen Risiko");
              setAbstract(
                "Panduan manajemen risiko untuk mengidentifikasi risiko, mengukur dampak, menyusun mitigasi, serta membangun pengendalian dan pengambilan keputusan berbasis data.",
              );
              setTouched({ title: false, abstract: false });
              setStatus("initial");
            }}
          >
            Isi contoh: Enterprise Risk Management <ArrowUpRight size={14} />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void analyze();
            }}
            noValidate
          >
            <div className="form-field">
              <label htmlFor="book-title">
                Judul buku <span>*</span>
              </label>
              <input
                id="book-title"
                value={title}
                disabled={status === "loading"}
                placeholder="Tuliskan judul buku"
                aria-invalid={touched.title && titleError}
                aria-describedby="title-help"
                onBlur={() => setTouched((t) => ({ ...t, title: true }))}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setStatus("initial");
                }}
              />
              <p id="title-help" className={touched.title && titleError ? "field-error" : "field-hint"}>
                {touched.title && titleError
                  ? "Judul buku minimal 2 karakter."
                  : "Gunakan judul lengkap, minimal 2 karakter."}
              </p>
            </div>

            <div className="register-grid-2">
              <div className="form-field">
                <label htmlFor="book-author">Penulis</label>
                <input
                  id="book-author"
                  value={author}
                  disabled={status === "loading"}
                  placeholder="Nama penulis atau instansi"
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="book-year">Tahun &amp; Kategori</label>
                <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 8 }}>
                  <input
                    id="book-year"
                    value={year}
                    disabled={status === "loading"}
                    placeholder="2026"
                    onChange={(e) => setYear(e.target.value)}
                  />
                  <input
                    aria-label="Kategori buku"
                    value={category}
                    disabled={status === "loading"}
                    placeholder="Kategori"
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="abstract">
                Abstrak atau ringkasan <span>*</span>
              </label>
              <textarea
                id="abstract"
                value={abstract}
                disabled={status === "loading"}
                placeholder="Ceritakan gagasan utama, topik, dan pokok pembahasan buku..."
                aria-invalid={touched.abstract && abstractError}
                aria-describedby="abstract-help abstract-count"
                onBlur={() => setTouched((t) => ({ ...t, abstract: true }))}
                onChange={(e) => {
                  setAbstract(e.target.value);
                  setStatus("initial");
                }}
              />
              <div className="field-bottom">
                <p id="abstract-help" className={touched.abstract && abstractError ? "field-error" : "field-hint"}>
                  {touched.abstract && abstractError
                    ? abstract.length > 2000
                      ? "Maksimal 2.000 karakter."
                      : "Ringkasan minimal 20 karakter."
                    : "20 sampai 2.000 karakter."}
                </p>
                <span id="abstract-count" className={abstract.length > 2000 ? "field-error" : "field-hint"}>
                  {abstract.length.toLocaleString("id-ID")} / 2.000
                </span>
              </div>
            </div>
            <button className="btn btn-primary full-width" disabled={status === "loading"}>
              <FileSearch size={17} />
              {status === "loading" ? "Menganalisis buku..." : "Petakan Kompetensi Buku"}
              <ArrowRight size={16} />
            </button>
          </form>
        </section>

        <section className="mapping-results" aria-live="polite">
          <div className="panel-top">
            <span className="step-label">02 / PETA KOMPETENSI</span>
            <span className="muted">Maksimal 5 hasil</span>
          </div>
          <h2>
            {status === "ready" && result.length
              ? `${result.length} kompetensi terkait`
              : "Hasil pemetaan kompetensi"}
          </h2>
          <p className="muted">
            {status === "ready"
              ? `Hasil analisis untuk "${analyzedTitle}" (${isFallbackResult ? "Fallback Leksikal" : "BGE-M3"})`
              : "Kompetensi diurutkan berdasarkan relevansi terhadap judul dan abstrak."}
          </p>

          {savedNotice && (
            <div className="admin-toast" role="status" style={{ marginBottom: 12 }}>
              <CheckCircle2 size={15} aria-hidden="true" /> {savedNotice}
            </div>
          )}

          {status === "loading" ? (
            <Skeleton />
          ) : status === "error" ? (
            <Empty title="Pemetaan belum dapat dimuat">
              <span role="alert">{error}</span>
              <button className="text-link" onClick={() => void analyze()}>
                <RefreshCw size={15} /> Coba lagi
              </button>
            </Empty>
          ) : status === "ready" ? (
            result.length ? (
              <div className="competency-results">
                {result.map(({ competency_id, competency_name, score, model, is_fallback }, i) => (
                  <details className="competency-result" key={competency_id}>
                    <summary>
                      <span className="competency-rank">{String(i + 1).padStart(2, "0")}</span>
                      <span>
                        <small>
                          {competency_id} · {is_fallback ? "Fallback" : model}
                        </small>
                        <strong>{competency_name}</strong>
                      </span>
                      <ChevronDown size={17} />
                      <span className="sr-only">Rincian skor kemiripan</span>
                    </summary>
                    <div className="competency-score">
                      <span>
                        Skor kemiripan <strong>{similarityFormat.format(score)}</strong>
                      </span>
                      <p>{similarityDescription}</p>
                    </div>
                  </details>
                ))}
                <button
                  type="button"
                  className="btn btn-primary full-width"
                  style={{ marginTop: 14 }}
                  disabled={savingBook}
                  onClick={() => void handleSaveToCatalog()}
                >
                  <Plus size={16} aria-hidden="true" />
                  {savingBook ? "Menyimpan ke katalog..." : "Simpan Buku ke Katalog e-Library"}
                </button>
              </div>
            ) : (
              <Empty icon="map" title="Belum ditemukan keterkaitan">
                Tambahkan konteks isi buku atau gunakan contoh yang tersedia.
              </Empty>
            )
          ) : (
            <Empty icon="map" title="Siap memetakan buku baru">
              Lengkapi judul dan ringkasan di sebelah kiri. Hasil pemetaan akan tampil di sini.
            </Empty>
          )}
        </section>
      </div>
    </>
  );
}
