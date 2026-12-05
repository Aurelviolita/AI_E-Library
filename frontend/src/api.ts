import type { Book } from "./types";
import { catalogGroups, type CatalogGroup } from "./data/categories";
import {
  staticDeleteRegisteredUser,
  staticGetAdminOverview,
  staticGetBookAccess,
  staticGetBookDetail,
  staticGetCompetencies,
  staticGetHealth,
  staticGetJobRoles,
  staticGetRecommendations,
  staticGetSimulationProfiles,
  staticGetSimulationRecommendation,
  staticLogin,
  staticMapBook,
  staticMatchJobRoles,
  staticPersonalizedLearning,
  staticRateBookRL,
  staticRegister,
  staticResetRL,
  staticRunRLBenchmark,
  staticSearchCatalog,
} from "./staticEngine";

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === "true";

export type Competency = { competency_id: string; competency_name: string };

export type Health = {
  status: string;
  version: string;
  active_model: string;
  model_type: string;
  is_fallback: boolean;
  catalog_books_count: number;
  competencies_count: number;
  embedding_dimension?: number | null;
  catalog_exported_at?: string | null;
};

type CatalogBook = {
  book_id: string;
  judul: string;
  author: string;
  tahun: string | number;
  kategori_buku?: string;
  kategori?: string;
};

type ScoredBook = CatalogBook & { rank: number; score: number; model: string; is_fallback: boolean };

export type RecommendationsResult = { competency_name: string; competency_id: string; books: ScoredBook[] };
export type CatalogSort = "newest" | "oldest" | "title";
export const catalogPageSize = 8;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Layanan tidak dapat diakses. Coba lagi.");
  }
  return response.json();
}

function post<T>(endpoint: string, payload: object, signal?: AbortSignal) {
  return request<T>(`/api/v1/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
}

export function getCompetencies(signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetCompetencies();
  return request<{ competencies: Competency[] }>("/api/v1/competencies", { signal });
}

export function getHealth(signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetHealth();
  return request<Health>("/health", { signal, cache: "no-store" });
}

export function getRecommendations(competencyId: string, category: CatalogGroup | "", signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetRecommendations(competencyId, category);
  return post<RecommendationsResult>("recommend-books", {
    competency_id: competencyId,
    top_k: 20,
    categories: category ? catalogGroups[category] : undefined,
  }, signal);
}

export function mapBook(title: string, abstract: string, signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticMapBook(title, abstract);
  return post<{ query_title: string; recommendations: (Competency & { score: number; model: string; is_fallback: boolean })[] }>(
    "recommend-competencies",
    { title, abstract, top_k: 5 },
    signal,
  );
}

export function getBookDetail(id: string, signal: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetBookDetail(id);
  return request<{ book_id: string; abstrak: string; source_url?: string | null }>(`/api/v1/catalog/${encodeURIComponent(id)}`, { signal });
}

export function searchCatalog(term: string, category: CatalogGroup | "Semua", offset: number, sort: CatalogSort, signal: AbortSignal) {
  if (IS_STATIC_MODE) return staticSearchCatalog(term, category, offset, sort, catalogPageSize);
  const params = new URLSearchParams({ q: term, limit: String(catalogPageSize), offset: String(offset), sort });
  if (category !== "Semua") {
    for (const value of catalogGroups[category]) params.append("category", value);
  }
  return request<{ books: CatalogBook[]; total_matched: number }>(`/api/v1/catalog?${params}`, { signal });
}

export function fromCatalog(book: CatalogBook): Book {
  return {
    id: book.book_id,
    title: book.judul,
    author: book.author,
    year: book.tahun,
    category: book.kategori_buku ?? book.kategori ?? "",
    tags: [],
  };
}

export function fromRecommendation(book: ScoredBook, competency: string): Book {
  return { ...fromCatalog(book), score: book.score, tags: [competency] };
}

export function findCompetency(competencies: Competency[], query: string) {
  const term = query.trim().toLowerCase();
  return competencies.find(({ competency_id, competency_name }) =>
    [competency_name, competency_id, `${competency_name} (${competency_id})`]
      .some((value) => value.toLowerCase() === term),
  );
}

export type BookAccess = { book_id: string; source_url: string | null; preview_url: string | null; web_reader_url: string | null; viewability: string; is_full_readable: boolean; verification: string };
export function getBookAccess(id: string, signal: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetBookAccess(id);
  return request<BookAccess>(`/api/v1/catalog/${encodeURIComponent(id)}/access`, { signal });
}

export function getPersonalizedLearning(
  payload: {
    assessment_source: "simulasi" | "hasil_asesmen_resmi";
    assessments: { competency_id: string; current_level: number; required_level: number; importance: number }[];
    scale_max: number;
    top_k: number;
    retrieval_mode: "dense" | "hybrid";
  },
  signal?: AbortSignal,
) {
  if (IS_STATIC_MODE) return staticPersonalizedLearning(payload);
  return post<{
    gap_count: number;
    gaps: { competency_id: string; competency_name: string; gap: number; priority: number }[];
    books: SimulationBook[];
  }>("personalized-learning", payload, signal);
}

export type SimulationAssessment = {
  competency_id: string;
  competency_name: string;
  current_level: number;
  required_level: number;
  importance: number;
  gap: number;
  priority_label: string;
  notes?: string;
};

export type CareerMode = "single_step" | "full_roadmap" | "enrichment" | "cross_role";

export type CareerRoadmapStep = {
  step: number;
  role_id: string;
  jabatan: string;
  pangkat: string;
  level_summary: string;
  connector_label?: string;
  is_current: boolean;
  is_target: boolean;
};

export type SimulationProfile = {
  id: string;
  name: string;
  job_role_id?: string;
  current_role: string;
  target_role: string;
  target_role_id?: string;
  default_target_role_id?: string;
  suggested_target_role_ids?: string[];
  scenario_type: "single_gap" | "multi_gap" | "zero_gap";
  career_mode?: CareerMode;
  focus_gap_level?: number | null;
  scenario_badge: string;
  scenario_title: string;
  narrative: string;
  top_gap_summary?: string;
  recommendation_focus_note?: string;
  career_roadmap?: CareerRoadmapStep[];
  assessments: SimulationAssessment[];
  upskilling_tracks?: {
    competency_id: string;
    competency_name: string;
    group?: string;
    quota?: number;
    topic: string;
    description?: string;
  }[];
};

export type SimulationBook = {
  book_id: string | number;
  judul: string;
  author: string;
  tahun?: string | number;
  kategori_buku?: string;
  kategori?: string;
  target_competency_id: string;
  target_competency_name: string;
  enrichment_group?: string;
  topic_label?: string;
  reason: string;
  personalized_score: number;
  score?: number;
  raw_score?: number;
  rrf_score?: number | null;
  score_label?: string;
  score_detail?: string;
  rank: number;
  model?: string;
  retrieval_mode?: "dense" | "hybrid";
  source_url?: string | null;
  google_id?: string | null;
  embed_url?: string | null;
  reader_url?: string | null;
};

export type SimulationResult = {
  status: string;
  profile: SimulationProfile;
  scenario_type: "single_gap" | "multi_gap" | "zero_gap";
  career_mode?: CareerMode;
  is_upskilling: boolean;
  gap_count: number;
  focus_gap_level?: number | null;
  recommendation_focus_note?: string;
  top_gap_summary?: string;
  target_role_detail?: {
    role_id: string;
    jabatan: string;
    pangkat: string;
    unit_kerja: string;
    direktorat: string;
  };
  target_assessments?: SimulationAssessment[];
  gaps: {
    competency_id: string;
    competency_name: string;
    current_level: number;
    required_level: number;
    gap: number;
    priority: number;
  }[];
  books: SimulationBook[];
  summary_note: string;
  retrieval_mode: "dense" | "hybrid";
};

export function getSimulationProfiles(signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetSimulationProfiles();
  return request<{ status: string; profiles: SimulationProfile[] }>("/api/v1/simulation/profiles", { signal });
}

export function getSimulationRecommendation(
  userId: string,
  mode: "dense" | "hybrid" = "dense",
  topK: number = 10,
  signal?: AbortSignal,
  targetRoleId?: string
) {
  if (IS_STATIC_MODE) return staticGetSimulationRecommendation(userId, mode, topK, targetRoleId);
  const params = new URLSearchParams({
    retrieval_mode: mode,
    top_k: String(topK),
  });
  if (targetRoleId) {
    params.set("target_role_id", targetRoleId);
  }
  return request<SimulationResult>(
    `/api/v1/simulation/recommend/${encodeURIComponent(userId)}?${params.toString()}`,
    { signal }
  );
}

export function fromSimulationBook(book: SimulationBook): Book {
  const bestScore =
    (book.raw_score && book.raw_score > 0.1 ? book.raw_score : undefined) ??
    (book.score && book.score > 0.1 ? book.score : undefined) ??
    book.personalized_score;
  return {
    id: String(book.book_id),
    title: book.judul,
    author: book.author,
    year: book.tahun || "",
    score: bestScore,
    tags: [book.target_competency_name || book.target_competency_id].filter(Boolean),
    category: book.kategori_buku || book.kategori || "",
    sourceUrl: book.source_url ?? null,
  };
}

export type JobRoleSkill = {
  competency_id: string;
  competency_name: string;
  required_level: number;
  importance: number;
  status_label: string;
};

export type JobRole = {
  role_id: string;
  no: number;
  kode_satker: string;
  direktorat: string;
  unit_kerja: string;
  jabatan: string;
  pangkat: string;
  display_label: string;
  skills: JobRoleSkill[];
};

export type RegisterSkillInput = {
  competency_id: string;
  mastered: boolean;
  current_level?: number;
  required_level?: number;
};

export type JobRoleMatch = {
  role_id: string;
  jabatan: string;
  display_label: string;
  unit_kerja: string;
  direktorat: string;
  match_pct: number;
  matched_count: number;
  total_role_skills: number;
  matched_skills: string[];
  missing_skills: { competency_id: string; competency_name: string; required_level: number }[];
};

export function matchJobRolesApi(skillIds: string[], topK: number = 3, signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticMatchJobRoles(skillIds, topK);
  return post<{ status: string; total_matched: number; matches: JobRoleMatch[] }>(
    "job-roles/match",
    { skill_ids: skillIds, top_k: topK },
    signal
  );
}

export type RegisterPayload = {
  name: string;
  username: string;
  password: string;
  job_role_id: string;
  skills: RegisterSkillInput[];
};

export type UserSession = {
  id: string;
  username: string;
  name: string;
  role?: "user" | "admin";
  current_role: string;
  target_role: string;
  scenario_type: "single_gap" | "multi_gap" | "zero_gap";
  career_mode?: CareerMode;
  default_target_role_id?: string;
  scenario_badge: string;
  top_gap_summary?: string;
  job_role_id?: string;
  unit_kerja?: string;
  session_token: string;
};

export type AdminUserRecord = {
  id: string;
  username: string;
  name: string;
  source: string;
  can_delete: boolean;
  current_role: string;
  scenario_type: "single_gap" | "multi_gap" | "zero_gap";
  scenario_badge: string;
  gap_count: number;
  mastered_count: number;
  top_gap_summary: string;
  assessments: SimulationAssessment[];
};

export type RLPolicySummary = {
  algorithm: string;
  learns_from_feedback: boolean;
  updates: number;
  avg_observed_reward: number;
};

export type RLBenchmarkRow = {
  algorithm: string;
  is_rl: boolean;
  rounds: number;
  cumulative_reward: number;
  average_reward: number;
  final_20_avg_reward: number;
  cumulative_pseudo_regret: number;
  avg_step_latency_ms: number;
  total_time_ms: number;
};

export type RLCurvePoint = {
  round: number;
  cumulative_avg_reward: number;
  window_avg_reward: number;
};

export type AdminOverviewResponse = {
  status: string;
  kpis: {
    total_users: number;
    demo_users: number;
    registered_users: number;
    total_job_roles: number;
    total_competencies: number;
    total_books: number;
    total_rl_feedback: number;
    total_active_gaps: number;
  };
  scenario_distribution: { key: string; label: string; count: number }[];
  top_gap_competencies: {
    competency_id: string;
    competency_name: string;
    affected_users: number;
    avg_gap: number;
    max_gap: number;
  }[];
  catalog_categories: { category: string; count: number }[];
  job_skill_distribution: { label: string; skill_count: number; roles_count: number }[];
  users: AdminUserRecord[];
  model_comparison: {
    status: string;
    comparison_mode: string;
    total_models: number;
    nlp_metrics: {
      model: string;
      "ndcg@3": number;
      "ndcg@5": number;
      "recall@5": number;
      "map@5": number;
      "precision@3": number;
      "hitrate@5": number;
      catalog_coverage_pct: number;
      avg_latency_ms: number;
    }[];
  };
  rl_status: {
    status: string;
    context_dimension: number;
    total_feedback_events: number;
    policies: Record<string, RLPolicySummary>;
  };
  rl_recent_feedback: {
    timestamp: string;
    recommendation_id: string;
    algorithm: string;
    competency_id: string;
    competency_name: string;
    book_id: string;
    rating: number;
    reward: number;
    user_id: string;
  }[];
  rl_benchmark: {
    status: string;
    evaluation_scope: string;
    is_simulated_reward: boolean;
    seed: number;
    rounds: number;
    competencies_tested: string[];
    results: RLBenchmarkRow[];
    learning_curves?: Record<string, RLCurvePoint[]>;
    disclaimer: string;
  };
};

export function getAdminOverview(signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetAdminOverview();
  return request<AdminOverviewResponse>("/api/v1/admin/overview", { signal, cache: "no-store" });
}

export function deleteRegisteredUserApi(userId: string, signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticDeleteRegisteredUser(userId);
  return request<{ status: string; deleted_user_id: string }>(
    `/api/v1/admin/users/${encodeURIComponent(userId)}`,
    { method: "DELETE", signal }
  );
}

export function runRLBenchmarkApi(nRounds: number = 80, seed: number = 42, signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticRunRLBenchmark();
  return post<AdminOverviewResponse["rl_benchmark"]>(
    "rl/benchmark",
    { n_rounds: nRounds, seed },
    signal
  );
}

export function resetRLApi(signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticResetRL();
  return post<{ status: string; total_feedback_events: number }>("rl/reset", {}, signal);
}

export function rateBookRLApi(
  payload: {
    competency_id: string;
    book_id: string;
    rating: number;
    current_level?: number;
    required_level?: number;
    importance?: number;
    user_id?: string;
    algorithm?: "linucb" | "thompson_sampling" | "neural_bandit";
  },
  signal?: AbortSignal
) {
  if (IS_STATIC_MODE) return staticRateBookRL(payload);
  return post<{
    status: string;
    message: string;
    reward: number;
    total_feedback_events: number;
  }>("rl/rate", payload, signal);
}

export function getJobRoles(signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticGetJobRoles();
  return request<{ status: string; total_roles: number; roles: JobRole[] }>("/api/v1/job-roles", { signal });
}

export function registerApi(payload: RegisterPayload, signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticRegister(payload);
  return post<{ status: string; session_token: string; user: Omit<UserSession, "session_token">; profile: SimulationProfile }>(
    "auth/register",
    payload,
    signal
  );
}

export function loginApi(username: string, password: string = "password", signal?: AbortSignal) {
  if (IS_STATIC_MODE) return staticLogin(username, password);
  return post<{ status: string; session_token: string; user: Omit<UserSession, "session_token"> }>(
    "auth/login",
    { username, password },
    signal
  );
}
