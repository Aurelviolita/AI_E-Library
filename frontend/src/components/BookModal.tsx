import { BookOpenText, ChevronDown, ExternalLink, FileText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getBookAccess, getBookDetail, type BookAccess } from "../api";
import type { Book, ReadBook } from "../types";
import { Cover } from "./Cover";

export function BookModal({
  book,
  onClose: close,
  onRead,
}: {
  book: Book;
  onClose: () => void;
  onRead?: ReadBook;
}) {
  const { score } = book;
  const isPdf = Boolean(book.pdfUrl || book.isPdfModule);
  const [abstract, setAbstract] = useState<string | null>(book.abstract ?? null);
  const [access, setAccess] = useState<BookAccess | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(book.sourceUrl ?? null);
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (isPdf) return;
    const controller = new AbortController();
    getBookDetail(book.id, controller.signal)
      .then((data) => { if (!controller.signal.aborted) { setAbstract(data.abstrak); setSourceUrl(data.source_url ?? null); } })
      .catch(() => { if (!controller.signal.aborted) setFailure(true); });
    getBookAccess(book.id, controller.signal)
      .then(data => { if (!controller.signal.aborted) setAccess(data); })
      .catch(() => { /* Metadata eksternal boleh tidak tersedia; link katalog tetap muncul. */ });
    return () => controller.abort();
  }, [book.id, isPdf, attempt]);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);

  const effectiveUrl = access?.source_url || sourceUrl;
  let googleId: string | null = null;
  if (effectiveUrl && !isPdf) {
    try {
      const u = new URL(effectiveUrl);
      googleId = u.searchParams.get("id");
    } catch {
      const m = effectiveUrl.match(/[?&]id=([^&]+)/);
      if (m) googleId = m[1];
    }
  }
  const canOpenInApp = isPdf ? Boolean(book.pdfUrl) : Boolean(googleId || onRead);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    closeButton.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="book-dialog"
      aria-labelledby="detail-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="detail-shell">
        <button
          ref={closeButton}
          className="detail-close icon-button"
          onClick={close}
          aria-label="Tutup detail buku"
        >
          <X size={21} />
        </button>
        <div className="detail-art">
          <Cover book={book} />
          <p>SAMPUL RESMI JIKA TERSEDIA · ILUSTRASI JIKA TIDAK</p>
        </div>
        <div className="detail-content">
          <div className="detail-kicker">
            <span className="book-category">{book.category}</span>
          </div>
          <h2 id="detail-title">{book.title}</h2>
          <p className="detail-author">
            {book.author}
            <span>·</span>
            {book.year}
          </p>
          {score !== undefined && (
            <div className="similarity">
              <div>
                <span>Tingkat kecocokan</span>
                <strong>{score <= 1 ? `${(score * 100).toFixed(1)}%` : `${score.toFixed(1)}%`}</strong>
              </div>
              <p>Persentase kecocokan antara topik buku dengan kompetensi yang sedang Anda pelajari.</p>
            </div>
          )}
          <section>
            <h3>Tentang buku</h3>
            {failure ? (
              <p role="alert">
                Ringkasan gagal dimuat.{" "}
                <button className="text-link" onClick={() => { setFailure(false); setAttempt((n) => n + 1); }}>
                  Coba lagi
                </button>
              </p>
            ) : abstract === null ? (
              <p role="status">Memuat ringkasan…</p>
            ) : (
              <p className="line-clamp-3">{abstract || "Ringkasan belum tersedia."}</p>
            )}
          </section>
          <section className="book-access">
            <h3>Akses buku</h3>
            <p>
              {isPdf
                ? "Modul PDF internal ini dapat dibaca penuh halaman demi halaman langsung di dalam aplikasi."
                : "Buka langsung di pembaca layar penuh aplikasi. Cakupan halaman mengikuti ketentuan pratinjau Google Books."}
            </p>
            <div className="access-buttons">
              {canOpenInApp && onRead && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    onRead({
                      ...book,
                      sourceUrl: effectiveUrl ?? book.sourceUrl,
                      abstract: abstract ?? book.abstract,
                    })
                  }
                >
                  {isPdf ? <FileText size={16} /> : <BookOpenText size={16} />}
                  {isPdf ? "Baca PDF Penuh" : "Baca di Aplikasi"}
                </button>
              )}
              {isPdf && book.pdfUrl && (
                <a className="btn" href={book.pdfUrl} target="_blank" rel="noopener noreferrer">
                  Buka Tab Baru <ExternalLink size={14} />
                </a>
              )}
              {!isPdf && effectiveUrl && (
                <a className="btn" href={effectiveUrl} target="_blank" rel="noopener noreferrer">
                  Google Books <ExternalLink size={14} />
                </a>
              )}
            </div>
            {!isPdf && access?.verification === "google_books_api" && <p className="access-note">Status akses: {access.is_full_readable ? "Bacaan penuh tersedia" : access.viewability === "PARTIAL" ? "Pratinjau terbatas" : "Tidak ada pratinjau yang dikonfirmasi"}.</p>}
            {!isPdf && !sourceUrl && !access?.source_url && <p className="unavailable">Tautan buku belum tersedia.</p>}
          </section>
          <section>
            <h3>Kompetensi terkait</h3>
            {book.tags.length ? (
              <div className="competency-tags">
                {book.tags.map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            ) : (
              <p className="unavailable">Belum tersedia di katalog</p>
            )}
          </section>
          {abstract && <button
            className="summary-toggle"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls="book-summary"
          >
            <BookOpenText size={18} />
            {expanded ? "Tutup ringkasan buku" : "Baca ringkasan buku"}
            <ChevronDown size={17} className={expanded ? "rotated" : ""} />
          </button>}
          {expanded && abstract && (
            <div id="book-summary" className="book-summary">
              {abstract.split(/\n\s*\n/).map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
