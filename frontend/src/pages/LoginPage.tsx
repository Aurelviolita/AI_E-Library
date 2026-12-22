import {
  ArrowRight,
  Briefcase,
  CheckSquare,
  Compass,
  Eye,
  EyeOff,
  Lock,
  Search,
  SlidersHorizontal,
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
  type DevelopmentGoal,
  type JobRole,
  type JobRoleMatch,
  type UserSession
} from "../api";

export function LoginPage({ onLogin }: { onLogin: (session: UserSession) => void }) {
  const [authTab, setAuthTab] = useState<"login" | "register">("login");

  // State tab Masuk
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem("bpjs_remember_username") || "";
    } catch {
      return "";
    }
  });
  const [password, setPassword] = useState("");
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
  const [skillLevels, setSkillLevels] = useState<Record<string, string>>({});
  const [regGoal, setRegGoal] = useState<DevelopmentGoal>("promotion");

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
    setSkillLevels({});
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
      setSkillLevels({});
    }
  }

  function setSkillLevel(competencyId: string, levelValue: string) {
    setSkillLevels((prev) => ({
      ...prev,
      [competencyId]: levelValue,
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
    const nextLevels: Record<string, string> = {};
    const targetRole = jobRoles.find((r) => r.role_id === match.role_id);
    for (const cid of customMasteredIds) {
      const sk = targetRole?.skills.find((s) => s.competency_id === cid);
      nextLevels[cid] = String(sk?.required_level ?? 3);
    }
    setRoleMode("with_role");
    setSelectedRoleId(match.role_id);
    setRoleSearch("");
    setSkillLevels(nextLevels);
    setError(null);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const targetUser = username.trim();
    if (!targetUser || !password) {
      setError("Masukkan username dan kata sandi Anda terlebih dahulu.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await loginApi(targetUser, password);
      const sessionData: UserSession = {
        ...res.user,
        session_token: res.session_token
      };
      localStorage.setItem("bpjs_elibrary_session", JSON.stringify(sessionData));
      try {
        if (rememberMe) {
          localStorage.setItem("bpjs_remember_username", targetUser);
        } else {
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
            development_goal: regGoal,
            skills: activeRole.skills.map((s) => {
              const rawVal = skillLevels[s.competency_id] ?? "unassessed";
              const isUnassessed = rawVal === "unassessed";
              return {
                competency_id: s.competency_id,
                current_level: isUnassessed ? null : Number(rawVal),
                required_level: s.required_level,
                assessment_status: isUnassessed ? ("unassessed" as const) : ("assessed" as const),
              };
            })
          }
          : {
            name: regName.trim(),
            username: regUsername.trim().toLowerCase(),
            password: regPassword,
            job_role_id: "CUSTOM_NO_ROLE",
            development_goal: regGoal,
            skills: Object.entries(customSkillStates).map(([cid, mode]) => ({
              competency_id: cid,
              mastered: mode === "mastered",
              current_level: mode === "mastered" ? 3 : null,
              required_level: 3,
              assessment_status: mode === "mastered" ? ("assessed" as const) : ("unassessed" as const),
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
    ? activeRole.skills.filter((s) => {
        const val = skillLevels[s.competency_id];
        return val && val !== "unassessed" && Number(val) >= s.required_level;
      }).length
    : 0;
  const gapPreviewCount = activeRole
    ? activeRole.skills.filter((s) => {
        const val = skillLevels[s.competency_id];
        return val && val !== "unassessed" && Number(val) < s.required_level;
      }).length
    : 0;
  const unassessedPreviewCount = activeRole
    ? activeRole.skills.length - masteredCount - gapPreviewCount
    : 0;

  const customLearnCount = Object.values(customSkillStates).filter((v) => v === "learn").length;

  return (
    <div className="login-screen">
      <div className="login-shell login-split-shell">
        {/* LEFT PANEL: BRAND + OVERVIEW */}
        <aside className="login-aside">
          <div className="login-brand">
            <div className="login-brand-icon login-brand-logo" aria-hidden="true">
              <img src={`${import.meta.env.BASE_URL}logo.png?v=3`} alt="" />
            </div>
            <div>
              <h1>e-Library</h1>
              <span className="login-subbrand">PUSTAKA KOMPETENSI</span>
            </div>
          </div>

          <p className="login-tagline">
            Portal kurasi literatur ilmiah, regulasi kesehatan, dan modul pengembangan kompetensi.
          </p>

          <div className="login-editorial-showcase">
            <div className="login-library-art" aria-hidden="true">
              <svg
                viewBox="0 0 320 206"
                width="320"
                height="206"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                role="presentation"
              >
                {/* Arched library alcove backdrop */}
                <path
                  d="M44 186V96C44 46.294 84.294 12 160 12C235.706 12 276 46.294 276 96V186H44Z"
                  fill="#052E2B"
                  fillOpacity="0.62"
                />
                <path
                  d="M44 186V96C44 46.294 84.294 12 160 12C235.706 12 276 46.294 276 96V186"
                  stroke="#E7BF75"
                  strokeOpacity="0.32"
                  strokeWidth="1.25"
                />
                <path
                  d="M54 186V98C54 53.5 90.2 22 160 22C229.8 22 266 53.5 266 98V186"
                  stroke="#E7BF75"
                  strokeOpacity="0.16"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />

                {/* Upper curated bookshelf volumes */}
                <g>
                  {/* Book 1 - Deep Sage */}
                  <rect x="76" y="54" width="15" height="48" rx="2" fill="#186058" stroke="#2D8077" strokeWidth="0.75" />
                  <line x1="79" y1="63" x2="88" y2="63" stroke="#E7BF75" strokeOpacity="0.75" strokeWidth="1.2" />
                  <line x1="79" y1="93" x2="88" y2="93" stroke="#E7BF75" strokeOpacity="0.55" strokeWidth="1" />

                  {/* Book 2 - Parchment */}
                  <rect x="93" y="46" width="18" height="56" rx="2" fill="#F2E7D0" />
                  <rect x="96" y="54" width="12" height="4" rx="1" fill="#073D3A" fillOpacity="0.7" />
                  <line x1="97" y1="92" x2="107" y2="92" stroke="#B68E49" strokeWidth="1.2" />

                  {/* Book 3 - Terracotta */}
                  <rect x="113" y="58" width="14" height="44" rx="2" fill="#BD6342" />
                  <line x1="116" y1="66" x2="124" y2="66" stroke="#FAF5E7" strokeOpacity="0.7" strokeWidth="1.2" />
                  <line x1="116" y1="70" x2="124" y2="70" stroke="#FAF5E7" strokeOpacity="0.45" strokeWidth="1" />

                  {/* Book 4 - Brass Gold */}
                  <rect x="129" y="50" width="12" height="52" rx="2" fill="#E7BF75" />
                  <line x1="132" y1="60" x2="138" y2="60" stroke="#073D3A" strokeOpacity="0.75" strokeWidth="1.2" />
                  <line x1="132" y1="91" x2="138" y2="91" stroke="#073D3A" strokeOpacity="0.55" strokeWidth="1" />

                  {/* Book 5 - Leaning Emerald */}
                  <g transform="rotate(-10 151 102)">
                    <rect x="145" y="54" width="15" height="48" rx="2" fill="#1F756B" stroke="#459E94" strokeWidth="0.75" />
                    <line x1="148" y1="64" x2="157" y2="64" stroke="#FAF5E7" strokeOpacity="0.65" strokeWidth="1.2" />
                  </g>

                  {/* Book 6 - Dark Archival Teal */}
                  <rect x="172" y="44" width="17" height="58" rx="2" fill="#124F4A" stroke="#E7BF75" strokeOpacity="0.4" strokeWidth="0.8" />
                  <rect x="176" y="53" width="9" height="10" rx="1" fill="#E7BF75" fillOpacity="0.24" stroke="#E7BF75" strokeWidth="0.75" />
                  <line x1="176" y1="93" x2="185" y2="93" stroke="#E7BF75" strokeOpacity="0.7" strokeWidth="1.1" />

                  {/* Book 7 - Warm Cream */}
                  <rect x="191" y="56" width="13" height="46" rx="2" fill="#E6D9BE" />
                  <line x1="194" y1="64" x2="201" y2="64" stroke="#073D3A" strokeOpacity="0.65" strokeWidth="1.2" />

                  {/* Book 8 - Deep Rust */}
                  <rect x="206" y="51" width="16" height="51" rx="2" fill="#9A4E36" />
                  <line x1="209" y1="60" x2="219" y2="60" stroke="#E7BF75" strokeOpacity="0.8" strokeWidth="1.2" />
                  <line x1="209" y1="92" x2="219" y2="92" stroke="#E7BF75" strokeOpacity="0.6" strokeWidth="1" />

                  {/* Book 9 - Muted Teal */}
                  <rect x="224" y="61" width="15" height="41" rx="2" fill="#236E65" />
                  <line x1="227" y1="70" x2="236" y2="70" stroke="#FAF5E7" strokeOpacity="0.6" strokeWidth="1.1" />
                </g>

                {/* Upper shelf plank */}
                <rect x="64" y="102" width="192" height="5" rx="2.5" fill="#E7BF75" fillOpacity="0.82" />
                <rect x="64" y="107" width="192" height="3" rx="1.5" fill="#042220" fillOpacity="0.55" />

                {/* Side stacked reference folios on lower ledge */}
                <g opacity="0.88">
                  <rect x="62" y="159" width="44" height="10" rx="2" fill="#185D56" stroke="#2D7E75" strokeWidth="0.7" />
                  <rect x="67" y="149" width="36" height="9" rx="2" fill="#BD6342" />
                  <rect x="218" y="159" width="40" height="10" rx="2" fill="#185D56" stroke="#2D7E75" strokeWidth="0.7" />
                  <rect x="222" y="149" width="33" height="9" rx="2" fill="#E7BF75" fillOpacity="0.85" />
                </g>

                {/* Foreground Open Editorial Book */}
                <g>
                  {/* Hardcover back boards */}
                  <path
                    d="M99 135C119 131 142 132 160 140C178 132 201 131 221 135L225 170C202 166 178 168 160 175C142 168 118 166 95 170L99 135Z"
                    fill="#9A4E36"
                  />
                  {/* Left page */}
                  <path
                    d="M104 128C123 123 144 125 160 135V169C144 161 123 159 101 164L104 128Z"
                    fill="#FAF5E7"
                  />
                  {/* Right page */}
                  <path
                    d="M216 128C197 123 176 125 160 135V169C176 161 197 159 219 164L216 128Z"
                    fill="#EFE4CB"
                  />
                  {/* Center spine crease */}
                  <line x1="160" y1="135" x2="160" y2="169" stroke="#C9B996" strokeWidth="1.2" />

                  {/* Subtle printed lines on left page */}
                  <line x1="113" y1="137" x2="148" y2="139" stroke="#073D3A" strokeOpacity="0.32" strokeWidth="1.6" strokeLinecap="round" />
                  <line x1="112" y1="144" x2="149" y2="146" stroke="#073D3A" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" />
                  <line x1="111" y1="150" x2="144" y2="152" stroke="#073D3A" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" />
                  <line x1="111" y1="156" x2="139" y2="157" stroke="#073D3A" strokeOpacity="0.18" strokeWidth="1.4" strokeLinecap="round" />

                  {/* Subtle printed lines & mini chart bar on right page */}
                  <line x1="171" y1="139" x2="206" y2="137" stroke="#073D3A" strokeOpacity="0.32" strokeWidth="1.6" strokeLinecap="round" />
                  <line x1="171" y1="146" x2="207" y2="144" stroke="#073D3A" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" />
                  <line x1="171" y1="152" x2="202" y2="150" stroke="#073D3A" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" />
                  <rect x="171" y="156" width="24" height="3.2" rx="1.6" fill="#0F766E" fillOpacity="0.45" />

                  {/* Gold silk bookmark ribbon */}
                  <path d="M157 134H163V183L160 179L157 183V134Z" fill="#E7BF75" />
                </g>

                {/* Lower desk / shelf base rule */}
                <line x1="36" y1="186" x2="284" y2="186" stroke="#E7BF75" strokeOpacity="0.4" strokeWidth="1.25" strokeLinecap="round" />
                <polygon points="160,192 164,196 160,200 156,196" fill="#E7BF75" fillOpacity="0.7" />
              </svg>
            </div>

            <div className="login-editorial-copy">
              <span className="login-editorial-rule" aria-hidden="true" />
              <p className="login-editorial-motto">
                Satu ruang baca terkurasi untuk mendukung penguasaan kompetensi dan perjalanan karier Anda.
              </p>
              <p className="login-editorial-topics">
                Manajemen · Regulasi Kesehatan · Hukum · Keuangan · Teknologi Informasi
              </p>
            </div>
          </div>

          <p className="login-aside-footer">
            Masuk menggunakan akun pegawai terdaftar, atau buat akun baru pada tab pendaftaran untuk menyusun rencana bacaan sesuai jabatan Anda.
          </p>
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
                <p>Gunakan email akun terdaftar Anda untuk mengakses e-Library.</p>
              </div>

              <form className="login-form" onSubmit={(e) => handleLogin(e)}>
                <div className="form-group">
                  <label htmlFor="login-username">
                    <User size={14} /> EMAIL AKUN
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="nama.anda@gmail.com"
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
                    Jika Anda lupa kata sandi akun e-Library, silakan hubungi administrator SDM unit kerja Anda untuk pengaturan ulang akses.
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
                <p>Pilih jabatan Anda dari daftar jabatan, atau daftar tanpa jabatan dengan memilih skill Anda sendiri.</p>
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
                      placeholder="Nama lengkap Anda"
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="reg-username">
                      <UserPlus size={15} /> Email Akun
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      required
                      minLength={3}
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value.replace(/\s+/g, "").toLowerCase())}
                      placeholder="nama.anda@gmail.com"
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

                <div className="form-group">
                  <label htmlFor="reg-goal-select">
                    <Compass size={15} /> Tujuan Pengembangan Awal
                  </label>
                  <select
                    id="reg-goal-select"
                    value={regGoal}
                    onChange={(e) => setRegGoal(e.target.value as DevelopmentGoal)}
                  >
                    <option value="promotion">Kenaikan Jabatan</option>
                    <option value="enrichment">Pengayaan Kompetensi Jabatan Saat Ini</option>
                    <option value="mutation">Mutasi ke Jabatan Lain</option>
                  </select>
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
                      <Briefcase size={14} /> Punya Jabatan
                    </button>
                    <button
                      type="button"
                      className={`role-mode-btn ${roleMode === "no_role" ? "active" : ""}`}
                      onClick={() => {
                        setRoleMode("no_role");
                        setError(null);
                      }}
                    >
                      <SlidersHorizontal size={14} /> Tanpa Jabatan (Pilih Skill)
                    </button>
                  </div>
                </div>

                {roleMode === "with_role" ? (
                  <>
                    <div className="form-group">
                      <label htmlFor="reg-role-search">
                        <Briefcase size={15} /> Pilih Jabatan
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
                        aria-label="Pilih jabatan"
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
                            <CheckSquare size={15} /> Self-Assessment Kompetensi Jabatan ({activeRole.skills.length})
                          </span>
                          <small>
                            Pilih level aktual (1 sampai 5) atau biarkan <strong>Belum Diasesmen</strong> (tidak otomatis dianggap level 0).
                          </small>
                        </div>

                        {activeRole.skills.length === 0 ? (
                          <p className="skill-empty-note">
                            Jabatan <strong>{activeRole.jabatan}</strong> tidak memiliki syarat skill fungsional teknis khusus. Setelah daftar, sistem mengaktifkan rekomendasi pengayaan adaptif.
                          </p>
                        ) : (
                          <>
                            <div className="skill-checklist-items">
                              {activeRole.skills.map((skill) => {
                                const curVal = skillLevels[skill.competency_id] ?? "unassessed";
                                const isMet = curVal !== "unassessed" && Number(curVal) >= skill.required_level;
                                return (
                                  <div
                                    key={skill.competency_id}
                                    className={`skill-check-item skill-level-row ${isMet ? "checked" : ""}`}
                                  >
                                    <div className="skill-check-content">
                                      <div className="skill-check-top">
                                        <strong>{skill.competency_name}</strong>
                                        <span className="comp-id-sub">Target Level {skill.required_level}/5</span>
                                      </div>
                                    </div>
                                    <select
                                      aria-label={`Level aktual ${skill.competency_name}`}
                                      className="inline-level-select"
                                      value={curVal}
                                      onChange={(e) => setSkillLevel(skill.competency_id, e.target.value)}
                                    >
                                      <option value="unassessed">Belum Diasesmen</option>
                                      <option value="1">Level 1</option>
                                      <option value="2">Level 2</option>
                                      <option value="3">Level 3</option>
                                      <option value="4">Level 4</option>
                                      <option value="5">Level 5</option>
                                    </select>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="skill-checklist-summary">
                              <span>Terpenuhi: <strong>{masteredCount}</strong></span>
                              <span>·</span>
                              <span>Ada Gap: <strong>{gapPreviewCount}</strong></span>
                              <span>·</span>
                              <span>Belum Diasesmen: <strong>{unassessedPreviewCount}</strong></span>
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
                        <SlidersHorizontal size={15} /> Pilih Skill
                      </span>
                      <small>
                        Tandai skill yang <strong>Sudah Dikuasai</strong> (untuk dicocokkan ke jabatan/upskilling) atau <strong>Ingin Dipelajari</strong> (langsung masuk daftar belajar).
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
