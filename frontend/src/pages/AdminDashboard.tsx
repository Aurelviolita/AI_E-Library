import {
  Activity,
  BookOpen,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Edit3,
  FileSearch,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  adminAddCatalogBookApi,
  adminCreateJobRoleApi,
  adminCreateUserApi,
  adminDeleteCatalogBookApi,
  adminDeleteJobRoleApi,
  adminUpdateCatalogBookApi,
  adminUpdateJobRoleApi,
  adminUpdateUserApi,
  API_BASE_URL,
  deleteRegisteredUserApi,
  getAdminOverview,
  getJobRoles,
  IS_STATIC_MODE,
  resetRLApi,
  runRLBenchmarkApi,
  searchCatalog,
  type AdminOverviewResponse,
  type AdminUserRecord,
  type Competency,
  type DevelopmentGoal,
  type JobRole,
} from "../api";
import {
  DonutBreakdownChart,
  MultiLineLearningCurveChart,
  VerticalColumnChart,
} from "../components/Charts";
import type { Page } from "../types";

export type AdminTab = "overview" | "users" | "roles" | "catalog_admin" | "ai_rl";

const POLICY_PLAIN_NAMES: Record<string, string> = {
  linucb: "LinUCB (RL Adaptif)",
  thompson_sampling: "Thompson Sampling (RL)",
  neural_bandit: "Neural Bandit (RL)",
  baseline_bge_m3: "Tanpa RL (Statis)",
};

type AdminBookRow = {
  book_id: string;
  judul: string;
  author: string;
  tahun: string | number;
  kategori_buku?: string;
  kategori?: string;
  abstrak?: string;
};

export function AdminDashboard({
  go,
  activeTab,
  competencies = [],
}: {
  go: (p: Page) => void;
  activeTab?: AdminTab;
  competencies?: Competency[];
}) {
  const tab = activeTab ?? "overview";

  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [roles, setRoles] = useState<JobRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Pegawai state
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState<"all" | "gap" | "ok">("all");
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPass, setNewUserPass] = useState("password123");
  const [newUserRoleId, setNewUserRoleId] = useState("");
  const [newUserGoal, setNewUserGoal] = useState<DevelopmentGoal>("promotion");
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserRoleId, setEditUserRoleId] = useState("");
  const [editUserGoal, setEditUserGoal] = useState<DevelopmentGoal>("promotion");

  // Jabatan state
  const [roleSearch, setRoleSearch] = useState("");
  const [roleDirFilter, setRoleDirFilter] = useState("Semua");
  const [roleSkillFilter, setRoleSkillFilter] = useState<"all" | "with_skills" | "no_skills">("all");
  const [rolePage, setRolePage] = useState(1);
  const ROLES_PAGE_SIZE = 20;
  const [showRoleForm, setShowRoleForm] = useState(false);
  const [editRoleId, setEditRoleId] = useState<string | null>(null);
  const [roleJabatan, setRoleJabatan] = useState("");
  const [roleUnit, setRoleUnit] = useState("");
  const [roleDir, setRoleDir] = useState("");
  const [rolePangkat, setRolePangkat] = useState("Fungsional");
  const [roleSkillDrafts, setRoleSkillDrafts] = useState<{ competency_id: string; required_level: number }[]>([
    { competency_id: "C023", required_level: 3 },
  ]);

  // Katalog Admin state
  const [catQuery, setCatQuery] = useState("");
  const [catOffset, setCatOffset] = useState(0);
  const [catRows, setCatRows] = useState<AdminBookRow[]>([]);
  const [catTotal, setCatTotal] = useState(0);
  const [catLoading, setCatLoading] = useState(false);
  const [showBookForm, setShowBookForm] = useState(false);
  const [editBookId, setEditBookId] = useState<string | null>(null);
  const [bookTitle, setBookTitle] = useState("");
  const [bookAuthor, setBookAuthor] = useState("");
  const [bookYear, setBookYear] = useState(String(new Date().getFullYear()));
  const [bookCat, setBookCat] = useState("Manajemen");
  const [bookAbstract, setBookAbstract] = useState("");

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, rolesRes] = await Promise.all([getAdminOverview(signal), getJobRoles(signal)]);
      if (signal?.aborted) return;
      setData(overviewRes);
      setRoles(rolesRes.roles);
      if (!newUserRoleId && rolesRes.roles.length > 0) {
        const firstWithSkills = rolesRes.roles.find((r) => r.skills.length > 0) || rolesRes.roles[0];
        setNewUserRoleId(firstWithSkills.role_id);
      }
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "Gagal memuat data Administrator.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [newUserRoleId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const loadAdminCatalog = useCallback(async () => {
    if (tab !== "catalog_admin") return;
    const controller = new AbortController();
    setCatLoading(true);
    try {
      const res = await searchCatalog(catQuery.trim(), "Semua", catOffset, "newest", controller.signal);
      setCatRows(res.books);
      setCatTotal(res.total_matched);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat katalog.");
    } finally {
      setCatLoading(false);
    }
  }, [tab, catQuery, catOffset]);

  useEffect(() => {
    void loadAdminCatalog();
  }, [loadAdminCatalog]);

  async function handleAddUser(e: FormEvent) {
    e.preventDefault();
    setBusyAction("add_user");
    setError(null);
    setActionMsg(null);
    try {
      const roleObj = roles.find((r) => r.role_id === newUserRoleId);
      await adminCreateUserApi({
        name: newUserName.trim(),
        username: newUserEmail.trim().toLowerCase(),
        password: newUserPass,
        job_role_id: newUserRoleId || "CUSTOM_NO_ROLE",
        development_goal: newUserGoal,
        skills: (roleObj?.skills || []).map((s) => ({
          competency_id: s.competency_id,
          current_level: null,
          required_level: s.required_level,
          assessment_status: "unassessed",
        })),
      });
      setActionMsg(`Pegawai "${newUserName.trim()}" berhasil ditambahkan.`);
      setNewUserName("");
      setNewUserEmail("");
      setShowAddUser(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menambahkan pegawai.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveUserEdit(userId: string) {
    setBusyAction(`edit:${userId}`);
    setError(null);
    setActionMsg(null);
    try {
      await adminUpdateUserApi(userId, {
        job_role_id: editUserRoleId || undefined,
        development_goal: editUserGoal,
      });
      setActionMsg("Profil pegawai berhasil diperbarui.");
      setEditingUserId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui data pegawai.");
    } finally {
      setBusyAction(null);
    }
  }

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

  function openNewRoleForm() {
    setEditRoleId(null);
    setRoleJabatan("");
    setRoleUnit("");
    setRoleDir("");
    setRolePangkat("Fungsional");
    setRoleSkillDrafts([{ competency_id: competencies[0]?.competency_id || "C023", required_level: 3 }]);
    setShowRoleForm(true);
  }

  function openEditRoleForm(r: JobRole) {
    setEditRoleId(r.role_id);
    setRoleJabatan(r.jabatan);
    setRoleUnit(r.unit_kerja);
    setRoleDir(r.direktorat);
    setRolePangkat(r.pangkat || "Fungsional");
    setRoleSkillDrafts(
      r.skills.length > 0
        ? r.skills.map((s) => ({ competency_id: s.competency_id, required_level: s.required_level }))
        : [{ competency_id: competencies[0]?.competency_id || "C023", required_level: 3 }],
    );
    setShowRoleForm(true);
  }

  async function handleSaveRole(e: FormEvent) {
    e.preventDefault();
    setBusyAction("save_role");
    setError(null);
    setActionMsg(null);
    try {
      const payload = {
        jabatan: roleJabatan.trim(),
        unit_kerja: roleUnit.trim() || "Unit Kerja",
        direktorat: roleDir.trim() || "Organisasi",
        pangkat: rolePangkat.trim() || "Fungsional",
        skills: roleSkillDrafts.filter((s) => s.competency_id),
      };
      if (editRoleId) {
        await adminUpdateJobRoleApi(editRoleId, payload);
        setActionMsg(`Jabatan "${payload.jabatan}" berhasil diperbarui.`);
      } else {
        await adminCreateJobRoleApi(payload);
        setActionMsg(`Jabatan baru "${payload.jabatan}" berhasil ditambahkan.`);
      }
      setShowRoleForm(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan data jabatan.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteRole(role: JobRole) {
    setBusyAction(`del_role:${role.role_id}`);
    setError(null);
    setActionMsg(null);
    try {
      await adminDeleteJobRoleApi(role.role_id);
      setActionMsg(`Jabatan "${role.jabatan}" dihapus dari daftar aktif.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus jabatan.");
    } finally {
      setBusyAction(null);
    }
  }

  function openNewBookForm() {
    setEditBookId(null);
    setBookTitle("");
    setBookAuthor("");
    setBookYear(String(new Date().getFullYear()));
    setBookCat("Manajemen");
    setBookAbstract("");
    setShowBookForm(true);
  }

  function openEditBookForm(b: AdminBookRow) {
    setEditBookId(b.book_id);
    setBookTitle(b.judul);
    setBookAuthor(b.author || "");
    setBookYear(String(b.tahun || "2026"));
    setBookCat(b.kategori_buku || b.kategori || "Manajemen");
    setBookAbstract(b.abstrak || "");
    setShowBookForm(true);
  }

  async function handleSaveBook(e: FormEvent) {
    e.preventDefault();
    setBusyAction("save_book");
    setError(null);
    setActionMsg(null);
    try {
      const payload = {
        judul: bookTitle.trim(),
        author: bookAuthor.trim() || "Tim Penyusun",
        tahun: bookYear.trim() || String(new Date().getFullYear()),
        kategori_buku: bookCat.trim() || "Manajemen",
        abstrak: bookAbstract.trim(),
      };
      if (editBookId) {
        await adminUpdateCatalogBookApi(editBookId, payload);
        setActionMsg(`Buku "${payload.judul}" berhasil diperbarui.`);
      } else {
        await adminAddCatalogBookApi(payload);
        setActionMsg(`Buku "${payload.judul}" berhasil ditambahkan ke katalog.`);
      }
      setShowBookForm(false);
      await Promise.all([loadAdminCatalog(), loadAll()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan buku katalog.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteBook(b: AdminBookRow) {
    setBusyAction(`del_book:${b.book_id}`);
    setError(null);
    setActionMsg(null);
    try {
      await adminDeleteCatalogBookApi(b.book_id);
      setActionMsg(`Buku "${b.judul}" berhasil dihapus dari katalog.`);
      await Promise.all([loadAdminCatalog(), loadAll()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus buku.");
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
      setError(err instanceof Error ? err.message : "Gagal menjalankan simulasi.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResetRL() {
    setBusyAction("reset_rl");
    setActionMsg(null);
    try {
      await resetRLApi();
      setActionMsg("Bobot pembelajaran RL dan log rating lokal telah di-reset.");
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
      <header className="admin-editorial-header">
        <div>
          <span className="admin-editorial-eyebrow">
            {tab === "overview"
              ? "PANEL ADMINISTRATOR · RINGKASAN SDM"
              : tab === "users"
                ? "PANEL ADMINISTRATOR · MANAJEMEN PEGAWAI"
                : tab === "roles"
                  ? "PANEL ADMINISTRATOR · JABATAN & KOMPETENSI"
                  : tab === "catalog_admin"
                    ? "PANEL ADMINISTRATOR · MANAJEMEN KATALOG BUKU"
                    : "PANEL ADMINISTRATOR · MONITORING SISTEM REKOMENDASI"}
          </span>
          <h1>
            {tab === "overview"
              ? "Ringkasan & Grafik SDM"
              : tab === "users"
                ? "Manajemen Pegawai & Kompetensi"
                : tab === "roles"
                  ? "Manajemen Jabatan & Standar Kompetensi"
                  : tab === "catalog_admin"
                    ? "Manajemen Katalog Buku"
                    : "Monitoring Sistem Rekomendasi AI"}
          </h1>
          <p className="admin-editorial-sub">
            {tab === "overview"
              ? "Statistik kesiapan kompetensi pegawai, kesenjangan terbanyak, dan performa rekomendasi."
              : tab === "users"
                ? "Tambah, ubah jabatan/tujuan pengembangan, pantau status gap, dan kelola akun pegawai."
                : tab === "roles"
                  ? "Kelola daftar jabatan BPJS Kesehatan beserta standar kompetensi fungsional dan target level (1 sampai 5)."
                  : tab === "catalog_admin"
                    ? "Tambah, perbarui, atau hapus koleksi buku pada katalog e-Library BPJS Kesehatan."
                    : "Pantau pipeline BGE-M3 + BGE Reranker v2 M3, status koneksi backend, evaluasi 6 model, dan umpan balik pengguna."}
          </p>
        </div>

        <div className="admin-editorial-actions">
          {tab === "users" && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowAddUser((v) => !v)}>
              {showAddUser ? <X size={14} /> : <Plus size={14} />}
              {showAddUser ? "Tutup Form" : "Tambah Pegawai"}
            </button>
          )}
          {tab === "roles" && (
            <button type="button" className="btn btn-primary btn-sm" onClick={openNewRoleForm}>
              <Plus size={14} /> Tambah Jabatan
            </button>
          )}
          {tab === "catalog_admin" && (
            <>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => go("mapping")}>
                <FileSearch size={14} /> Petakan Buku Baru
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={openNewBookForm}>
                <Plus size={14} /> Tambah Buku
              </button>
            </>
          )}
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
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void loadAll()} disabled={loading}>
              <RefreshCw size={14} className={loading ? "spinning" : ""} /> Segarkan
            </button>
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
          <CheckCircle2 size={15} aria-hidden="true" /> {actionMsg}
        </div>
      )}

      {data && tab === "overview" && (
        <section className="admin-kpi-grid" aria-label="Ringkasan statistik utama">
          <div className="admin-kpi-card">
            <div className="kpi-icon teal">
              <Users size={20} />
            </div>
            <div>
              <span className="kpi-label">Pegawai Terpantau</span>
              <strong>{data.kpis.total_users}</strong>
              <small>
                {data.kpis.demo_users} Akun Awal · {data.kpis.registered_users} Daftar Baru
              </small>
            </div>
          </div>
          <div className="admin-kpi-card">
            <div className="kpi-icon amber">
              <Briefcase size={20} />
            </div>
            <div>
              <span className="kpi-label">Standar Jabatan</span>
              <strong>{data.kpis.total_job_roles.toLocaleString("id-ID")}</strong>
              <small>{data.kpis.total_competencies} kompetensi fungsional</small>
            </div>
          </div>
          <div className="admin-kpi-card">
            <div className="kpi-icon emerald">
              <BookOpen size={20} />
            </div>
            <div>
              <span className="kpi-label">Koleksi e-Library</span>
              <strong>{data.kpis.total_books.toLocaleString("id-ID")}</strong>
              <small>BGE-M3 + BGE Reranker v2 M3</small>
            </div>
          </div>
          <div className="admin-kpi-card">
            <div className="kpi-icon blue">
              <Activity size={20} />
            </div>
            <div>
              <span className="kpi-label">Rating Buku</span>
              <strong>{data.kpis.total_rl_feedback}</strong>
              <small>{data.kpis.total_active_gaps} gap kompetensi aktif</small>
            </div>
          </div>
        </section>
      )}

      {loading && !data ? (
        <div className="simulation-loading">
          <div className="spinner" />
          <p>Memuat dashboard Administrator...</p>
        </div>
      ) : data && tab === "overview" ? (
        <div className="admin-charts-stack">
          <div className="admin-charts-row-2">
            <DonutBreakdownChart
              title="Kesiapan Kompetensi Pegawai"
              subtitle="Perbandingan pegawai yang sudah memenuhi standar vs yang masih memiliki gap"
              centerLabel="Total Pegawai"
              insight={`Saat ini ada ${needLearningCnt} dari ${data.kpis.total_users} pegawai dengan kebutuhan pengembangan aktif, dan ${zeroCnt} pegawai telah memenuhi seluruh standar jabatannya.`}
              segments={[
                { key: "single_gap", label: "Single Gap", count: singleCnt, color: "#d97706" },
                { key: "multi_gap", label: "Multi Gap / Mutasi", count: multiCnt, color: "#dc2626" },
                { key: "zero_gap", label: "Zero Gap (Pengayaan)", count: zeroCnt, color: "#0f766e" },
              ]}
            />
            <VerticalColumnChart
              title="Kompetensi dengan Gap Terbanyak"
              subtitle="Jumlah pegawai yang membutuhkan peningkatan per kompetensi"
              yAxisLabel="Jumlah Orang"
              insight={
                data.top_gap_competencies.length > 0
                  ? `Kompetensi prioritas: ${data.top_gap_competencies
                      .slice(0, 3)
                      .map((c) => `${c.competency_name} (rata-rata gap ${c.avg_gap})`)
                      .join(", ")}.`
                  : "Belum ada gap kompetensi aktif yang tercatat."
              }
              items={data.top_gap_competencies.slice(0, 6).map((item) => ({
                label: item.competency_name,
                shortLabel: item.competency_name,
                value: item.affected_users,
                valueText: `${item.affected_users} org (Gap ${item.avg_gap})`,
                color: item.avg_gap >= 3 ? "#dc2626" : "#d97706",
              }))}
            />
          </div>

          <MultiLineLearningCurveChart
            title="Kurva Evaluasi Adaptif Sistem Rekomendasi"
            subtitle={`Evaluasi ${data.rl_benchmark.rounds} ronde interaksi pengguna`}
            insight={
              bestRL && nonRL
                ? `${POLICY_PLAIN_NAMES[bestRL.algorithm] || bestRL.algorithm} mencapai ${(bestRL.final_20_avg_reward * 100).toFixed(1)}%, dibanding baseline statis ${(nonRL.final_20_avg_reward * 100).toFixed(1)}%.`
                : "Sistem memantau relevansi rekomendasi berdasarkan rating pengguna."
            }
            curves={data.rl_benchmark.learning_curves || {}}
          />
        </div>
      ) : data && tab === "users" ? (
        <section className="admin-panel-card">
          {showAddUser && (
            <form className="admin-crud-form" onSubmit={handleAddUser}>
              <h4>Tambah Akun Pegawai Baru</h4>
              <div className="admin-crud-grid">
                <label>
                  <span>Nama Lengkap</span>
                  <input required value={newUserName} onChange={(e) => setNewUserName(e.target.value)} placeholder="Nama pegawai" />
                </label>
                <label>
                  <span>Email / Username</span>
                  <input required value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} placeholder="nama@bpjs.go.id" />
                </label>
                <label>
                  <span>Password Awal</span>
                  <input required minLength={4} value={newUserPass} onChange={(e) => setNewUserPass(e.target.value)} />
                </label>
                <label>
                  <span>Jabatan Aktif</span>
                  <select value={newUserRoleId} onChange={(e) => setNewUserRoleId(e.target.value)}>
                    {roles.map((r) => (
                      <option key={r.role_id} value={r.role_id}>
                        {r.jabatan} ({r.skills.length} skill)
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Tujuan Pengembangan</span>
                  <select value={newUserGoal} onChange={(e) => setNewUserGoal(e.target.value as DevelopmentGoal)}>
                    <option value="promotion">Kenaikan Jabatan</option>
                    <option value="enrichment">Pengayaan Jabatan Saat Ini</option>
                    <option value="mutation">Mutasi ke Jabatan Lain</option>
                  </select>
                </label>
              </div>
              <div className="admin-crud-actions">
                <button type="button" className="btn btn-outline btn-xs" onClick={() => setShowAddUser(false)}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary btn-xs" disabled={busyAction === "add_user"}>
                  {busyAction === "add_user" ? "Menyimpan..." : "Simpan Pegawai"}
                </button>
              </div>
            </form>
          )}

          <div className="admin-panel-toolbar">
            <div>
              <h3>Daftar Pegawai &amp; Status Kompetensi ({filteredUsers.length} Pengguna)</h3>
              <p>Kelola data pegawai, perbarui jabatan/tujuan, atau lihat rincian level aktual vs target.</p>
            </div>
            <div className="admin-roles-filters">
              <div className="admin-search-inline">
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Cari nama, email, atau jabatan..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <div className="admin-pill-filters" role="group" aria-label="Filter status kompetensi pegawai">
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
                  <th>Pegawai</th>
                  <th>Jabatan Aktif</th>
                  <th>Status</th>
                  <th>Ringkasan Kompetensi</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const expanded = expandedUserId === u.id;
                  const editing = editingUserId === u.id;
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
                              <span className="comp-id-sub">{u.username}</span>
                            </div>
                          </div>
                        </td>
                        <td>{u.current_role}</td>
                        <td>
                          <span className="skill-target-badge">{u.scenario_badge}</span>
                        </td>
                        <td>
                          <strong>{u.gap_count} Gap</strong> · {u.mastered_count} Terpenuhi
                          {u.unassessed_count ? ` · ${u.unassessed_count} Belum Diasesmen` : ""}
                        </td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="btn-inline-action"
                              onClick={() => setExpandedUserId(expanded ? null : u.id)}
                            >
                              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              {expanded ? "Tutup" : "Detail"}
                            </button>
                            <button
                              type="button"
                              className="btn-inline-action"
                              onClick={() => {
                                if (editing) {
                                  setEditingUserId(null);
                                } else {
                                  setEditingUserId(u.id);
                                  setEditUserRoleId(u.job_role_id || roles[0]?.role_id || "");
                                  setEditUserGoal(u.development_goal || "promotion");
                                }
                              }}
                            >
                              <Edit3 size={13} /> Ubah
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
                      {editing && (
                        <tr className="admin-detail-row">
                          <td colSpan={5}>
                            <div className="admin-inline-edit-bar">
                              <select value={editUserRoleId} onChange={(e) => setEditUserRoleId(e.target.value)} aria-label="Jabatan baru">
                                {roles.map((r) => (
                                  <option key={r.role_id} value={r.role_id}>
                                    {r.jabatan}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editUserGoal}
                                onChange={(e) => setEditUserGoal(e.target.value as DevelopmentGoal)}
                                aria-label="Tujuan pengembangan baru"
                              >
                                <option value="promotion">Kenaikan Jabatan</option>
                                <option value="enrichment">Pengayaan Jabatan Saat Ini</option>
                                <option value="mutation">Mutasi ke Jabatan Lain</option>
                              </select>
                              <button
                                type="button"
                                className="btn btn-primary btn-xs"
                                disabled={busyAction === `edit:${u.id}`}
                                onClick={() => void handleSaveUserEdit(u.id)}
                              >
                                Simpan
                              </button>
                              <button type="button" className="btn btn-outline btn-xs" onClick={() => setEditingUserId(null)}>
                                Batal
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                      {expanded && (
                        <tr className="admin-detail-row">
                          <td colSpan={5}>
                            <div className="admin-detail-box">
                              <p className="admin-detail-summary">{u.top_gap_summary}</p>
                              <div className="admin-detail-chips">
                                {u.assessments.map((a) => {
                                  const isUnassessed = a.assessment_status === "unassessed" || a.current_level === null;
                                  const hasGap = !isUnassessed && a.gap !== null && a.gap > 0;
                                  return (
                                    <span
                                      key={a.competency_id}
                                      className={`detail-comp-chip ${hasGap ? "has-gap" : isUnassessed ? "" : "ok"}`}
                                    >
                                      {a.competency_name}:{" "}
                                      {isUnassessed
                                        ? `Belum Diasesmen (Target ${a.required_level})`
                                        : `Aktual ${a.current_level} / Target ${a.required_level} · ${hasGap ? `Gap ${a.gap}` : "Terpenuhi"}`}
                                    </span>
                                  );
                                })}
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
          {showRoleForm && (
            <form className="admin-crud-form" onSubmit={handleSaveRole}>
              <h4>{editRoleId ? `Ubah Jabatan (${editRoleId})` : "Tambah Jabatan & Standar Kompetensi Baru"}</h4>
              <div className="admin-crud-grid">
                <label>
                  <span>Nama Jabatan</span>
                  <input required value={roleJabatan} onChange={(e) => setRoleJabatan(e.target.value)} placeholder="Contoh: Analis Kebijakan Muda" />
                </label>
                <label>
                  <span>Unit Kerja</span>
                  <input value={roleUnit} onChange={(e) => setRoleUnit(e.target.value)} placeholder="Kedeputian / Unit" />
                </label>
                <label>
                  <span>Direktorat</span>
                  <input value={roleDir} onChange={(e) => setRoleDir(e.target.value)} placeholder="Direktorat" />
                </label>
                <label>
                  <span>Pangkat / Jenjang</span>
                  <input value={rolePangkat} onChange={(e) => setRolePangkat(e.target.value)} placeholder="Manager / Asisten Manager" />
                </label>
              </div>
              <div className="admin-skill-builder">
                <strong>Standar Kompetensi Jabatan</strong>
                {roleSkillDrafts.map((sk, idx) => (
                  <div key={idx} className="admin-skill-builder-row">
                    <select
                      value={sk.competency_id}
                      onChange={(e) =>
                        setRoleSkillDrafts((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, competency_id: e.target.value } : item)),
                        )
                      }
                    >
                      {competencies.map((c) => (
                        <option key={c.competency_id} value={c.competency_id}>
                          {c.competency_id} · {c.competency_name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={sk.required_level}
                      onChange={(e) =>
                        setRoleSkillDrafts((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, required_level: Number(e.target.value) } : item)),
                        )
                      }
                    >
                      {[1, 2, 3, 4, 5].map((lv) => (
                        <option key={lv} value={lv}>
                          Target Level {lv}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-inline-danger"
                      onClick={() => setRoleSkillDrafts((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn-inline-action"
                  onClick={() =>
                    setRoleSkillDrafts((prev) => [
                      ...prev,
                      { competency_id: competencies[0]?.competency_id || "C023", required_level: 3 },
                    ])
                  }
                >
                  <Plus size={13} /> Tambah Kompetensi
                </button>
              </div>
              <div className="admin-crud-actions">
                <button type="button" className="btn btn-outline btn-xs" onClick={() => setShowRoleForm(false)}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary btn-xs" disabled={busyAction === "save_role"}>
                  {busyAction === "save_role" ? "Menyimpan..." : "Simpan Jabatan"}
                </button>
              </div>
            </form>
          )}

          <div className="admin-panel-toolbar">
            <div>
              <h3>Daftar Jabatan ({matchedRoles.length})</h3>
              <p>Filter berdasarkan unit/direktorat, syarat skill, atau ubah standar kompetensi jabatan.</p>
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
                  <th>Kompetensi Wajib &amp; Target Level</th>
                  <th style={{ width: "140px" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pagedRoles.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", padding: "24px 12px" }}>
                      <span className="muted">Tidak ada jabatan yang cocok dengan filter saat ini.</span>
                    </td>
                  </tr>
                ) : (
                  pagedRoles.map((r) => (
                    <tr key={r.role_id}>
                      <td>
                        <code>{r.role_id}</code>
                      </td>
                      <td>
                        <strong>{r.jabatan}</strong>
                      </td>
                      <td>
                        <span>{r.unit_kerja || r.direktorat || "–"}</span>
                        {r.pangkat && <span className="comp-id-sub">{r.pangkat}</span>}
                      </td>
                      <td>
                        {r.skills.length === 0 ? (
                          <span className="muted">Tidak mensyaratkan skill teknis khusus</span>
                        ) : (
                          <div className="admin-detail-chips">
                            {r.skills.map((s) => (
                              <span key={s.competency_id} className="detail-comp-chip">
                                {s.competency_name} · Level {s.required_level}/5
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="admin-row-actions">
                          <button type="button" className="btn-inline-action" onClick={() => openEditRoleForm(r)}>
                            <Edit3 size={13} /> Ubah
                          </button>
                          <button
                            type="button"
                            className="btn-inline-danger"
                            disabled={busyAction === `del_role:${r.role_id}`}
                            onClick={() => void handleDeleteRole(r)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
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
                Menampilkan{" "}
                <strong>
                  {(currentRolePage - 1) * ROLES_PAGE_SIZE + 1}–
                  {Math.min(currentRolePage * ROLES_PAGE_SIZE, matchedRoles.length)}
                </strong>{" "}
                dari <strong>{matchedRoles.length}</strong> jabatan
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
      ) : tab === "catalog_admin" ? (
        <section className="admin-panel-card">
          {showBookForm && (
            <form className="admin-crud-form" onSubmit={handleSaveBook}>
              <h4>{editBookId ? `Ubah Metadata Buku (${editBookId})` : "Tambah Buku Baru ke Katalog"}</h4>
              <div className="admin-crud-grid">
                <label>
                  <span>Judul Buku</span>
                  <input required value={bookTitle} onChange={(e) => setBookTitle(e.target.value)} placeholder="Judul buku" />
                </label>
                <label>
                  <span>Penulis</span>
                  <input value={bookAuthor} onChange={(e) => setBookAuthor(e.target.value)} placeholder="Nama penulis" />
                </label>
                <label>
                  <span>Tahun</span>
                  <input value={bookYear} onChange={(e) => setBookYear(e.target.value)} placeholder="2026" />
                </label>
                <label>
                  <span>Kategori</span>
                  <input value={bookCat} onChange={(e) => setBookCat(e.target.value)} placeholder="Manajemen / TI / Hukum" />
                </label>
              </div>
              <label style={{ display: "grid", gap: 6, marginTop: 10 }}>
                <span>Ringkasan / Abstrak</span>
                <textarea rows={3} value={bookAbstract} onChange={(e) => setBookAbstract(e.target.value)} placeholder="Ringkasan isi buku..." />
              </label>
              <div className="admin-crud-actions">
                <button type="button" className="btn btn-outline btn-xs" onClick={() => setShowBookForm(false)}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary btn-xs" disabled={busyAction === "save_book"}>
                  {busyAction === "save_book" ? "Menyimpan..." : "Simpan Buku"}
                </button>
              </div>
            </form>
          )}

          <div className="admin-panel-toolbar">
            <div>
              <h3>Koleksi Katalog Buku ({catTotal.toLocaleString("id-ID")} Buku)</h3>
              <p>Cari, tambah, ubah metadata, atau hapus buku dari katalog e-Library.</p>
            </div>
            <div className="admin-search-inline">
              <Search size={14} />
              <input
                type="text"
                placeholder="Cari judul atau penulis..."
                value={catQuery}
                onChange={(e) => {
                  setCatQuery(e.target.value);
                  setCatOffset(0);
                }}
              />
            </div>
          </div>

          {catLoading ? (
            <div className="simulation-loading">
              <div className="spinner" />
              <p>Memuat katalog buku...</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="simulation-table">
                <thead>
                  <tr>
                    <th style={{ width: "100px" }}>ID</th>
                    <th>Judul Buku</th>
                    <th>Penulis</th>
                    <th style={{ width: "80px" }}>Tahun</th>
                    <th>Kategori</th>
                    <th style={{ width: "145px" }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {catRows.map((b) => (
                    <tr key={b.book_id}>
                      <td>
                        <code>{b.book_id}</code>
                      </td>
                      <td>
                        <strong>{b.judul}</strong>
                      </td>
                      <td>{b.author || "–"}</td>
                      <td>{b.tahun || "–"}</td>
                      <td>{b.kategori_buku || b.kategori || "–"}</td>
                      <td>
                        <div className="admin-row-actions">
                          <button type="button" className="btn-inline-action" onClick={() => openEditBookForm(b)}>
                            <Edit3 size={13} /> Ubah
                          </button>
                          <button
                            type="button"
                            className="btn-inline-danger"
                            disabled={busyAction === `del_book:${b.book_id}`}
                            onClick={() => void handleDeleteBook(b)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="admin-pagination-bar">
            <span className="admin-pagination-info">
              Menampilkan {catOffset + 1}–{Math.min(catOffset + catRows.length, catTotal)} dari {catTotal} buku
            </span>
            <div className="admin-pagination-controls">
              <button
                type="button"
                className="btn-inline-action"
                disabled={catOffset <= 0}
                onClick={() => setCatOffset((o) => Math.max(0, o - 8))}
              >
                <ChevronLeft size={14} /> Sebelumnya
              </button>
              <button
                type="button"
                className="btn-inline-action"
                disabled={catOffset + 8 >= catTotal}
                onClick={() => setCatOffset((o) => o + 8)}
              >
                Berikutnya <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </section>
      ) : data && tab === "ai_rl" ? (
        <div className="admin-ai-stack">
          <section className="admin-panel-card">
            <div className="admin-panel-toolbar">
              <div>
                <span className="eyebrow">STATUS INTEGRASI BACKEND AI</span>
                <h3>Pipeline Aktif: BGE-M3 + BGE Reranker v2 M3</h3>
                <p>
                  {IS_STATIC_MODE
                    ? "Mode Statis (Precomputed BGE-M3 + BGE Reranker v2 M3 untuk rekomendasi katalog; pemetaan buku baru memakai fallback leksikal sampai VITE_API_BASE_URL dihubungkan)."
                    : `Terhubung langsung ke Backend FastAPI (${API_BASE_URL || "same-origin /api/v1"}) dengan retrieval BGE-M3, reranking BGE Reranker v2 M3, dan perencana pembelajaran adaptif.`}
                </p>
              </div>
              <span className={`gap-badge ${IS_STATIC_MODE ? "gap-unassessed" : "gap-zero"}`}>
                {IS_STATIC_MODE ? "Mode Pratinjau Statis" : "Backend Live Aktif"}
              </span>
            </div>
          </section>

          <MultiLineLearningCurveChart
            title="Kurva Evaluasi Adaptif Sistem Rekomendasi"
            subtitle={`Ronde 10 s.d. ${data.rl_benchmark.rounds} interaksi pengguna`}
            insight={
              bestRL && nonRL
                ? `${POLICY_PLAIN_NAMES[bestRL.algorithm] || bestRL.algorithm} mencapai ${(bestRL.final_20_avg_reward * 100).toFixed(1)}% kecocokan dibanding baseline statis (${(nonRL.final_20_avg_reward * 100).toFixed(1)}%).`
                : "Algoritma menyesuaikan bobot rekomendasi seiring masuknya rating pengguna."
            }
            curves={data.rl_benchmark.learning_curves || {}}
          />

          <section className="admin-panel-card">
            <div className="admin-panel-toolbar">
              <div>
                <span className="eyebrow">EVALUASI PERBANDINGAN ALGORITMA</span>
                <h3>Komparasi Kinerja 6 Model NLP &amp; Semantic Search</h3>
                <p>Peringkat berdasarkan metrik uji resmi (nDCG@5, Recall@5, MAP@5, dan latensi).</p>
              </div>
              <div className="chart-inline-legend">
                <span className="inline-legend-chip">
                  <i style={{ background: "#042422" }} /> nDCG@5
                </span>
                <span className="inline-legend-chip">
                  <i style={{ background: "#d99b38" }} /> Recall@5
                </span>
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
                          <small>
                            MAP@5: {(map5 * 100).toFixed(1)}% · {Number(m.avg_latency_ms || 0).toFixed(2)} ms
                          </small>
                        </div>
                        <span className="stitch-nlp-score">
                          Skor Gabungan: <strong>{(combined * 100).toFixed(1)}%</strong>
                        </span>
                      </div>
                      <div className="stitch-nlp-bars">
                        <div className="stitch-nlp-bar-item">
                          <span>nDCG@5</span>
                          <div className="grouped-track-lg">
                            <div
                              className="grouped-fill"
                              style={{ width: `${Math.min(100, ndcg5 * 100)}%`, background: "#042422" }}
                            />
                          </div>
                          <strong>{(ndcg5 * 100).toFixed(1)}%</strong>
                        </div>
                        <div className="stitch-nlp-bar-item">
                          <span>Recall@5</span>
                          <div className="grouped-track-lg">
                            <div
                              className="grouped-fill"
                              style={{ width: `${Math.min(100, recall5 * 100)}%`, background: "#d99b38" }}
                            />
                          </div>
                          <strong>{(recall5 * 100).toFixed(1)}%</strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>

          <section className="admin-panel-card">
            <div className="admin-panel-toolbar">
              <div>
                <h3>Log Rating Buku dari Pegawai</h3>
                <p>Rekaman umpan balik bintang 1 sampai 5 dari pengguna.</p>
              </div>
              <span className="admin-rl-chip">UMPAN BALIK ({data.rl_status.total_feedback_events})</span>
            </div>

            {data.rl_recent_feedback.length === 0 ? (
              <p className="chart-empty">Belum ada rating buku yang dikirim oleh pegawai pada sesi ini.</p>
            ) : (
              <div className="table-responsive">
                <table className="simulation-table">
                  <thead>
                    <tr>
                      <th>Pegawai</th>
                      <th>ID Buku</th>
                      <th>Kompetensi</th>
                      <th>Rating</th>
                      <th>Reward %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rl_recent_feedback.map((ev, i) => (
                      <tr key={`${ev.recommendation_id}-${ev.book_id}-${i}`}>
                        <td>
                          <strong>{ev.user_id}</strong>
                        </td>
                        <td>
                          <code>{ev.book_id}</code>
                        </td>
                        <td>
                          <span className="sim-comp-badge">
                            {ev.competency_id} · {ev.competency_name}
                          </span>
                        </td>
                        <td>
                          <strong className="rl-table-stars">
                            {"★".repeat(ev.rating)} ({ev.rating}.0)
                          </strong>
                        </td>
                        <td>
                          <span className="gap-badge gap-zero">{Math.round(Number(ev.reward) * 100)}%</span>
                        </td>
                      </tr>
                    ))}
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
