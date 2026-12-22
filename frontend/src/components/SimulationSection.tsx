import {
  AlertCircle,
  ArrowUpRight,
  Compass,
  Layers,
  Search,
  SlidersHorizontal,
  Star,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  fromSimulationBook,
  getJobRoles,
  getSimulationRecommendation,
  logEmployeeActivity,
  rateBookRLApi,
  updateEmployeeProfile,
  type DevelopmentGoal,
  type JobRole,
  type SimulationAssessment,
  type SimulationResult,
  type UserSession,
} from "../api";
import { readLocalRLHistory } from "../pages/ProfilePage";
import { Cover } from "./Cover";
import type { OpenBook, ReadBook } from "../types";

const GOAL_OPTIONS: { id: DevelopmentGoal; title: string; desc: string }[] = [
  {
    id: "promotion",
    title: "Kenaikan Jabatan",
    desc: "Bandingkan kompetensi aktual dengan target jenjang berikutnya",
  },
  {
    id: "enrichment",
    title: "Pengayaan Jabatan Saat Ini",
    desc: "Perdalam kompetensi inti dan wawasan strategis pada jabatan aktif",
  },
  {
    id: "mutation",
    title: "Mutasi ke Jabatan Lain",
    desc: "Petakan kebutuhan kompetensi baru menuju jabatan tujuan lintas bidang",
  },
];

function loadSavedRatingsMap(username: string): Record<string, { score: number; note: string }> {
  const map: Record<string, { score: number; note: string }> = {};
  for (const item of readLocalRLHistory(username)) {
    map[`${item.book_id}_${item.competency_id}`] = {
      score: item.rating,
      note: `Tersimpan (${item.rating}/5)`,
    };
  }
  return map;
}

export function SimulationSection({
  open,
  readBook,
  session,
  targetRoleId,
  onTargetRoleChange,
  developmentGoal,
  onDevelopmentGoalChange,
  profileVersion = 0,
  onProfileUpdated,
}: {
  open: OpenBook;
  readBook?: ReadBook;
  session: UserSession;
  hideTopCallout?: boolean;
  targetRoleId?: string;
  onTargetRoleChange?: (roleId: string) => void;
  developmentGoal?: DevelopmentGoal;
  onDevelopmentGoalChange?: (goal: DevelopmentGoal) => void;
  profileVersion?: number;
  onProfileUpdated?: () => void;
}) {
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Record<string, { score: number; note: string }>>(() =>
    loadSavedRatingsMap(session.username),
  );
  const [ratingBusy, setRatingBusy] = useState<string | null>(null);
  const [activeCompetencyFilter, setActiveCompetencyFilter] = useState<string>("ALL");
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>("ALL");
  const [allRoles, setAllRoles] = useState<JobRole[]>([]);
  const [roleFilter, setRoleFilter] = useState("");
  const [editingLevels, setEditingLevels] = useState(false);

  const activeGoal: DevelopmentGoal =
    developmentGoal || result?.development_goal || session.development_goal || "promotion";

  useEffect(() => {
    setRatings(loadSavedRatingsMap(session.username));
    setActiveCompetencyFilter("ALL");
    setActiveGroupFilter("ALL");
  }, [session.username]);

  useEffect(() => {
    const controller = new AbortController();
    getJobRoles(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setAllRoles(res.roles.filter((r) => r.skills.length > 0));
        }
      })
      .catch(() => {
        /* Fallback gracefully */
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!session?.id) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    getSimulationRecommendation(
      session.id,
      "reranker",
      10,
      controller.signal,
      targetRoleId || undefined,
      developmentGoal || undefined,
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
          setError(err instanceof Error ? err.message : "Gagal memuat rekomendasi kompetensi.");
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [session.id, targetRoleId, developmentGoal, profileVersion]);

  async function handleSelectGoal(nextGoal: DevelopmentGoal) {
    onDevelopmentGoalChange?.(nextGoal);
    const nextTarget = nextGoal === "enrichment" ? session.job_role_id || "" : targetRoleId || "";
    if (nextGoal === "enrichment" && onTargetRoleChange) {
      onTargetRoleChange("");
    }
    try {
      setSaving(true);
      await updateEmployeeProfile(session.id, {
        development_goal: nextGoal,
        target_role_id: nextTarget || undefined,
      });
      onProfileUpdated?.();
    } catch {
      // Tetap lanjutkan pembaruan rekomendasi meski penyimpanan gagal sementara
    } finally {
      setSaving(false);
    }
  }

  async function handleSelectTargetRole(nextRoleId: string) {
    onTargetRoleChange?.(nextRoleId);
    try {
      setSaving(true);
      await updateEmployeeProfile(session.id, {
        development_goal: activeGoal,
        target_role_id: nextRoleId,
      });
      onProfileUpdated?.();
    } catch {
      // Tetap lanjutkan pembaruan rekomendasi
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickLevelChange(assessment: SimulationAssessment, rawValue: string) {
    if (!result) return;
    const nextLevel = rawValue === "unassessed" ? null : Number(rawValue);
    const updatedList = (result.target_assessments || result.profile.assessments || []).map((a) => {
      if (a.competency_id !== assessment.competency_id) {
        return {
          competency_id: a.competency_id,
          current_level: a.current_level,
          required_level: a.required_level,
          importance: a.importance,
          assessment_status: a.current_level === null ? ("unassessed" as const) : ("assessed" as const),
        };
      }
      return {
        competency_id: a.competency_id,
        current_level: nextLevel,
        required_level: a.required_level,
        importance: a.importance,
        assessment_status: nextLevel === null ? ("unassessed" as const) : ("assessed" as const),
      };
    });

    setSaving(true);
    try {
      await updateEmployeeProfile(session.id, {
        development_goal: activeGoal,
        target_role_id: targetRoleId || result.target_role_detail?.role_id || undefined,
        assessments: updatedList,
      });
      onProfileUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui level kompetensi.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRateBook(
    bookId: string,
    title: string,
    competencyId: string,
    competencyName: string,
    rating: number,
  ) {
    const key = `${bookId}_${competencyId}`;
    if (ratings[key] || ratingBusy === key) return;
    const targetList = result?.target_assessments || result?.profile.assessments || [];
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
        algorithm: "linucb",
      });
      setRatings((prev) => ({
        ...prev,
        [key]: { score: rating, note: `Tersimpan (${rating}/5)` },
      }));
      void logEmployeeActivity(session.id, {
        event_type: "rate_book",
        title: `Memberi rating ${rating}/5 untuk "${title}"`,
        detail: `Kompetensi: ${competencyName || competencyId}`,
        book_id: bookId,
        competency_id: competencyId,
      });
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
            rated_at: new Date().toISOString(),
          },
          ...(Array.isArray(prevList) ? prevList : []).filter(
            (item) => !(item.book_id === bookId && item.competency_id === competencyId),
          ),
        ];
        localStorage.setItem(storageKey, JSON.stringify(nextList.slice(0, 30)));
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan rating.";
      setRatings((prev) => ({
        ...prev,
        [key]: { score: rating, note: msg.includes("sudah tercatat") ? "Sudah dinilai" : msg },
      }));
    } finally {
      setRatingBusy(null);
    }
  }

  const activeProfile = result?.profile;
  const evaluatedAssessments = useMemo(
    () => result?.target_assessments || activeProfile?.assessments || [],
    [result?.target_assessments, activeProfile?.assessments],
  );

  const metCount = result?.met_count ?? evaluatedAssessments.filter((a) => a.status === "met" || a.gap === 0).length;
  const gapCount = result?.gap_count ?? evaluatedAssessments.filter((a) => a.gap !== null && a.gap > 0).length;
  const unassessedCount =
    result?.unassessed_count ??
    evaluatedAssessments.filter((a) => a.assessment_status === "unassessed" || a.current_level === null).length;

  const filteredRoles = useMemo(() => {
    const q = roleFilter.trim().toLowerCase();
    const list = allRoles.filter((r) => r.role_id !== (activeProfile?.job_role_id || session.job_role_id));
    if (!q) return list;
    return list.filter(
      (r) =>
        r.jabatan.toLowerCase().includes(q) ||
        r.unit_kerja.toLowerCase().includes(q) ||
        r.direktorat.toLowerCase().includes(q),
    );
  }, [allRoles, roleFilter, activeProfile?.job_role_id, session.job_role_id]);

  const activeTargetRoleId =
    result?.target_role_detail?.role_id ||
    targetRoleId ||
    activeProfile?.target_role_id ||
    "";

  const enrichmentGroupOptions = useMemo(() => {
    if (!result?.is_upskilling || !result?.books) return [];
    const seen = new Map<string, number>();
    for (const b of result.books) {
      if (b.enrichment_group) {
        seen.set(b.enrichment_group, (seen.get(b.enrichment_group) ?? 0) + 1);
      }
    }
    return Array.from(seen.entries()).map(([label, count]) => ({ label, count }));
  }, [result?.is_upskilling, result?.books]);

  const competencyFilterOptions = useMemo(() => {
    if (!result?.books) return [];
    const seen = new Map<string, { id: string; name: string; count: number }>();
    for (const b of result.books) {
      if (activeGroupFilter !== "ALL" && b.enrichment_group !== activeGroupFilter) continue;
      const id = b.target_competency_id || "";
      if (!id) continue;
      const prev = seen.get(id);
      if (prev) prev.count += 1;
      else seen.set(id, { id, name: b.target_competency_name || id, count: 1 });
    }
    return Array.from(seen.values());
  }, [result?.books, activeGroupFilter]);

  const displayedBooks = useMemo(() => {
    let list = (result?.books ?? []).slice(0, 10);
    if (activeGroupFilter !== "ALL") {
      list = list.filter((b) => b.enrichment_group === activeGroupFilter);
    }
    if (activeCompetencyFilter !== "ALL") {
      list = list.filter((b) => b.target_competency_id === activeCompetencyFilter);
    }
    return list;
  }, [result?.books, activeGroupFilter, activeCompetencyFilter]);

  return (
    <section className="simulation-section" aria-label="Dashboard Personal Kompetensi Pegawai">
      {/* 1. IDENTITAS PEGAWAI & RINGKASAN KOMPETENSI */}
      <div className="stitch-summary-strip">
        <div className="stitch-summary-title">
          <span className="eyebrow">DASHBOARD PERSONAL PEGAWAI</span>
          <h2>
            {session.name} <span className="compact-role-sep">·</span>{" "}
            {activeProfile?.current_role || session.current_role}
          </h2>
          {result?.top_gap_summary && <p className="dashboard-summary-lead">{result.top_gap_summary}</p>}
        </div>

        <div className="dashboard-kpi-strip" aria-label="Ringkasan status kompetensi">
          <div className="dash-kpi-chip is-met">
            <span>Terpenuhi</span>
            <strong>{loading ? "–" : metCount}</strong>
          </div>
          <div className="dash-kpi-chip is-gap">
            <span>Belum Terpenuhi</span>
            <strong>{loading ? "–" : gapCount}</strong>
          </div>
          {unassessedCount > 0 && (
            <div className="dash-kpi-chip is-unassessed">
              <span>Belum Diasesmen</span>
              <strong>{unassessedCount}</strong>
            </div>
          )}
        </div>
      </div>

      {/* 2. PEMILIHAN TUJUAN PENGEMBANGAN (3 PILIHAN) & JABATAN TUJUAN */}
      <div className="goal-control-panel">
        <div className="goal-control-head">
          <div>
            <span className="eyebrow">TUJUAN PENGEMBANGAN KARIER</span>
            <h3>Pilih Tujuan Pengembangan Anda</h3>
          </div>
          {saving && <span className="goal-saving-pill">Memperbarui rekomendasi...</span>}
        </div>

        <div className="goal-selector-grid" role="radiogroup" aria-label="Pilihan tujuan pengembangan">
          {GOAL_OPTIONS.map((opt) => {
            const selected = activeGoal === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`goal-option-card ${selected ? "active" : ""}`}
                onClick={() => void handleSelectGoal(opt.id)}
              >
                <div className="goal-option-top">
                  {opt.id === "promotion" ? (
                    <TrendingUp size={16} aria-hidden="true" />
                  ) : opt.id === "enrichment" ? (
                    <Layers size={16} aria-hidden="true" />
                  ) : (
                    <Compass size={16} aria-hidden="true" />
                  )}
                  <strong>{opt.title}</strong>
                </div>
                <p>{opt.desc}</p>
              </button>
            );
          })}
        </div>

        {activeGoal !== "enrichment" && (
          <div className="target-role-picker-row">
            <div className="target-role-field">
              <label htmlFor="dash-role-filter">Cari Jabatan Tujuan</label>
              <div className="role-search-box">
                <Search size={14} aria-hidden="true" />
                <input
                  id="dash-role-filter"
                  type="text"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  placeholder="Ketik nama jabatan atau unit kerja..."
                />
              </div>
            </div>
            <div className="target-role-field is-wide">
              <label htmlFor="dash-target-role-select">
                {activeGoal === "mutation" ? "Jabatan Tujuan Mutasi" : "Jabatan Tujuan Kenaikan"}
              </label>
              <select
                id="dash-target-role-select"
                value={activeTargetRoleId}
                onChange={(e) => void handleSelectTargetRole(e.target.value)}
                disabled={allRoles.length === 0}
              >
                {allRoles.length === 0 ? (
                  <option value={activeTargetRoleId}>
                    {result?.target_role_detail?.jabatan || "Memuat daftar jabatan..."}
                  </option>
                ) : (
                  <>
                    {!filteredRoles.some((r) => r.role_id === activeTargetRoleId) &&
                      result?.target_role_detail && (
                        <option value={result.target_role_detail.role_id}>
                          {result.target_role_detail.jabatan} ({result.target_role_detail.unit_kerja})
                        </option>
                      )}
                    {filteredRoles.map((r) => (
                      <option key={r.role_id} value={r.role_id}>
                        {r.jabatan} · {r.unit_kerja}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 3. VISUALISASI PERBANDINGAN LEVEL AKTUAL, TARGET, DAN GAP */}
      {!loading && evaluatedAssessments.length > 0 && (
        <div className="gap-visual-card">
          <div className="gap-visual-head">
            <div>
              <span className="eyebrow">ANALISIS COMPETENCY GAP OTOMATIS</span>
              <h3>
                Perbandingan Level Aktual vs Target{" "}
                {result?.target_role_detail ? `(${result.target_role_detail.jabatan})` : ""}
              </h3>
            </div>
            <button
              type="button"
              className="stitch-table-toggle"
              onClick={() => setEditingLevels((v) => !v)}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              {editingLevels ? "Selesai Ubah Level" : "Ubah Self-Assessment"}
            </button>
          </div>

          <div className="gap-bars-list">
            {evaluatedAssessments.map((a) => {
              const isUnassessed = a.assessment_status === "unassessed" || a.current_level === null;
              const actualLvl = a.current_level ?? 0;
              const targetLvl = a.required_level;
              const hasGap = !isUnassessed && a.gap !== null && a.gap > 0;
              const actualPct = isUnassessed ? 0 : Math.min(100, (actualLvl / 5) * 100);
              const targetPct = Math.min(100, (targetLvl / 5) * 100);
              const allocatedBooks = result?.allocation_by_competency?.[a.competency_id] ?? 0;

              return (
                <div
                  key={a.competency_id}
                  className={`gap-bar-row ${isUnassessed ? "is-unassessed" : hasGap ? "is-gap" : "is-met"}`}
                >
                  <div className="gap-bar-meta">
                    <div className="gap-bar-title-wrap">
                      <strong>{a.competency_name}</strong>
                      <span className="comp-id-sub">
                        {isUnassessed
                          ? `Belum diasesmen · Target Level ${targetLvl}/5`
                          : `Aktual Level ${actualLvl}/5 · Target Level ${targetLvl}/5`}
                        {allocatedBooks > 0 ? ` · ${allocatedBooks} buku` : ""}
                      </span>
                    </div>

                    <div className="gap-bar-badges">
                      {editingLevels && (
                        <select
                          aria-label={`Level aktual ${a.competency_name}`}
                          className="inline-level-select"
                          value={isUnassessed ? "unassessed" : String(a.current_level)}
                          disabled={saving}
                          onChange={(e) => void handleQuickLevelChange(a, e.target.value)}
                        >
                          <option value="unassessed">Belum Diasesmen</option>
                          <option value="1">Level 1</option>
                          <option value="2">Level 2</option>
                          <option value="3">Level 3</option>
                          <option value="4">Level 4</option>
                          <option value="5">Level 5</option>
                        </select>
                      )}
                      <span
                        className={`gap-badge ${
                          isUnassessed ? "gap-unassessed" : hasGap ? "gap-positive" : "gap-zero"
                        }`}
                      >
                        {isUnassessed ? "Belum Diasesmen" : hasGap ? `Gap ${a.gap}` : "Terpenuhi"}
                      </span>
                    </div>
                  </div>

                  <div
                    className="gap-bar-track"
                    role="img"
                    aria-label={
                      isUnassessed
                        ? `${a.competency_name}: belum diasesmen, target level ${targetLvl} dari 5`
                        : `${a.competency_name}: aktual level ${actualLvl}, target level ${targetLvl} dari 5`
                    }
                  >
                    {!isUnassessed && (
                      <div
                        className={`gap-bar-fill ${hasGap ? "is-gap" : "is-met"}`}
                        style={{ width: `${actualPct}%` }}
                      />
                    )}
                    <div
                      className="gap-bar-target-marker"
                      style={{ left: `${targetPct}%` }}
                      title={`Target standar jabatan: Level ${targetLvl}/5`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="gap-visual-legend">
            <span>
              <i className="legend-dot is-met" /> Terpenuhi
            </span>
            <span>
              <i className="legend-dot is-gap" /> Perlu Peningkatan (Gap)
            </span>
            <span>
              <i className="legend-dot is-target" /> Garis Target Standar Jabatan
            </span>
          </div>
        </div>
      )}

      {/* 4. DAFTAR REKOMENDASI BUKU PERSONAL (MAKS 10 BUKU + ALASAN) */}
      <div className="stitch-rec-toolbar">
        <div className="stitch-rec-title-group">
          <h3>Rekomendasi Buku Personal ({displayedBooks.length} Buku)</h3>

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
                  onClick={() => setActiveCompetencyFilter((prev) => (prev === opt.id ? "ALL" : opt.id))}
                >
                  {opt.name} ({opt.count})
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="simulation-error" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Menyusun rekomendasi buku sesuai profil kompetensi dan tujuan karier Anda...</p>
        </div>
      ) : result && displayedBooks.length > 0 ? (
        <div className="simulation-books-grid grid-3x2">
          {displayedBooks.map((b, idx) => {
            const bookObj = fromSimulationBook(b);
            const rawMetric =
              (b.reranker_score && b.reranker_score > 0.05 ? b.reranker_score : undefined) ??
              b.raw_score ??
              (b.score && b.score > 0.1 ? b.score : undefined) ??
              b.personalized_score;
            const pctVal = rawMetric !== undefined ? (rawMetric <= 1 ? rawMetric * 100 : rawMetric) : 72;
            const scoreText = `${Math.min(99, Math.max(40, pctVal)).toFixed(1)}% Cocok`;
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
                    <span className="sim-comp-badge">{b.target_competency_name || b.target_competency_id}</span>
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
                  {b.reason && <p className="sim-book-reason">{b.reason}</p>}

                  <div className="stitch-book-footer">
                    {b.target_competency_id?.startsWith("C") ? (
                      <div className="sim-rating-inline" title={saved ? saved.note : "Beri penilaian 1 sampai 5 bintang"}>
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
                                  star,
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
        <p className="no-books">Belum ada rekomendasi buku untuk filter saat ini. Pilih "Semua" untuk melihat seluruh rekomendasi.</p>
      )}
    </section>
  );
}
