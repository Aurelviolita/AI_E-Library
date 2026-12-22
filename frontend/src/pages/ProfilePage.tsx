import {
  ArrowUpRight,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  Save,
  Star,
  TrendingUp,
  User,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  fromSimulationBook,
  getEmployeeActivity,
  getJobRoles,
  getSimulationRecommendation,
  IS_STATIC_MODE,
  updateEmployeeProfile,
  type ActivityItem,
  type DevelopmentGoal,
  type JobRole,
  type SimulationResult,
  type UserSession,
} from "../api";
import { staticGetUserRLHistory } from "../staticEngine";
import { Cover } from "../components/Cover";
import { Heading } from "../components/PageHeading";
import type { OpenBook, Page } from "../types";

export type LocalRLRating = {
  book_id: string;
  title: string;
  competency_id: string;
  competency_name: string;
  rating: number;
  reward: number;
  rated_at: string;
};

export function readLocalRLHistory(username: string): LocalRLRating[] {
  try {
    const raw = localStorage.getItem(`bpjs_rl_history_v1_${username}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function ProfilePage({
  session,
  open,
  go,
  onSelectCompetency,
  developmentGoal,
  targetRoleId,
  onProfileUpdated,
  onDevelopmentGoalChange,
  onTargetRoleChange,
}: {
  session: UserSession;
  open: OpenBook;
  go: (p: Page) => void;
  onSelectCompetency: (competencyId: string) => void;
  developmentGoal?: DevelopmentGoal;
  targetRoleId?: string;
  onProfileUpdated?: () => void;
  onDevelopmentGoalChange?: (goal: DevelopmentGoal) => void;
  onTargetRoleChange?: (roleId: string) => void;
}) {
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [roles, setRoles] = useState<JobRole[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rlHistory, setRlHistory] = useState<LocalRLRating[]>(() => readLocalRLHistory(session.username));

  // Editable form states
  const [editGoal, setEditGoal] = useState<DevelopmentGoal>(developmentGoal || session.development_goal || "promotion");
  const [editTargetRoleId, setEditTargetRoleId] = useState<string>(targetRoleId || session.target_role_id || "");
  const [levelDrafts, setLevelDrafts] = useState<Record<string, string>>({});
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getJobRoles(controller.signal).catch(() => ({ roles: [] as JobRole[] })),
      getEmployeeActivity(session.id, 25, controller.signal).catch(() => ({ activities: [] as ActivityItem[] })),
    ]).then(([rolesRes, actRes]) => {
      if (controller.signal.aborted) return;
      setRoles(rolesRes.roles.filter((r) => r.skills.length > 0));
      setActivities(actRes.activities);
    });
    return () => controller.abort();
  }, [session.id, reloadTick]);

  useEffect(() => {
    if (!IS_STATIC_MODE) return;
    let active = true;
    staticGetUserRLHistory(session.id)
      .then((remote) => {
        if (!active || remote.length === 0) return;
        setRlHistory((prev) => {
          const seen = new Set(remote.map((r) => `${r.book_id}:${r.competency_id}`));
          return [...remote, ...prev.filter((p) => !seen.has(`${p.book_id}:${p.competency_id}`))].slice(0, 50);
        });
      })
      .catch(() => {
        // Fallback to local history
      });
    return () => {
      active = false;
    };
  }, [session.id]);

  useEffect(() => {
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
          const nextGoal = res.development_goal || developmentGoal || "promotion";
          setEditGoal(nextGoal);
          setEditTargetRoleId(res.target_role_detail?.role_id || res.profile.target_role_id || "");
          const drafts: Record<string, string> = {};
          for (const a of res.target_assessments || res.profile.assessments || []) {
            drafts[a.competency_id] =
              a.assessment_status === "unassessed" || a.current_level === null
                ? "unassessed"
                : String(a.current_level);
          }
          setLevelDrafts(drafts);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Gagal memuat profil kompetensi.");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [session.id, targetRoleId, developmentGoal, reloadTick]);

  async function handleSaveProfile() {
    if (!result) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const assessmentsPayload = (result.target_assessments || result.profile.assessments || []).map((a) => {
        const val = levelDrafts[a.competency_id] ?? (a.current_level === null ? "unassessed" : String(a.current_level));
        const isUnassessed = val === "unassessed";
        return {
          competency_id: a.competency_id,
          current_level: isUnassessed ? null : Number(val),
          required_level: a.required_level,
          importance: a.importance,
          assessment_status: isUnassessed ? ("unassessed" as const) : ("assessed" as const),
        };
      });
      await updateEmployeeProfile(session.id, {
        development_goal: editGoal,
        target_role_id: editGoal === "enrichment" ? result.profile.job_role_id : editTargetRoleId || undefined,
        assessments: assessmentsPayload,
      });
      onDevelopmentGoalChange?.(editGoal);
      if (editGoal === "enrichment") onTargetRoleChange?.("");
      else if (editTargetRoleId) onTargetRoleChange?.(editTargetRoleId);
      onProfileUpdated?.();
      setReloadTick((v) => v + 1);
      setSaveMessage("Profil kompetensi dan tujuan pengembangan disimpan. Rekomendasi buku otomatis diperbarui.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan pembaruan profil.");
    } finally {
      setSaving(false);
    }
  }

  const assessments = result?.target_assessments || result?.profile.assessments || [];
  const totalSkills = assessments.length;
  const masteredCount = assessments.filter((a) => a.status === "met" || a.gap === 0).length;
  const gapCount = assessments.filter((a) => a.gap !== null && a.gap > 0).length;
  const unassessedCount = assessments.filter((a) => a.assessment_status === "unassessed" || a.current_level === null).length;

  return (
    <div className="profile-shell">
      <Heading eyebrow="PROFIL KOMPETENSI & RIWAYAT AKTIVITAS" title={session.name}>
        Kelola hasil self-assessment kompetensi aktual, pilih tujuan pengembangan karier, dan pantau riwayat belajar Anda.
      </Heading>

      <section className="profile-hero-card">
        <div className="profile-identity">
          <div className="profile-avatar-lg">
            <User size={28} />
          </div>
          <div className="profile-identity-meta">
            <h2>{session.name}</h2>
            <p className="profile-role-line">
              <Briefcase size={15} />
              <span>{result?.profile.current_role || session.current_role}</span>
              <span className="path-arrow">→</span>
              <strong>{result?.target_role_detail?.jabatan || result?.profile.target_role || session.target_role}</strong>
            </p>
          </div>
        </div>

        <div className="profile-kpis-mini">
          <div className="profile-kpi-pill">
            <span>Terpenuhi</span>
            <strong>{loading ? "–" : `${masteredCount} / ${totalSkills}`}</strong>
          </div>
          <div className="profile-kpi-pill">
            <span>Perlu Ditingkatkan</span>
            <strong>{loading ? "–" : gapCount}</strong>
          </div>
          <div className="profile-kpi-pill">
            <span>Belum Diasesmen</span>
            <strong>{loading ? "–" : unassessedCount}</strong>
          </div>
          <div className="profile-kpi-pill">
            <span>Aktivitas Tercatat</span>
            <strong>{activities.length + rlHistory.length}</strong>
          </div>
        </div>
      </section>

      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}
      {saveMessage && (
        <div className="admin-toast" role="status">
          <CheckCircle2 size={15} aria-hidden="true" /> {saveMessage}
        </div>
      )}

      <div className="profile-grid-2">
        <section className="profile-card">
          <div className="profile-card-head">
            <div>
              <span className="eyebrow">ASESMEN KOMPETENSI &amp; TUJUAN KARIER</span>
              <h3>Perbarui Profil Kompetensi</h3>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={saving || loading}
              onClick={() => void handleSaveProfile()}
            >
              <Save size={14} aria-hidden="true" /> {saving ? "Menyimpan..." : "Simpan & Perbarui"}
            </button>
          </div>

          <div className="profile-goal-form">
            <div className="form-group">
              <label htmlFor="profile-goal-select">Tujuan Pengembangan</label>
              <select
                id="profile-goal-select"
                value={editGoal}
                onChange={(e) => setEditGoal(e.target.value as DevelopmentGoal)}
              >
                <option value="promotion">Kenaikan Jabatan</option>
                <option value="enrichment">Pengayaan Kompetensi Jabatan Saat Ini</option>
                <option value="mutation">Mutasi ke Jabatan Lain</option>
              </select>
            </div>
            {editGoal !== "enrichment" && (
              <div className="form-group">
                <label htmlFor="profile-target-role">Jabatan Tujuan</label>
                <select
                  id="profile-target-role"
                  value={editTargetRoleId}
                  onChange={(e) => setEditTargetRoleId(e.target.value)}
                >
                  {roles.map((r) => (
                    <option key={r.role_id} value={r.role_id}>
                      {r.jabatan} · {r.unit_kerja}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {loading ? (
            <div className="simulation-loading">
              <div className="spinner" />
              <p>Memuat profil kompetensi Anda...</p>
            </div>
          ) : assessments.length === 0 ? (
            <div className="profile-empty-box">
              <BookOpen size={20} aria-hidden="true" />
              <p>
                Jabatan aktif Anda belum memiliki daftar kompetensi teknis khusus. Pilih tujuan mutasi atau jelajahi katalog buku.
              </p>
            </div>
          ) : (
            <div className="profile-skill-list">
              {assessments.map((a) => {
                const draftVal =
                  levelDrafts[a.competency_id] ??
                  (a.assessment_status === "unassessed" || a.current_level === null ? "unassessed" : String(a.current_level));
                const isUnassessed = draftVal === "unassessed";
                const curNum = isUnassessed ? 0 : Number(draftVal);
                const liveGap = isUnassessed ? null : Math.max(a.required_level - curNum, 0);
                const hasGap = liveGap !== null && liveGap > 0;
                const pct = isUnassessed ? 0 : Math.min(100, Math.round((curNum / Math.max(1, a.required_level)) * 100));

                return (
                  <div
                    key={a.competency_id}
                    className={`profile-skill-item ${isUnassessed ? "is-unassessed" : hasGap ? "is-gap" : "is-ok"}`}
                  >
                    <div className="profile-skill-top">
                      <div>
                        <strong>{a.competency_name}</strong>
                        <span className="comp-id-sub">
                          {a.competency_id} · Target Level {a.required_level}/5
                        </span>
                      </div>
                      <span
                        className={`gap-badge ${
                          isUnassessed ? "gap-unassessed" : hasGap ? "gap-positive" : "gap-zero"
                        }`}
                      >
                        {isUnassessed ? "Belum Diasesmen" : hasGap ? `Gap ${liveGap}` : "Terpenuhi"}
                      </span>
                    </div>

                    <div className="profile-progress-row">
                      <div className="profile-progress-track">
                        <div
                          className={`profile-progress-fill ${hasGap ? "gap" : "ok"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <select
                        aria-label={`Level aktual ${a.competency_name}`}
                        className="inline-level-select"
                        value={draftVal}
                        onChange={(e) =>
                          setLevelDrafts((prev) => ({ ...prev, [a.competency_id]: e.target.value }))
                        }
                      >
                        <option value="unassessed">Belum Diasesmen</option>
                        <option value="1">Aktual Level 1</option>
                        <option value="2">Aktual Level 2</option>
                        <option value="3">Aktual Level 3</option>
                        <option value="4">Aktual Level 4</option>
                        <option value="5">Aktual Level 5</option>
                      </select>
                    </div>

                    {a.notes && <p className="profile-skill-note">{a.notes}</p>}

                    {(hasGap || isUnassessed) && (
                      <div className="profile-skill-action">
                        <button
                          type="button"
                          className="btn-inline-action"
                          onClick={() => onSelectCompetency(a.competency_id)}
                        >
                          <TrendingUp size={13} /> Cari Buku Kompetensi Ini <ArrowUpRight size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="profile-right-stack">
          <section className="profile-card">
            <div className="profile-card-head">
              <div>
                <span className="eyebrow">RIWAYAT AKTIVITAS</span>
                <h3>Aktivitas Belajar Terbaru</h3>
              </div>
              <Clock size={18} className="muted" />
            </div>

            {activities.length === 0 ? (
              <div className="profile-empty-box">
                <BookOpen size={18} />
                <p>
                  Belum ada aktivitas tercatat. Membuka detail buku, membaca buku, atau memperbarui tujuan pengembangan akan tampil di sini.
                </p>
              </div>
            ) : (
              <div className="profile-rating-list">
                {activities.slice(0, 10).map((act) => (
                  <div key={act.id} className="profile-rating-row">
                    <div>
                      <strong>{act.title}</strong>
                      <span>
                        {act.detail || act.event_type} · {new Date(act.timestamp).toLocaleString("id-ID")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="profile-card">
            <div className="profile-card-head">
              <div>
                <span className="eyebrow">PENILAIAN BACAAN</span>
                <h3>Riwayat Rating Buku</h3>
              </div>
              <Star size={18} className="muted" />
            </div>

            {rlHistory.length === 0 ? (
              <div className="profile-empty-box">
                <Star size={18} />
                <p>
                  Belum ada rating buku yang dikirim. Beri bintang 1 sampai 5 pada kartu buku di Dashboard untuk membantu penyempurnaan rekomendasi.
                </p>
              </div>
            ) : (
              <div className="profile-rating-list">
                {rlHistory.slice(0, 8).map((item, idx) => (
                  <div key={`${item.book_id}-${idx}`} className="profile-rating-row">
                    <div>
                      <strong>{item.title}</strong>
                      <span>{item.competency_name}</span>
                    </div>
                    <span className="profile-stars-chip">
                      {"★".repeat(item.rating)} ({item.rating}/5)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {result && result.books.length > 0 && (
            <section className="profile-card">
              <div className="profile-card-head">
                <div>
                  <span className="eyebrow">REKOMENDASI AKTIF</span>
                  <h3>Bacaan Disarankan Saat Ini</h3>
                </div>
                <button type="button" className="text-link" onClick={() => go("dashboard")}>
                  Lihat semua <ArrowUpRight size={15} />
                </button>
              </div>
              <div className="profile-mini-books">
                {result.books.slice(0, 3).map((b, idx) => {
                  const bookObj = fromSimulationBook(b);
                  return (
                    <button
                      type="button"
                      key={String(b.book_id)}
                      className="profile-mini-book"
                      onClick={() => open(bookObj)}
                    >
                      <div className="profile-mini-cover book-visual">
                        <Cover book={bookObj} variant={(idx % 3) + 1} />
                      </div>
                      <div className="profile-mini-meta">
                        <span className="sim-comp-badge">{b.target_competency_name || b.target_competency_id}</span>
                        <strong>{b.judul}</strong>
                        <small>{b.author}</small>
                      </div>
                      <CheckCircle2 size={15} className="muted" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
