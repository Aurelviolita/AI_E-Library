import { catalogGroups, type CatalogGroup } from "./data/categories";
import { IS_SUPABASE_ENABLED, supabase } from "./lib/supabase";
import type {
  ActivityItem,
  AdminCatalogBookPayload,
  AdminJobRolePayload,
  AdminOverviewResponse,
  BookAccess,
  CatalogSort,
  Competency,
  DevelopmentGoal,
  Health,
  JobRole,
  JobRoleMatch,
  ProfileUpdatePayload,
  RecommendationsResult,
  RegisterPayload,
  RetrievalMode,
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
  pass_hash?: string;
  demo_pass?: string;
};

type BootstrapData = {
  health: Health;
  competencies: Competency[];
  competency_keywords: Record<string, string[]>;
  auth_users: StaticAuthUser[];
  simulation_profiles: SimulationProfile[];
};

type RankingsData = {
  reranker?: Record<string, [string, number, number, number][]>;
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

const REGISTERED_USERS_KEY = "elibrary_static_registered_users_v2";
const PROFILE_OVERRIDES_KEY = "elibrary_static_profile_overrides_v2";
const RL_FEEDBACK_KEY = "elibrary_static_rl_feedback_v1";
const ACTIVITY_KEY_PREFIX = "elibrary_static_activity_v1_";
const CUSTOM_ROLES_KEY = "elibrary_static_custom_roles_v1";
const CUSTOM_CATALOG_KEY = "elibrary_static_custom_catalog_v1";

const GOAL_LABELS: Record<DevelopmentGoal, string> = {
  promotion: "Kenaikan Jabatan",
  enrichment: "Pengayaan Kompetensi Jabatan Saat Ini",
  mutation: "Mutasi ke Jabatan Lain",
};

const STRATEGIC_PILLAR_IDS = ["C023", "C011", "C066", "C024", "C012", "C065"];
const BUILTIN_USER_IDS = new Set(["user_1", "user_2", "user_3", "user_4", "admin"]);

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

function loadCatalogBase() {
  if (!catalogPromise) catalogPromise = fetchJson<StaticCatalogRow[]>("catalog.json");
  return catalogPromise;
}

function loadJobRolesBase() {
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

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function readRegisteredRecords(): StoredRegisteredRecord[] {
  const v2 = readJsonStorage<StoredRegisteredRecord[]>(REGISTERED_USERS_KEY, []);
  if (v2.length > 0) return v2;
  return readJsonStorage<StoredRegisteredRecord[]>("elibrary_static_registered_users_v1", []);
}

function writeRegisteredRecords(records: StoredRegisteredRecord[]) {
  writeJsonStorage(REGISTERED_USERS_KEY, records);
}

function readProfileOverrides(): Record<string, SimulationProfile> {
  return readJsonStorage<Record<string, SimulationProfile>>(PROFILE_OVERRIDES_KEY, {});
}

function writeProfileOverrides(map: Record<string, SimulationProfile>) {
  writeJsonStorage(PROFILE_OVERRIDES_KEY, map);
}

function readRLFeedback(): StoredRLFeedback[] {
  return readJsonStorage<StoredRLFeedback[]>(RL_FEEDBACK_KEY, []);
}

function writeRLFeedback(items: StoredRLFeedback[]) {
  writeJsonStorage(RL_FEEDBACK_KEY, items);
}

async function loadCatalog(): Promise<StaticCatalogRow[]> {
  const base = await loadCatalogBase();
  const overlay = readJsonStorage<{ upserts: Record<string, StaticCatalogRow>; deleted: string[] }>(
    CUSTOM_CATALOG_KEY,
    { upserts: {}, deleted: [] },
  );
  const deletedSet = new Set(overlay.deleted || []);
  const upserts = overlay.upserts || {};
  const merged: StaticCatalogRow[] = [];
  const seen = new Set<string>();
  for (const [bid, row] of Object.entries(upserts)) {
    if (!deletedSet.has(bid)) {
      merged.push(row);
      seen.add(bid);
    }
  }
  for (const row of base) {
    if (!deletedSet.has(row.book_id) && !seen.has(row.book_id)) {
      merged.push(row);
    }
  }
  return merged;
}

async function loadJobRolesData(): Promise<JobRole[]> {
  const base = await loadJobRolesBase();
  const overlay = readJsonStorage<{ upserts: Record<string, JobRole>; deleted: string[] }>(
    CUSTOM_ROLES_KEY,
    { upserts: {}, deleted: [] },
  );
  const deletedSet = new Set(overlay.deleted || []);
  const upserts = overlay.upserts || {};
  const merged: JobRole[] = [];
  const seen = new Set<string>();
  for (const r of base) {
    if (deletedSet.has(r.role_id)) continue;
    merged.push(upserts[r.role_id] ? upserts[r.role_id] : r);
    seen.add(r.role_id);
  }
  for (const [rid, r] of Object.entries(upserts)) {
    if (!seen.has(rid) && !deletedSet.has(rid)) merged.push(r);
  }
  return merged;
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

export async function staticGetUserRLHistory(userId: string) {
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

function pangkatOrder(role: JobRole): number {
  const text = `${role.pangkat || ""} ${role.jabatan || ""}`.toLowerCase();
  if (text.includes("deputi direksi") || text.includes("general manager") || text.includes("sekretaris badan")) return 5;
  if (text.includes("asisten deputi") || text.includes("senior manager") || text.includes("madya")) return 4;
  if (text.includes("muda") || (text.includes("manager") && !text.includes("asisten"))) return 3;
  if (text.includes("pratama") || text.includes("asisten manager") || text.includes("analis") || text.includes("specialist")) return 2;
  if (text.includes("staf") || text.includes("pelaksana")) return 1;
  return 2;
}

function inferNextPromotionRole(currentRole: JobRole | undefined, roles: JobRole[]): JobRole | undefined {
  if (!currentRole) return undefined;
  const curRank = pangkatOrder(currentRole);
  const curUnit = (currentRole.unit_kerja || "").trim().toLowerCase();
  const curDir = (currentRole.direktorat || "").trim().toLowerCase();
  const curCids = new Set(currentRole.skills.map((s) => s.competency_id));
  let best: JobRole | undefined;
  let bestScore = -1;
  for (const r of roles) {
    if (r.role_id === currentRole.role_id || r.skills.length === 0) continue;
    const rank = pangkatOrder(r);
    if (rank <= curRank) continue;
    const overlap = r.skills.filter((s) => curCids.has(s.competency_id)).length;
    const sameUnit = curUnit && r.unit_kerja.trim().toLowerCase() === curUnit ? 1 : 0;
    const sameDir = curDir && r.direktorat.trim().toLowerCase() === curDir ? 1 : 0;
    const stepClose = 1 / (1 + Math.abs(rank - curRank - 1));
    const score = sameUnit * 4 + sameDir * 1.5 + overlap * 2.5 + stepClose * 2;
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

function inferDefaultMutationRole(
  currentRole: JobRole | undefined,
  roles: JobRole[],
  assessedMap: Map<string, number>,
): JobRole | undefined {
  const curId = currentRole?.role_id || "";
  const curUnit = (currentRole?.unit_kerja || "").trim().toLowerCase();
  let best: JobRole | undefined;
  let bestScore = -1;
  for (const r of roles) {
    if (r.role_id === curId || r.skills.length < 2) continue;
    const diffUnit = curUnit && r.unit_kerja.trim().toLowerCase() !== curUnit ? 1 : 0.5;
    const newSkills = r.skills.filter((s) => !assessedMap.has(s.competency_id)).length;
    const gapSkills = r.skills.filter((s) => {
      const cur = assessedMap.get(s.competency_id);
      return cur !== undefined && s.required_level > cur;
    }).length;
    if (newSkills + gapSkills === 0) continue;
    const score = diffUnit * 3 + Math.min(r.skills.length, 4) + (gapSkills > 0 ? 1.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

function buildRankedForComp(
  cid: string,
  mode: RetrievalMode,
  topK: number,
  rankings: RankingsData,
  bookMap: Map<string, StaticCatalogRow>,
  allowedCategories?: readonly string[],
) {
  const out: {
    book_id: string;
    judul: string;
    author: string;
    tahun: string;
    kategori: string;
    score: number;
    bge_m3_score?: number;
    reranker_score?: number | null;
    rrf_score?: number;
    model: string;
    source_url?: string | null;
  }[] = [];

  if (mode === "reranker" && rankings.reranker?.[cid]) {
    for (const [bid, score, bgeScore, rerankScore] of rankings.reranker[cid]) {
      const row = bookMap.get(String(bid));
      if (!row) continue;
      if (allowedCategories && !allowedCategories.includes(row.kategori_buku)) continue;
      out.push({
        book_id: row.book_id,
        judul: row.judul,
        author: row.author,
        tahun: row.tahun,
        kategori: row.kategori_buku,
        score,
        bge_m3_score: bgeScore,
        reranker_score: rerankScore,
        model: "bge_m3_bge_reranker_v2_m3",
        source_url: row.source_url ?? null,
      });
      if (out.length >= topK) break;
    }
    return out;
  }

  if (mode === "hybrid") {
    for (const [bid, denseScore, rrf] of rankings.hybrid[cid] || []) {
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
        bge_m3_score: denseScore,
        rrf_score: rrf,
        model: "hybrid_rrf_bge_m3_tfidf",
        source_url: row.source_url ?? null,
      });
      if (out.length >= topK) break;
    }
    return out;
  }

  for (const [bid, denseScore] of rankings.dense[cid] || []) {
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
      bge_m3_score: denseScore,
      model: "bge_m3_precomputed",
      source_url: row.source_url ?? null,
    });
    if (out.length >= topK) break;
  }
  return out;
}

function allocateProportionally(needs: SimulationAssessment[], totalSlots: number): Map<string, number> {
  const alloc = new Map<string, number>();
  const active = needs.slice(0, totalSlots);
  if (active.length === 0) return alloc;
  if (active.length === 1) {
    alloc.set(active[0].competency_id, totalSlots);
    return alloc;
  }

  const weights = active.map((item) => {
    const w =
      item.status === "gap" && item.gap !== null
        ? item.gap * (0.75 + 0.25 * ((item.importance || 4) / 5))
        : Math.max(0.65, (item.priority || 1) * 0.55);
    return { cid: item.competency_id, w: Math.max(0.1, w) };
  });

  const totalW = weights.reduce((acc, x) => acc + x.w, 0) || 1;
  for (const x of weights) alloc.set(x.cid, 1);
  const remaining = totalSlots - active.length;
  if (remaining <= 0) return alloc;

  const exact = weights.map((x) => ({ cid: x.cid, w: x.w, val: (x.w / totalW) * remaining }));
  for (const e of exact) {
    alloc.set(e.cid, (alloc.get(e.cid) || 0) + Math.floor(e.val));
  }
  const used = Array.from(alloc.values()).reduce((a, b) => a + b, 0);
  const leftover = totalSlots - used;
  if (leftover > 0) {
    exact
      .sort((a, b) => b.val - Math.floor(b.val) - (a.val - Math.floor(a.val)) || b.w - a.w)
      .slice(0, leftover)
      .forEach((e) => alloc.set(e.cid, (alloc.get(e.cid) || 0) + 1));
  }
  return alloc;
}

export async function staticGetHealth(): Promise<Health> {
  const boot = await loadBootstrap();
  const catalog = await loadCatalog();
  return {
    ...boot.health,
    catalog_books_count: catalog.length,
    reranker_ready: true,
    ai_pipeline: "BGE-M3 + BGE Reranker v2 M3 (Precomputed Static)",
  };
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
    rows = rows.filter((r) => r.judul.toLowerCase().includes(q) || r.author.toLowerCase().includes(q));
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
  const items = buildRankedForComp(competencyId, "reranker", 20, rankings, bookMap, allowed);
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
      bge_m3_score: b.bge_m3_score,
      reranker_score: b.reranker_score,
      model: b.model,
      is_fallback: false,
    })),
  };
}

export async function staticMapBook(title: string, abstractText: string) {
  // JUJUR: di mode statis tanpa backend FastAPI, inferensi neural BGE-M3 tidak tersedia di browser.
  // Oleh karena itu hasil pencocokan kata kunci lokal WAJIB ditandai eksplisit sebagai fallback leksikal,
  // BUKAN sebagai hasil inferensi BGE-M3.
  const boot = await loadBootstrap();
  const text = `${title} ${abstractText}`.toLowerCase();
  const tokens = new Set(text.match(/[a-z0-9]{3,}/g) || []);

  const scored = boot.competencies
    .map((c) => {
      const kws = boot.competency_keywords[c.competency_id] || [];
      let hits = 0;
      for (const kw of kws) {
        if (tokens.has(kw) || text.includes(kw)) hits += kw.length >= 6 ? 1.4 : 1.0;
      }
      const nameWords = c.competency_name
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      for (const nw of nameWords) {
        if (text.includes(nw)) hits += 2.2;
      }
      const norm = kws.length ? hits / (Math.sqrt(kws.length) * 3.2) : 0;
      const score = Number(Math.min(0.88, Math.max(0.12, norm)).toFixed(4));
      return {
        competency_id: c.competency_id,
        competency_name: c.competency_name,
        score,
        model: "lexical_keyword_offline_preview",
        is_fallback: true,
        fallback_reason:
          "Mode pratinjau statis tidak menjalankan encoder neural BGE-M3 secara langsung di browser. Hubungkan backend FastAPI (VITE_API_BASE_URL) untuk inferensi BGE-M3.",
      };
    })
    .filter((item) => item.score > 0.12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return { query_title: title, recommendations: scored };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function staticLogin(username: string, password: string) {
  const boot = await loadBootstrap();
  const u = username.trim().toLowerCase();

  const found = boot.auth_users.find(
    (cand) =>
      cand.username.toLowerCase() === u ||
      cand.id.toLowerCase() === u ||
      cand.name.toLowerCase() === u ||
      (cand.aliases || []).some((a) => a.toLowerCase() === u),
  );

  if (found) {
    const candidateHash = await sha256Hex(password || "");
    const valid = found.pass_hash
      ? candidateHash === found.pass_hash
      : (password || "") === (found.demo_pass || "");
    if (!valid) {
      throw new Error("Password salah. Periksa kembali username dan password Anda.");
    }
    const { demo_pass: _p, pass_hash: _h, aliases: _a, ...clean } = found;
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

  const reg = readRegisteredRecords().find((r) => r.auth.username.toLowerCase() === u && (r.auth.pass_hash || r.auth.demo_pass));
  if (reg) {
    const candidateHash = await sha256Hex(password || "");
    const valid = reg.auth.pass_hash
      ? candidateHash === reg.auth.pass_hash
      : (password || "") === (reg.auth.demo_pass || "");
    if (!valid) {
      throw new Error("Password salah. Periksa kembali username dan password Anda.");
    }
    const { demo_pass: _p, pass_hash: _h, aliases: _a, ...clean } = reg.auth;
    return {
      status: "success",
      session_token: `session-${clean.id}`,
      user: clean,
    };
  }

  throw new Error("Akun tidak ditemukan. Periksa kembali email/username Anda atau daftar akun pegawai baru.");
}

function buildStaticAssessments(
  role: JobRole | undefined,
  skills: RegisterPayload["skills"],
  compMap: Map<string, string>,
): SimulationAssessment[] {
  const assessments: SimulationAssessment[] = [];
  if (role) {
    const selMap = new Map(skills.map((s) => [s.competency_id, s]));
    for (const sk of role.skills) {
      const sel = selMap.get(sk.competency_id);
      const req = sk.required_level;
      let cur: number | null = null;
      if (sel) {
        if (sel.assessment_status === "unassessed") {
          cur = null;
        } else if (sel.current_level !== undefined && sel.current_level !== null) {
          cur = Math.max(0, Math.min(5, Number(sel.current_level)));
        } else if (sel.mastered === true) {
          cur = req;
        } else {
          cur = null;
        }
      }
      const gap = cur === null ? null : Math.max(req - cur, 0);
      assessments.push({
        competency_id: sk.competency_id,
        competency_name: sk.competency_name,
        current_level: cur,
        required_level: req,
        importance: sk.importance || 4,
        assessment_status: cur === null ? "unassessed" : "assessed",
        status: cur === null ? "unassessed" : (gap || 0) > 0 ? "gap" : "met",
        gap,
        priority_label: cur === null ? "Belum Diasesmen" : (gap || 0) > 0 ? `Gap ${gap}` : "Terpenuhi",
        notes:
          cur === null
            ? `Kompetensi ${sk.competency_name} belum diasesmen (tidak dianggap level 0).`
            : (gap || 0) > 0
              ? `Aktual ${cur}/5 menuju target ${req}/5.`
              : `Terpenuhi (${cur}/${req}).`,
      });
    }
  } else {
    for (const sel of skills) {
      const req = sel.required_level ?? 3;
      const cur =
        sel.assessment_status === "unassessed"
          ? null
          : sel.current_level !== undefined && sel.current_level !== null
            ? Math.max(0, Math.min(5, Number(sel.current_level)))
            : sel.mastered === true
              ? req
              : null;
      const gap = cur === null ? null : Math.max(req - cur, 0);
      const cname = compMap.get(sel.competency_id) || sel.competency_id;
      assessments.push({
        competency_id: sel.competency_id,
        competency_name: cname,
        current_level: cur,
        required_level: req,
        importance: sel.importance || 4,
        assessment_status: cur === null ? "unassessed" : "assessed",
        status: cur === null ? "unassessed" : (gap || 0) > 0 ? "gap" : "met",
        gap,
        priority_label: cur === null ? "Belum Diasesmen" : (gap || 0) > 0 ? `Gap ${gap}` : "Terpenuhi",
        notes:
          cur === null
            ? `Kompetensi ${cname} belum diasesmen (tidak dianggap level 0).`
            : (gap || 0) > 0
              ? `Aktual ${cur}/5 menuju target ${req}/5.`
              : `Terpenuhi (${cur}/${req}).`,
      });
    }
  }
  return assessments;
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
  const isCustom = !payload.job_role_id || payload.job_role_id === "CUSTOM_NO_ROLE";
  const role = isCustom ? undefined : roles.find((r) => r.role_id === payload.job_role_id);
  if (!isCustom && !role) throw new Error("Jabatan tidak ditemukan.");

  const assessments = buildStaticAssessments(role, payload.skills, compMap);
  const goal: DevelopmentGoal = payload.development_goal || "promotion";
  const targetRole = payload.target_role_id ? roles.find((r) => r.role_id === payload.target_role_id) : undefined;
  const gapCount = assessments.filter((a) => a.gap !== null && a.gap > 0).length;
  const unassessedCount = assessments.filter((a) => a.assessment_status === "unassessed").length;
  const scenarioType: "single_gap" | "multi_gap" | "zero_gap" =
    gapCount === 0 && unassessedCount === 0 ? "zero_gap" : gapCount === 1 && unassessedCount === 0 ? "single_gap" : "multi_gap";
  const uid = `reg_${Date.now().toString(36)}`;
  const roleName = role ? role.jabatan : "Pengembangan Mandiri (Tanpa Jabatan)";

  const profile: SimulationProfile = {
    id: uid,
    name: payload.name.trim(),
    job_role_id: payload.job_role_id,
    current_role: roleName,
    unit_kerja: role?.unit_kerja || "Mandiri",
    target_role: targetRole ? targetRole.jabatan : roleName,
    target_role_id: targetRole ? targetRole.role_id : payload.job_role_id,
    development_goal: goal,
    scenario_type: scenarioType,
    career_mode: goal === "mutation" ? "cross_role" : scenarioType === "zero_gap" ? "enrichment" : "single_step",
    scenario_badge: gapCount === 0 && unassessedCount === 0 ? "Terpenuhi · Pengayaan Adaptif" : `${gapCount + unassessedCount} Fokus Kompetensi`,
    scenario_title: roleName,
    narrative: `Profil kompetensi untuk ${payload.name.trim()} (${roleName}).`,
    top_gap_summary: gapCount > 0 ? `${gapCount} kompetensi memiliki gap.` : "Seluruh kompetensi terpenuhi.",
    assessments,
    upskilling_tracks: [],
  };

  const cleanAuth: Omit<UserSession, "session_token"> = {
    id: uid,
    username: uname,
    name: payload.name.trim(),
    role: "user",
    current_role: roleName,
    target_role: profile.target_role,
    target_role_id: profile.target_role_id,
    development_goal: goal,
    scenario_type: scenarioType,
    career_mode: profile.career_mode,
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
    return { status: "success", session_token: `session-${uid}`, user: cleanAuth, profile };
  }

  const passHash = await sha256Hex(payload.password);
  writeRegisteredRecords([{ auth: { ...cleanAuth, pass_hash: passHash }, profile }, ...existing]);
  return { status: "success", session_token: `session-${uid}`, user: cleanAuth, profile };
}

async function resolveProfile(userId: string): Promise<SimulationProfile | undefined> {
  const boot = await loadBootstrap();
  const overrides = readProfileOverrides();
  const builtin = boot.simulation_profiles.find((p) => p.id === userId);
  if (builtin) {
    return overrides[userId] ? { ...builtin, ...overrides[userId] } : { ...builtin };
  }
  const localReg = readRegisteredRecords().find((r) => r.profile.id === userId)?.profile;
  if (localReg) {
    return overrides[userId] ? { ...localReg, ...overrides[userId] } : { ...localReg };
  }
  if (IS_SUPABASE_ENABLED) {
    const remote = await fetchSupabaseProfileById(userId);
    if (remote) return overrides[userId] ? { ...remote, ...overrides[userId] } : remote;
  }
  return undefined;
}

export async function staticGetEmployeeProfile(userId: string) {
  const profile = await resolveProfile(userId);
  if (!profile) throw new Error(`Profil pegawai tidak ditemukan: ${userId}`);
  return { status: "success", profile };
}

export async function staticUpdateEmployeeProfile(userId: string, payload: ProfileUpdatePayload) {
  const [boot, roles] = await Promise.all([loadBootstrap(), loadJobRolesData()]);
  const compMap = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));
  const current = await resolveProfile(userId);
  if (!current) throw new Error(`Profil pegawai tidak ditemukan: ${userId}`);

  const nextRoleId = payload.job_role_id ?? current.job_role_id ?? "";
  const roleObj = nextRoleId && nextRoleId !== "CUSTOM_NO_ROLE" ? roles.find((r) => r.role_id === nextRoleId) : undefined;
  const nextGoal: DevelopmentGoal = payload.development_goal || current.development_goal || "promotion";
  const nextTargetId = payload.target_role_id !== undefined ? payload.target_role_id : current.target_role_id || "";
  const targetRoleObj = nextTargetId ? roles.find((r) => r.role_id === nextTargetId) : undefined;

  let nextAssessments = current.assessments;
  if (payload.assessments) {
    nextAssessments = buildStaticAssessments(roleObj, payload.assessments, compMap);
  }

  const updated: SimulationProfile = {
    ...current,
    name: payload.name?.trim() || current.name,
    job_role_id: nextRoleId,
    current_role: roleObj?.jabatan || current.current_role,
    unit_kerja: roleObj?.unit_kerja || current.unit_kerja,
    development_goal: nextGoal,
    target_role_id: targetRoleObj?.role_id || nextTargetId || nextRoleId,
    target_role: targetRoleObj?.jabatan || roleObj?.jabatan || current.target_role,
    assessments: nextAssessments,
  };

  const overrides = readProfileOverrides();
  overrides[userId] = updated;
  writeProfileOverrides(overrides);

  const regs = readRegisteredRecords();
  const idx = regs.findIndex((r) => r.profile.id === userId);
  if (idx >= 0) {
    regs[idx] = {
      ...regs[idx],
      auth: {
        ...regs[idx].auth,
        name: updated.name,
        job_role_id: updated.job_role_id,
        current_role: updated.current_role,
        target_role: updated.target_role,
        target_role_id: updated.target_role_id,
        development_goal: updated.development_goal,
      },
      profile: updated,
    };
    writeRegisteredRecords(regs);
  }

  await staticLogEmployeeActivity(userId, {
    event_type: "profile_update",
    title: "Pembaruan Profil Kompetensi & Tujuan Pengembangan",
    detail: `Tujuan: ${GOAL_LABELS[nextGoal]} · Target: ${updated.target_role}`,
  });

  return { status: "success", profile: updated };
}

export async function staticGetEmployeeActivity(userId: string, limit = 30): Promise<{ status: string; activities: ActivityItem[] }> {
  const items = readJsonStorage<ActivityItem[]>(`${ACTIVITY_KEY_PREFIX}${userId.toLowerCase()}`, []);
  return { status: "success", activities: items.slice(0, limit) };
}

export async function staticLogEmployeeActivity(
  userId: string,
  payload: { event_type: string; title: string; detail?: string; book_id?: string; competency_id?: string },
) {
  const key = `${ACTIVITY_KEY_PREFIX}${userId.toLowerCase()}`;
  const existing = readJsonStorage<ActivityItem[]>(key, []);
  const entry: ActivityItem = {
    id: `act_${Date.now()}`,
    user_id: userId.toLowerCase(),
    event_type: payload.event_type,
    title: payload.title,
    detail: payload.detail || "",
    book_id: payload.book_id ?? null,
    competency_id: payload.competency_id ?? null,
    timestamp: new Date().toISOString(),
  };
  writeJsonStorage(key, [entry, ...existing].slice(0, 80));
  return { status: "success", activity: entry };
}

export async function staticMatchJobRoles(
  skillIds: string[],
  topK: number,
): Promise<{ status: string; total_matched: number; matches: JobRoleMatch[] }> {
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
  mode: RetrievalMode = "reranker",
  topK: number = 10,
  targetRoleId?: string,
  developmentGoal?: DevelopmentGoal,
): Promise<SimulationResult> {
  const [boot, catalog, rankings, roles] = await Promise.all([
    loadBootstrap(),
    loadCatalog(),
    loadRankings(),
    loadJobRolesData(),
  ]);
  const bookMap = makeBookMap(catalog);
  const compNames = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));
  const profile = await resolveProfile(userId);
  if (!profile) throw new Error(`Profil pegawai tidak ditemukan: ${userId}`);

  const limitK = Math.max(1, Math.min(10, topK));
  const curRole = roles.find((r) => r.role_id === profile.job_role_id);
  const goal: DevelopmentGoal =
    developmentGoal ||
    profile.development_goal ||
    (profile.career_mode === "cross_role" ? "mutation" : profile.career_mode === "enrichment" ? "enrichment" : "promotion");

  const actualMap = new Map<string, { level: number | null; status: "assessed" | "unassessed"; importance: number }>();
  const assessedNumericMap = new Map<string, number>();
  for (const a of profile.assessments || []) {
    const isUnassessed = a.assessment_status === "unassessed" || a.current_level === null || a.current_level === undefined;
    actualMap.set(a.competency_id, {
      level: isUnassessed ? null : Number(a.current_level),
      status: isUnassessed ? "unassessed" : "assessed",
      importance: Number(a.importance || 4),
    });
    if (!isUnassessed && a.current_level !== null) {
      assessedNumericMap.set(a.competency_id, Number(a.current_level));
    }
  }

  let targetRole: JobRole | undefined;
  if (goal === "enrichment") {
    targetRole = curRole;
  } else if (goal === "mutation") {
    const tid = (targetRoleId || profile.target_role_id || profile.default_target_role_id || "").trim();
    targetRole =
      (tid && tid !== profile.job_role_id ? roles.find((r) => r.role_id === tid) : undefined) ||
      inferDefaultMutationRole(curRole, roles, assessedNumericMap);
  } else {
    const tid = (targetRoleId || profile.target_role_id || "").trim();
    targetRole = (tid ? roles.find((r) => r.role_id === tid) : undefined) || inferNextPromotionRole(curRole, roles) || curRole;
  }

  const targetRoleName = targetRole?.jabatan || profile.target_role || profile.current_role;
  const targetSkills =
    targetRole && targetRole.skills.length > 0
      ? targetRole.skills
      : (profile.assessments || []).map((a) => ({
          competency_id: a.competency_id,
          competency_name: a.competency_name || compNames.get(a.competency_id) || a.competency_id,
          required_level: a.required_level,
          importance: a.importance || 4,
          status_label: "Standar",
        }));

  const evaluated: SimulationAssessment[] = targetSkills
    .map((sk) => {
      const actual = actualMap.get(sk.competency_id);
      const req = Number(sk.required_level || 3);
      const imp = Number(sk.importance || 4);
      const cname = sk.competency_name || compNames.get(sk.competency_id) || sk.competency_id;
      if (!actual || actual.status === "unassessed" || actual.level === null) {
        const learningPriority = Number(((req / 5) * imp * 0.72).toFixed(4));
        return {
          competency_id: sk.competency_id,
          competency_name: cname,
          current_level: null,
          required_level: req,
          importance: imp,
          assessment_status: "unassessed" as const,
          status: "unassessed" as const,
          gap: null,
          priority: learningPriority,
          priority_label: "Belum Diasesmen",
          notes: `Kompetensi ${cname} dipersyaratkan pada ${targetRoleName} (target ${req}/5) dan belum diasesmen (tidak dianggap level 0).`,
        };
      }
      const gap = Math.max(req - actual.level, 0);
      const prio = gap > 0 ? Number(((gap / 5) * imp).toFixed(4)) : 0;
      return {
        competency_id: sk.competency_id,
        competency_name: cname,
        current_level: actual.level,
        required_level: req,
        importance: imp,
        assessment_status: "assessed" as const,
        status: gap > 0 ? ("gap" as const) : ("met" as const),
        gap,
        priority: prio,
        priority_label: gap >= 3 ? `Prioritas Tinggi (Gap ${gap})` : gap >= 2 ? `Prioritas Menengah (Gap ${gap})` : gap > 0 ? `Gap ${gap}` : "Terpenuhi",
        notes: gap > 0 ? `Aktual ${actual.level}/5 menuju target ${targetRoleName} level ${req}/5.` : `Sudah memenuhi standar ${targetRoleName} (${actual.level}/${req}).`,
      };
    })
    .sort((a, b) => {
      const rankOf = (s?: string) => (s === "gap" ? 0 : s === "unassessed" ? 1 : 2);
      return rankOf(a.status) - rankOf(b.status) || (b.gap ?? -1) - (a.gap ?? -1) || (b.priority ?? 0) - (a.priority ?? 0);
    });

  const activeGaps = evaluated.filter((a) => a.status === "gap");
  const unassessedItems = evaluated.filter((a) => a.status === "unassessed");
  const metItems = evaluated.filter((a) => a.status === "met");
  const learningNeeds = [...activeGaps, ...unassessedItems];

  const isMutation = goal === "mutation" && Boolean(targetRole) && targetRole?.role_id !== profile.job_role_id;
  const isEnrichmentOnly = learningNeeds.length === 0 || (goal === "enrichment" && activeGaps.length === 0);

  const books: SimulationBook[] = [];
  const allocationObj: Record<string, number> = {};
  const upskillingTracks: SimulationProfile["upskilling_tracks"] = [];

  if (isEnrichmentOnly) {
    const coreSource = metItems.length > 0 ? metItems : evaluated;
    const coreCids = new Set(coreSource.map((a) => a.competency_id));
    const coreTracks = coreSource.map((a) => ({
      competency_id: a.competency_id,
      competency_name: a.competency_name,
      group: "Pengayaan Inti",
      current_level: a.current_level,
      required_level: a.required_level,
      topic: `Pendalaman ${a.competency_name}`,
      description: `Pengayaan lanjutan kompetensi inti pada ${targetRoleName}.`,
    }));

    const strategicCids: string[] = [];
    const curUnit = (curRole?.unit_kerja || "").trim().toLowerCase();
    const curRank = curRole ? pangkatOrder(curRole) : 2;
    const freq = new Map<string, number>();
    for (const r of roles) {
      if (r.skills.length === 0 || pangkatOrder(r) < curRank) continue;
      if (curUnit && r.unit_kerja.trim().toLowerCase() !== curUnit) continue;
      for (const sk of r.skills) {
        if (!coreCids.has(sk.competency_id) && compNames.has(sk.competency_id)) {
          freq.set(sk.competency_id, (freq.get(sk.competency_id) || 0) + sk.required_level / 5);
        }
      }
    }
    Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .forEach(([cid]) => strategicCids.push(cid));
    for (const pid of STRATEGIC_PILLAR_IDS) {
      if (strategicCids.length >= 3) break;
      if (!coreCids.has(pid) && !strategicCids.includes(pid) && compNames.has(pid)) {
        strategicCids.push(pid);
      }
    }

    const strategicTracks = strategicCids.map((cid) => ({
      competency_id: cid,
      competency_name: compNames.get(cid) || cid,
      group: "Pengayaan Strategis",
      current_level: null as number | null,
      required_level: null as number | null,
      topic: `Wawasan Strategis ${compNames.get(cid) || cid}`,
      description: "Pengayaan strategis lintas fungsi untuk kesiapan peran berikutnya.",
    }));

    const allTracks = [...coreTracks, ...strategicTracks];
    allTracks.forEach((t) => upskillingTracks.push({ competency_id: t.competency_id, competency_name: t.competency_name, group: t.group, topic: t.topic, description: t.description }));

    const assessedLevels = coreSource.map((a) => a.current_level).filter((v): v is number => v !== null);
    const avgMastery = assessedLevels.length ? assessedLevels.reduce((s, v) => s + v, 0) / assessedLevels.length / 5 : 0.7;
    const stratAffinity = 0.88 + 0.24 * avgMastery;
    const coreAffinity = 1.06 - 0.14 * avgMastery;

    const seen = new Set<string>();
    const perComp = new Map<string, number>();
    const maxPerComp = Math.max(2, Math.min(4, Math.ceil(limitK / Math.max(allTracks.length, 1)) + 1));

    const candidates: { sc: number; track: (typeof allTracks)[number]; b: ReturnType<typeof buildRankedForComp>[number] }[] = [];
    for (const track of allTracks) {
      const aff = track.group === "Pengayaan Inti" ? coreAffinity : stratAffinity;
      const list = buildRankedForComp(track.competency_id, mode, limitK + 6, rankings, bookMap);
      list.forEach((b, idx) => {
        candidates.push({ sc: b.score * aff * (1 / (1 + 0.08 * idx)), track, b });
      });
    }

    const pushEnrich = (sc: number, track: (typeof allTracks)[number], b: ReturnType<typeof buildRankedForComp>[number]) => {
      const vol = googleVolumeId(b.source_url);
      const reason =
        track.group === "Pengayaan Inti"
          ? `Pengayaan inti pada ${track.competency_name} untuk memperdalam penerapan praktis pada ${targetRoleName}.`
          : `Pengayaan strategis lintas fungsi pada ${track.competency_name} untuk memperluas wawasan dan kesiapan jenjang karier berikutnya.`;
      books.push({
        book_id: b.book_id,
        judul: b.judul,
        author: b.author,
        tahun: b.tahun,
        kategori: b.kategori,
        target_competency_id: track.competency_id,
        target_competency_name: track.competency_name,
        enrichment_group: track.group,
        topic_label: track.topic,
        reason,
        personalized_score: Number(sc.toFixed(4)),
        score: b.score,
        raw_score: b.reranker_score && b.reranker_score > 0 ? b.reranker_score : b.score,
        bge_m3_score: b.bge_m3_score,
        reranker_score: b.reranker_score,
        retrieval_mode: mode,
        model: b.model,
        rank: books.length + 1,
        source_url: b.source_url ?? null,
        google_id: vol,
        embed_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover&output=embed` : null,
        reader_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover` : null,
      });
      seen.add(b.book_id);
      perComp.set(track.competency_id, (perComp.get(track.competency_id) || 0) + 1);
      allocationObj[track.competency_id] = (allocationObj[track.competency_id] || 0) + 1;
    };

    candidates.sort((a, b) => b.sc - a.sc || a.b.book_id.localeCompare(b.b.book_id));
    for (const grp of ["Pengayaan Inti", "Pengayaan Strategis"]) {
      const hit = candidates.find((c) => c.track.group === grp && !seen.has(c.b.book_id));
      if (hit && books.length < limitK) pushEnrich(hit.sc, hit.track, hit.b);
    }
    for (const c of candidates) {
      if (books.length >= limitK) break;
      if (seen.has(c.b.book_id) || (perComp.get(c.track.competency_id) || 0) >= maxPerComp) continue;
      pushEnrich(c.sc, c.track, c.b);
    }
    books.sort((a, b) => b.personalized_score - a.personalized_score);
    books.forEach((b, i) => (b.rank = i + 1));
  } else {
    const allocMap = allocateProportionally(learningNeeds, limitK);
    allocMap.forEach((v, k) => (allocationObj[k] = v));
    const maxPrio = Math.max(1, ...learningNeeds.map((x) => x.priority || 1));
    const seen = new Set<string>();
    const overflow: SimulationBook[] = [];

    for (const need of learningNeeds) {
      const quota = allocMap.get(need.competency_id) || 0;
      if (quota <= 0) continue;
      const list = buildRankedForComp(need.competency_id, mode, Math.max(quota + 10, 18), rankings, bookMap);
      let taken = 0;
      for (const b of list) {
        const vol = googleVolumeId(b.source_url);
        const prioNorm = (need.priority || 1) / maxPrio;
        const combined = Number((0.72 * b.score + 0.28 * prioNorm).toFixed(4));
        const reason =
          need.status === "unassessed"
            ? `Materi pengantar ${need.competency_name} untuk ${targetRoleName} (standar target level ${need.required_level}/5; kompetensi belum diasesmen).`
            : isMutation
              ? `Mendukung mutasi ke ${targetRoleName} pada kompetensi ${need.competency_name}: aktual ${need.current_level}/5 menuju target ${need.required_level}/5 (gap ${need.gap} level).`
              : `Menutup gap kompetensi ${need.competency_name} (aktual ${need.current_level}/5, target ${need.required_level}/5, gap ${need.gap} level) untuk ${GOAL_LABELS[goal].toLowerCase()}.`;
        const entry: SimulationBook = {
          book_id: b.book_id,
          judul: b.judul,
          author: b.author,
          tahun: b.tahun,
          kategori: b.kategori,
          target_competency_id: need.competency_id,
          target_competency_name: need.competency_name,
          reason,
          personalized_score: combined,
          score: b.score,
          raw_score: b.reranker_score && b.reranker_score > 0 ? b.reranker_score : b.score,
          bge_m3_score: b.bge_m3_score,
          reranker_score: b.reranker_score,
          rrf_score: b.rrf_score ?? null,
          retrieval_mode: mode,
          model: b.model,
          rank: 1,
          source_url: b.source_url ?? null,
          google_id: vol,
          embed_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover&output=embed` : null,
          reader_url: vol ? `https://books.google.com/books?id=${vol}&printsec=frontcover` : null,
        };
        if (!seen.has(b.book_id) && taken < quota && books.length < limitK) {
          seen.add(b.book_id);
          books.push(entry);
          taken += 1;
        } else {
          overflow.push(entry);
        }
      }
    }

    if (books.length < limitK) {
      overflow.sort((a, b) => b.personalized_score - a.personalized_score);
      for (const rec of overflow) {
        if (books.length >= limitK) break;
        if (!seen.has(String(rec.book_id))) {
          seen.add(String(rec.book_id));
          books.push(rec);
        }
      }
    }
    const orderMap = new Map(learningNeeds.map((n, idx) => [n.competency_id, idx]));
    books.sort(
      (a, b) =>
        (orderMap.get(a.target_competency_id) ?? 99) - (orderMap.get(b.target_competency_id) ?? 99) ||
        b.personalized_score - a.personalized_score,
    );
    books.forEach((b, i) => (b.rank = i + 1));
  }

  const detectedCase: SimulationResult["detected_case"] = isEnrichmentOnly
    ? "zero_gap"
    : isMutation
      ? "mutation"
      : activeGaps.length === 1 && unassessedItems.length === 0
        ? "single_gap"
        : "multi_gap";

  const scenarioType: SimulationResult["scenario_type"] = isEnrichmentOnly
    ? "zero_gap"
    : detectedCase === "single_gap"
      ? "single_gap"
      : "multi_gap";

  const careerMode: SimulationResult["career_mode"] = isEnrichmentOnly
    ? "enrichment"
    : isMutation
      ? "cross_role"
      : detectedCase === "single_gap"
        ? "single_step"
        : "full_roadmap";

  const summaryNote = isEnrichmentOnly
    ? `Seluruh kompetensi ${targetRoleName} telah terpenuhi (${metItems.length}/${evaluated.length}). Menampilkan ${books.length} bacaan pengayaan inti dan strategis secara adaptif.`
    : isMutation
      ? `Mutasi ke ${targetRoleName}: ${metItems.length} terpenuhi, ${activeGaps.length} memiliki gap, ${unassessedItems.length} belum diasesmen.`
      : `Analisis otomatis menghasilkan ${activeGaps.length} gap aktif${unassessedItems.length ? ` dan ${unassessedItems.length} belum diasesmen` : ""} dengan ${books.length} rekomendasi buku.`;

  const profileCopy: SimulationProfile = {
    ...profile,
    target_role: targetRoleName,
    target_role_id: targetRole?.role_id || profile.job_role_id,
    development_goal: goal,
    development_goal_label: GOAL_LABELS[goal],
    scenario_type: scenarioType,
    detected_case: detectedCase,
    career_mode: careerMode,
    top_gap_summary: summaryNote,
    assessments: evaluated,
    upskilling_tracks: upskillingTracks,
  };

  return {
    status: "success",
    profile: profileCopy,
    development_goal: goal,
    development_goal_label: GOAL_LABELS[goal],
    scenario_type: scenarioType,
    detected_case: detectedCase,
    career_mode: careerMode,
    is_upskilling: isEnrichmentOnly,
    retrieval_mode: mode,
    ai_pipeline: {
      stage_1_retrieval: mode === "hybrid" ? "BGE-M3 + TF-IDF RRF (Precomputed)" : "BGE-M3 (Precomputed)",
      stage_2_reranker: mode === "dense" ? "Tidak aktif" : "BGE Reranker v2 M3 (Precomputed)",
      planner_engine: "deterministic_adaptive_planner",
      llm_used: false,
    },
    gap_count: activeGaps.length,
    met_count: metItems.length,
    unassessed_count: unassessedItems.length,
    total_competencies_evaluated: evaluated.length,
    allocation_by_competency: allocationObj,
    focus_gap_level: null,
    recommendation_focus_note: summaryNote,
    top_gap_summary: summaryNote,
    target_role_detail: targetRole
      ? {
          role_id: targetRole.role_id,
          jabatan: targetRole.jabatan,
          pangkat: targetRole.pangkat,
          unit_kerja: targetRole.unit_kerja,
          direktorat: targetRole.direktorat,
        }
      : null,
    target_assessments: evaluated,
    gaps: learningNeeds.map((g) => ({
      competency_id: g.competency_id,
      competency_name: g.competency_name,
      current_level: g.current_level,
      required_level: g.required_level,
      assessment_status: g.assessment_status,
      status: g.status,
      gap: g.gap,
      priority: g.priority || 0,
    })),
    books,
    summary_note: summaryNote,
  };
}

export async function staticPersonalizedLearning(payload: {
  assessments: {
    competency_id: string;
    current_level: number | null;
    required_level: number;
    importance: number;
    assessment_status?: "assessed" | "unassessed";
  }[];
  top_k: number;
  retrieval_mode: RetrievalMode;
}) {
  const [boot, catalog, rankings] = await Promise.all([loadBootstrap(), loadCatalog(), loadRankings()]);
  const bookMap = makeBookMap(catalog);
  const compNames = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));

  const evaluated: SimulationAssessment[] = payload.assessments
    .filter((a) => a.assessment_status !== "unassessed" && a.current_level !== null)
    .map((a) => {
      const gap = Math.max(a.required_level - (a.current_level as number), 0);
      return {
        competency_id: a.competency_id,
        competency_name: compNames.get(a.competency_id) || a.competency_id,
        current_level: a.current_level,
        required_level: a.required_level,
        importance: a.importance,
        assessment_status: "assessed" as const,
        status: gap > 0 ? ("gap" as const) : ("met" as const),
        gap,
        priority: Number(((gap / 5) * a.importance).toFixed(2)),
        priority_label: gap > 0 ? `Gap ${gap}` : "Terpenuhi",
      };
    })
    .filter((a) => (a.gap ?? 0) > 0)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  const alloc = allocateProportionally(evaluated, payload.top_k);
  const books: SimulationBook[] = [];
  const seen = new Set<string>();
  for (const g of evaluated) {
    const quota = alloc.get(g.competency_id) || 0;
    const list = buildRankedForComp(g.competency_id, payload.retrieval_mode, quota + 8, rankings, bookMap);
    let taken = 0;
    for (const b of list) {
      if (seen.has(b.book_id) || taken >= quota) continue;
      seen.add(b.book_id);
      taken += 1;
      books.push({
        book_id: b.book_id,
        judul: b.judul,
        author: b.author,
        tahun: b.tahun,
        kategori: b.kategori,
        target_competency_id: g.competency_id,
        target_competency_name: g.competency_name,
        reason: `Menutup gap kompetensi ${g.competency_name} (aktual ${g.current_level}/5 menuju target ${g.required_level}/5).`,
        personalized_score: b.score,
        score: b.score,
        raw_score: b.reranker_score && b.reranker_score > 0 ? b.reranker_score : b.score,
        retrieval_mode: payload.retrieval_mode,
        rank: books.length + 1,
        source_url: b.source_url ?? null,
      });
    }
  }
  return {
    gap_count: evaluated.length,
    gaps: evaluated.map((g) => ({
      competency_id: g.competency_id,
      competency_name: g.competency_name,
      gap: g.gap ?? 0,
      priority: g.priority ?? 0,
    })),
    books,
  };
}

export async function staticGetAdminOverview(): Promise<AdminOverviewResponse> {
  const [base, roles, catalog] = await Promise.all([loadAdminOverviewBase(), loadJobRolesData(), loadCatalog()]);
  const localRegs = readRegisteredRecords();
  const remoteRegs = await fetchSupabaseRegisteredRecords();
  const seenIds = new Set<string>(BUILTIN_USER_IDS);
  const regs: StoredRegisteredRecord[] = [];
  for (const rec of [...remoteRegs, ...localRegs]) {
    if (seenIds.has(rec.profile.id)) continue;
    seenIds.add(rec.profile.id);
    regs.push(rec);
  }
  const extraFeedback = IS_SUPABASE_ENABLED ? await fetchSupabaseRLFeedback(50) : readRLFeedback();

  const extraUsers = regs.map(({ auth, profile }) => {
    const gapCnt = profile.assessments.filter((a) => a.gap !== null && a.gap > 0).length;
    const masteredCnt = profile.assessments.filter((a) => a.gap !== null && a.gap === 0).length;
    const unassessedCnt = profile.assessments.filter((a) => a.gap === null || a.assessment_status === "unassessed").length;
    return {
      id: profile.id,
      username: auth.username,
      name: profile.name,
      source: "Registrasi Baru",
      can_delete: true,
      job_role_id: profile.job_role_id,
      current_role: profile.current_role,
      development_goal: profile.development_goal,
      target_role_id: profile.target_role_id,
      scenario_type: profile.scenario_type,
      scenario_badge: profile.scenario_badge,
      gap_count: gapCnt,
      mastered_count: masteredCnt,
      unassessed_count: unassessedCnt,
      top_gap_summary: profile.top_gap_summary || "",
      assessments: profile.assessments,
    };
  });

  const baseBuiltinUsers = base.users.filter((u) => BUILTIN_USER_IDS.has(u.id));
  const users = [...baseBuiltinUsers, ...extraUsers];
  const mergedFeedback = [...extraFeedback, ...base.rl_recent_feedback].slice(0, 25);

  return {
    ...base,
    kpis: {
      ...base.kpis,
      total_users: users.length,
      registered_users: extraUsers.length,
      total_job_roles: roles.length,
      total_books: catalog.length,
      total_rl_feedback: base.kpis.total_rl_feedback + extraFeedback.length,
    },
    users,
    rl_status: {
      ...base.rl_status,
      total_feedback_events: base.rl_status.total_feedback_events + extraFeedback.length,
    },
    rl_recent_feedback: mergedFeedback,
  };
}

export async function staticDeleteRegisteredUser(userId: string) {
  if (IS_SUPABASE_ENABLED && supabase) {
    const { error } = await supabase.rpc("delete_elibrary_user", { p_user_id: userId });
    if (error) throw new Error(error.message || "Gagal menghapus pengguna dari Supabase.");
  }
  const regs = readRegisteredRecords();
  writeRegisteredRecords(regs.filter((r) => r.profile.id !== userId));
  return { status: "success", deleted_user_id: userId };
}

export async function staticCreateJobRole(payload: AdminJobRolePayload) {
  const boot = await loadBootstrap();
  const compMap = new Map(boot.competencies.map((c) => [c.competency_id, c.competency_name]));
  const rid = (payload.role_id || "").trim().toUpperCase() || `ROLE_ADM_${Date.now().toString(36).toUpperCase()}`;
  const role: JobRole = {
    role_id: rid,
    no: 0,
    kode_satker: "ADM",
    direktorat: payload.direktorat || "Organisasi",
    unit_kerja: payload.unit_kerja || "Unit Kerja",
    jabatan: payload.jabatan.trim(),
    pangkat: payload.pangkat || "Fungsional",
    display_label: payload.jabatan.trim(),
    is_custom: true,
    skills: payload.skills.map((s) => ({
      competency_id: s.competency_id,
      competency_name: compMap.get(s.competency_id) || s.competency_id,
      required_level: s.required_level,
      importance: s.importance || 4,
      status_label: "Standar Jabatan",
    })),
  };
  const overlay = readJsonStorage<{ upserts: Record<string, JobRole>; deleted: string[] }>(CUSTOM_ROLES_KEY, {
    upserts: {},
    deleted: [],
  });
  overlay.upserts[rid] = role;
  overlay.deleted = overlay.deleted.filter((d) => d !== rid);
  writeJsonStorage(CUSTOM_ROLES_KEY, overlay);
  return { status: "success", role };
}

export async function staticUpdateJobRole(roleId: string, payload: AdminJobRolePayload) {
  return staticCreateJobRole({ ...payload, role_id: roleId });
}

export async function staticDeleteJobRole(roleId: string) {
  const overlay = readJsonStorage<{ upserts: Record<string, JobRole>; deleted: string[] }>(CUSTOM_ROLES_KEY, {
    upserts: {},
    deleted: [],
  });
  delete overlay.upserts[roleId];
  if (!roleId.startsWith("ROLE_ADM_") && !overlay.deleted.includes(roleId)) {
    overlay.deleted.push(roleId);
  }
  writeJsonStorage(CUSTOM_ROLES_KEY, overlay);
  return { status: "success", deleted_role_id: roleId };
}

export async function staticAddCatalogBook(payload: AdminCatalogBookPayload) {
  const bid = (payload.book_id || "").trim() || `BKADM${Date.now().toString(36).toUpperCase()}`;
  const row: StaticCatalogRow = {
    book_id: bid,
    judul: payload.judul.trim(),
    author: payload.author.trim() || "Tim Penyusun",
    tahun: payload.tahun.trim() || String(new Date().getFullYear()),
    kategori_buku: payload.kategori_buku.trim() || "Manajemen",
    abstrak: payload.abstrak.trim(),
    source_url: payload.source_url ?? null,
  };
  const overlay = readJsonStorage<{ upserts: Record<string, StaticCatalogRow>; deleted: string[] }>(
    CUSTOM_CATALOG_KEY,
    { upserts: {}, deleted: [] },
  );
  overlay.upserts[bid] = row;
  overlay.deleted = overlay.deleted.filter((d) => d !== bid);
  writeJsonStorage(CUSTOM_CATALOG_KEY, overlay);
  return { status: "success", book: row };
}

export async function staticUpdateCatalogBook(bookId: string, payload: AdminCatalogBookPayload) {
  return staticAddCatalogBook({ ...payload, book_id: bookId });
}

export async function staticDeleteCatalogBook(bookId: string) {
  const overlay = readJsonStorage<{ upserts: Record<string, StaticCatalogRow>; deleted: string[] }>(
    CUSTOM_CATALOG_KEY,
    { upserts: {}, deleted: [] },
  );
  delete overlay.upserts[bookId];
  if (!bookId.startsWith("BKADM") && !overlay.deleted.includes(bookId)) {
    overlay.deleted.push(bookId);
  }
  writeJsonStorage(CUSTOM_CATALOG_KEY, overlay);
  return { status: "success", deleted_book_id: bookId };
}

export async function staticRunRLBenchmark() {
  const base = await loadAdminOverviewBase();
  return base.rl_benchmark;
}

export async function staticResetRL() {
  writeRLFeedback([]);
  return { status: "success", total_feedback_events: 0 };
}

export async function staticRateBookRL(payload: {
  competency_id: string;
  book_id: string;
  rating: number;
  user_id?: string;
  algorithm?: "linucb" | "thompson_sampling" | "neural_bandit";
}) {
  const [boot, catalog] = await Promise.all([loadBootstrap(), loadCatalog()]);
  const comp = boot.competencies.find((c) => c.competency_id === payload.competency_id);
  const compName = comp?.competency_name || payload.competency_id;
  const bookRow = catalog.find((b) => String(b.book_id) === String(payload.book_id));
  const bookTitle = bookRow?.judul || String(payload.book_id);
  const reward = Number(((payload.rating - 1) / 4).toFixed(2));
  const uid = payload.user_id || "pengguna";

  if (IS_SUPABASE_ENABLED && supabase) {
    const { error } = await supabase.from("elibrary_rl_feedback").upsert(
      {
        user_id: uid,
        competency_id: payload.competency_id,
        competency_name: compName,
        book_id: String(payload.book_id),
        book_title: bookTitle,
        rating: payload.rating,
        reward,
      },
      { onConflict: "user_id,book_id,competency_id" },
    );
    if (error) {
      throw new Error(error.message || "Gagal menyimpan rating buku ke database.");
    }
  }

  const list = readRLFeedback();
  const next: StoredRLFeedback = {
    timestamp: new Date().toISOString(),
    recommendation_id: `static_${Date.now()}`,
    algorithm: payload.algorithm || "linucb",
    competency_id: payload.competency_id,
    competency_name: compName,
    book_id: String(payload.book_id),
    rating: payload.rating,
    reward,
    user_id: uid,
  };
  writeRLFeedback([next, ...list].slice(0, 100));
  return {
    status: "success",
    message: "Rating buku berhasil disimpan.",
    reward,
    total_feedback_events: list.length + 1,
  };
}
