import {
  Activity,
  BookOpen,
  Briefcase,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSearch,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Users
} from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteRegisteredUserApi,
  getAdminOverview,
  getJobRoles,
  resetRLApi,
  runRLBenchmarkApi,
  type AdminOverviewResponse,
  type AdminUserRecord,
  type JobRole
} from "../api";
import {
  DonutBreakdownChart,
  MultiLineLearningCurveChart,
  VerticalColumnChart
} from "../components/Charts";
import type { Page } from "../types";

export type AdminTab = "overview" | "users" | "roles" | "ai_rl";

const POLICY_PLAIN_NAMES: Record<string, string> = {
  linucb: "LinUCB (RL Adaptif)",
  thompson_sampling: "Thompson Sampling (RL)",
  neural_bandit: "Neural Bandit (RL)",
  baseline_bge_m3: "Tanpa RL (Statis)"
};

export function AdminDashboard({
  go,
  activeTab
}: {
  go: (p: Page) => void;
  activeTab?: AdminTab;
}) {
  const tab = activeTab ?? "overview";

  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [roles, setRoles] = useState<JobRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState<"all" | "gap" | "ok">("all");
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [roleSearch, setRoleSearch] = useState("");
  const [roleDirFilter, setRoleDirFilter] = useState("Semua");
  const [roleSkillFilter, setRoleSkillFilter] = useState<"all" | "with_skills" | "no_skills">("all");
  const [rolePage, setRolePage] = useState(1);
  const ROLES_PAGE_SIZE = 20;

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, rolesRes] = await Promise.all([
        getAdminOverview(signal),
        getJobRoles(signal)
      ]);
      if (signal?.aborted) return;
      setData(overviewRes);
      setRoles(rolesRes.roles);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "Gagal memuat data Super Admin.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  async function handleDeleteUser(user: AdminUserRecord) {
    setBusyAction(`del:${user.id}`);
    setActionMsg(null);
    try {
      await deleteRegisteredUserApi(user.id);
      setActionMsg(`Akun '${user.username}' berhasil dihapus.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus akun.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunBenchmark() {
    setBusyAction("benchmark");
    setActionMsg(null);
    try {
      const bench = await runRLBenchmarkApi(80, 42);
      setData((prev) => (prev ? { ...prev, rl_benchmark: bench } : prev));
      setActionMsg("Simulasi perbandingan RL vs Tanpa RL (80 ronde) selesai dijalankan ulang.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menjalankan simulasi RL.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResetRL() {
    setBusyAction("reset_rl");
    setActionMsg(null);
    try {
      await resetRLApi();
      setActionMsg("Bobot pembelajaran RL dan log rating lokal telah di-reset ke awal.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mereset RL.");
    } finally {
      setBusyAction(null);
    }
  }

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userStatusFilter === "gap" && u.gap_count <= 0) return false;
      if (userStatusFilter === "ok" && u.gap_count > 0) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.current_role.toLowerCase().includes(q) ||
        u.scenario_badge.toLowerCase().includes(q)
      );
    });
  }, [data, userSearch, userStatusFilter]);

  const roleDirektorats = useMemo(() => {
    const set = new Set<string>();
    for (const r of roles) {
      const label = (r.direktorat || r.unit_kerja || "").trim();
      if (label) set.add(label);
    }
    return ["Semua", ...Array.from(set).sort((a, b) => a.localeCompare(b, "id"))];
  }, [roles]);

  const matchedRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    return roles.filter((r) => {
      if (roleDirFilter !== "Semua") {
        const dir = (r.direktorat || r.unit_kerja || "").trim();
        if (dir !== roleDirFilter) return false;
      }
      if (roleSkillFilter === "with_skills" && r.skills.length === 0) return false;
      if (roleSkillFilter === "no_skills" && r.skills.length > 0) return false;
      if (!q) return true;
      return (
        r.display_label.toLowerCase().includes(q) ||
        r.jabatan.toLowerCase().includes(q) ||
        r.unit_kerja.toLowerCase().includes(q) ||
        r.direktorat.toLowerCase().includes(q) ||
        r.role_id.toLowerCase().includes(q) ||
        r.skills.some((s) => s.competency_name.toLowerCase().includes(q))
      );
    });
  }, [roles, roleSearch, roleDirFilter, roleSkillFilter]);

  const totalRolePages = Math.max(1, Math.ceil(matchedRoles.length / ROLES_PAGE_SIZE));
  const currentRolePage = Math.min(rolePage, totalRolePages);
  const pagedRoles = useMemo(() => {
    const start = (currentRolePage - 1) * ROLES_PAGE_SIZE;
    return matchedRoles.slice(start, start + ROLES_PAGE_SIZE);
  }, [matchedRoles, currentRolePage]);

  const singleCnt = data?.scenario_distribution.find((s) => s.key === "single_gap")?.count ?? 0;
  const multiCnt = data?.scenario_distribution.find((s) => s.key === "multi_gap")?.count ?? 0;
  const zeroCnt = data?.scenario_distribution.find((s) => s.key === "zero_gap")?.count ?? 0;
  const needLearningCnt = singleCnt + multiCnt;

  const bestRL = data?.rl_benchmark.results.find((r) => r.is_rl);
  const nonRL = data?.rl_benchmark.results.find((r) => !r.is_rl);

  return (
    <div className="admin-shell">
      {/* EDITORIAL HEADER ALA STITCH */}
      <header className="admin-editorial-header">
        <div>
          <span className="admin-editorial-eyebrow">
            {tab === "overview"
              ? "PANEL ADMINISTRATOR · RINGKASAN SDM"
              : tab === "users"
                ? "PANEL ADMINISTRATOR · REKAPITULASI SDM & KARYAWAN"
                : tab === "roles"
                  ? "PANEL ADMINISTRATOR · STANDAR KOMPETENSI"
                  : "PANEL ADMINISTRATOR · LAB EVALUASI AI"}
          </span>
          <h1>
            {tab === "overview"
              ? "Ringkasan & Grafik SDM"
              : tab === "users"
                ? "Data Karyawan & Status Gap"
                : tab === "roles"
                  ? "Jabatan BPJS Kesehatan"
                  : "Evaluasi AI & Reinforcement Learning"}
          </h1>
          <p className="admin-editorial-sub">
            {tab === "overview"
              ? "Statistik kesiapan skill pegawai, kesenjangan kompetensi terbanyak, dan distribusi kategori pustaka."
              : tab === "users"
                ? "Pantau progres penguasaan skill per karyawan, status pemenuhan standar, dan akun terdaftar."
                : tab === "roles"
                  ? `Jelajahi daftar ${roles.length} jabatan beserta kompetensi fungsional dan target level masing-masing.`
                  : `Evaluasi perbandingan model serta pembelajaran adaptif RL pada ${data?.rl_benchmark.rounds ?? 60} ronde interaksi.`}
          </p>
        </div>

        <div className="admin-editorial-actions">
          {tab === "ai_rl" ? (
            <>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busyAction === "reset_rl"}
                onClick={() => void handleResetRL()}
              >
                <RotateCcw size={14} /> Reset Bobot RL
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyAction === "benchmark"}
                onClick={() => void handleRunBenchmark()}
              >
                <RefreshCw size={14} className={busyAction === "benchmark" ? "spinning" : ""} />
                {busyAction === "benchmark" ? "Menjalankan..." : "Jalankan Ulang Simulasi"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void loadAll()}
                disabled={loading}
              >
                <RefreshCw size={14} className={loading ? "spinning" : ""} /> Segarkan
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => go("mapping")}>
                <FileSearch size={14} /> Petakan Buku Baru
              </button>
            </>
          )}
        </div>
      </header>

      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}
      {actionMsg && (
        <div className="admin-toast" role="status">
          <Sparkles size={15} /> {actionMsg}
        </div>
      )}

      {/* 4 KARTU KPI RINGKAS (HANYA PADA OVERVIEW) */}
      {data && tab === "overview" && (
        <section className="admin-kpi-grid" aria-label="Ringkasan statistik utama">
          <div className="admin-kpi-card">
            <div className="kpi-icon teal"><Users size={20} /></div>
            <div>
              <span className="kpi-label">Karyawan Terpantau</span>
              <strong>{data.kpis.total_users}</strong>
              <small>{data.kpis.demo_users} Demo · {data.kpis.registered_users} Daftar Baru</small>
            </div>
          </div>
          <div className="admin-kpi-card">
            <div className="kpi-icon amber"><Briefcase size={20} /></div>
            <div>
              <span className="kpi-label">Standar Jabatan BPJS</span>
              <strong>{data.kpis.total_job_roles.toLocaleString("id-ID")}</strong>
              <small>{data.kpis.total_competencies} kompetensi fungsional</small>
            </div>
          </div>
          <div className="admin-kpi-card">
            <div className="kpi-icon emerald"><BookOpen size={20} /></div>
            <div>
              <span className="kpi-label">Koleksi e-Library</span>
              <strong>{data.kpis.total_books.toLocaleString("id-ID")}</strong>
              <small>Katalog siap rekomendasi AI</small>
            </div>
          </div>
          <div className="admin-kpi-card">
            <div className="kpi-icon blue"><Activity size={20} /></div>
            <div>
              <span className="kpi-label">Rating Buku (RL)</span>
              <strong>{data.kpis.total_rl_feedback}</strong>
              <small>{data.kpis.total_active_gaps} kebutuhan belajar aktif</small>
            </div>
          </div>
        </section>
      )}

      {/* KONTEN TAB */}
      {loading && !data ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Memuat dashboard Super Admin dan menyiapkan grafik…</p>
        </div>
      ) : data && tab === "overview" ? (
        <div className="admin-charts-stack">
          {/* BARIS 1: 2 GRAFIK BESAR BERDAMPINGAN */}
          <div className="admin-charts-row-2">
            <DonutBreakdownChart
              title="Kesiapan Skill Seluruh Karyawan"
              subtitle="Perbandingan jumlah karyawan yang sudah memenuhi standar vs yang masih perlu belajar"
              centerLabel="Total User"
              insight={`Saat ini ada ${needLearningCnt} dari ${data.kpis.total_users} karyawan yang masih punya kekurangan skill (Gap), dan ${zeroCnt} karyawan sudah lengkap seluruh skill wajibnya (tinggal pengayaan).`}
              segments={[
                {
                  key: "single_gap",
                  label: "Kurang 1 Skill (Single Gap)",
                  count: singleCnt,
                  color: "#d97706"
                },
                {
                  key: "multi_gap",
                  label: "Kurang Banyak Skill (Multi-Gap)",
                  count: multiCnt,
                  color: "#dc2626"
                },
                {
                  key: "zero_gap",
                  label: "Sudah Lengkap (0 Gap / Pengayaan)",
                  count: zeroCnt,
                  color: "#0f766e"
                }
              ]}
            />

            <VerticalColumnChart
              title="Skill yang Paling Banyak Kurang di Karyawan"
              subtitle="Semakin tinggi batangnya, semakin sering skill ini dibutuhkan untuk menutup Gap"
              yAxisLabel="Jumlah Orang"
              insight={
                data.top_gap_competencies.length > 0
                  ? `Kompetensi yang sedang banyak dibutuhkan saat ini antara lain ${data.top_gap_competencies
                      .slice(0, 3)
                      .map((c) => `${c.competency_name} (rata-rata kurang ${c.avg_gap} level)`)
                      .join(", ")}.`
                  : "Belum ada gap kompetensi yang tercatat."
              }
              items={data.top_gap_competencies.slice(0, 6).map((item) => ({
                label: item.competency_name,
                shortLabel: item.competency_name,
                value: item.affected_users,
                valueText: `${item.affected_users} org (Gap ${item.avg_gap})`,
                color: item.avg_gap >= 3 ? "#dc2626" : "#d97706"
              }))}
            />
          </div>

          {/* BARIS 2: KURVA BELAJAR RL (ALA STITCH OVERVIEW) */}
          <MultiLineLearningCurveChart
            title="Kurva Belajar RL vs Tanpa RL"
            subtitle={`Peningkatan kecocokan adaptif RL pada ${data.rl_benchmark.rounds} ronde interaksi pengguna`}
            insight={
              bestRL && nonRL
                ? `${POLICY_PLAIN_NAMES[bestRL.algorithm] || bestRL.algorithm} mencapai ${(bestRL.final_20_avg_reward * 100).toFixed(1)}% kecocokan, mengungguli Tanpa RL (${(nonRL.final_20_avg_reward * 100).toFixed(1)}%).`
                : "Algoritma RL menyesuaikan bobot rekomendasi seiring masuknya rating pengguna."
            }
            curves={data.rl_benchmark.learning_curves || {}}
          />
        </div>
      ) : data && tab === "users" ? (
        <section className="admin-panel-card">
          <div className="admin-panel-toolbar">
            <div>
              <h3>Daftar Karyawan &amp; Status Gap ({filteredUsers.length} Pengguna)</h3>
              <p>Klik <strong>Lihat Detail</strong> untuk memeriksa perbandingan nilai saat ini vs target jabatan (1–5) pada setiap karyawan.</p>
            </div>
            <div className="admin-roles-filters">
              <div className="admin-search-inline">
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Cari nama, username, atau jabatan..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <div className="admin-pill-filters" role="group" aria-label="Filter status gap karyawan">
                <button
                  type="button"
                  className={`gap-filter-pill ${userStatusFilter === "all" ? "active" : ""}`}
                  onClick={() => setUserStatusFilter("all")}
                >
                  Semua ({data.users.length})
                </button>
                <button
                  type="button"
                  className={`gap-filter-pill ${userStatusFilter === "gap" ? "active" : ""}`}
                  onClick={() => setUserStatusFilter("gap")}
                >
                  Ada Gap
                </button>
                <button
                  type="button"
                  className={`gap-filter-pill ${userStatusFilter === "ok" ? "active" : ""}`}
                  onClick={() => setUserStatusFilter("ok")}
                >
                  Terpenuhi
                </button>
              </div>
            </div>
          </div>

          <div className="table-responsive">
            <table className="simulation-table">
              <thead>
                <tr>
                  <th>Karyawan</th>
                  <th>Jabatan Aktif</th>
                  <th>Asal Akun</th>
                  <th>Status Gap</th>
                  <th>Ringkasan Skill</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const expanded = expandedUserId === u.id;
                  const initials = u.name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() || "")
                    .join("");
                  return (
                    <Fragment key={u.id}>
                      <tr>
                        <td>
                          <div className="admin-user-cell">
                            <span className="admin-user-avatar">{initials || "U"}</span>
                            <div>
                              <strong>{u.name}</strong>
                              <span className="comp-id-sub">@{u.username}</span>
                            </div>
                          </div>
                        </td>
                        <td>{u.current_role}</td>
                        <td>
                          <span className={`source-chip ${u.can_delete ? "reg" : "demo"}`}>
                            {u.source}
                          </span>
                        </td>
                        <td>
                          <span className="skill-target-badge">{u.scenario_badge}</span>
                        </td>
                        <td>
                          <strong>{u.gap_count} Kurang (Gap)</strong> · {u.mastered_count} Sudah Bisa
                        </td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="btn-inline-action"
                              onClick={() => setExpandedUserId(expanded ? null : u.id)}
                            >
                              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              {expanded ? "Tutup" : "Lihat Detail"}
                            </button>
                            {u.can_delete && (
                              <button
                                type="button"
                                className="btn-inline-danger"
                                disabled={busyAction === `del:${u.id}`}
                                onClick={() => void handleDeleteUser(u)}
                              >
                                <Trash2 size={13} /> Hapus
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="admin-detail-row">
                          <td colSpan={6}>
                            <div className="admin-detail-box">
                              <p className="admin-detail-summary">{u.top_gap_summary}</p>
                              <div className="admin-detail-chips">
                                {u.assessments.map((a) => (
                                  <span
                                    key={a.competency_id}
                                    className={`detail-comp-chip ${a.gap > 0 ? "has-gap" : "ok"}`}
                                  >
                                    {a.competency_name}: Aktual {a.current_level} / Target {a.required_level} ·{" "}
                                    {a.gap > 0 ? `Kurang ${a.gap}` : "Sudah Terpenuhi"}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "roles" ? (
        <section className="admin-panel-card">
          <div className="admin-panel-toolbar">
            <div>
              <h3>Jabatan ({matchedRoles.length} dari {roles.length} Jabatan)</h3>
              <p>Filter berdasarkan unit/direktorat, syarat skill, atau cari jabatan &amp; kompetensi target (1–5).</p>
            </div>
            <div className="admin-roles-filters">
              <div className="admin-search-inline">
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Cari jabatan, kode, atau skill..."
                  value={roleSearch}
                  onChange={(e) => {
                    setRoleSearch(e.target.value);
                    setRolePage(1);
                  }}
                />
              </div>
              <select
                className="admin-select-filter"
                aria-label="Filter direktorat atau unit kerja"
                value={roleDirFilter}
                onChange={(e) => {
                  setRoleDirFilter(e.target.value);
                  setRolePage(1);
                }}
              >
                {roleDirektorats.map((dir) => (
                  <option key={dir} value={dir}>
                    {dir === "Semua" ? "Semua Unit / Direktorat" : dir}
                  </option>
                ))}
              </select>
              <div className="admin-pill-filters" role="group" aria-label="Filter syarat skill jabatan">
                <button
                  type="button"
                  className={`gap-filter-pill ${roleSkillFilter === "all" ? "active" : ""}`}
                  onClick={() => {
                    setRoleSkillFilter("all");
                    setRolePage(1);
                  }}
                >
                  Semua
                </button>
                <button
                  type="button"
                  className={`gap-filter-pill ${roleSkillFilter === "with_skills" ? "active" : ""}`}
                  onClick={() => {
                    setRoleSkillFilter("with_skills");
                    setRolePage(1);
                  }}
                >
                  Wajib Skill
                </button>
                <button
                  type="button"
                  className={`gap-filter-pill ${roleSkillFilter === "no_skills" ? "active" : ""}`}
                  onClick={() => {
                    setRoleSkillFilter("no_skills");
                    setRolePage(1);
                  }}
                >
                  Tanpa Skill Khusus
                </button>
              </div>
            </div>
          </div>

          <div className="table-responsive">
            <table className="simulation-table">
              <thead>
                <tr>
                  <th style={{ width: "95px" }}>Kode</th>
                  <th>Nama Jabatan</th>
                  <th>Unit Kerja / Pangkat</th>
                  <th>Skill Wajib &amp; Target Level (1–5)</th>
                </tr>
              </thead>
              <tbody>
                {pagedRoles.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", padding: "24px 12px" }}>
                      <span className="muted">Tidak ada jabatan yang cocok dengan filter saat ini.</span>
                    </td>
                  </tr>
                ) : (
                  pagedRoles.map((r) => (
                    <tr key={r.role_id}>
                      <td><code>{r.role_id}</code></td>
                      <td><strong>{r.jabatan}</strong></td>
                      <td>
                        <span>{r.unit_kerja || r.direktorat || "–"}</span>
                        {r.pangkat && <span className="comp-id-sub">{r.pangkat}</span>}
                      </td>
                      <td>
                        {r.skills.length === 0 ? (
                          <span className="muted">Tidak mensyaratkan skill teknis fungsional khusus</span>
                        ) : (
                          <div className="admin-detail-chips">
                            {r.skills.map((s) => (
                              <span key={s.competency_id} className="detail-comp-chip">
                                {s.competency_name} · Target Level {s.required_level} ({s.status_label.split(" ")[0]})
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {matchedRoles.length > 0 && (
            <div className="admin-pagination-bar">
              <span className="admin-pagination-info">
                Menampilkan <strong>{(currentRolePage - 1) * ROLES_PAGE_SIZE + 1}–{Math.min(currentRolePage * ROLES_PAGE_SIZE, matchedRoles.length)}</strong> dari <strong>{matchedRoles.length}</strong> jabatan (Halaman {currentRolePage} / {totalRolePages})
              </span>
              <div className="admin-pagination-controls">
                <button
                  type="button"
                  className="btn-inline-action"
                  disabled={currentRolePage <= 1}
                  onClick={() => setRolePage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} /> Sebelumnya
                </button>
                <div className="admin-page-numbers">
                  {Array.from({ length: Math.min(5, totalRolePages) }, (_, i) => {
                    const startPage = Math.max(1, Math.min(currentRolePage - 2, totalRolePages - 4));
                    const pageNum = startPage + i;
                    return (
                      <button
                        type="button"
                        key={pageNum}
                        className={`admin-page-num ${pageNum === currentRolePage ? "active" : ""}`}
                        onClick={() => setRolePage(pageNum)}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="btn-inline-action"
                  disabled={currentRolePage >= totalRolePages}
                  onClick={() => setRolePage((p) => Math.min(totalRolePages, p + 1))}
                >
                  Berikutnya <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </section>
      ) : data && tab === "ai_rl" ? (
        <div className="admin-ai-stack">
          {/* GRAFIK KURVA RL (LEBAR PENUH 100%) */}
          <MultiLineLearningCurveChart
            title="Kurva Belajar RL vs Tanpa RL"
            subtitle={`Ronde 10 s.d. ${data.rl_benchmark.rounds} interaksi pengguna`}
            insight={
              bestRL && nonRL
                ? `Garis berwarna (${POLICY_PLAIN_NAMES[bestRL.algorithm] || bestRL.algorithm}) menanjak hingga ${(bestRL.final_20_avg_reward * 100).toFixed(1)}% kecocokan karena terus belajar dari feedback, mengalahkan garis putus-putus Tanpa RL (${(nonRL.final_20_avg_reward * 100).toFixed(1)}%).`
                : "Algoritma RL menyesuaikan bobot rekomendasi seiring masuknya rating pengguna."
            }
            curves={data.rl_benchmark.learning_curves || {}}
          />

          {/* KOMPARASI KINERJA 6 MODEL NLP & SEMANTIC SEARCH (TERPADU ALA STITCH) */}
          <section className="admin-panel-card">
            <div className="admin-panel-toolbar">
              <div>
                <span className="eyebrow">EVALUASI PERBANDINGAN ALGORITMA</span>
                <h3>Komparasi Kinerja 6 Model NLP &amp; Semantic Search</h3>
                <p>Peringkat berdasarkan skor rata-rata uji resmi secara independen (01–06).</p>
              </div>
              <div className="chart-inline-legend">
                <span className="inline-legend-chip"><i style={{ background: "#042422" }} /> Ketepatan Urutan (nDCG@5)</span>
                <span className="inline-legend-chip"><i style={{ background: "#d99b38" }} /> Kelengkapan Cocok (Recall@5)</span>
              </div>
            </div>

            <div className="stitch-nlp-list">
              {[...data.model_comparison.nlp_metrics]
                .sort((a, b) => Number(b["ndcg@5"] || 0) - Number(a["ndcg@5"] || 0))
                .map((m, idx) => {
                  const ndcg5 = Number(m["ndcg@5"] || 0);
                  const recall5 = Number(m["recall@5"] || 0);
                  const map5 = Number(m["map@5"] || 0);
                  const combined = (ndcg5 + recall5 + map5) / 3;
                  return (
                    <div key={m.model} className={`stitch-nlp-row ${idx === 0 ? "is-winner" : ""}`}>
                      <div className="stitch-nlp-head">
                        <span className="nlp-rank-num">{String(idx + 1).padStart(2, "0")}</span>
                        <div>
                          <strong>{m.model}</strong>
                          <small>MAP@5: {(map5 * 100).toFixed(1)}% · {Math.round(Number(m.avg_latency_ms || 0))} ms</small>
                        </div>
                        <span className="stitch-nlp-score">
                          Skor Gabungan: <strong>{(combined * 100).toFixed(1)}%</strong>
                        </span>
                      </div>
                      <div className="stitch-nlp-bars">
                        <div className="stitch-nlp-bar-item">
                          <span>Ketepatan Urutan</span>
                          <div className="grouped-track-lg">
                            <div className="grouped-fill" style={{ width: `${Math.min(100, ndcg5 * 100)}%`, background: "#042422" }} />
                          </div>
                          <strong>{(ndcg5 * 100).toFixed(1)}%</strong>
                        </div>
                        <div className="stitch-nlp-bar-item">
                          <span>Kelengkapan Cocok</span>
                          <div className="grouped-track-lg">
                            <div className="grouped-fill" style={{ width: `${Math.min(100, recall5 * 100)}%`, background: "#d99b38" }} />
                          </div>
                          <strong>{(recall5 * 100).toFixed(1)}%</strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>

          {/* LOG FEEDBACK RATING NYATA DARI USER */}
          <section className="admin-panel-card">
            <div className="admin-panel-toolbar">
              <div>
                <h3>Log Rating Buku dari Karyawan</h3>
                <p>Rekaman umpan balik bintang 1–5 ★ secara langsung dari pengguna.</p>
              </div>
              <span className="admin-rl-chip">UMPAN BALIK REAL-TIME ({data.rl_status.total_feedback_events})</span>
            </div>

            {data.rl_recent_feedback.length === 0 ? (
              <p className="chart-empty">
                Belum ada rating buku yang dikirim oleh karyawan pada sesi ini. Rating dari halaman Dashboard user akan otomatis masuk ke log ini.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="simulation-table">
                  <thead>
                    <tr>
                      <th>Pengguna</th>
                      <th>ID Buku</th>
                      <th>Kompetensi</th>
                      <th>Algoritma</th>
                      <th>Rating</th>
                      <th>Reward %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rl_recent_feedback.map((ev, i) => {
                      const initials = (ev.user_id || "U").slice(0, 2).toUpperCase();
                      return (
                        <tr key={`${ev.recommendation_id}-${ev.book_id}-${i}`}>
                          <td>
                            <div className="admin-user-cell">
                              <span className="admin-user-avatar">{initials}</span>
                              <div>
                                <strong>{ev.user_id}</strong>
                                <span className="comp-id-sub">
                                  {ev.timestamp ? ev.timestamp.slice(0, 16).replace("T", " ") : "–"}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td><code>{ev.book_id}</code></td>
                          <td>
                            <span className="sim-comp-badge">{ev.competency_id} · {ev.competency_name}</span>
                          </td>
                          <td><span className="muted">{POLICY_PLAIN_NAMES[ev.algorithm] || ev.algorithm}</span></td>
                          <td><strong className="rl-table-stars">{"★".repeat(ev.rating)} ({ev.rating}.0)</strong></td>
                          <td><span className="gap-badge gap-zero">{Math.round(Number(ev.reward) * 100)}%</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
