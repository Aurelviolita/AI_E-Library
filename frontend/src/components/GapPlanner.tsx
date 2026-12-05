import {
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  Compass,
  Layers,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  fromSimulationBook,
  getJobRoles,
  getPersonalizedLearning,
  getSimulationRecommendation,
  type Competency,
  type JobRole,
  type SimulationResult,
  type UserSession,
} from "../api";
import { Cover } from "./Cover";
import type { Book, OpenBook } from "../types";

interface GapItem {
  competency_id: string;
  competency_name: string;
  current_level: number;
  required_level: number;
  importance: number;
  gap: number;
  priority: number;
}

interface SuggestedBook {
  book_id: string;
  judul: string;
  author: string;
  tahun?: string;
  kategori?: string;
  source_url?: string | null;
  target_competency_id: string;
  target_competency_name?: string;
  enrichment_group?: string;
  reason: string;
  personalized_score: number;
  raw_score?: number;
  score?: number;
}

interface PlanResponse {
  gap_count: number;
  gaps: { competency_id: string; competency_name: string; gap: number; priority: number }[];
  books: SuggestedBook[];
}

function toModalBook(item: SuggestedBook, compNameMap: Record<string, string>): Book {
  const scoreVal = item.raw_score && item.raw_score > 0.1 ? item.raw_score : item.personalized_score;
  return {
    id: String(item.book_id),
    title: item.judul,
    author: item.author || "Penulis tidak tercantum",
    year: item.tahun || "",
    category: item.kategori || "",
    score: scoreVal,
    tags: [item.target_competency_name || compNameMap[item.target_competency_id] || item.target_competency_id],
  };
}

function scorePromotionCandidate(
  role: JobRole,
  currentRoleName: string,
  currentUnit: string | undefined,
  currentLevels: Record<string, number>,
): number {
  if (role.skills.length === 0) return -1;
  if (role.jabatan.toLowerCase() === currentRoleName.toLowerCase()) return -1;

  let score = 0;
  const sameUnit = currentUnit && role.unit_kerja.toLowerCase() === currentUnit.toLowerCase();
  if (sameUnit) score += 25;

  let overlap = 0;
  let totalGap = 0;
  for (const s of role.skills) {
    const cur = currentLevels[s.competency_id] ?? 0;
    if (s.competency_id in currentLevels) overlap += 1;
    if (s.required_level > cur) totalGap += s.required_level - cur;
  }

  if (totalGap <= 0) return 0;
  score += overlap * 18;
  if (totalGap >= 2 && totalGap <= 9) score += 15;
  if (/\b(muda|madya|utama|kepala|asisten deputi|deputi|manajer|senior)\b/i.test(role.jabatan)) {
    score += 10;
  }
  return score;
}

export function GapPlanner({
  competencies,
  session,
  open,
  targetRoleId,
  onTargetRoleChange,
}: {
  competencies: Competency[];
  session: UserSession;
  open: OpenBook;
  targetRoleId?: string;
  onTargetRoleChange?: (roleId: string) => void;
}) {
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [roles, setRoles] = useState<JobRole[]>([]);
  const [currentLevels, setCurrentLevels] = useState<Record<string, number>>({});
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [roleSearch, setRoleSearch] = useState("");
  const [customRoleId, setCustomRoleId] = useState("");
  const [initLoading, setInitLoading] = useState(true);
  const [planLoading, setPlanLoading] = useState(false);
  const [customPlan, setCustomPlan] = useState<PlanResponse | null>(null);
  const [error, setError] = useState("");

  const compNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of competencies) map[c.competency_id] = c.competency_name;
    return map;
  }, [competencies]);

  const isPresetScenario =
    session.id === "user_1" ||
    session.id === "user_2" ||
    session.id === "user_3" ||
    session.id === "user_4";

  // 1. Load synchronized simulation result (10 books) + BPJS job roles
  useEffect(() => {
    const controller = new AbortController();
    setInitLoading(true);
    setError("");
    Promise.all([
      getSimulationRecommendation(
        session.id,
        "dense",
        10,
        controller.signal,
        targetRoleId || undefined,
      ).catch(() => null),
      getJobRoles(controller.signal),
    ])
      .then(([simRes, rolesRes]) => {
        if (controller.signal.aborted) return;
        setSimResult(simRes);
        const levelMap: Record<string, number> = {};
        if (simRes?.profile?.assessments) {
          for (const a of simRes.profile.assessments) {
            levelMap[a.competency_id] = a.current_level;
          }
        }
        setCurrentLevels(levelMap);
        setRoles(rolesRes.roles);

        // For non-preset (newly registered) users, pick best next-level role automatically
        if (!isPresetScenario) {
          const ranked = rolesRes.roles
            .map((r) => ({
              role: r,
              s: scorePromotionCandidate(r, session.current_role, session.unit_kerja, levelMap),
            }))
            .filter((item) => item.s > 0)
            .sort((a, b) => b.s - a.s);
          if (ranked.length > 0) {
            setCustomRoleId(ranked[0].role.role_id);
          } else if (rolesRes.roles.length > 0) {
            const fallback = rolesRes.roles.find((r) => r.skills.length > 0) || rolesRes.roles[0];
            setCustomRoleId(fallback.role_id);
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("Gagal memuat daftar target jabatan. Muat ulang halaman untuk mencoba kembali.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setInitLoading(false);
      });
    return () => controller.abort();
  }, [session.id, session.current_role, session.unit_kerja, targetRoleId, isPresetScenario]);

  const careerMode = simResult?.career_mode || session.career_mode || "single_step";
  const roadmap = simResult?.profile?.career_roadmap || [];

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    const valid = roles.filter((r) => r.skills.length > 0);
    if (!q) return valid;
    return valid.filter(
      (r) =>
        r.display_label.toLowerCase().includes(q) ||
        r.jabatan.toLowerCase().includes(q) ||
        r.unit_kerja.toLowerCase().includes(q),
    );
  }, [roles, roleSearch]);

  const suggestedCrossRoles = useMemo(() => {
    if (careerMode === "cross_role") {
      const ids = simResult?.profile?.suggested_target_role_ids || ["ROLE_173", "ROLE_204", "ROLE_195", "ROLE_038"];
      return ids
        .map((id) => roles.find((r) => r.role_id === id))
        .filter((r): r is JobRole => Boolean(r));
    }
    return roles
      .map((r) => ({
        role: r,
        s: scorePromotionCandidate(r, session.current_role, session.unit_kerja, currentLevels),
      }))
      .filter((item) => item.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 3)
      .map((item) => item.role);
  }, [careerMode, simResult?.profile?.suggested_target_role_ids, roles, session.current_role, session.unit_kerja, currentLevels]);

  const activeCrossRoleId =
    simResult?.target_role_detail?.role_id ||
    targetRoleId ||
    simResult?.profile?.default_target_role_id ||
    "";

  // Custom planner only used for newly registered users (non-preset)
  const customTargetRole = useMemo(
    () => roles.find((r) => r.role_id === customRoleId) || filteredRoles[0] || null,
    [roles, filteredRoles, customRoleId],
  );

  const customGapBreakdown: GapItem[] = useMemo(() => {
    if (isPresetScenario || !customTargetRole) return [];
    return customTargetRole.skills
      .map((s) => {
        const cur = overrides[s.competency_id] ?? currentLevels[s.competency_id] ?? 0;
        const gap = Math.max(s.required_level - cur, 0);
        const importance = Math.min(5, Math.max(1, Math.round(s.importance || 3)));
        return {
          competency_id: s.competency_id,
          competency_name: s.competency_name,
          current_level: cur,
          required_level: s.required_level,
          importance,
          gap,
          priority: Number(((gap / 5) * importance).toFixed(2)),
        };
      })
      .sort((a, b) => b.gap - a.gap || b.priority - a.priority);
  }, [isPresetScenario, customTargetRole, currentLevels, overrides]);

  const activeCustomGaps = useMemo(() => customGapBreakdown.filter((g) => g.gap > 0), [customGapBreakdown]);

  useEffect(() => {
    if (isPresetScenario || !customTargetRole || customGapBreakdown.length === 0) {
      setCustomPlan(null);
      return;
    }
    if (activeCustomGaps.length === 0) {
      setCustomPlan({ gap_count: 0, gaps: [], books: [] });
      return;
    }
    const controller = new AbortController();
    setPlanLoading(true);
    getPersonalizedLearning(
      {
        assessment_source: "simulasi",
        assessments: customGapBreakdown.map((g) => ({
          competency_id: g.competency_id,
          current_level: g.current_level,
          required_level: g.required_level,
          importance: g.importance,
        })),
        scale_max: 5,
        top_k: 10,
        retrieval_mode: "hybrid",
      },
      controller.signal,
    )
      .then((payload) => {
        if (!controller.signal.aborted) {
          setCustomPlan({
            gap_count: payload.gap_count,
            gaps: payload.gaps,
            books: payload.books.map((b) => ({
              book_id: String(b.book_id),
              judul: b.judul,
              author: b.author,
              tahun: b.tahun ? String(b.tahun) : undefined,
              kategori: b.kategori,
              source_url: b.source_url,
              target_competency_id: b.target_competency_id,
              target_competency_name: b.target_competency_name,
              enrichment_group: b.enrichment_group,
              reason: b.reason,
              personalized_score: b.personalized_score,
              raw_score: b.raw_score,
              score: b.score,
            })),
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Gagal menghitung rekomendasi naik jabatan.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPlanLoading(false);
      });

    return () => controller.abort();
  }, [isPresetScenario, customTargetRole, customGapBreakdown, activeCustomGaps.length]);

  // Preset synced view (User 1, User 2, User 3, User 4)
  if (isPresetScenario) {
    const displayedAssessments =
      careerMode === "cross_role" && simResult?.target_assessments?.length
        ? simResult.target_assessments
        : simResult?.profile?.assessments || [];
    const syncedBooks = simResult?.books || [];

    const headerTitle =
      careerMode === "single_step"
        ? "Naik 1 Tingkat Jabatan"
        : careerMode === "full_roadmap"
          ? "Roadmap Jabatan Lengkap hingga Puncak"
          : careerMode === "enrichment"
            ? "Gap 0 · Mode Pengayaan Inti & Strategis"
            : "Naik Jabatan Lintas Bidang";

    return (
      <section className="paper career-planner" aria-label="Rencana Pengembangan dan Rekomendasi Tersinkron">
        <div className="career-planner-head">
          <div>
            <span className="step-label">SINKRON DENGAN DASHBOARD UTAMA</span>
            <h2>{headerTitle}</h2>
          </div>
          {roadmap.length === 0 && (
            <div className="career-current-pill">
              <Briefcase size={15} aria-hidden="true" />
              <div>
                <span>Jabatan Saat Ini</span>
                <strong>{simResult?.profile?.current_role || session.current_role}</strong>
              </div>
            </div>
          )}
        </div>

        {/* User 1: 1-Step Roadmap */}
        {careerMode === "single_step" && roadmap.length >= 2 && (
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
        )}

        {/* User 2: Full Career Roadmap */}
        {careerMode === "full_roadmap" && roadmap.length > 0 && (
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
        )}

        {/* User 3: Option B Enrichment Strip & Split */}
        {careerMode === "enrichment" && (
          <>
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
                      <span className="roadmap-connector" aria-label={step.connector_label || "Gap 0"}>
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
                  {(simResult?.profile?.upskilling_tracks ?? [])
                    .filter((t) => (t.group || "Pengayaan Inti") === "Pengayaan Inti")
                    .map((t) => t.competency_name)
                    .join(" · ") || "Legal Drafting · Procurement · Inventory Management"}
                </p>
              </div>
              <div className="enrichment-split-card is-strategic">
                <span className="enrichment-split-kicker">
                  <Compass size={14} aria-hidden="true" /> Pengayaan Strategis
                </span>
                <p>
                  {(simResult?.profile?.upskilling_tracks ?? [])
                    .filter((t) => t.group === "Pengayaan Strategis")
                    .map((t) => t.competency_name)
                    .join(" · ") || "Risk Management · Strategy Management"}
                </p>
              </div>
            </div>
          </>
        )}

        {/* User 4: Clean Cross-Role Strip + Single Compact Selector */}
        {careerMode === "cross_role" && (
          <>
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
                            className={`roadmap-connector-pill ${step.connector_label === "Gap 0" ? "is-zero" : ""}`}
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
                <label htmlFor="career-role-select">Ganti jabatan tujuan:</label>
                <select
                  id="career-role-select"
                  value={activeCrossRoleId}
                  onChange={(e) => onTargetRoleChange?.(e.target.value)}
                  disabled={initLoading || filteredRoles.length === 0}
                >
                  {initLoading ? (
                    <option value="">Memuat daftar jabatan...</option>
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
                        {roles
                          .filter(
                            (r) =>
                              r.skills.length > 0 &&
                              !suggestedCrossRoles.some((s) => s.role_id === r.role_id),
                          )
                          .map((r) => (
                            <option key={r.role_id} value={r.role_id}>
                              {r.jabatan}
                            </option>
                          ))}
                      </optgroup>
                    </>
                  )}
                </select>
              </div>
            </div>
          </>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        {/* Competency Gap Cards */}
        {displayedAssessments.length > 0 && (
          <div className="career-gap-section">
            <div className="career-gap-summary-bar">
              <div>
                <strong>
                  {careerMode === "cross_role"
                    ? simResult?.target_role_detail?.jabatan || simResult?.profile?.target_role
                    : simResult?.profile?.target_role}
                </strong>
                <span className="career-unit-sub">
                  {careerMode === "cross_role"
                    ? `${simResult?.target_role_detail?.pangkat || "General Manager"} · ${simResult?.target_role_detail?.unit_kerja || ""}`
                    : simResult?.profile?.current_role}
                </span>
              </div>
              <span
                className={`gap-badge ${
                  careerMode === "enrichment" ? "gap-zero" : "gap-positive"
                }`}
              >
                {careerMode === "single_step"
                  ? "Gap 2 · Procurement"
                  : careerMode === "full_roadmap"
                    ? "Gap 3 · Negotiation Skill"
                    : careerMode === "enrichment"
                      ? "Gap 0 · Semua Terpenuhi"
                      : `${simResult?.gap_count ?? 0} Kompetensi · Gap ${Math.max(0, ...(simResult?.target_assessments?.map((t) => t.gap) ?? [0]))}`}
              </span>
            </div>

            <div className="career-gap-grid">
              {displayedAssessments.map((g) => {
                const isFocused =
                  simResult?.focus_gap_level !== null &&
                  simResult?.focus_gap_level !== undefined &&
                  g.gap === simResult.focus_gap_level;
                return (
                  <div
                    key={g.competency_id}
                    className={`career-gap-card ${g.gap > 0 ? "is-gap" : "is-ok"} ${isFocused ? "is-priority-focus" : ""}`}
                  >
                    <div className="career-gap-card-top">
                      <strong>{g.competency_name}</strong>
                      <span className={`gap-badge ${g.gap > 0 ? "gap-positive" : "gap-zero"}`}>
                        {g.gap > 0 ? `Gap ${g.gap}${isFocused ? " · Aktif" : ""}` : "Terpenuhi ✓"}
                      </span>
                    </div>
                    <div className="career-gap-levels">
                      <span>
                        Aktual: <strong>{g.current_level}</strong>/5
                      </span>
                      <ArrowRight size={13} aria-hidden="true" />
                      <span>
                        Target: <strong>{g.required_level}</strong>/5
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 10 Synchronized Books */}
        {initLoading ? (
          <div className="simulation-loading">
            <div className="spinner" />
            <p>Menyinkronkan rekomendasi sesuai profil Anda...</p>
          </div>
        ) : syncedBooks.length > 0 ? (
          <div className="career-books-block">
            <div className="career-books-head">
              <h3>Rekomendasi</h3>
            </div>
            <div className="career-books-grid">
              {syncedBooks.map((item) => {
                const modalBook = fromSimulationBook(item);
                const rawMetric = item.raw_score ?? item.score ?? item.personalized_score ?? 0.7;
                const pct = Math.min(99, Math.max(55, Math.round((rawMetric <= 1 ? rawMetric * 100 : rawMetric))));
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
                      <button
                        type="button"
                        className="text-link career-open-btn"
                        onClick={() => open(modalBook)}
                      >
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

  // Fallback interactive career gap simulator for newly registered accounts (top_k = 10)
  return (
    <section className="paper career-planner" aria-label="Simulasi Naik Jabatan Otomatis">
      <div className="career-planner-head">
        <div>
          <span className="step-label">SIMULASI NAIK JABATAN OTOMATIS</span>
          <h2>Hitung Gap &amp; Rekomendasi Menuju Jabatan Tujuan</h2>
          <p className="career-planner-sub">
            Sistem membandingkan level kompetensi Anda saat ini secara otomatis terhadap standar jabatan tujuan, lalu menyusun rekomendasi prioritas.
          </p>
        </div>
        <div className="career-current-pill">
          <Briefcase size={15} aria-hidden="true" />
          <div>
            <span>Jabatan Saat Ini</span>
            <strong>{session.current_role}</strong>
          </div>
        </div>
      </div>

      <div className="career-selector-box">
        <div className="career-selector-grid">
          <div className="career-field">
            <label htmlFor="career-role-search">Cari Target Jabatan</label>
            <div className="role-search-box">
              <Search size={14} aria-hidden="true" />
              <input
                id="career-role-search"
                type="text"
                value={roleSearch}
                onChange={(e) => {
                  const q = e.target.value;
                  setRoleSearch(q);
                  const lowered = q.trim().toLowerCase();
                  if (lowered) {
                    const first = roles.find(
                      (r) =>
                        r.skills.length > 0 &&
                        (r.display_label.toLowerCase().includes(lowered) ||
                          r.jabatan.toLowerCase().includes(lowered) ||
                          r.unit_kerja.toLowerCase().includes(lowered)),
                    );
                    if (first) {
                      setCustomRoleId(first.role_id);
                      setOverrides({});
                    }
                  }
                }}
                placeholder="Ketik nama jabatan tujuan atau unit kerja..."
              />
            </div>
          </div>

          <div className="career-field">
            <label htmlFor="career-role-select">Jabatan Tujuan</label>
            <select
              id="career-role-select"
              value={customTargetRole?.role_id || ""}
              onChange={(e) => {
                setCustomRoleId(e.target.value);
                setOverrides({});
              }}
              disabled={initLoading || filteredRoles.length === 0}
            >
              {initLoading ? (
                <option value="">Memuat daftar jabatan...</option>
              ) : filteredRoles.length === 0 ? (
                <option value="">Jabatan tidak ditemukan</option>
              ) : (
                filteredRoles.map((r) => (
                  <option key={r.role_id} value={r.role_id}>
                    {r.display_label}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {suggestedCrossRoles.length > 0 && (
          <div className="career-quick-suggestions">
            <span>Target naik jabatan yang disarankan:</span>
            {suggestedCrossRoles.map((r) => (
              <button
                key={r.role_id}
                type="button"
                className={`gap-filter-pill ${customTargetRole?.role_id === r.role_id ? "active" : ""}`}
                onClick={() => {
                  setRoleSearch("");
                  setCustomRoleId(r.role_id);
                  setOverrides({});
                }}
              >
                <TrendingUp size={13} aria-hidden="true" /> {r.jabatan}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      {customTargetRole && customGapBreakdown.length > 0 && (
        <div className="career-gap-section">
          <div className="career-gap-summary-bar">
            <div>
              <strong>{customTargetRole.jabatan}</strong>
              <span className="career-unit-sub">{customTargetRole.unit_kerja}</span>
            </div>
            <span className={`gap-badge ${activeCustomGaps.length > 0 ? "gap-positive" : "gap-zero"}`}>
              {activeCustomGaps.length > 0
                ? `${activeCustomGaps.length} Kompetensi Perlu Ditingkatkan`
                : "Semua Kompetensi Terpenuhi"}
            </span>
          </div>

          <div className="career-gap-grid">
            {customGapBreakdown.map((g) => (
              <div key={g.competency_id} className={`career-gap-card ${g.gap > 0 ? "is-gap" : "is-ok"}`}>
                <div className="career-gap-card-top">
                  <strong>{g.competency_name}</strong>
                  <span className={`gap-badge ${g.gap > 0 ? "gap-positive" : "gap-zero"}`}>
                    {g.gap > 0 ? `Gap ${g.gap}` : "Terpenuhi ✓"}
                  </span>
                </div>
                <div className="career-gap-levels">
                  <span>Aktual: <strong>{g.current_level}</strong>/5</span>
                  <ArrowRight size={13} aria-hidden="true" />
                  <span>Target: <strong>{g.required_level}</strong>/5</span>
                </div>
              </div>
            ))}
          </div>

          <details className="career-manual-override">
            <summary>
              <SlidersHorizontal size={14} aria-hidden="true" /> Sesuaikan nilai aktual manual (opsional dari hasil asesmen SDM)
            </summary>
            <div className="career-override-grid">
              {customGapBreakdown.map((g) => (
                <label key={g.competency_id} className="career-override-item">
                  <span>{g.competency_name} (Target {g.required_level})</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.5}
                    value={g.current_level}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(5, Number(e.target.value) || 0));
                      setOverrides((prev) => ({ ...prev, [g.competency_id]: val }));
                    }}
                  />
                </label>
              ))}
            </div>
          </details>
        </div>
      )}

      {planLoading ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Menyusun rekomendasi untuk menutup gap jabatan tujuan...</p>
        </div>
      ) : customPlan && customPlan.books.length > 0 ? (
        <div className="career-books-block">
          <div className="career-books-head">
            <h3>Rekomendasi</h3>
          </div>
          <div className="career-books-grid">
            {customPlan.books.map((item) => {
              const modalBook = toModalBook(item, compNameMap);
              const pct = Math.min(99, Math.max(55, Math.round((modalBook.score ?? 0.7) * 100)));
              return (
                <article key={item.book_id} className="career-book-card">
                  <div className="career-book-cover-wrap">
                    <Cover book={modalBook} />
                    <span className="career-match-pill">{pct}% Cocok</span>
                  </div>
                  <div className="career-book-body">
                    <span className="career-comp-tag">
                      {compNameMap[item.target_competency_id] || item.target_competency_id}
                    </span>
                    <h4>{item.judul}</h4>
                    <p className="career-book-author">{item.author}</p>
                    <button
                      type="button"
                      className="text-link career-open-btn"
                      onClick={() => open(modalBook)}
                    >
                      Lihat &amp; Baca Buku <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : customTargetRole && activeCustomGaps.length === 0 ? (
        <div className="career-ready-box">
          <CheckCircle2 size={18} aria-hidden="true" />
          <p>
            Profil kompetensi Anda saat ini sudah memenuhi seluruh standar untuk jabatan <strong>{customTargetRole.jabatan}</strong>. Anda dapat memilih jabatan tingkat lebih tinggi lainnya di atas.
          </p>
        </div>
      ) : null}
    </section>
  );
}
