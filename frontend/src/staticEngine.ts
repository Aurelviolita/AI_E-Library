import { catalogGroups, type CatalogGroup } from "./data/categories";
import { IS_SUPABASE_ENABLED, supabase } from "./lib/supabase";
import type {
  AdminOverviewResponse,
  BookAccess,
  CatalogSort,
  Competency,
  Health,
  JobRole,
  JobRoleMatch,
  RecommendationsResult,
  RegisterPayload,
  SimulationAssessment,
  SimulationBook,
  SimulationProfile,
  SimulationResult,
  UserSession,
} from "./api";

type StaticCatalogRow = {
  book_id: string;
  judul: string;
  author: string;
  tahun: string;
  kategori_buku: string;
  abstrak: string;
  source_url?: string | null;
};

type StaticAuthUser = Omit<UserSession, "session_token"> & {
  aliases?: string[];
  demo_pass: string;
};

type BootstrapData = {
  health: Health;
  competencies: Competency[];
  competency_keywords: Record<string, string[]>;
  auth_users: StaticAuthUser[];
  simulation_profiles: SimulationProfile[];
};

type RankingsData = {
  dense: Record<string, [string, number][]>;
  hybrid: Record<string, [string, number, number][]>;
};

type StoredRegisteredRecord = {
  auth: StaticAuthUser;
  profile: SimulationProfile;
};

type StoredRLFeedback = {
  timestamp: string;
  recommendation_id: string;
  algorithm: string;
  competency_id: string;
  competency_name: string;
  book_id: string;
  rating: number;
  reward: number;
  user_id: string;
};

const REGISTERED_USERS_KEY = "elibrary_static_registered_users_v1";
const RL_FEEDBACK_KEY = "elibrary_static_rl_feedback_v1";

const dataUrl = (file: string) => `${import.meta.env.BASE_URL}static-data/${file}`;

let bootstrapPromise: Promise<BootstrapData> | null = null;
let catalogPromise: Promise<StaticCatalogRow[]> | null = null;
let jobRolesPromise: Promise<JobRole[]> | null = null;
let rankingsPromise: Promise<RankingsData> | null = null;
let adminOverviewPromise: Promise<AdminOverviewResponse> | null = null;

async function fetchJson<T>(file: string): Promise<T> {
  const res = await fetch(dataUrl(file));
  if (!res.ok) throw new Error(`Gagal memuat data statis ${file}`);
  return res.json();
}

function loadBootstrap() {
  if (!bootstrapPromise) bootstrapPromise = fetchJson<BootstrapData>("bootstrap.json");
  return bootstrapPromise;
}

function loadCatalog() {
  if (!catalogPromise) catalogPromise = fetchJson<StaticCatalogRow[]>("catalog.json");
  return catalogPromise;
}

function loadJobRolesData() {
  if (!jobRolesPromise) jobRolesPromise = fetchJson<JobRole[]>("job_roles.json");
  return jobRolesPromise;
}

function loadRankings() {
  if (!rankingsPromise) rankingsPromise = fetchJson<RankingsData>("rankings.json");
  return rankingsPromise;
}

function loadAdminOverviewBase() {
  if (!adminOverviewPromise) adminOverviewPromise = fetchJson<AdminOverviewResponse>("admin_overview.json");
  return adminOverviewPromise;
}

function readRegisteredRecords(): StoredRegisteredRecord[] {
  try {
    const raw = localStorage.getItem(REGISTERED_USERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRegisteredRecords(records: StoredRegisteredRecord[]) {
  try {
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage errors
  }
}

function readRLFeedback(): StoredRLFeedback[] {
  try {
    const raw = localStorage.getItem(RL_FEEDBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRLFeedback(items: StoredRLFeedback[]) {
  try {
    localStorage.setItem(RL_FEEDBACK_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

type SupabaseUserRow = {
  id: string;
  username: string;
  name: string;
  auth_json: Omit<UserSession, "session_token">;
  profile_json: SimulationProfile;
  created_at: string;
};

type SupabaseRLRow = {
  id: number;
  user_id: string;
  competency_id: string;
  competency_name: string;
  book_id: string;
  book_title: string;
  rating: number;
  reward: number;
  created_at: string;
};

const BUILTIN_USER_IDS = new Set(["user_1", "user_2", "user_3", "user_4", "admin"]);

function upsertLocalRegisteredCache(auth: Omit<UserSession, "session_token">, profile: SimulationProfile) {
  const existing = readRegisteredRecords().filter((r) => r.profile.id !== profile.id);
  writeRegisteredRecords([{ auth: { ...auth, demo_pass: "" }, profile }, ...existing]);
}

async function fetchSupabaseRegisteredRecords(): Promise<StoredRegisteredRecord[]> {
  if (!IS_SUPABASE_ENABLED || !supabase) return [];
  const { data, error } = await supabase
    .from("elibrary_users")
    .select("id, username, name, auth_json, profile_json, created_at")
    .order("created_at", { ascending: false });
  if (error || !Array.isArray(data)) return [];
  return (data as SupabaseUserRow[]).map((row) => ({
    auth: { ...row.auth_json, demo_pass: "" },
    profile: row.profile_json,
  }));
}

async function fetchSupabaseProfileById(userId: string): Promise<SimulationProfile | null> {
  if (!IS_SUPABASE_ENABLED || !supabase) return null;
  const { data, error } = await supabase
    .from("elibrary_users")
    .select("auth_json, profile_json")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as Pick<SupabaseUserRow, "auth_json" | "profile_json">;
  if (row.auth_json && row.profile_json) {
    upsertLocalRegisteredCache(row.auth_json, row.profile_json);
    return row.profile_json;
  }
  return null;
}

async function fetchSupabaseRLFeedback(limit = 50): Promise<StoredRLFeedback[]> {
  if (!IS_SUPABASE_ENABLED || !supabase) return [];
  const { data, error } = await supabase
    .from("elibrary_rl_feedback")
    .select("id, user_id, competency_id, competency_name, book_id, book_title, rating, reward, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !Array.isArray(data)) return [];
  return (data as SupabaseRLRow[]).map((row) => ({
    timestamp: row.created_at,
    recommendation_id: `sb_${row.id}`,
    algorithm: "linucb",
    competency_id: row.competency_id,
    competency_name: row.competency_name,
    book_id: String(row.book_id),
    rating: Number(row.rating),
    reward: Number(row.reward),
    user_id: row.user_id,
  }));
}

export async function staticGetUserRLHistory(userId: string): Promise<
  {
    book_id: string;
    title: string;
    competency_id: string;
    competency_name: string;
    rating: number;
    reward: number;
    rated_at: string;
  }[]
> {
  if (!IS_SUPABASE_ENABLED || !supabase) return [];
  const { data, error } = await supabase
    .from("elibrary_rl_feedback")
    .select("book_id, book_title, competency_id, competency_name, rating, reward, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !Array.isArray(data)) return [];
  return (data as Omit<SupabaseRLRow, "id" | "user_id">[]).map((row) => ({
    book_id: String(row.book_id),
    title: row.book_title || String(row.book_id),
    competency_id: row.competency_id,
    competency_name: row.competency_name,
    rating: Number(row.rating),
    reward: Number(row.reward),
    rated_at: row.created_at,
  }));
}

function googleVolumeId(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.searchParams.get("id");
  } catch {
    return null;
  }
}

function makeBookMap(catalog: StaticCatalogRow[]): Map<string, StaticCatalogRow> {
  const m = new Map<string, StaticCatalogRow>();
  for (const row of catalog) m.set(String(row.book_id), row);
  return m;
}

function buildRankedForComp(
  cid: string,
  mode: "dense" | "hybrid",
  topK: number,
  rankings: RankingsData,
  bookMap: Map<string, StaticCatalogRow>,
  allowedCategories?: readonly string[],
): {
  book_id: string;
  judul: string;
  author: string;
  tahun: string;
  kategori: string;
  score: number;
  rrf_score?: number;
  source_url?: string | null;
}[] {
  const out: {
    book_id: string;
    judul: string;
    author: string;
    tahun: string;
    kategori: string;
    score: number;
    rrf_score?: number;
    source_url?: string | null;
  }[] = [];

  if (mode === "hybrid") {
    const list = rankings.hybrid[cid] || [];
    for (const [bid, denseScore, rrf] of list) {
      const row = bookMap.get(String(bid));
      if (!row) continue;
      if (allowedCategories && !allowedCategories.includes(row.kategori_buku)) continue;
      out.push({
        book_id: row.book_id,
        judul: row.judul,
        author: row.author,
        tahun: row.tahun,
        kategori: row.kategori_buku,
        score: denseScore,
        rrf_score: rrf,
        source_url: row.source_url ?? null,
      });
      if (out.length >= topK) break;
    }
  } else {
    const list = rankings.dense[cid] || [];
    for (const [bid, denseScore] of list) {
      const row = bookMap.get(String(bid));
      if (!row) continue;
      if (allowedCategories && !allowedCategories.includes(row.kategori_buku)) continue;
      out.push({
        book_id: row.book_id,
        judul: row.judul,
        author: row.author,
        tahun: row.tahun,
        kategori: row.kategori_buku,
        score: denseScore,
        source_url: row.source_url ?? null,
      });
      if (out.length >= topK) break;
    }
  }
  return out;
}

function mergeWeightedGaps(
  gaps: {
    competency_id: string;
    competency_name: string;
    current_level: number;
    required_level: number;
    gap: number;
    priority: number;
  }[],
  mode: "dense" | "hybrid",
  topK: number,
  rankings: RankingsData,
  bookMap: Map<string, StaticCatalogRow>,
): SimulationBook[] {
  if (!gaps.length) return [];
  const totalPriority = gaps.reduce((acc, g) => acc + Math.max(g.priority, 0.1), 0) || 1;
  const bestByBook = new Map<string, SimulationBook>();

  for (const g of gaps) {
    const weight = Math.max(g.priority, 0.1) / totalPriority;
    const fetched = buildRankedForComp(g.competency_id, mode, Math.max(topK + 6, 16), rankings, bookMap);
    for (const b of fetched) {
      const baseScore = mode === "hybrid" ? (b.rrf_score ?? b.score) : b.score;
      const personalized = Number((baseScore * (0.65 + 0.35 * weight)).toFixed(5));
      const existing = bestByBook.get(b.book_id);
      if (!existing || personalized > existing.personalized_score) {
        const vol = googleVolumeId(b.source_url);
        bestByBook.set(b.book_id, {
          book_id: b.book_id,
          judul: b.judul,
          author: b.author,
          tahun: b.tahun,
          kategori: b.kategori,
          target_competency_id: g.competency_id,
          target_competency_name: g.competency_name,
          reason: `Rekomendasi prioritas untuk kompetensi ${g.competency_name}: aktual ${g.current_level} menuju ${g.required_level}.`,
          personalized_score: personalized,
          score: b.score,
          raw_score: b.score,
          rrf_score: b.rrf_score ?? null,
          score_label: mode === "hybrid" ? "Skor Kesesuaian Gabungan" : "Skor Kesesuaian Makna",
          retrieval_mode: mode,
          rank: 1,
          source_url: b.source_url ?? null,
          google_id: vol,
          embed_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover&output=embed` : null,
          reader_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover` : null,
        });
      }
    }
  }

  return Array.from(bestByBook.values())
    .sort((a, b) => b.personalized_score - a.personalized_score || (b.raw_score ?? 0) - (a.raw_score ?? 0))
    .slice(0, topK)
    .map((b, idx) => ({ ...b, rank: idx + 1 }));
}

export async function staticGetHealth(): Promise<Health> {
  const boot = await loadBootstrap();
  return boot.health;
}

export async function staticGetCompetencies(): Promise<{ competencies: Competency[] }> {
  const boot = await loadBootstrap();
  return { competencies: boot.competencies };
}

export async function staticGetJobRoles(): Promise<{ status: string; total_roles: number; roles: JobRole[] }> {
  const roles = await loadJobRolesData();
  return { status: "success", total_roles: roles.length, roles };
}

export async function staticSearchCatalog(
  term: string,
  category: CatalogGroup | "Semua",
  offset: number,
  sort: CatalogSort,
  pageSize: number,
) {
  let rows = [...(await loadCatalog())];
  const q = term.trim().toLowerCase();
  if (q) {
    rows = rows.filter(
      (r) => r.judul.toLowerCase().includes(q) || r.author.toLowerCase().includes(q),
    );
  }
  if (category !== "Semua") {
    const allowed = new Set<string>(catalogGroups[category]);
    rows = rows.filter((r) => allowed.has(r.kategori_buku));
  }
  if (sort === "newest") {
    rows.sort((a, b) => (Number(b.tahun) || 0) - (Number(a.tahun) || 0));
  } else if (sort === "oldest") {
    rows.sort((a, b) => (Number(a.tahun) || 9999) - (Number(b.tahun) || 9999));
  } else if (sort === "title") {
    rows.sort((a, b) => a.judul.trim().localeCompare(b.judul.trim(), "id"));
  }
  return {
    total_matched: rows.length,
    books: rows.slice(offset, offset + pageSize),
  };
}

export async function staticGetBookDetail(id: string) {
  const catalog = await loadCatalog();
  const match = catalog.find((r) => String(r.book_id) === String(id));
  if (!match) throw new Error("Buku tidak ditemukan");
  return {
    book_id: match.book_id,
    abstrak: match.abstrak || "",
    source_url: match.source_url ?? null,
  };
}

export async function staticGetBookAccess(id: string): Promise<BookAccess> {
  const catalog = await loadCatalog();
  const match = catalog.find((r) => String(r.book_id) === String(id));
  const sourceUrl = match?.source_url ?? null;
  return {
    book_id: id,
    source_url: sourceUrl,
    preview_url: sourceUrl,
    web_reader_url: null,
    viewability: sourceUrl ? "PARTIAL" : "UNKNOWN",
    is_full_readable: false,
    verification: sourceUrl ? "catalog_link" : "unavailable",
  };
}

export async function staticGetRecommendations(
  competencyId: string,
  category: CatalogGroup | "",
): Promise<RecommendationsResult> {
  const [boot, catalog, rankings] = await Promise.all([loadBootstrap(), loadCatalog(), loadRankings()]);
  const bookMap = makeBookMap(catalog);
  const comp = boot.competencies.find((c) => c.competency_id === competencyId);
  const allowed = category ? catalogGroups[category] : undefined;
  const items = buildRankedForComp(competencyId, "dense", 20, rankings, bookMap, allowed);
  return {
    competency_id: competencyId,
    competency_name: comp?.competency_name || competencyId,
    books: items.map((b, idx) => ({
      rank: idx + 1,
      book_id: b.book_id,
      judul: b.judul,
      author: b.author,
      tahun: b.tahun,
      kategori: b.kategori,
      score: b.score,
      model: "bge_m3_precomputed",
      is_fallback: false,
    })),
  };
}

export async function staticMapBook(title: string, abstractText: string) {
  const boot = await loadBootstrap();
  const text = `${title} ${abstractText}`.toLowerCase();
  const tokens = new Set((text.match(/[a-z0-9]{3,}/g) || []));

  const scored = boot.competencies
    .map((c) => {
      const kws = boot.competency_keywords[c.competency_id] || [];
      let hits = 0;
      for (const kw of kws) {
        if (tokens.has(kw) || text.includes(kw)) hits += kw.length >= 6 ? 1.4 : 1.0;
      }
      const nameWords = c.competency_name.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
      for (const nw of nameWords) {
        if (text.includes(nw)) hits += 2.2;
      }
      const norm = kws.length ? hits / (Math.sqrt(kws.length) * 3.2) : 0;
      const score = Number(Math.min(0.92, Math.max(0.28, 0.32 + norm)).toFixed(4));
      return {
        competency_id: c.competency_id,
        competency_name: c.competency_name,
        score,
        model: "bge_m3_static_index",
        is_fallback: false,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return { query_title: title, recommendations: scored };
}

export async function staticLogin(username: string, password: string) {
  const boot = await loadBootstrap();
  const u = username.trim().toLowerCase();

  let found = boot.auth_users.find(
    (cand) =>
      cand.username.toLowerCase() === u ||
      cand.id.toLowerCase() === u ||
      cand.name.toLowerCase() === u ||
      (cand.aliases || []).some((a) => a.toLowerCase() === u),
  );

  if (found) {
    if ((password || "") !== found.demo_pass) {
      throw new Error("Password salah. Periksa kembali username dan password Anda.");
    }
    const { demo_pass: _p, aliases: _a, ...clean } = found;
    return {
      status: "success",
      session_token: `session-${clean.id}`,
      user: clean,
    };
  }

  if (IS_SUPABASE_ENABLED && supabase) {
    const { data, error } = await supabase.rpc("login_elibrary_user", {
      p_username: u,
      p_password: password || "",
    });
    if (error) {
      throw new Error("Gagal terhubung ke server autentikasi Supabase. Coba lagi.");
    }
    const res = data as {
      status?: string;
      auth_json?: Omit<UserSession, "session_token">;
      profile_json?: SimulationProfile;
    } | null;

    if (res?.status === "ok" && res.auth_json) {
      if (res.profile_json) {
        upsertLocalRegisteredCache(res.auth_json, res.profile_json);
      }
      return {
        status: "success",
        session_token: `session-${res.auth_json.id}`,
        user: res.auth_json,
      };
    }
    if (res?.status === "invalid_password") {
      throw new Error("Password salah. Periksa kembali username dan password Anda.");
    }
  }

  const reg = readRegisteredRecords().find((r) => r.auth.username.toLowerCase() === u && r.auth.demo_pass);
  if (reg) {
    if ((password || "") !== reg.auth.demo_pass) {
      throw new Error("Password salah. Periksa kembali username dan password Anda.");
    }
    const { demo_pass: _p, aliases: _a, ...clean } = reg.auth;
    return {
      status: "success",
      session_token: `session-${clean.id}`,
      user: clean,
    };
  }

  throw new Error("Akun tidak ditemukan. Periksa kembali email/username Anda atau daftar akun pegawai baru.");
}

export async function staticRegister(payload: RegisterPayload) {
  const [boot, roles] = await Promise.all([loadBootstrap(), loadJobRolesData()]);
  const uname = payload.username.trim().toLowerCase();
  const reserved = new Set<string>();
  for (const u of boot.auth_users) {
    reserved.add(u.username.toLowerCase());
    for (const a of u.aliases || []) reserved.add(a.toLowerCase());
  }
  const existing = readRegisteredRecords();
  if (!IS_SUPABASE_ENABLED) {
    for (const r of existing) reserved.add(r.auth.username.toLowerCase());
  }
  if (reserved.has(uname)) {
    throw new Error(`Username '${uname}' sudah terdaftar. Gunakan username lain.`);
  }

  const compMap = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));
  const isCustom = payload.job_role_id === "CUSTOM_NO_ROLE";
  const role = isCustom ? null : roles.find((r) => r.role_id === payload.job_role_id);
  if (!isCustom && !role) throw new Error("Jabatan tidak ditemukan.");

  const assessments: SimulationAssessment[] = [];
  if (role) {
    const selMap = new Map(payload.skills.map((s) => [s.competency_id, s]));
    for (const sk of role.skills) {
      const sel = selMap.get(sk.competency_id);
      const req = sk.required_level;
      const cur = sel?.current_level ?? (sel?.mastered ? req : 0);
      const gap = Math.max(req - cur, 0);
      assessments.push({
        competency_id: sk.competency_id,
        competency_name: sk.competency_name,
        current_level: cur,
        required_level: req,
        importance: sk.importance || 4,
        gap,
        priority_label: gap > 0 ? `Kurang ${gap}` : "Sudah Terpenuhi",
        notes: gap > 0 ? `Aktual ${cur} menuju ${req}.` : "Sudah terpenuhi.",
      });
    }
  } else {
    for (const sel of payload.skills) {
      const req = sel.required_level ?? 3;
      const cur = sel.current_level ?? (sel.mastered ? req : 0);
      const gap = Math.max(req - cur, 0);
      assessments.push({
        competency_id: sel.competency_id,
        competency_name: compMap.get(sel.competency_id) || sel.competency_id,
        current_level: cur,
        required_level: req,
        importance: 4,
        gap,
        priority_label: gap > 0 ? `Kurang ${gap}` : "Sudah Terpenuhi",
        notes: gap > 0 ? `Aktual ${cur} menuju ${req}.` : "Sudah terpenuhi.",
      });
    }
  }

  const gapCount = assessments.filter((a) => a.gap > 0).length;
  const scenarioType: "single_gap" | "multi_gap" | "zero_gap" =
    gapCount === 0 ? "zero_gap" : gapCount === 1 ? "single_gap" : "multi_gap";
  const uid = `reg_${Date.now().toString(36)}`;
  const roleName = role ? role.jabatan : "Tanpa Jabatan (Pengembangan Mandiri)";

  const profile: SimulationProfile = {
    id: uid,
    name: payload.name.trim(),
    job_role_id: payload.job_role_id,
    current_role: roleName,
    target_role: `Standar ${roleName}`,
    scenario_type: scenarioType,
    scenario_badge: gapCount === 0 ? "Terpenuhi · Pengayaan" : `${gapCount} Perlu Belajar`,
    scenario_title: roleName,
    narrative: `Profil kompetensi untuk ${payload.name.trim()} (${roleName}).`,
    top_gap_summary: gapCount > 0 ? `${gapCount} kompetensi perlu ditingkatkan.` : "Seluruh kompetensi terpenuhi.",
    assessments,
    upskilling_tracks: assessments.slice(0, 3).map((a) => ({
      competency_id: a.competency_id,
      competency_name: a.competency_name,
      group: "Pengayaan Inti",
      quota: 4,
      topic: a.competency_name,
      description: `Pendalaman ${a.competency_name}.`,
    })),
  };

  const cleanAuth: Omit<UserSession, "session_token"> = {
    id: uid,
    username: uname,
    name: payload.name.trim(),
    role: "user",
    current_role: roleName,
    target_role: profile.target_role,
    scenario_type: scenarioType,
    scenario_badge: profile.scenario_badge,
    top_gap_summary: profile.top_gap_summary,
    job_role_id: payload.job_role_id,
    unit_kerja: role?.unit_kerja || "Mandiri",
  };

  if (IS_SUPABASE_ENABLED && supabase) {
    const { error } = await supabase.rpc("register_elibrary_user", {
      p_id: uid,
      p_username: uname,
      p_name: payload.name.trim(),
      p_password: payload.password,
      p_auth_json: cleanAuth,
      p_profile_json: profile,
    });
    if (error) {
      const msg = (error.message || "").toLowerCase();
      if (error.code === "23505" || msg.includes("duplicate") || msg.includes("unique")) {
        throw new Error(`Username '${uname}' sudah terdaftar. Gunakan username lain.`);
      }
      throw new Error(error.message || "Gagal menyimpan akun ke database Supabase.");
    }
    upsertLocalRegisteredCache(cleanAuth, profile);
    return {
      status: "success",
      session_token: `session-${uid}`,
      user: cleanAuth,
      profile,
    };
  }

  const authUser: StaticAuthUser = {
    ...cleanAuth,
    demo_pass: payload.password,
  };

  writeRegisteredRecords([...existing, { auth: authUser, profile }]);
  return {
    status: "success",
    session_token: `session-${uid}`,
    user: cleanAuth,
    profile,
  };
}

export async function staticMatchJobRoles(skillIds: string[], topK: number): Promise<{ status: string; total_matched: number; matches: JobRoleMatch[] }> {
  const roles = await loadJobRolesData();
  const have = new Set(skillIds);
  const matches: JobRoleMatch[] = roles
    .filter((r) => r.skills.length > 0)
    .map((r) => {
      const matched = r.skills.filter((s) => have.has(s.competency_id));
      const missing = r.skills.filter((s) => !have.has(s.competency_id));
      const pct = Math.round((matched.length / r.skills.length) * 100);
      return {
        role_id: r.role_id,
        jabatan: r.jabatan,
        display_label: r.display_label,
        unit_kerja: r.unit_kerja,
        direktorat: r.direktorat,
        match_pct: pct,
        matched_count: matched.length,
        total_role_skills: r.skills.length,
        matched_skills: matched.map((s) => s.competency_name),
        missing_skills: missing.map((s) => ({
          competency_id: s.competency_id,
          competency_name: s.competency_name,
          required_level: s.required_level,
        })),
      };
    })
    .filter((m) => m.matched_count > 0)
    .sort((a, b) => b.match_pct - a.match_pct || b.matched_count - a.matched_count)
    .slice(0, topK);

  return { status: "success", total_matched: matches.length, matches };
}

export async function staticGetSimulationProfiles() {
  const boot = await loadBootstrap();
  return { status: "success", profiles: boot.simulation_profiles };
}

export async function staticGetSimulationRecommendation(
  userId: string,
  mode: "dense" | "hybrid" = "dense",
  topK: number = 10,
  targetRoleId?: string,
): Promise<SimulationResult> {
  const [boot, catalog, rankings, roles] = await Promise.all([
    loadBootstrap(),
    loadCatalog(),
    loadRankings(),
    loadJobRolesData(),
  ]);
  const bookMap = makeBookMap(catalog);
  const compNames = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));

  let profile =
    boot.simulation_profiles.find((p) => p.id === userId) ||
    readRegisteredRecords().find((r) => r.profile.id === userId)?.profile;
  if (!profile && IS_SUPABASE_ENABLED) {
    profile = (await fetchSupabaseProfileById(userId)) || undefined;
  }
  if (!profile) throw new Error(`Profil simulasi tidak ditemukan: ${userId}`);

  const careerMode = profile.career_mode;

  // Scenario 4: Cross-role Level 5
  if (careerMode === "cross_role") {
    const chosenId = (targetRoleId || profile.default_target_role_id || "ROLE_173").trim();
    const targetRole =
      roles.find((r) => r.role_id === chosenId) ||
      roles.find((r) => r.role_id === profile.default_target_role_id) ||
      roles.find((r) => r.skills.length > 0)!;

    const currentLevels = new Map(profile.assessments.map((a) => [a.competency_id, a.current_level]));
    const targetAssessments: SimulationAssessment[] = targetRole.skills
      .map((s) => {
        const cur = currentLevels.get(s.competency_id) ?? 0;
        const gap = Math.max(s.required_level - cur, 0);
        return {
          competency_id: s.competency_id,
          competency_name: s.competency_name || compNames.get(s.competency_id) || s.competency_id,
          current_level: cur,
          required_level: s.required_level,
          importance: s.importance || 5,
          gap,
          priority_label: gap > 0 ? `Kurang ${gap}` : "Sudah Terpenuhi",
          notes: gap > 0 ? `Kompetensi lintas bidang untuk ${targetRole.jabatan}.` : "Sudah terpenuhi.",
        };
      })
      .sort((a, b) => b.gap - a.gap || b.required_level - a.required_level);

    const gaps = targetAssessments
      .filter((a) => a.gap > 0)
      .map((a) => ({
        competency_id: a.competency_id,
        competency_name: a.competency_name,
        current_level: a.current_level,
        required_level: a.required_level,
        gap: a.gap,
        priority: Number(((a.gap / 5) * a.importance).toFixed(2)),
      }));

    const books = gaps.length
      ? mergeWeightedGaps(gaps, mode, topK, rankings, bookMap)
      : mergeWeightedGaps(
          targetAssessments.map((a) => ({
            competency_id: a.competency_id,
            competency_name: a.competency_name,
            current_level: a.current_level,
            required_level: a.required_level,
            gap: 1,
            priority: 1,
          })),
          mode,
          topK,
          rankings,
          bookMap,
        );

    const maxGap = Math.max(0, ...targetAssessments.map((a) => a.gap));
    const maxReq = Math.max(5, ...targetAssessments.map((a) => a.required_level));
    const profileCopy: SimulationProfile = {
      ...profile,
      target_role: targetRole.jabatan,
      target_role_id: targetRole.role_id,
      career_roadmap: [
        {
          step: 1,
          role_id: profile.job_role_id || "ROLE_327",
          jabatan: profile.current_role,
          pangkat: "Asisten Deputi",
          level_summary: "Aktual: 4 (Terpenuhi)",
          connector_label: maxGap > 0 ? `Target Level ${maxReq}` : "Terpenuhi",
          is_current: true,
          is_target: false,
        },
        {
          step: 2,
          role_id: targetRole.role_id,
          jabatan: targetRole.jabatan,
          pangkat: targetRole.pangkat || "General Manager",
          level_summary: gaps.length ? `Naik ke ${maxReq}` : "Terpenuhi",
          is_current: false,
          is_target: true,
        },
      ],
    };

    return {
      status: "success",
      profile: profileCopy,
      scenario_type: "zero_gap",
      career_mode: "cross_role",
      is_upskilling: false,
      retrieval_mode: mode,
      gap_count: gaps.length,
      focus_gap_level: null,
      recommendation_focus_note: profileCopy.recommendation_focus_note,
      top_gap_summary: profileCopy.top_gap_summary,
      target_role_detail: {
        role_id: targetRole.role_id,
        jabatan: targetRole.jabatan,
        pangkat: targetRole.pangkat,
        unit_kerja: targetRole.unit_kerja,
        direktorat: targetRole.direktorat,
      },
      target_assessments: targetAssessments,
      gaps,
      books,
      summary_note: `Menampilkan ${books.length} buku prioritas menuju ${targetRole.jabatan}.`,
    };
  }

  // Scenario 1 & 2 (and registered accounts with gaps)
  if (profile.scenario_type === "single_gap" || profile.scenario_type === "multi_gap") {
    const gaps = profile.assessments
      .filter((a) => a.gap > 0)
      .map((a) => ({
        competency_id: a.competency_id,
        competency_name: a.competency_name,
        current_level: a.current_level,
        required_level: a.required_level,
        gap: a.gap,
        priority: Number(((a.gap / 5) * a.importance).toFixed(2)),
      }))
      .sort((a, b) => b.priority - a.priority || b.gap - a.gap);

    const focusGap = profile.focus_gap_level;
    const bookGaps =
      focusGap !== null && focusGap !== undefined
        ? gaps.filter((g) => g.gap === focusGap)
        : gaps;
    const books = mergeWeightedGaps(bookGaps.length ? bookGaps : gaps, mode, topK, rankings, bookMap);

    return {
      status: "success",
      profile,
      scenario_type: profile.scenario_type,
      career_mode: careerMode || (profile.scenario_type === "multi_gap" ? "full_roadmap" : "single_step"),
      is_upskilling: false,
      retrieval_mode: mode,
      gap_count: gaps.length,
      focus_gap_level: focusGap ?? null,
      recommendation_focus_note: profile.recommendation_focus_note,
      top_gap_summary: profile.top_gap_summary,
      gaps,
      books,
      summary_note: `Menampilkan ${books.length} buku prioritas.`,
    };
  }

  // Scenario 3: Enrichment Option B (6 Core + 4 Strategic = 10 books)
  const tracks = profile.upskilling_tracks || [];
  const selected: SimulationBook[] = [];
  const seen = new Set<string>();
  const overflow: SimulationBook[] = [];

  for (const track of tracks) {
    const quota = track.quota ?? 2;
    const fetched = buildRankedForComp(track.competency_id, mode, Math.max(quota + 6, 10), rankings, bookMap);
    let taken = 0;
    for (const b of fetched) {
      if (seen.has(b.book_id)) continue;
      const vol = googleVolumeId(b.source_url);
      const rec: SimulationBook = {
        book_id: b.book_id,
        judul: b.judul,
        author: b.author,
        tahun: b.tahun,
        kategori: b.kategori,
        target_competency_id: track.competency_id,
        target_competency_name: track.competency_name,
        enrichment_group: track.group || "Pengayaan Inti",
        topic_label: track.topic,
        reason: `${track.group || "Pengayaan Inti"}: ${track.description || track.topic}`,
        personalized_score: b.score,
        score: b.score,
        raw_score: b.score,
        rrf_score: b.rrf_score ?? null,
        retrieval_mode: mode,
        rank: 1,
        source_url: b.source_url ?? null,
        google_id: vol,
        embed_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover&output=embed` : null,
        reader_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover` : null,
      };
      if (taken < quota && selected.length < topK) {
        seen.add(b.book_id);
        selected.push(rec);
        taken += 1;
      } else {
        overflow.push(rec);
      }
    }
  }
  for (const rec of overflow) {
    if (selected.length >= topK) break;
    if (!seen.has(String(rec.book_id))) {
      seen.add(String(rec.book_id));
      selected.push(rec);
    }
  }

  return {
    status: "success",
    profile,
    scenario_type: "zero_gap",
    career_mode: careerMode || "enrichment",
    is_upskilling: true,
    retrieval_mode: mode,
    gap_count: 0,
    focus_gap_level: null,
    recommendation_focus_note: profile.recommendation_focus_note,
    top_gap_summary: profile.top_gap_summary,
    gaps: profile.assessments.map((a) => ({
      competency_id: a.competency_id,
      competency_name: a.competency_name,
      current_level: a.current_level,
      required_level: a.required_level,
      gap: 0,
      priority: 0,
    })),
    books: selected.slice(0, topK).map((b, idx) => ({ ...b, rank: idx + 1 })),
    summary_note: "Seluruh kompetensi terpenuhi.",
  };
}

export async function staticPersonalizedLearning(payload: {
  assessments: { competency_id: string; current_level: number; required_level: number; importance: number }[];
  top_k: number;
  retrieval_mode: "dense" | "hybrid";
}) {
  const [boot, catalog, rankings] = await Promise.all([loadBootstrap(), loadCatalog(), loadRankings()]);
  const bookMap = makeBookMap(catalog);
  const compNames = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));

  const gaps = payload.assessments
    .map((a) => {
      const gap = Math.max(a.required_level - a.current_level, 0);
      return {
        competency_id: a.competency_id,
        competency_name: compNames.get(a.competency_id) || a.competency_id,
        current_level: a.current_level,
        required_level: a.required_level,
        gap,
        priority: Number(((gap / 5) * (a.importance || 3)).toFixed(2)),
      };
    })
    .filter((g) => g.gap > 0)
    .sort((a, b) => b.priority - a.priority || b.gap - a.gap);

  const books = mergeWeightedGaps(gaps, payload.retrieval_mode, payload.top_k, rankings, bookMap);
  return { gap_count: gaps.length, gaps, books };
}

export async function staticRateBookRL(payload: {
  competency_id: string;
  book_id: string;
  rating: number;
  user_id?: string;
  algorithm?: string;
}) {
  const [boot, catalog] = await Promise.all([loadBootstrap(), loadCatalog()]);
  const compName =
    boot.competencies.find((c) => c.competency_id === payload.competency_id)?.competency_name ||
    payload.competency_id;
  const bookTitle =
    catalog.find((b) => String(b.book_id) === String(payload.book_id))?.judul || String(payload.book_id);
  const userId = payload.user_id || "anon";
  const reward = Number(((payload.rating - 1) / 4).toFixed(2));

  if (IS_SUPABASE_ENABLED && supabase) {
    const { data: existingRows } = await supabase
      .from("elibrary_rl_feedback")
      .select("id")
      .eq("user_id", userId)
      .eq("book_id", String(payload.book_id))
      .eq("competency_id", payload.competency_id)
      .limit(1);
    if (existingRows && existingRows.length > 0) {
      throw new Error("Rating untuk buku dan kompetensi ini sudah tercatat.");
    }
    const { error } = await supabase.from("elibrary_rl_feedback").insert({
      user_id: userId,
      competency_id: payload.competency_id,
      competency_name: compName,
      book_id: String(payload.book_id),
      book_title: bookTitle,
      rating: payload.rating,
      reward,
    });
    if (error) {
      throw new Error("Gagal menyimpan rating ke Supabase. Coba lagi.");
    }
  } else {
    const existing = readRLFeedback();
    const dup = existing.some(
      (e) =>
        e.user_id === userId &&
        String(e.book_id) === String(payload.book_id) &&
        e.competency_id === payload.competency_id,
    );
    if (dup) {
      throw new Error("Rating untuk buku dan kompetensi ini sudah tercatat.");
    }
  }

  const existingLocal = readRLFeedback();
  const next: StoredRLFeedback[] = [
    {
      timestamp: new Date().toISOString(),
      recommendation_id: `static_${Date.now().toString(36)}`,
      algorithm: payload.algorithm || "linucb",
      competency_id: payload.competency_id,
      competency_name: compName,
      book_id: String(payload.book_id),
      rating: payload.rating,
      reward,
      user_id: userId,
    },
    ...existingLocal,
  ];
  writeRLFeedback(next.slice(0, 100));
  return {
    status: "success",
    message: "Rating tersimpan.",
    reward,
    total_feedback_events: next.length,
  };
}

export async function staticGetAdminOverview(): Promise<AdminOverviewResponse> {
  const [base, sbRegs, sbRl] = await Promise.all([
    loadAdminOverviewBase(),
    fetchSupabaseRegisteredRecords(),
    fetchSupabaseRLFeedback(50),
  ]);
  const regs = IS_SUPABASE_ENABLED ? sbRegs : readRegisteredRecords();
  const rlEvents = IS_SUPABASE_ENABLED ? sbRl : readRLFeedback();

  const baseIds = new Set(base.users.map((u) => u.id));
  const extraUsers = regs
    .filter(({ auth, profile }) => {
      const uid = profile?.id || auth?.id;
      if (!uid || baseIds.has(uid) || BUILTIN_USER_IDS.has(uid) || auth?.role === "admin") {
        return false;
      }
      return true;
    })
    .map(({ auth, profile }) => ({
      id: profile.id,
      username: auth.username,
      name: profile.name,
      source: "Registrasi Baru",
      can_delete: true,
      current_role: profile.current_role,
      scenario_type: profile.scenario_type,
      scenario_badge: profile.scenario_badge,
      gap_count: profile.assessments.filter((a) => a.gap > 0).length,
      mastered_count: profile.assessments.filter((a) => a.gap <= 0).length,
      top_gap_summary: profile.top_gap_summary || "",
      assessments: profile.assessments,
    }));

  const combinedUsers = [...base.users, ...extraUsers];
  const combinedFeedback = [...rlEvents, ...base.rl_recent_feedback].slice(0, 25);

  const scenCounts: Record<string, number> = { single_gap: 0, multi_gap: 0, zero_gap: 0 };
  let totalActiveGaps = 0;
  for (const u of combinedUsers) {
    if (u.scenario_type in scenCounts) scenCounts[u.scenario_type] += 1;
    totalActiveGaps += u.gap_count;
  }

  return {
    ...base,
    kpis: {
      ...base.kpis,
      total_users: combinedUsers.length,
      registered_users: extraUsers.length,
      total_active_gaps: totalActiveGaps,
      total_rl_feedback: base.kpis.total_rl_feedback + rlEvents.length,
    },
    scenario_distribution: base.scenario_distribution.map((s) => ({
      ...s,
      count: scenCounts[s.key] ?? s.count,
    })),
    users: combinedUsers,
    rl_recent_feedback: combinedFeedback,
  };
}

export async function staticDeleteRegisteredUser(userId: string) {
  if (BUILTIN_USER_IDS.has(userId)) {
    throw new Error("Akun bawaan tidak dapat dihapus.");
  }
  if (IS_SUPABASE_ENABLED && supabase) {
    const { data, error } = await supabase
      .from("elibrary_users")
      .delete()
      .eq("id", userId)
      .select("id");
    if (error) {
      throw new Error("Gagal menghapus akun dari Supabase.");
    }
    if (!data || data.length === 0) {
      throw new Error("Akun registrasi tidak ditemukan atau merupakan akun bawaan.");
    }
    writeRegisteredRecords(readRegisteredRecords().filter((r) => r.profile.id !== userId));
    return { status: "success", deleted_user_id: userId };
  }

  const existing = readRegisteredRecords();
  const next = existing.filter((r) => r.profile.id !== userId);
  if (next.length === existing.length) {
    throw new Error("Akun registrasi tidak ditemukan atau merupakan akun bawaan.");
  }
  writeRegisteredRecords(next);
  return { status: "success", deleted_user_id: userId };
}

export async function staticRunRLBenchmark() {
  const base = await loadAdminOverviewBase();
  return base.rl_benchmark;
}

export async function staticResetRL() {
  if (IS_SUPABASE_ENABLED && supabase) {
    await supabase.from("elibrary_rl_feedback").delete().gte("id", 0);
  }
  writeRLFeedback([]);
  return { status: "success", total_feedback_events: 0 };
}
