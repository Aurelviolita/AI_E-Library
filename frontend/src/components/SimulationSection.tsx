import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Layers,
  Star,
  TrendingUp
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  fromSimulationBook,
  getJobRoles,
  getSimulationRecommendation,
  rateBookRLApi,
  type JobRole,
  type SimulationResult,
  type UserSession
} from "../api";
import { readLocalRLHistory } from "../pages/ProfilePage";
import { Cover } from "./Cover";
import type { OpenBook, ReadBook } from "../types";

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
  readBook,
  session,
  targetRoleId,
  onTargetRoleChange
}: {
  open: OpenBook;
  readBook?: ReadBook;
  session: UserSession;
  hideTopCallout?: boolean;
  targetRoleId?: string;
  onTargetRoleChange?: (roleId: string) => void;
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
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>("ALL");
  const [allRoles, setAllRoles] = useState<JobRole[]>([]);

  useEffect(() => {
    setRatings(loadSavedRatingsMap(session.username));
    setActiveCompetencyFilter("ALL");
    setActiveGroupFilter("ALL");
  }, [session.username]);

  const isCrossRole =
    result?.career_mode === "cross_role" ||
    session.career_mode === "cross_role";

  useEffect(() => {
    if (!isCrossRole || allRoles.length > 0) return;
    const controller = new AbortController();
    getJobRoles(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setAllRoles(res.roles.filter((r) => r.skills.length > 0));
        }
      })
      .catch(() => {
        /* Fallback gracefully if roles list fails */
      });
    return () => controller.abort();
  }, [isCrossRole, allRoles.length]);

  useEffect(() => {
    if (!session?.id) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    getSimulationRecommendation(
      session.id,
      mode,
      10,
      controller.signal,
      targetRoleId || undefined
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setResult(res);
          setActiveCompetencyFilter("ALL");
          setActiveGroupFilter("ALL");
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
  }, [session.id, mode, targetRoleId]);

  async function handleRateBook(
    bookId: string,
    title: string,
    competencyId: string,
    competencyName: string,
    rating: number
  ) {
    const key = `${bookId}_${competencyId}`;
    if (ratings[key] || ratingBusy === key) return;
    const targetList = result?.target_assessments || activeProfile?.assessments || [];
    const assessment = targetList.find((a) => a.competency_id === competencyId);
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

  const activeProfile = result?.profile;
  const careerMode = result?.career_mode || activeProfile?.career_mode || "single_step";
  const roadmap = activeProfile?.career_roadmap || [];

  const suggestedCrossRoles = useMemo(() => {
    const ids = activeProfile?.suggested_target_role_ids || ["ROLE_173", "ROLE_204", "ROLE_195", "ROLE_038"];
    return ids
      .map((id) => allRoles.find((r) => r.role_id === id))
      .filter((r): r is JobRole => Boolean(r));
  }, [allRoles, activeProfile?.suggested_target_role_ids]);

  const otherCrossRoles = useMemo(() => {
    const suggestedSet = new Set(suggestedCrossRoles.map((r) => r.role_id));
    return allRoles.filter((r) => !suggestedSet.has(r.role_id));
  }, [allRoles, suggestedCrossRoles]);

  const enrichmentGroupOptions = useMemo(() => {
    if (careerMode !== "enrichment" || !result?.books) return [];
    const seen = new Map<string, number>();
    for (const b of result.books) {
      if (b.enrichment_group) {
        seen.set(b.enrichment_group, (seen.get(b.enrichment_group) ?? 0) + 1);
      }
    }
    return Array.from(seen.entries()).map(([label, count]) => ({ label, count }));
  }, [careerMode, result?.books]);

  const competencyFilterOptions = useMemo(() => {
    if (!result?.books) return [];
    const seen = new Map<string, { id: string; name: string; count: number }>();
    for (const b of result.books) {
      if (activeGroupFilter !== "ALL" && b.enrichment_group !== activeGroupFilter) continue;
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
  }, [result?.books, activeGroupFilter]);

  const displayedBooks = useMemo(() => {
    let list = result?.books ?? [];
    if (activeGroupFilter !== "ALL") {
      list = list.filter((b) => b.enrichment_group === activeGroupFilter);
    }
    if (activeCompetencyFilter !== "ALL") {
      list = list.filter((b) => b.target_competency_id === activeCompetencyFilter);
    }
    return list;
  }, [result?.books, activeGroupFilter, activeCompetencyFilter]);

  const tableAssessments =
    careerMode === "cross_role" && result?.target_assessments?.length
      ? result.target_assessments
      : activeProfile?.assessments || [];

  const activeCrossRoleId =
    result?.target_role_detail?.role_id ||
    targetRoleId ||
    activeProfile?.default_target_role_id ||
    "";

  return (
    <section className="simulation-section" aria-label="Rekomendasi Kompetensi Karyawan">
      {/* 1. HEADER RINGKASAN KOMPETENSI */}
      <div className="stitch-summary-strip">
        <div className="stitch-summary-title">
          <span className="eyebrow">RINGKASAN KOMPETENSI</span>
          <h2>
            Halo, {session.name} <span className="compact-role-sep">·</span> {activeProfile?.current_role || session.current_role}
          </h2>
        </div>

        <div className="stitch-summary-pills">
          {activeProfile?.assessments.map((a) => {
            const hasGap = a.gap > 0;
            const isFocusGap =
              result?.focus_gap_level !== null &&
              result?.focus_gap_level !== undefined &&
              a.gap === result.focus_gap_level;
            const isFilterable =
              competencyFilterOptions.length > 1 &&
              competencyFilterOptions.some((o) => o.id === a.competency_id);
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
                  {a.current_level}/{a.required_level}{hasGap ? "" : " ✓"}
                </span>
              </button>
            ) : (
              <span
                key={a.competency_id}
                className={`skill-status-pill ${hasGap ? "has-gap" : "ok"} ${isFocusGap ? "focus-active" : ""}`}
              >
                <strong>{a.competency_name}</strong>
                <span>
                  {a.current_level}/{a.required_level}
                  {hasGap ? (isFocusGap ? " · Prioritas" : "") : " ✓"}
                </span>
              </span>
            );
          })}
          {tableAssessments.length > 0 && (
            <button
              type="button"
              className="stitch-table-toggle"
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {showTable ? "Tutup Tabel" : "Detail Kompetensi"}
            </button>
          )}
        </div>
      </div>

      {/* 1B. PANEL SKENARIO JENJANG JABATAN / PENGAYAAN / LINTAS BIDANG */}
      {!loading && result && (
        <div className={`career-scenario-panel mode-${careerMode}`}>
          {careerMode === "single_step" && roadmap.length >= 2 && (
            <>
              <div className="career-scenario-head">
                <div className="career-scenario-label">
                  <TrendingUp size={16} aria-hidden="true" />
                  <span>TARGET NAIK 1 TINGKAT JABATAN</span>
                </div>
              </div>
              <div className="career-roadmap-track single-step" role="list" aria-label="Target naik 1 jabatan">
                {roadmap.map((step, i) => (
                  <div key={step.role_id} className="career-roadmap-node-wrap" role="listitem">
                    <div
                      className={`career-roadmap-node ${step.is_current ? "is-current" : ""} ${step.is_target ? "is-target" : ""}`}
                    >
                      <span className="roadmap-step-tag">
                        {step.is_current ? "Jabatan Saat Ini" : "Target Naik 1 Tingkat"}
                      </span>
                      <strong>{step.jabatan}</strong>
                    </div>
                    {i < roadmap.length - 1 && (
                      <span className="roadmap-connector" aria-label={step.connector_label || "Menuju tahap berikutnya"}>
                        {step.connector_label && (
                          <span className="roadmap-connector-pill">{step.connector_label}</span>
                        )}
                        <ArrowRight size={18} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {careerMode === "full_roadmap" && roadmap.length > 0 && (
            <>
              <div className="career-scenario-head">
                <div className="career-scenario-label">
                  <Compass size={16} aria-hidden="true" />
                  <span>ROADMAP JENJANG JABATAN LENGKAP HINGGA PUNCAK</span>
                </div>
              </div>
              <div className="career-roadmap-track full-ladder" role="list" aria-label="Roadmap jenjang jabatan lengkap">
                {roadmap.map((step, i) => (
                  <div key={step.role_id} className="career-roadmap-node-wrap" role="listitem">
                    <div
                      className={`career-roadmap-node ${step.is_current ? "is-current" : ""} ${step.is_target ? "is-target" : ""}`}
                    >
                      <span className="roadmap-step-tag">
                        Tahap {step.step} ·{" "}
                        {step.is_current ? "Posisi Saat Ini" : step.is_target ? "Target Puncak" : "Jenjang Antara"}
                      </span>
                      <strong>{step.jabatan}</strong>
                    </div>
                    {i < roadmap.length - 1 && (
                      <span className="roadmap-connector" aria-label={step.connector_label || "Menuju tahap berikutnya"}>
                        {step.connector_label && (
                          <span className="roadmap-connector-pill">{step.connector_label}</span>
                        )}
                        <ArrowRight size={16} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {careerMode === "enrichment" && (
            <>
              <div className="career-scenario-head">
                <div className="career-scenario-label is-emerald">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>MODE PENGAYAAN INTI &amp; STRATEGIS</span>
                </div>
              </div>
              {roadmap.length >= 2 && (
                <div className="career-roadmap-track single-step" role="list" aria-label="Status jabatan dan pengayaan">
                  {roadmap.map((step, i) => (
                    <div key={step.role_id} className="career-roadmap-node-wrap" role="listitem">
                      <div
                        className={`career-roadmap-node ${step.is_current ? "is-current" : ""} ${step.is_target ? "is-target" : ""}`}
                      >
                        <span className="roadmap-step-tag">
                          {step.is_current ? "Jabatan Saat Ini" : "Program Lanjutan"}
                        </span>
                        <strong>{step.jabatan}</strong>
                      </div>
                      {i < roadmap.length - 1 && (
                        <span className="roadmap-connector" aria-label={step.connector_label || "Menuju program lanjutan"}>
                          {step.connector_label && (
                            <span className="roadmap-connector-pill is-zero">{step.connector_label}</span>
                          )}
                          <ArrowRight size={18} aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="enrichment-split-grid">
                <div className="enrichment-split-card">
                  <span className="enrichment-split-kicker">
                    <Layers size={14} aria-hidden="true" /> Pengayaan Inti Jabatan
                  </span>
                  <p>
                    {(activeProfile?.upskilling_tracks ?? [])
                      .filter((t) => (t.group || "Pengayaan Inti") === "Pengayaan Inti")
                      .map((t) => t.competency_name)
                      .join(" · ") || "Legal Drafting · Procurement · Inventory Management"}
                  </p>
                </div>
                <div className="enrichment-split-card is-strategic">
                  <span className="enrichment-split-kicker">
                    <TrendingUp size={14} aria-hidden="true" /> Pengayaan Strategis
                  </span>
                  <p>
                    {(activeProfile?.upskilling_tracks ?? [])
                      .filter((t) => t.group === "Pengayaan Strategis")
                      .map((t) => t.competency_name)
                      .join(" · ") || "Risk Management · Strategy Management"}
                  </p>
                </div>
              </div>
            </>
          )}

          {careerMode === "cross_role" && (
            <>
              <div className="career-scenario-head">
                <div className="career-scenario-label is-emerald">
                  <TrendingUp size={16} aria-hidden="true" />
                  <span>NAIK JABATAN LINTAS BIDANG</span>
                </div>
              </div>

              {roadmap.length >= 2 && (
                <div className="career-roadmap-track single-step" role="list" aria-label="Target naik lintas bidang">
                  {roadmap.map((step, i) => (
                    <div key={step.role_id} className="career-roadmap-node-wrap" role="listitem">
                      <div
                        className={`career-roadmap-node ${step.is_current ? "is-current" : ""} ${step.is_target ? "is-target" : ""}`}
                      >
                        <span className="roadmap-step-tag">
                          {step.is_current ? "Jabatan Saat Ini (Sudah Terpenuhi)" : "Jabatan Tujuan"}
                        </span>
                        <strong>{step.jabatan}</strong>
                      </div>
                      {i < roadmap.length - 1 && (
                        <span className="roadmap-connector" aria-label={step.connector_label || "Menuju jabatan tujuan"}>
                          {step.connector_label && (
                            <span
                              className={`roadmap-connector-pill ${step.connector_label === "Terpenuhi" ? "is-zero" : ""}`}
                            >
                              {step.connector_label}
                            </span>
                          )}
                          <ArrowRight size={18} aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="cross-role-compact-bar">
                <div className="cross-role-inline-select">
                  <label htmlFor="dash-cross-role-select">Ganti jabatan tujuan:</label>
                  <select
                    id="dash-cross-role-select"
                    value={activeCrossRoleId}
                    onChange={(e) => onTargetRoleChange?.(e.target.value)}
                    disabled={allRoles.length === 0}
                  >
                    {allRoles.length === 0 ? (
                      <option value={activeCrossRoleId}>
                        {result.target_role_detail?.jabatan || "Memuat jabatan tujuan..."}
                      </option>
                    ) : (
                      <>
                        {suggestedCrossRoles.length > 0 && (
                          <optgroup label="Pilihan Lintas Bidang">
                            {suggestedCrossRoles.map((r) => (
                              <option key={r.role_id} value={r.role_id}>
                                {r.jabatan}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Jabatan Lainnya">
                          {otherCrossRoles.map((r) => (
                            <option key={r.role_id} value={r.role_id}>
                              {r.jabatan}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    )}
                  </select>
                </div>

                {result.target_assessments && result.target_assessments.length > 0 && (
                  <div className="cross-role-skills-row">
                    <span className="cross-role-skills-label">Skill baru yang dibutuhkan:</span>
                    {result.target_assessments.map((ta) => (
                      <span
                        key={ta.competency_id}
                        className={`skill-status-pill ${ta.gap > 0 ? "has-gap" : "ok"}`}
                      >
                        <strong>{ta.competency_name}</strong>
                        <span>{ta.gap > 0 ? `${ta.current_level}/${ta.required_level}` : "✓"}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TABEL ASESMEN LENGKAP (DIBUKA SAAT KLIK DETAIL GAP) */}
      {showTable && tableAssessments.length > 0 && (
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
                {tableAssessments.map((a) => {
                  const hasGap = a.gap > 0;
                  return (
                    <tr key={a.competency_id}>
                      <td>
                        <strong>{a.competency_name}</strong>
                        <span className="comp-id-sub">{a.competency_id}</span>
                      </td>
                      <td>
                        <strong>{a.current_level}</strong> / 5
                      </td>
                      <td>
                        <strong>{a.required_level}</strong> / 5
                      </td>
                      <td>
                        <span className={`gap-badge ${hasGap ? "gap-positive" : "gap-zero"}`}>
                          {hasGap ? `Kurang ${a.gap}` : "Terpenuhi"}
                        </span>
                      </td>
                      <td className="notes-cell">{a.notes || "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. BAR JUDUL REKOMENDASI & FILTER */}
      <div className="stitch-rec-toolbar">
        <div className="stitch-rec-title-group">
          <h3>Rekomendasi</h3>

          {enrichmentGroupOptions.length > 1 && (
            <div className="gap-filter-bar inline" role="group" aria-label="Filter kelompok pengayaan">
              <button
                type="button"
                aria-pressed={activeGroupFilter === "ALL" && activeCompetencyFilter === "ALL"}
                className={`gap-filter-pill ${activeGroupFilter === "ALL" && activeCompetencyFilter === "ALL" ? "active" : ""}`}
                onClick={() => {
                  setActiveGroupFilter("ALL");
                  setActiveCompetencyFilter("ALL");
                }}
              >
                Semua ({result?.books.length ?? 0})
              </button>
              {enrichmentGroupOptions.map((grp) => (
                <button
                  type="button"
                  key={grp.label}
                  aria-pressed={activeGroupFilter === grp.label}
                  className={`gap-filter-pill ${activeGroupFilter === grp.label ? "active" : ""}`}
                  onClick={() => {
                    setActiveGroupFilter(grp.label);
                    setActiveCompetencyFilter("ALL");
                  }}
                >
                  {grp.label} ({grp.count})
                </button>
              ))}
            </div>
          )}

          {competencyFilterOptions.length > 1 && (
            <div className="gap-filter-bar inline" role="group" aria-label="Filter topik kompetensi">
              {enrichmentGroupOptions.length <= 1 && (
                <button
                  type="button"
                  aria-pressed={activeCompetencyFilter === "ALL"}
                  className={`gap-filter-pill ${activeCompetencyFilter === "ALL" ? "active" : ""}`}
                  onClick={() => setActiveCompetencyFilter("ALL")}
                >
                  Semua ({result?.books.length ?? 0})
                </button>
              )}
              {competencyFilterOptions.map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  aria-pressed={activeCompetencyFilter === opt.id}
                  className={`gap-filter-pill ${activeCompetencyFilter === opt.id ? "active" : ""}`}
                  onClick={() =>
                    setActiveCompetencyFilter((prev) => (prev === opt.id ? "ALL" : opt.id))
                  }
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
            <BookOpen size={13} aria-hidden="true" /> Kesesuaian Makna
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

      {/* 3. GRID 10 BUKU REKOMENDASI */}
      {error && (
        <div className="simulation-error" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Menyiapkan rekomendasi bacaan terbaik sesuai profil kompetensi Anda...</p>
        </div>
      ) : result && displayedBooks.length > 0 ? (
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
              <article className="stitch-book-card" key={`${String(b.book_id)}-${idx}`}>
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
                  <div className="sim-book-badges-row">
                    <span className="sim-comp-badge">
                      {b.target_competency_name || b.target_competency_id}
                    </span>
                    {b.enrichment_group && (
                      <span
                        className={`sim-group-badge ${
                          b.enrichment_group.includes("Strategis") ? "is-strategic" : "is-core"
                        }`}
                      >
                        {b.enrichment_group}
                      </span>
                    )}
                  </div>
                  <h4 className="sim-book-title" onClick={() => open(bookObj)}>
                    {b.judul}
                  </h4>
                  <p className="sim-book-author">
                    {b.author} {b.tahun ? `· ${b.tahun}` : ""}
                  </p>

                  <div className="stitch-book-footer">
                    {b.target_competency_id?.startsWith("C") ? (
                      <div className="sim-rating-inline" title={saved ? saved.note : "Beri rating bintang 1 sampai 5"}>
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
                      onClick={() => (readBook ? readBook(bookObj) : open(bookObj))}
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
