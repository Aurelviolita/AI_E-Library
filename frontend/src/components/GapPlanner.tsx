import { ArrowRight, ArrowUpRight, Briefcase, Compass, Layers, Search, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  fromSimulationBook,
  getJobRoles,
  getSimulationRecommendation,
  type Competency,
  type DevelopmentGoal,
  type JobRole,
  type SimulationResult,
  type UserSession,
} from "../api";
import { Cover } from "./Cover";
import type { OpenBook } from "../types";

export function GapPlanner({
  session,
  open,
  targetRoleId,
  onTargetRoleChange,
  developmentGoal,
  onDevelopmentGoalChange,
}: {
  competencies: Competency[];
  session: UserSession;
  open: OpenBook;
  targetRoleId?: string;
  onTargetRoleChange?: (roleId: string) => void;
  developmentGoal?: DevelopmentGoal;
  onDevelopmentGoalChange?: (goal: DevelopmentGoal) => void;
}) {
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [roles, setRoles] = useState<JobRole[]>([]);
  const [roleSearch, setRoleSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const activeGoal: DevelopmentGoal =
    developmentGoal || simResult?.development_goal || session.development_goal || "promotion";

  useEffect(() => {
    const controller = new AbortController();
    getJobRoles(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setRoles(res.roles.filter((r) => r.skills.length > 0));
        }
      })
      .catch(() => {
        /* Fallback silently */
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getSimulationRecommendation(
      session.id,
      "reranker",
      10,
      controller.signal,
      targetRoleId || undefined,
      developmentGoal || undefined,
    )
      .then((res) => {
        if (!controller.signal.aborted) setSimResult(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Gagal memuat rencana kompetensi.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [session.id, targetRoleId, developmentGoal]);

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    const list = roles.filter((r) => r.role_id !== (simResult?.profile.job_role_id || session.job_role_id));
    if (!q) return list;
    return list.filter(
      (r) =>
        r.display_label.toLowerCase().includes(q) ||
        r.jabatan.toLowerCase().includes(q) ||
        r.unit_kerja.toLowerCase().includes(q),
    );
  }, [roles, roleSearch, simResult?.profile.job_role_id, session.job_role_id]);

  const activeTargetId =
    simResult?.target_role_detail?.role_id ||
    targetRoleId ||
    simResult?.profile?.target_role_id ||
    "";

  const assessments = simResult?.target_assessments || simResult?.profile?.assessments || [];
  const books = (simResult?.books || []).slice(0, 10);

  return (
    <section className="paper career-planner" aria-label="Perencana Pengembangan Karier Dinamis">
      <div className="career-planner-head">
        <div>
          <span className="step-label">PERENCANAAN KOMPETENSI ADAPTIF</span>
          <h2>Simulasi Tujuan Pengembangan &amp; Rekomendasi</h2>
          <p className="career-planner-sub">
            Ubah tujuan pengembangan atau jabatan tujuan kapan saja untuk memperbarui analisis gap dan rekomendasi buku secara otomatis.
          </p>
        </div>
        <div className="career-current-pill">
          <Briefcase size={15} aria-hidden="true" />
          <div>
            <span>Jabatan Saat Ini</span>
            <strong>{simResult?.profile?.current_role || session.current_role}</strong>
          </div>
        </div>
      </div>

      <div className="goal-inline-pills" role="radiogroup" aria-label="Tujuan pengembangan">
        {(
          [
            { id: "promotion", label: "Kenaikan Jabatan", Icon: TrendingUp },
            { id: "enrichment", label: "Pengayaan Jabatan Saat Ini", Icon: Layers },
            { id: "mutation", label: "Mutasi ke Jabatan Lain", Icon: Compass },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={activeGoal === id}
            className={`gap-filter-pill ${activeGoal === id ? "active" : ""}`}
            onClick={() => onDevelopmentGoalChange?.(id)}
          >
            <Icon size={13} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {activeGoal !== "enrichment" && (
        <div className="career-selector-box">
          <div className="career-selector-grid">
            <div className="career-field">
              <label htmlFor="career-role-search">Cari Jabatan Tujuan</label>
              <div className="role-search-box">
                <Search size={14} aria-hidden="true" />
                <input
                  id="career-role-search"
                  type="text"
                  value={roleSearch}
                  onChange={(e) => setRoleSearch(e.target.value)}
                  placeholder="Ketik nama jabatan atau unit kerja..."
                />
              </div>
            </div>
            <div className="career-field">
              <label htmlFor="career-role-select">Jabatan Tujuan</label>
              <select
                id="career-role-select"
                value={activeTargetId}
                onChange={(e) => onTargetRoleChange?.(e.target.value)}
                disabled={roles.length === 0}
              >
                {roles.length === 0 ? (
                  <option value={activeTargetId}>Memuat daftar jabatan...</option>
                ) : (
                  filteredRoles.map((r) => (
                    <option key={r.role_id} value={r.role_id}>
                      {r.jabatan} · {r.unit_kerja}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      {assessments.length > 0 && (
        <div className="career-gap-section">
          <div className="career-gap-summary-bar">
            <div>
              <strong>{simResult?.target_role_detail?.jabatan || simResult?.profile?.target_role}</strong>
              <span className="career-unit-sub">{simResult?.top_gap_summary}</span>
            </div>
            <span className={`gap-badge ${(simResult?.gap_count ?? 0) > 0 ? "gap-positive" : "gap-zero"}`}>
              {(simResult?.gap_count ?? 0) > 0
                ? `${simResult?.gap_count} Gap Aktif`
                : (simResult?.unassessed_count ?? 0) > 0
                  ? `${simResult?.unassessed_count} Belum Diasesmen`
                  : "Semua Terpenuhi"}
            </span>
          </div>

          <div className="career-gap-grid">
            {assessments.map((g) => {
              const isUnassessed = g.assessment_status === "unassessed" || g.current_level === null;
              const hasGap = !isUnassessed && g.gap !== null && g.gap > 0;
              return (
                <div
                  key={g.competency_id}
                  className={`career-gap-card ${isUnassessed ? "is-unassessed" : hasGap ? "is-gap" : "is-ok"}`}
                >
                  <div className="career-gap-card-top">
                    <strong>{g.competency_name}</strong>
                    <span className={`gap-badge ${isUnassessed ? "gap-unassessed" : hasGap ? "gap-positive" : "gap-zero"}`}>
                      {isUnassessed ? "Belum Diasesmen" : hasGap ? `Gap ${g.gap}` : "Terpenuhi"}
                    </span>
                  </div>
                  <div className="career-gap-levels">
                    <span>
                      Aktual: <strong>{isUnassessed ? "Belum Diasesmen" : `${g.current_level}/5`}</strong>
                    </span>
                    <ArrowRight size={13} aria-hidden="true" />
                    <span>
                      Target: <strong>{g.required_level}/5</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {loading ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Menyusun rekomendasi buku sesuai perubahan profil...</p>
        </div>
      ) : books.length > 0 ? (
        <div className="career-books-block">
          <div className="career-books-head">
            <h3>Rekomendasi Buku ({books.length})</h3>
          </div>
          <div className="career-books-grid">
            {books.map((item) => {
              const modalBook = fromSimulationBook(item);
              const rawMetric =
                (item.reranker_score && item.reranker_score > 0.05 ? item.reranker_score : undefined) ??
                item.raw_score ??
                item.score ??
                item.personalized_score ??
                0.7;
              const pct = Math.min(99, Math.max(40, Math.round(rawMetric <= 1 ? rawMetric * 100 : rawMetric)));
              return (
                <article key={String(item.book_id)} className="career-book-card">
                  <div className="career-book-cover-wrap">
                    <Cover book={modalBook} />
                    <span className="career-match-pill">{pct}% Cocok</span>
                  </div>
                  <div className="career-book-body">
                    <div className="sim-book-badges-row">
                      <span className="career-comp-tag">
                        {item.target_competency_name || item.target_competency_id}
                      </span>
                      {item.enrichment_group && (
                        <span
                          className={`sim-group-badge ${
                            item.enrichment_group.includes("Strategis") ? "is-strategic" : "is-core"
                          }`}
                        >
                          {item.enrichment_group}
                        </span>
                      )}
                    </div>
                    <h4>{item.judul}</h4>
                    <p className="career-book-author">{item.author}</p>
                    {item.reason && <p className="sim-book-reason">{item.reason}</p>}
                    <button type="button" className="text-link career-open-btn" onClick={() => open(modalBook)}>
                      Lihat &amp; Baca Buku <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
