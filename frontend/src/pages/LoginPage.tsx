import {
  ArrowRight,
  BookOpen,
  Briefcase,
  CheckSquare,
  Compass,
  Eye,
  EyeOff,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  getCompetencies,
  getJobRoles,
  loginApi,
  matchJobRolesApi,
  registerApi,
  type Competency,
  type JobRole,
  type JobRoleMatch,
  type UserSession
} from "../api";

const PRESET_ACCOUNTS = [
  {
    username: "user1",
    id: "user_1",
    name: "User 1",
    role: "Staf Manajemen Aset",
    target: "Standar Staf Manajemen Aset",
    badge: "1 Gap · Procurement",
    badgeClass: "badge-amber",
    desc: "Sudah menguasai Legal Drafting & Inventory Management, fokus menutup Gap Procurement (Gap = 2)."
  },
  {
    username: "user2",
    id: "user_2",
    name: "User 2",
    role: "Asisten Deputi Komunikasi Publik & Humas",
    target: "Standar Asdep Komunikasi Publik",
    badge: "3 Gaps · Komunikasi Publik",
    badgeClass: "badge-coral",
    desc: "Multi-Gap Mutlak: Negotiation Skill (Gap 3), Public Relations (Gap 2), dan Event Management (Gap 1)."
  },
  {
    username: "user3",
    id: "user_3",
    name: "User 3",
    role: "Kabag Rumah Tangga Corporate University",
    target: "Pengayaan Lanjutan (Corpu)",
    badge: "0 Gap · Upskilling Corpu",
    badgeClass: "badge-emerald",
    desc: "Financial Accounting, Procurement & Inventory Management terpenuhi (Gap 0). Rekomendasi upskilling lanjutan."
  },
  {
    username: "user4",
    id: "user_4",
    name: "User 4",
    role: "Data Scientist Specialist Pratama",
    target: "Standar Data Scientist Pratama",
    badge: "1 Gap · Data Management",
    badgeClass: "badge-teal",
    desc: "Database Design, Data Analytics & Visualization terpenuhi (Gap 0), fokus Data Management (Gap = 3)."
  }
];

export function LoginPage({ onLogin }: { onLogin: (session: UserSession) => void }) {
  const [authTab, setAuthTab] = useState<"login" | "register">("login");

  // State tab Masuk
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem("bpjs_remember_username") || "user1";
    } catch {
      return "user1";
    }
  });
  const [password, setPassword] = useState("password");
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [forgotHelp, setForgotHelp] = useState(false);

  // State tab Daftar Baru
  const [regName, setRegName] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [roleMode, setRoleMode] = useState<"with_role" | "no_role">("with_role");

  const [jobRoles, setJobRoles] = useState<JobRole[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [roleSearch, setRoleSearch] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [masteredSkills, setMasteredSkills] = useState<Record<string, boolean>>({});

  // State mode Tanpa Jabatan (Pilih Skill Mandiri + Skill-to-Job Matching)
  const [allCompetencies, setAllCompetencies] = useState<Competency[]>([]);
  const [skillSearch, setSkillSearch] = useState("");
  const [customSkillStates, setCustomSkillStates] = useState<Record<string, "mastered" | "learn">>({});
  const [jobMatches, setJobMatches] = useState<JobRoleMatch[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setRolesLoading(true);
    Promise.all([
      getJobRoles(controller.signal),
      getCompetencies(controller.signal)
    ])
      .then(([rolesRes, compRes]) => {
        if (controller.signal.aborted) return;
        setJobRoles(rolesRes.roles);
        setAllCompetencies(compRes.competencies);
        if (rolesRes.roles.length > 0) {
          const defaultRole =
            rolesRes.roles.find((r) => r.jabatan.toLowerCase().includes("data scientist specialist pratama")) ||
            rolesRes.roles[0];
          setSelectedRoleId(defaultRole.role_id);
        }
      })
      .catch(() => {
        // Error ditangani saat user berinteraksi
      })
      .finally(() => {
        if (!controller.signal.aborted) setRolesLoading(false);
      });
    return () => controller.abort();
  }, []);

  const customMasteredIds = useMemo(
    () => Object.entries(customSkillStates).filter(([, state]) => state === "mastered").map(([cid]) => cid),
    [customSkillStates]
  );

  useEffect(() => {
    if (roleMode !== "no_role" || customMasteredIds.length === 0) {
      setJobMatches([]);
      return;
    }
    const controller = new AbortController();
    matchJobRolesApi(customMasteredIds, 3, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setJobMatches(res.matches);
      })
      .catch(() => {
        if (!controller.signal.aborted) setJobMatches([]);
      });
    return () => controller.abort();
  }, [roleMode, customMasteredIds]);

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return jobRoles;
    return jobRoles.filter(
      (r) =>
        r.display_label.toLowerCase().includes(q) ||
        r.jabatan.toLowerCase().includes(q) ||
        r.unit_kerja.toLowerCase().includes(q) ||
        r.direktorat.toLowerCase().includes(q)
    );
  }, [jobRoles, roleSearch]);

  const filteredCompetencies = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    if (!q) return allCompetencies;
    return allCompetencies.filter(
      (c) =>
        c.competency_name.toLowerCase().includes(q) ||
        c.competency_id.toLowerCase().includes(q)
    );
  }, [allCompetencies, skillSearch]);

  const activeRole = useMemo(
    () =>
      jobRoles.find((r) => r.role_id === selectedRoleId) ||
      filteredRoles[0] ||
      null,
    [jobRoles, filteredRoles, selectedRoleId]
  );

  function handleRoleChange(nextRoleId: string) {
    setSelectedRoleId(nextRoleId);
    setMasteredSkills({});
  }

  function handleRoleSearchChange(nextSearch: string) {
    setRoleSearch(nextSearch);
    const q = nextSearch.trim().toLowerCase();
    const firstMatch = q
      ? jobRoles.find(
        (r) =>
          r.display_label.toLowerCase().includes(q) ||
          r.jabatan.toLowerCase().includes(q) ||
          r.unit_kerja.toLowerCase().includes(q) ||
          r.direktorat.toLowerCase().includes(q)
      )
      : jobRoles[0];
    if (firstMatch && firstMatch.role_id !== selectedRoleId) {
      setSelectedRoleId(firstMatch.role_id);
      setMasteredSkills({});
    }
  }

  function toggleSkill(competencyId: string) {
    setMasteredSkills((prev) => ({
      ...prev,
      [competencyId]: !prev[competencyId]
    }));
  }

  function toggleCustomSkill(competencyId: string, nextState: "mastered" | "learn") {
    setCustomSkillStates((prev) => {
      const copy = { ...prev };
      if (copy[competencyId] === nextState) {
        delete copy[competencyId];
      } else {
        copy[competencyId] = nextState;
      }
      return copy;
    });
  }

  function applyMatchedJobRole(match: JobRoleMatch) {
    const nextMastered: Record<string, boolean> = {};
    for (const cid of customMasteredIds) {
      nextMastered[cid] = true;
    }
    setRoleMode("with_role");
    setSelectedRoleId(match.role_id);
    setRoleSearch("");
    setMasteredSkills(nextMastered);
    setError(null);
  }

  async function handleLogin(e?: React.FormEvent, customUser?: string) {
    if (e) e.preventDefault();
    const targetUser = customUser || username;
    const pass = customUser === "admin" ? "admin123" : customUser ? "password" : password;
    setLoading(true);
    setError(null);
    try {
      const res = await loginApi(targetUser, pass);
      const sessionData: UserSession = {
        ...res.user,
        session_token: res.session_token
      };
      localStorage.setItem("bpjs_elibrary_session", JSON.stringify(sessionData));
      try {
        if (rememberMe && !customUser) {
          localStorage.setItem("bpjs_remember_username", targetUser);
        } else if (!rememberMe) {
          localStorage.removeItem("bpjs_remember_username");
        }
      } catch {
        // Ignore storage error
      }
      onLogin(sessionData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal masuk. Periksa username dan password.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (roleMode === "with_role") {
      if (!activeRole) {
        setError("Daftar jabatan belum dimuat. Muat ulang halaman atau coba lagi.");
        return;
      }
    } else if (Object.keys(customSkillStates).length === 0) {
      setError("Pilih minimal 1 skill (Sudah Dikuasai atau Ingin Dipelajari) untuk mode Tanpa Jabatan.");
      return;
    }

    setLoading(true);
    try {
      const payload =
        roleMode === "with_role" && activeRole
          ? {
            name: regName.trim(),
            username: regUsername.trim().toLowerCase(),
            password: regPassword,
            job_role_id: activeRole.role_id,
            skills: activeRole.skills.map((s) => ({
              competency_id: s.competency_id,
              mastered: Boolean(masteredSkills[s.competency_id])
            }))
          }
          : {
            name: regName.trim(),
            username: regUsername.trim().toLowerCase(),
            password: regPassword,
            job_role_id: "CUSTOM_NO_ROLE",
            skills: Object.entries(customSkillStates).map(([cid, mode]) => ({
              competency_id: cid,
              mastered: mode === "mastered",
              required_level: 3
            }))
          };

      const res = await registerApi(payload);
      const sessionData: UserSession = {
        ...res.user,
        session_token: res.session_token
      };
      localStorage.setItem("bpjs_elibrary_session", JSON.stringify(sessionData));
      try {
        if (rememberMe) {
          localStorage.setItem("bpjs_remember_username", regUsername.trim().toLowerCase());
        }
      } catch {
        // Ignore storage error
      }
      onLogin(sessionData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pendaftaran gagal. Periksa kembali data Anda.");
    } finally {
      setLoading(false);
    }
  }

  const masteredCount = activeRole
    ? activeRole.skills.filter((s) => Boolean(masteredSkills[s.competency_id])).length
    : 0;
  const gapPreviewCount = activeRole ? activeRole.skills.length - masteredCount : 0;

  const customLearnCount = Object.values(customSkillStates).filter((v) => v === "learn").length;

  return (
    <div className="login-screen">
      <header className="login-portal-topbar">
        <div className="login-portal-topbar-brand">
          <BookOpen size={17} />
          <strong>e-Library BPJS Kesehatan</strong>
          <span className="login-jkn-pill">REPOSITORI RESMI JKN</span>
        </div>
      </header>
      <div className="login-shell login-split-shell">
        {/* LEFT PANEL: BRAND + DEMO ACCOUNTS */}
        <aside className="login-aside">
          <div className="login-brand">
            <div className="login-brand-icon">
              <BookOpen size={26} />
            </div>
            <div>
              <h1>e-Library</h1>
              <span className="login-subbrand">BPJS KESEHATAN · PUSTAKA KOMPETENSI</span>
            </div>
          </div>

          <p className="login-tagline">
            Portal kurasi literatur ilmiah, regulasi jaminan kesehatan, dan modul pengembangan kompetensi resmi BPJS Kesehatan.
          </p>

          <div className="login-aside-section">
            <div className="login-aside-head">
              <span className="login-aside-caption">AKSES CEPAT PENGGUNA</span>
              <span className="login-aside-hint">Klik profil demo</span>
            </div>
            <div className="demo-accounts-list">
              {PRESET_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  className="demo-account-item"
                  onClick={() => handleLogin(undefined, acc.username)}
                  disabled={loading}
                >
                  <div className="demo-acc-top">
                    <div className="demo-acc-user">
                      <div className="demo-acc-avatar">
                        <User size={15} />
                      </div>
                      <div>
                        <strong>{acc.name}</strong>
                        <span className="demo-acc-sub">{acc.role}</span>
                      </div>
                    </div>
                    <span className="demo-acc-badge">{acc.badge.split("·")[0].trim()}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="demo-admin-cta"
            onClick={() => handleLogin(undefined, "admin")}
            disabled={loading}
          >
            <div className="demo-acc-user">
              <div className="demo-acc-avatar admin">
                <ShieldCheck size={16} />
              </div>
              <div>
                <strong>Akses Super Admin</strong>
                <span className="demo-acc-sub">admin · Grafik SDM &amp; AI/RL</span>
              </div>
            </div>
            <ArrowRight size={16} />
          </button>
        </aside>

        {/* RIGHT PANEL: LOGIN & REGISTER FORM */}
        <div className="login-card">
          <div className="auth-tabs auth-tabs-underline" role="tablist" aria-label="Pilih mode masuk atau daftar">
            <button
              type="button"
              role="tab"
              aria-selected={authTab === "login"}
              className={`auth-tab-btn ${authTab === "login" ? "active" : ""}`}
              onClick={() => {
                setAuthTab("login");
                setError(null);
              }}
            >
              Masuk Akun
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authTab === "register"}
              className={`auth-tab-btn ${authTab === "register" ? "active" : ""}`}
              onClick={() => {
                setAuthTab("register");
                setError(null);
              }}
            >
              Daftar Pegawai Baru
            </button>
          </div>

          {authTab === "login" ? (
            <>
              <div className="login-card-header">
                <h2>Selamat Datang Kembali</h2>
                <p>Gunakan Username pegawai atau akun terdaftar Anda untuk mengakses e-Library.</p>
              </div>

              <form className="login-form" onSubmit={(e) => handleLogin(e)}>
                <div className="form-group">
                  <label htmlFor="login-username">
                    <User size={14} /> USERNAME PEGAWAI
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="user1–user4, admin, atau akun Anda"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="login-password">
                    <Lock size={14} /> KATA SANDI
                  </label>
                  <div className="password-input-wrap">
                    <input
                      id="login-password"
                      type={showPass ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password"
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    >
                      {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="login-form-extras">
                  <label className="login-remember-check">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span>Ingat saya di perangkat ini</span>
                  </label>
                  <button
                    type="button"
                    className="login-forgot-link"
                    onClick={() => setForgotHelp((v) => !v)}
                  >
                    Lupa Password?
                  </button>
                </div>

                {forgotHelp && (
                  <div className="login-help-box" role="note">
                    Password akun demo karyawan adalah <code>password</code>, sedangkan Super Admin SDM adalah <code>admin123</code>. Untuk akun karyawan baru yang lupa kata sandi, silakan hubungi administrator SDM unit kerja Anda.
                  </div>
                )}

                {error && <div className="login-error" role="alert">{error}</div>}

                <button type="submit" className="btn btn-gold login-submit-btn" disabled={loading}>
                  {loading ? "Memproses..." : "Masuk ke Portal"} <ArrowRight size={18} />
                </button>
              </form>

              <p className="login-switch-note">
                Belum memiliki kredensial e-Library?{" "}
                <button
                  type="button"
                  className="login-forgot-link"
                  onClick={() => {
                    setAuthTab("register");
                    setError(null);
                  }}
                >
                  Daftar Akun Baru
                </button>
              </p>
            </>
          ) : (
            <>
              <div className="login-card-header">
                <span className="eyebrow">PENDAFTARAN &amp; PEMETAAN KOMPETENSI</span>
                <h2>Buat Akun Baru</h2>
                <p>Pilih jabatan Anda dari matriks BPJS Kesehatan, atau daftar tanpa jabatan dengan memilih skill Anda sendiri.</p>
              </div>

              <form className="login-form" onSubmit={handleRegister}>
                <div className="register-grid-2">
                  <div className="form-group">
                    <label htmlFor="reg-name">
                      <User size={15} /> Nama Lengkap
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Contoh: Budi Santoso"
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="reg-username">
                      <UserPlus size={15} /> Username
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      required
                      minLength={3}
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value.replace(/\s+/g, "").toLowerCase())}
                      placeholder="contoh: budi.s"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="reg-password">
                    <Lock size={15} /> Password
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    minLength={4}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimal 4 karakter"
                  />
                </div>

                {/* PILIH MODE: DENGAN JABATAN VS TANPA JABATAN */}
                <div className="form-group">
                  <label>
                    <Compass size={15} /> Status Jabatan Saat Daftar
                  </label>
                  <div className="role-mode-switch">
                    <button
                      type="button"
                      className={`role-mode-btn ${roleMode === "with_role" ? "active" : ""}`}
                      onClick={() => {
                        setRoleMode("with_role");
                        setError(null);
                      }}
                    >
                      <Briefcase size={14} /> Punya Jabatan (490 Jabatan)
                    </button>
                    <button
                      type="button"
                      className={`role-mode-btn ${roleMode === "no_role" ? "active" : ""}`}
                      onClick={() => {
                        setRoleMode("no_role");
                        setError(null);
                      }}
                    >
                      <Sparkles size={14} /> Tanpa Jabatan (Pilih Skill)
                    </button>
                  </div>
                </div>

                {roleMode === "with_role" ? (
                  <>
                    <div className="form-group">
                      <label htmlFor="reg-role-search">
                        <Briefcase size={15} /> Jabatan BPJS Kesehatan ({jobRoles.length} Jabatan)
                      </label>
                      <div className="role-search-box">
                        <Search size={14} />
                        <input
                          id="reg-role-search"
                          type="text"
                          value={roleSearch}
                          onChange={(e) => handleRoleSearchChange(e.target.value)}
                          placeholder="Cari nama jabatan atau unit kerja (misal: Data Scientist, Manajemen Aset)..."
                        />
                      </div>
                      <select
                        id="reg-role-select"
                        aria-label="Pilih jabatan BPJS Kesehatan"
                        value={activeRole?.role_id || ""}
                        onChange={(e) => handleRoleChange(e.target.value)}
                        disabled={rolesLoading || filteredRoles.length === 0}
                      >
                        {rolesLoading ? (
                          <option value="">Memuat daftar jabatan...</option>
                        ) : filteredRoles.length === 0 ? (
                          <option value="">Jabatan tidak ditemukan untuk kata kunci tersebut</option>
                        ) : (
                          filteredRoles.map((r) => (
                            <option key={r.role_id} value={r.role_id}>
                              {r.display_label} ({r.skills.length} skill teknis)
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    {activeRole && (
                      <div className="skill-checklist-box">
                        <div className="skill-checklist-head">
                          <span>
                            <CheckSquare size={15} /> Skill Fungsional Teknis Jabatan Ini ({activeRole.skills.length})
                          </span>
                          <small>
                            Centang yang <strong>sudah dikuasai</strong>. Yang belum dicentang otomatis menjadi rekomendasi belajar.
                          </small>
                        </div>

                        {activeRole.skills.length === 0 ? (
                          <p className="skill-empty-note">
                            Jabatan <strong>{activeRole.jabatan}</strong> tidak memiliki syarat skill fungsional teknis khusus. Setelah daftar, sistem mengaktifkan rekomendasi pengayaan umum.
                          </p>
                        ) : (
                          <>
                            <div className="skill-checklist-items">
                              {activeRole.skills.map((skill) => {
                                const checked = Boolean(masteredSkills[skill.competency_id]);
                                return (
                                  <label
                                    key={skill.competency_id}
                                    className={`skill-check-item ${checked ? "checked" : ""}`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleSkill(skill.competency_id)}
                                    />
                                    <div className="skill-check-content">
                                      <div className="skill-check-top">
                                        <strong>{skill.competency_name}</strong>
                                        <span className="skill-target-badge">
                                          Target Level {skill.required_level}/5 · {skill.status_label.split(" ")[0]}
                                        </span>
                                      </div>
                                      <span className={`skill-gap-preview ${checked ? "ok" : "gap"}`}>
                                        {checked
                                          ? "✓ Sudah dikuasai (Gap 0)"
                                          : `○ Belum dikuasai → Jadi Gap ${skill.required_level}`}
                                      </span>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                            <div className="skill-checklist-summary">
                              <span>Dikuasai: <strong>{masteredCount}</strong></span>
                              <span>•</span>
                              <span>Menjadi Gap Belajar: <strong>{gapPreviewCount}</strong></span>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="skill-checklist-box">
                    <div className="skill-checklist-head">
                      <span>
                        <Sparkles size={15} /> Pilih Skill dari 67 Kompetensi Teknis
                      </span>
                      <small>
                        Tandai skill yang <strong>Sudah Dikuasai</strong> (untuk dicocokkan ke jabatan/upskilling) atau <strong>Ingin Dipelajari</strong> (langsung jadi Gap Belajar).
                      </small>
                    </div>

                    <div className="role-search-box">
                      <Search size={14} />
                      <input
                        id="reg-custom-skill-search"
                        type="text"
                        value={skillSearch}
                        onChange={(e) => setSkillSearch(e.target.value)}
                        placeholder="Cari skill (misal: Data Management, Procurement, Risk, Legal)..."
                      />
                    </div>

                    <div className="custom-skill-scroll">
                      {filteredCompetencies.map((comp) => {
                        const state = customSkillStates[comp.competency_id];
                        return (
                          <div key={comp.competency_id} className={`custom-skill-row ${state || ""}`}>
                            <div className="custom-skill-title">
                              <strong>{comp.competency_name}</strong>
                              <span>{comp.competency_id}</span>
                            </div>
                            <div className="custom-skill-actions">
                              <button
                                type="button"
                                className={`mini-pill-btn ${state === "mastered" ? "active-ok" : ""}`}
                                onClick={() => toggleCustomSkill(comp.competency_id, "mastered")}
                              >
                                ✓ Dikuasai
                              </button>
                              <button
                                type="button"
                                className={`mini-pill-btn ${state === "learn" ? "active-learn" : ""}`}
                                onClick={() => toggleCustomSkill(comp.competency_id, "learn")}
                              >
                                + Pelajari
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="skill-checklist-summary">
                      <span>Dikuasai: <strong>{customMasteredIds.length}</strong></span>
                      <span>•</span>
                      <span>Ingin Dipelajari: <strong>{customLearnCount}</strong></span>
                    </div>

                    {/* SKILL-TO-JOB MATCHING OTOMATIS */}
                    {jobMatches.length > 0 && (
                      <div className="job-matcher-box">
                        <div className="job-matcher-head">
                          <strong>Rekomendasi Jabatan Paling Cocok (dari skill yang Anda kuasai):</strong>
                        </div>
                        <div className="job-matcher-list">
                          {jobMatches.map((m) => (
                            <div key={m.role_id} className="job-match-item">
                              <div className="job-match-info">
                                <strong>{m.display_label}</strong>
                                <span className="job-match-meta">
                                  Cocok {m.match_pct}% ({m.matched_count}/{m.total_role_skills} skill)
                                  {m.missing_skills.length > 0
                                    ? ` · Kurang: ${m.missing_skills.map((s) => s.competency_name).join(", ")}`
                                    : " · Semua skill jabatan terpenuhi!"}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn-use-matched-role"
                                onClick={() => applyMatchedJobRole(m)}
                              >
                                Pakai Jabatan
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {error && <div className="login-error" role="alert">{error}</div>}

                <button
                  type="submit"
                  className="btn btn-gold login-submit-btn"
                  disabled={loading || (roleMode === "with_role" && !activeRole)}
                >
                  {loading
                    ? "Menyimpan Profil..."
                    : roleMode === "with_role"
                      ? "Daftar & Sesuaikan Jabatan"
                      : "Daftar & Sesuaikan Skill"} <ArrowRight size={18} />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
