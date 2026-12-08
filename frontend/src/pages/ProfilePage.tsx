import {
  ArrowUpRight,
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Star,
  TrendingUp,
  User
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  fromSimulationBook,
  getSimulationRecommendation,
  IS_STATIC_MODE,
  type SimulationResult,
  type UserSession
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
  onSelectCompetency
}: {
  session: UserSession;
  open: OpenBook;
  go: (p: Page) => void;
  onSelectCompetency: (competencyId: string) => void;
}) {
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rlHistory, setRlHistory] = useState<LocalRLRating[]>(() => readLocalRLHistory(session.username));

  useEffect(() => {
    if (!IS_STATIC_MODE) return;
    let active = true;
    staticGetUserRLHistory(session.id)
      .then((remote) => {
        if (!active || remote.length === 0) return;
        setRlHistory((prev) => {
          const seen = new Set(remote.map((r) => `${r.book_id}:${r.competency_id}`));
          const merged = [...remote, ...prev.filter((p) => !seen.has(`${p.book_id}:${p.competency_id}`))];
          return merged.slice(0, 50);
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
    getSimulationRecommendation(session.id, "dense", 10, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setResult(res);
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
  }, [session.id]);

  const assessments = result?.profile.assessments ?? [];
  const totalSkills = assessments.length;
  const masteredCount = assessments.filter((a) => a.gap <= 0).length;
  const gapCount = assessments.filter((a) => a.gap > 0).length;
  const completionPct =
    totalSkills > 0
      ? Math.round(
          (assessments.reduce((acc, a) => acc + Math.min(a.current_level, a.required_level), 0) /
            Math.max(
              1,
              assessments.reduce((acc, a) => acc + Math.max(1, a.required_level), 0)
            )) *
            100
        )
      : 100;

  return (
    <div className="profile-shell">
      <Heading eyebrow="PROFIL & KOMPETENSI SAYA" title={session.name}>
        Ringkasan jabatan, progres penguasaan kompetensi wajib, dan riwayat penilaian buku Anda.
      </Heading>

      {/* KARTU IDENTITAS KARYAWAN & RINGKASAN PROGRES */}
      <section className="profile-hero-card">
        <div className="profile-identity">
          <div className="profile-avatar-lg">
            <User size={28} />
          </div>
          <div className="profile-identity-meta">
            <h2>{session.name}</h2>
            <p className="profile-role-line">
              <Briefcase size={15} />
              <span>{session.current_role}</span>
              <span className="path-arrow">➔</span>
              <strong>{session.target_role}</strong>
            </p>
          </div>
        </div>

        <div className="profile-kpis-mini">
          <div className="profile-kpi-pill">
            <span>Kesiapan Jabatan</span>
            <strong>{loading ? "–" : `${completionPct}%`}</strong>
          </div>
          <div className="profile-kpi-pill">
            <span>Skill Terpenuhi</span>
            <strong>{loading ? "–" : `${masteredCount} / ${totalSkills}`}</strong>
          </div>
          <div className="profile-kpi-pill">
            <span>Perlu Ditingkatkan</span>
            <strong>{loading ? "–" : gapCount}</strong>
          </div>
          <div className="profile-kpi-pill">
            <span>Rating Buku Dikirim</span>
            <strong>{rlHistory.length}</strong>
          </div>
        </div>
      </section>

      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}

      <div className="profile-grid-2">
        {/* KIRI: KOMPETENSI WAJIB JABATAN & PROGRESS BARS */}
        <section className="profile-card">
          <div className="profile-card-head">
            <div>
              <span className="eyebrow">STANDAR KOMPETENSI JABATAN</span>
              <h3>Progres Penguasaan Kompetensi</h3>
            </div>
            <button type="button" className="text-link" onClick={() => go("recommendations")}>
              Cari buku per skill <ArrowUpRight size={15} />
            </button>
          </div>

          {loading ? (
            <div className="simulation-loading">
              <div className="spinner" />
              <p>Memuat profil kompetensi Anda…</p>
            </div>
          ) : assessments.length === 0 ? (
            <div className="profile-empty-box">
              <BookOpen size={20} aria-hidden="true" />
              <p>
                Jabatan atau profil Anda tidak mensyaratkan kompetensi teknis khusus, sehingga seluruh materi katalog terbuka untuk pengayaan bebas.
              </p>
            </div>
          ) : (
            <div className="profile-skill-list">
              {assessments.map((a) => {
                const hasGap = a.gap > 0;
                const pct = Math.min(100, Math.round((a.current_level / Math.max(1, a.required_level)) * 100));
                return (
                  <div key={a.competency_id} className={`profile-skill-item ${hasGap ? "is-gap" : "is-ok"}`}>
                    <div className="profile-skill-top">
                      <div>
                        <strong>{a.competency_name}</strong>
                        <span className="comp-id-sub">{a.competency_id} · {a.priority_label}</span>
                      </div>
                      <span className={`gap-badge ${hasGap ? "gap-positive" : "gap-zero"}`}>
                        {hasGap ? `Kurang ${a.gap}` : "Terpenuhi ✓"}
                      </span>
                    </div>

                    <div className="profile-progress-row">
                      <div className="profile-progress-track">
                        <div
                          className={`profile-progress-fill ${hasGap ? "gap" : "ok"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="profile-level-label">
                        Level {a.current_level} / Target {a.required_level}
                      </span>
                    </div>

                    {a.notes && <p className="profile-skill-note">{a.notes}</p>}

                    {hasGap && (
                      <div className="profile-skill-action">
                        <button
                          type="button"
                          className="btn-inline-action"
                          onClick={() => onSelectCompetency(a.competency_id)}
                        >
                          <TrendingUp size={13} /> Cari Buku Rekomendasi <ArrowUpRight size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* KANAN: RIWAYAT RATING RL & BUKU REKOMENDASI TERKAIT */}
        <div className="profile-right-stack">
          <section className="profile-card">
            <div className="profile-card-head">
              <div>
                <span className="eyebrow">UMPAN BALIK REINFORCEMENT LEARNING</span>
                <h3>Riwayat Rating Buku Anda</h3>
              </div>
              <Award size={18} className="muted" />
            </div>

            {rlHistory.length === 0 ? (
              <div className="profile-empty-box">
                <Star size={18} />
                <p>
                  Belum ada rating buku yang Anda kirim di sesi browser ini. Klik bintang <strong>1–5 ★</strong> pada kartu buku di Dashboard untuk melatih personalisasi AI.
                </p>
              </div>
            ) : (
              <div className="profile-rating-list">
                {rlHistory.slice(0, 8).map((item, idx) => (
                  <div key={`${item.book_id}-${idx}`} className="profile-rating-row">
                    <div>
                      <strong>{item.title}</strong>
                      <span>
                        {item.competency_name} ({item.competency_id}) · Reward {Math.round(item.reward * 100)}%
                      </span>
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
                  <span className="eyebrow">REKOMENDASI PRIORITAS</span>
                  <h3>Bacaan Disarankan Saat Ini</h3>
                </div>
                <BookOpen size={18} className="muted" />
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
