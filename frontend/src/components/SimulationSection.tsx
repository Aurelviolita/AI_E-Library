import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Star
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  fromSimulationBook,
  getSimulationRecommendation,
  rateBookRLApi,
  type SimulationResult,
  type UserSession
} from "../api";
import { readLocalRLHistory } from "../pages/ProfilePage";
import { Cover } from "./Cover";
import type { OpenBook } from "../types";

function loadSavedRatingsMap(username: string): Record<string, { score: number; note: string }> {
  const map: Record<string, { score: number; note: string }> = {};
  for (const item of readLocalRLHistory(username)) {
    map[`${item.book_id}_${item.competency_id}`] = {
      score: item.rating,
      note: `Tersimpan (${item.rating}/5)`
    };
  }
  return map;
}

export function SimulationSection({
  open,
  session
}: {
  open: OpenBook;
  session: UserSession;
  hideTopCallout?: boolean;
}) {
  const [mode, setMode] = useState<"dense" | "hybrid">("dense");
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Record<string, { score: number; note: string }>>(() =>
    loadSavedRatingsMap(session.username)
  );
  const [ratingBusy, setRatingBusy] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [activeCompetencyFilter, setActiveCompetencyFilter] = useState<string>("ALL");

  useEffect(() => {
    setRatings(loadSavedRatingsMap(session.username));
    setActiveCompetencyFilter("ALL");
  }, [session.username]);

  async function handleRateBook(
    bookId: string,
    title: string,
    competencyId: string,
    competencyName: string,
    rating: number
  ) {
    const key = `${bookId}_${competencyId}`;
    if (ratings[key] || ratingBusy === key) return;
    const assessment = activeProfile?.assessments.find((a) => a.competency_id === competencyId);
    setRatingBusy(key);
    try {
      const res = await rateBookRLApi({
        competency_id: competencyId,
        book_id: bookId,
        rating,
        current_level: assessment?.current_level ?? 1,
        required_level: assessment?.required_level ?? 4,
        importance: assessment?.importance ?? 4,
        user_id: session.username,
        algorithm: "linucb"
      });
      setRatings((prev) => ({
        ...prev,
        [key]: { score: rating, note: `Tersimpan (${rating}/5)` }
      }));
      try {
        const storageKey = `bpjs_rl_history_v1_${session.username}`;
        const prevRaw = localStorage.getItem(storageKey);
        const prevList = prevRaw ? JSON.parse(prevRaw) : [];
        const nextList = [
          {
            book_id: bookId,
            title,
            competency_id: competencyId,
            competency_name: competencyName || competencyId,
            rating,
            reward: res.reward,
            rated_at: new Date().toISOString()
          },
          ...(Array.isArray(prevList) ? prevList : []).filter(
            (item) => !(item.book_id === bookId && item.competency_id === competencyId)
          )
        ];
        localStorage.setItem(storageKey, JSON.stringify(nextList.slice(0, 30)));
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan rating.";
      setRatings((prev) => ({
        ...prev,
        [key]: { score: rating, note: msg.includes("sudah tercatat") ? "Sudah dinilai" : msg }
      }));
    } finally {
      setRatingBusy(null);
    }
  }

  useEffect(() => {
    if (!session?.id) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    getSimulationRecommendation(session.id, mode, 6, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setResult(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Gagal memuat rekomendasi kompetensi");
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [session.id, mode]);

  const activeProfile = result?.profile;

  const competencyFilterOptions = (() => {
    if (!result?.books) return [];
    const seen = new Map<string, { id: string; name: string; count: number }>();
    for (const b of result.books) {
      const id = b.target_competency_id || "";
      if (!id) continue;
      const prev = seen.get(id);
      if (prev) {
        prev.count += 1;
      } else {
        seen.set(id, { id, name: b.target_competency_name || id, count: 1 });
      }
    }
    return Array.from(seen.values());
  })();

  const displayedBooks =
    activeCompetencyFilter === "ALL"
      ? (result?.books ?? [])
      : (result?.books ?? []).filter((b) => b.target_competency_id === activeCompetencyFilter);

  return (
    <section className="simulation-section" aria-label="Rekomendasi Kompetensi Karyawan">
      {/* 1. HEADER RINGKASAN KOMPETENSI (ALA STITCH) */}
      <div className="stitch-summary-strip">
        <div className="stitch-summary-title">
          <span className="eyebrow">RINGKASAN KOMPETENSI</span>
          <h2>
            Halo, {session.name} <span className="compact-role-sep">·</span> {session.current_role}
          </h2>
        </div>

        <div className="stitch-summary-pills">
          {activeProfile?.assessments.map((a) => {
            const hasGap = a.gap > 0;
            const isFilterable = competencyFilterOptions.length > 1 && competencyFilterOptions.some((o) => o.id === a.competency_id);
            const isSelected = activeCompetencyFilter === a.competency_id;
            return isFilterable ? (
              <button
                type="button"
                key={a.competency_id}
                className={`skill-status-pill is-filterable ${hasGap ? "has-gap" : "ok"} ${isSelected ? "selected" : ""}`}
                onClick={() =>
                  setActiveCompetencyFilter((prev) => (prev === a.competency_id ? "ALL" : a.competency_id))
                }
              >
                <strong>{a.competency_name}</strong>
                <span>
                  {a.current_level}/{a.required_level} {hasGap ? `· Gap ${a.gap}` : "✓"}
                </span>
              </button>
            ) : (
              <span
                key={a.competency_id}
                className={`skill-status-pill ${hasGap ? "has-gap" : "ok"}`}
              >
                <strong>{a.competency_name}</strong>
                <span>
                  {a.current_level}/{a.required_level} {hasGap ? `· Gap ${a.gap}` : "✓"}
                </span>
              </span>
            );
          })}
          {activeProfile && activeProfile.assessments.length > 0 && (
            <button
              type="button"
              className="stitch-table-toggle"
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {showTable ? "Tutup Tabel" : "Detail Gap"}
            </button>
          )}
        </div>
      </div>

      {/* TABEL ASESMEN LENGKAP (DIBUKA SAAT KLIK DETAIL GAP) */}
      {showTable && activeProfile && (
        <div className="assessment-table-card" style={{ marginBottom: 16 }}>
          <div className="table-responsive">
            <table className="simulation-table">
              <thead>
                <tr>
                  <th>Kompetensi</th>
                  <th style={{ width: "120px" }}>Aktual</th>
                  <th style={{ width: "120px" }}>Target</th>
                  <th style={{ width: "110px" }}>Selisih</th>
                  <th>Catatan Kebutuhan</th>
                </tr>
              </thead>
              <tbody>
                {activeProfile.assessments.map((a) => {
                  const hasGap = a.gap > 0;
                  return (
                    <tr key={a.competency_id}>
                      <td>
                        <strong>{a.competency_name}</strong>
                        <span className="comp-id-sub">{a.competency_id}</span>
                      </td>
                      <td><strong>{a.current_level}</strong> / 5</td>
                      <td><strong>{a.required_level}</strong> / 5</td>
                      <td>
                        <span className={`gap-badge ${hasGap ? "gap-positive" : "gap-zero"}`}>
                          {hasGap ? `Gap ${a.gap}` : "Terpenuhi"}
                        </span>
                      </td>
                      <td className="notes-cell">{a.notes || "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. BAR JUDUL REKOMENDASI & TOGGLE MODE (ALA STITCH) */}
      <div className="stitch-rec-toolbar">
        <div className="stitch-rec-title-group">
          <h3>Rekomendasi Buku</h3>
          {competencyFilterOptions.length > 1 && (
            <div className="gap-filter-bar inline" role="group" aria-label="Filter topik kompetensi">
              <button
                type="button"
                className={`gap-filter-pill ${activeCompetencyFilter === "ALL" ? "active" : ""}`}
                onClick={() => setActiveCompetencyFilter("ALL")}
              >
                Semua ({result?.books.length ?? 0})
              </button>
              {competencyFilterOptions.map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  className={`gap-filter-pill ${activeCompetencyFilter === opt.id ? "active" : ""}`}
                  onClick={() => setActiveCompetencyFilter(opt.id)}
                >
                  {opt.name} ({opt.count})
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="stitch-mode-pills" role="group" aria-label="Fokus pencarian rekomendasi">
          <button
            type="button"
            className={`toggle-btn ${mode === "dense" ? "active" : ""}`}
            onClick={() => setMode("dense")}
          >
            <Sparkles size={13} /> Kesesuaian Makna
          </button>
          <button
            type="button"
            className={`toggle-btn ${mode === "hybrid" ? "active" : ""}`}
            onClick={() => setMode("hybrid")}
          >
            Makna + Kata Kunci
          </button>
        </div>
      </div>

      {/* 3. GRID 3x2 BUKU REKOMENDASI BERSIH (ALA STITCH) */}
      {error && (
        <div className="simulation-error" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Menyiapkan rekomendasi bacaan terbaik sesuai profil kompetensi Anda…</p>
        </div>
      ) : result && result.books.length > 0 ? (
        <div className="simulation-books-grid grid-3x2">
          {displayedBooks.map((b, idx) => {
            const bookObj = fromSimulationBook(b);
            const rawMetric =
              b.raw_score ??
              (b.score && b.score > 0.1 ? b.score : undefined) ??
              (b.personalized_score && b.personalized_score > 0.1 ? b.personalized_score : undefined);
            const pctVal =
              rawMetric !== undefined
                ? rawMetric <= 1
                  ? rawMetric * 100
                  : rawMetric
                : b.rrf_score
                  ? Math.min(98, Math.max(55, (b.rrf_score / 0.035) * 82))
                  : 70.1;
            const scoreText = `${pctVal.toFixed(1)}% Cocok`;
            const rKey = `${String(b.book_id)}_${b.target_competency_id}`;
            const saved = ratings[rKey];
            const busy = ratingBusy === rKey;

            return (
              <article className="stitch-book-card" key={String(b.book_id) + idx}>
                <button
                  type="button"
                  className="stitch-book-stage book-visual"
                  onClick={() => open(bookObj)}
                  aria-label={`Lihat detail ${b.judul}`}
                >
                  <span className="sim-score-pill badge-percent">{scoreText}</span>
                  <Cover book={bookObj} variant={(idx % 3) + 1} />
                  <span className="cover-hover">
                    <ArrowUpRight size={17} />
                  </span>
                </button>

                <div className="stitch-book-body">
                  {competencyFilterOptions.length > 1 && (
                    <span className="sim-comp-badge">
                      {b.target_competency_name || b.target_competency_id}
                    </span>
                  )}
                  <h4 className="sim-book-title" onClick={() => open(bookObj)}>
                    {b.judul}
                  </h4>
                  <p className="sim-book-author">
                    {b.author} {b.tahun ? `· ${b.tahun}` : ""}
                  </p>

                  <div className="stitch-book-footer">
                    {b.target_competency_id?.startsWith("C") ? (
                      <div className="sim-rating-inline" title={saved ? saved.note : "Beri rating bintang 1–5"}>
                        <span className="sim-rating-label">Nilai:</span>
                        <div className="sim-stars" role="group" aria-label={`Beri rating untuk ${b.judul}`}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              disabled={Boolean(saved) || busy}
                              className={`sim-star-btn ${saved && star <= saved.score ? "filled" : ""}`}
                              title={`Beri rating ${star}/5`}
                              onClick={() =>
                                void handleRateBook(
                                  String(b.book_id),
                                  b.judul,
                                  b.target_competency_id,
                                  b.target_competency_name,
                                  star
                                )
                              }
                            >
                              <Star size={14} fill={saved && star <= saved.score ? "currentColor" : "none"} />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <span className="sim-rating-label">Pengayaan</span>
                    )}

                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      onClick={() => open(bookObj)}
                    >
                      Baca
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="no-books">Tidak ada buku yang ditemukan untuk kriteria ini.</p>
      )}
    </section>
  );
}
