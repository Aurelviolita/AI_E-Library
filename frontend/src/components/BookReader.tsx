import {
  ArrowLeft,
  BookOpenText,
  Download,
  ExternalLink,
  FileText,
  Info,
  RefreshCw,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getBookAccess, getBookDetail, type BookAccess } from "../api";
import type { Book } from "../types";
import { Cover } from "./Cover";

function extractGoogleId(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.searchParams.get("id");
  } catch {
    const match = url.match(/[?&]id=([^&]+)/);
    return match ? match[1] : null;
  }
}

export function BookReader({
  book,
  onClose,
}: {
  book: Book;
  onClose: () => void;
}) {
  const isPdf = Boolean(book.pdfUrl || book.isPdfModule);
  const [tab, setTab] = useState<"read" | "summary">("read");
  const [abstract, setAbstract] = useState<string | null>(book.abstract ?? null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(book.sourceUrl ?? null);
  const [access, setAccess] = useState<BookAccess | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(!isPdf && (!book.sourceUrl || !book.abstract));
  const [detailError, setDetailError] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const backButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    backButtonRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previous?.focus();
    };
  }, [onClose]);

  useEffect(() => {
    if (isPdf) {
      setLoadingDetail(false);
      return;
    }
    const controller = new AbortController();
    setLoadingDetail(true);
    setDetailError(false);

    getBookDetail(book.id, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setAbstract(data.abstrak || "");
        if (data.source_url) setSourceUrl(data.source_url);
        setLoadingDetail(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDetailError(true);
        setLoadingDetail(false);
      });

    getBookAccess(book.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setAccess(data);
          if (data.source_url) setSourceUrl((prev) => prev || data.source_url);
        }
      })
      .catch(() => {
        /* Metadata eksternal boleh tidak tersedia; viewer tetap memakai source_url katalog. */
      });

    return () => controller.abort();
  }, [book.id, isPdf, attempt]);

  const effectiveSourceUrl = access?.source_url || sourceUrl;
  const googleId = isPdf ? null : extractGoogleId(effectiveSourceUrl);
  const embedUrl = googleId
    ? `https://books.google.com/books?id=${encodeURIComponent(googleId)}&printsec=frontcover&output=embed`
    : null;
  const externalReadUrl = isPdf
    ? book.pdfUrl || null
    : access?.web_reader_url || access?.preview_url || effectiveSourceUrl;

  const canRenderViewer = isPdf ? Boolean(book.pdfUrl) : Boolean(embedUrl);

  return (
    <div
      className="book-reader-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-reader-title"
    >
      <header className="book-reader-bar">
        <div className="book-reader-left">
          <button
            ref={backButtonRef}
            type="button"
            className="reader-back-btn"
            onClick={onClose}
            aria-label="Kembali dari pembaca buku"
          >
            <ArrowLeft size={18} />
            <span>Kembali</span>
          </button>
          <div className="book-reader-meta">
            <div className="book-reader-title-row">
              <span className={`reader-kind-pill ${isPdf ? "is-pdf" : "is-google"}`}>
                {isPdf ? "PDF Penuh" : "Pembaca Buku"}
              </span>
              <h2 id="book-reader-title" title={book.title}>
                {book.title}
              </h2>
            </div>
            <p className="book-reader-sub">
              {book.author}
              {book.year ? ` · ${book.year}` : ""}
            </p>
          </div>
        </div>

        <div className="book-reader-actions">
          <div className="reader-mode-tabs" role="tablist" aria-label="Mode pembaca buku">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "read"}
              className={`reader-tab-btn ${tab === "read" ? "active" : ""}`}
              onClick={() => setTab("read")}
            >
              {isPdf ? <FileText size={15} /> : <BookOpenText size={15} />}
              <span>Halaman Buku</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "summary"}
              className={`reader-tab-btn ${tab === "summary" ? "active" : ""}`}
              onClick={() => setTab("summary")}
            >
              <Info size={15} />
              <span>Ringkasan</span>
            </button>
          </div>

          {isPdf && book.pdfUrl ? (
            <a
              className="reader-ext-btn"
              href={book.pdfUrl}
              download={`${book.title.replace(/[^\w\s-]/g, "").trim() || "modul"}.pdf`}
              title="Unduh file PDF"
            >
              <Download size={15} />
              <span className="reader-ext-label">Unduh PDF</span>
            </a>
          ) : externalReadUrl ? (
            <a
              className="reader-ext-btn"
              href={externalReadUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Buka di halaman Google Books"
            >
              <ExternalLink size={15} />
              <span className="reader-ext-label">Google Books</span>
            </a>
          ) : null}
        </div>
      </header>

      <div className="book-reader-stage">
        {tab === "read" ? (
          loadingDetail && !canRenderViewer ? (
            <div className="reader-loading-state" role="status">
              <div className="spinner" />
              <p>Menyiapkan halaman buku di dalam aplikasi...</p>
            </div>
          ) : canRenderViewer ? (
            <div className="reader-viewer-wrap">
              {!iframeLoaded && (
                <div className="reader-iframe-loader" aria-hidden="true">
                  <div className="spinner" />
                  <span>{isPdf ? "Memuat dokumen PDF..." : "Memuat halaman pratinjau buku..."}</span>
                </div>
              )}
              <iframe
                key={isPdf ? book.pdfUrl : embedUrl}
                src={(isPdf ? book.pdfUrl : embedUrl) ?? undefined}
                title={`Pembaca ${book.title}`}
                className="reader-iframe"
                onLoad={() => setIframeLoaded(true)}
                allowFullScreen
              />
              <div className="reader-helper-strip">
                {isPdf ? (
                  <>
                    <span>Membaca modul PDF internal secara penuh di aplikasi.</span>
                    {book.pdfUrl && (
                      <a href={book.pdfUrl} target="_blank" rel="noopener noreferrer">
                        Buka PDF di tab baru <ExternalLink size={13} />
                      </a>
                    )}
                  </>
                ) : (
                  <>
                    <span>
                      Pratinjau halaman disediakan resmi oleh Google Books. Jika penerbit membatasi halaman, lihat ringkasan lengkap buku.
                    </span>
                    <button
                      type="button"
                      className="reader-strip-btn"
                      onClick={() => setTab("summary")}
                    >
                      Buka Ringkasan
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="reader-fallback-wrap">
              <div className="reader-fallback-card">
                <BookOpenText size={32} />
                <h3>Pratinjau halaman belum tersedia untuk buku ini</h3>
                <p>
                  Tautan pembaca Google Books tidak ditemukan untuk katalog ini. Anda tetap bisa membaca ringkasan pokok bahasan dan informasi buku di bawah ini.
                </p>
                <div className="reader-fallback-actions">
                  <button type="button" className="btn btn-primary" onClick={() => setTab("summary")}>
                    Baca Ringkasan Buku
                  </button>
                  {detailError && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setAttempt((n) => n + 1)}
                    >
                      <RefreshCw size={15} /> Muat Ulang
                    </button>
                  )}
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="reader-summary-scroll">
            <article className="reader-summary-article">
              <div className="reader-summary-head">
                <div className="reader-summary-cover">
                  <Cover book={book} />
                </div>
                <div className="reader-summary-info">
                  <span className="book-category">{book.category || (isPdf ? "Modul PDF Internal" : "Katalog Buku")}</span>
                  <h3>{book.title}</h3>
                  <p className="reader-summary-author">
                    {book.author}
                    {book.year ? ` · ${book.year}` : ""}
                    {book.fileSizeKb ? ` · ${book.fileSizeKb} KB` : ""}
                  </p>
                  {book.score !== undefined && (
                    <div className="reader-score-pill">
                      Tingkat kecocokan kompetensi:{" "}
                      <strong>{book.score <= 1 ? `${(book.score * 100).toFixed(1)}%` : `${book.score.toFixed(1)}%`}</strong>
                    </div>
                  )}
                  {book.tags.length > 0 && (
                    <div className="competency-tags">
                      {book.tags.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <section className="reader-summary-body">
                <h4>Ringkasan &amp; Pokok Bahasan</h4>
                {detailError && !abstract ? (
                  <p role="alert">
                    Ringkasan gagal dimuat.{" "}
                    <button type="button" className="text-link" onClick={() => setAttempt((n) => n + 1)}>
                      Coba lagi
                    </button>
                  </p>
                ) : abstract === null ? (
                  <p role="status">Memuat ringkasan buku...</p>
                ) : abstract.trim() ? (
                  abstract.split(/\n\s*\n/).map((para, idx) => <p key={idx}>{para}</p>)
                ) : (
                  <p>Ringkasan isi buku belum tersedia di metadata katalog.</p>
                )}
              </section>

              <div className="reader-summary-footer">
                {canRenderViewer && (
                  <button type="button" className="btn btn-primary" onClick={() => setTab("read")}>
                    {isPdf ? <FileText size={16} /> : <BookOpenText size={16} />}
                    Kembali ke Halaman Buku
                  </button>
                )}
                {externalReadUrl && (
                  <a
                    className="btn"
                    href={externalReadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {isPdf ? "Buka PDF di Tab Baru" : "Buka di Google Books"} <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </article>
          </div>
        )}
      </div>
    </div>
  );
}
