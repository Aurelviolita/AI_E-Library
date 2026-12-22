import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Book, Page } from "./types";
import { BookModal } from "./components/BookModal";
import { BookReader } from "./components/BookReader";
import { Topbar } from "./components/Topbar";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { Recommendations } from "./pages/Recommendations";
import { Mapping } from "./pages/Mapping";
import { Catalog } from "./pages/Catalog";
import { SettingsPage } from "./pages/SettingsPage";
import { AdminDashboard, type AdminTab } from "./pages/AdminDashboard";
import { LoginPage } from "./pages/LoginPage";
import { ProfilePage } from "./pages/ProfilePage";
import {
  findCompetency,
  getCompetencies,
  getHealth,
  logEmployeeActivity,
  type Competency,
  type DevelopmentGoal,
  type Health,
  type UserSession,
} from "./api";

function resolveInitialTargetRoleId(user: UserSession | null): string {
  if (!user?.id) return "";
  try {
    return (
      sessionStorage.getItem(`bpjs_cross_target_${user.id}`) ||
      user.target_role_id ||
      user.default_target_role_id ||
      ""
    );
  } catch {
    return user.target_role_id || user.default_target_role_id || "";
  }
}

function resolveInitialGoal(user: UserSession | null): DevelopmentGoal {
  if (!user?.id) return "promotion";
  try {
    const saved = sessionStorage.getItem(`bpjs_dev_goal_${user.id}`);
    if (saved === "promotion" || saved === "enrichment" || saved === "mutation") {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  if (user.development_goal) return user.development_goal;
  if (user.career_mode === "cross_role") return "mutation";
  if (user.career_mode === "enrichment") return "enrichment";
  return "promotion";
}

export default function App() {
  const [session, setSession] = useState<UserSession | null>(() => {
    try {
      const raw = localStorage.getItem("bpjs_elibrary_session");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [page, setPage] = useState<Page>(() => {
    try {
      const raw = localStorage.getItem("bpjs_elibrary_session");
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.role === "admin" ? "admin" : "dashboard";
    } catch {
      return "dashboard";
    }
  });
  const [adminTab, setAdminTab] = useState<AdminTab>("overview");
  const [collapsed, setCollapsed] = useState(false);
  const mobileDialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [profileVersion, setProfileVersion] = useState(0);

  function openBookDetail(book: Book) {
    setSelected(book);
    if (session?.id && session.role !== "admin") {
      void logEmployeeActivity(session.id, {
        event_type: "view_book",
        title: `Membuka detail buku "${book.title}"`,
        detail: book.author ? `Penulis: ${book.author}` : "Katalog e-Library",
        book_id: book.id,
      });
    }
  }

  function openReader(book: Book) {
    setSelected(null);
    setReadingBook(book);
    if (session?.id && session.role !== "admin") {
      void logEmployeeActivity(session.id, {
        event_type: "read_book",
        title: `Membaca "${book.title}"`,
        detail: book.category || "Pembaca Aplikasi",
        book_id: book.id,
      });
    }
  }

  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [recommendationSearch, setRecommendationSearch] = useState<{ competency: Competency | null; version: number }>({
    competency: null,
    version: 0,
  });
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [healthCheckedAt, setHealthCheckedAt] = useState<number | null>(null);
  const [healthRefresh, setHealthRefresh] = useState(0);
  const [healthChecking, setHealthChecking] = useState(true);
  const [competencies, setCompetencies] = useState<Competency[]>([]);
  const [competenciesError, setCompetenciesError] = useState(false);
  const [competenciesAttempt, setCompetenciesAttempt] = useState(0);
  const [crossTargetRoleId, setCrossTargetRoleId] = useState<string>(() => resolveInitialTargetRoleId(session));
  const [developmentGoal, setDevelopmentGoal] = useState<DevelopmentGoal>(() => resolveInitialGoal(session));

  function handleCrossTargetRoleChange(nextRoleId: string) {
    setCrossTargetRoleId(nextRoleId);
    if (session?.id) {
      try {
        sessionStorage.setItem(`bpjs_cross_target_${session.id}`, nextRoleId);
      } catch {
        // Ignore storage errors
      }
    }
  }

  function handleDevelopmentGoalChange(nextGoal: DevelopmentGoal) {
    setDevelopmentGoal(nextGoal);
    if (session?.id) {
      try {
        sessionStorage.setItem(`bpjs_dev_goal_${session.id}`, nextGoal);
      } catch {
        // Ignore storage errors
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      setHealthChecking(true);
      try {
        const status = await getHealth(controller.signal);
        if (controller.signal.aborted) return;
        setHealth(status);
        setHealthError(false);
      } catch {
        if (controller.signal.aborted) return;
        setHealthError(true);
      }
      setHealthChecking(false);
      setHealthCheckedAt(Date.now());
      timer = window.setTimeout(refresh, 30_000);
    }
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [healthRefresh]);

  useEffect(() => {
    const controller = new AbortController();
    getCompetencies(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setCompetencies(data.competencies);
        setCompetenciesError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCompetenciesError(true);
      });
    return () => controller.abort();
  }, [competenciesAttempt]);

  function navigate(next: Page) {
    mobileDialog.current?.close();
    if (next !== "recommendations") {
      setRecommendationSearch((current) => (current.competency ? { ...current, competency: null } : current));
    }
    setPage(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function search(query: string) {
    const competency = findCompetency(competencies, query);
    if (competency) {
      setRecommendationSearch(({ version }) => ({ competency, version: version + 1 }));
      navigate("recommendations");
      return;
    }
    setCatalogQuery(query);
    setCatalogVersion((version) => version + 1);
    navigate("catalog");
  }

  function refreshHealth() {
    setHealthRefresh((value) => value + 1);
  }

  function handleLogout() {
    try {
      localStorage.removeItem("bpjs_elibrary_session");
    } catch {
      // Storage access may be disabled
    }
    setSession(null);
    setCrossTargetRoleId("");
    setDevelopmentGoal("promotion");
    setPage("dashboard");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  if (!session) {
    return (
      <LoginPage
        onLogin={(newSession) => {
          setCrossTargetRoleId(resolveInitialTargetRoleId(newSession));
          setDevelopmentGoal(resolveInitialGoal(newSession));
          setSession(newSession);
          setPage(newSession.role === "admin" ? "admin" : "dashboard");
          window.scrollTo({ top: 0, behavior: "instant" });
        }}
      />
    );
  }

  const isAdmin = session.role === "admin";

  return (
    <div className={`app ${isAdmin ? "is-admin" : ""} ${collapsed ? "is-collapsed" : ""}`}>
      <aside className="sidebar">
        <Sidebar
          page={page}
          go={navigate}
          compact={collapsed}
          toggle={() => setCollapsed(!collapsed)}
          isAdmin={isAdmin}
          adminTab={adminTab}
          onSelectAdminTab={(t) => {
            setAdminTab(t);
            navigate("admin");
          }}
          onLogout={handleLogout}
        />
      </aside>
      <dialog
        ref={mobileDialog}
        className="mobile-dialog"
        aria-label="Menu navigasi"
        onClose={() => menuButton.current?.focus()}
        onClick={(event) => {
          if (event.target === mobileDialog.current) mobileDialog.current.close();
        }}
      >
        <div className="mobile-sidebar">
          <button className="mobile-close" onClick={() => mobileDialog.current?.close()} aria-label="Tutup menu">
            <X size={21} />
          </button>
          <Sidebar
            page={page}
            go={navigate}
            isAdmin={isAdmin}
            adminTab={adminTab}
            onSelectAdminTab={(t) => {
              setAdminTab(t);
              navigate("admin");
            }}
            onLogout={handleLogout}
          />
        </div>
      </dialog>
      <div className="main-shell">
        <Topbar
          page={page}
          menuButton={menuButton}
          onMenu={() => mobileDialog.current?.showModal()}
          onSearch={search}
          session={session}
          onLogout={handleLogout}
          onOpenProfile={() => navigate("profile")}
          onOpenSettings={() => navigate("settings")}
          isAdmin={isAdmin}
          adminTab={adminTab}
        />
        <main id="main-content">
          <div className="page-content" key={`${page}-${adminTab}`}>
            {page === "admin" && <AdminDashboard go={navigate} activeTab={adminTab} competencies={competencies} />}
            {page === "dashboard" && (
              <Dashboard
                go={navigate}
                open={openBookDetail}
                readBook={openReader}
                health={health}
                session={session}
                targetRoleId={crossTargetRoleId}
                onTargetRoleChange={handleCrossTargetRoleChange}
                developmentGoal={developmentGoal}
                onDevelopmentGoalChange={handleDevelopmentGoalChange}
                profileVersion={profileVersion}
                onProfileUpdated={() => setProfileVersion((v) => v + 1)}
              />
            )}
            {page === "recommendations" && (
              <Recommendations
                key={recommendationSearch.version}
                session={session}
                open={openBookDetail}
                competencies={competencies}
                initialCompetency={recommendationSearch.competency}
                competenciesError={competenciesError}
                retryCompetencies={() => setCompetenciesAttempt((value) => value + 1)}
                targetRoleId={crossTargetRoleId}
                onTargetRoleChange={handleCrossTargetRoleChange}
                developmentGoal={developmentGoal}
                onDevelopmentGoalChange={handleDevelopmentGoalChange}
              />
            )}
            {page === "mapping" && <Mapping onMapped={refreshHealth} />}
            {page === "catalog" && (
              <Catalog
                key={catalogVersion}
                open={openBookDetail}
                readBook={openReader}
                competencies={competencies}
                query={catalogQuery}
                setQuery={setCatalogQuery}
                total={health?.catalog_books_count}
              />
            )}
            {page === "profile" && (
              <ProfilePage
                session={session}
                open={openBookDetail}
                go={navigate}
                onSelectCompetency={(competencyId) => search(competencyId)}
                developmentGoal={developmentGoal}
                targetRoleId={crossTargetRoleId}
                onDevelopmentGoalChange={handleDevelopmentGoalChange}
                onTargetRoleChange={handleCrossTargetRoleChange}
                onProfileUpdated={() => setProfileVersion((v) => v + 1)}
              />
            )}
            {page === "settings" && (
              <SettingsPage
                health={health}
                healthError={healthError}
                checkedAt={healthCheckedAt}
                checking={healthChecking}
                refresh={refreshHealth}
              />
            )}
          </div>
          <footer className="app-footer">
            <span>AI e-Library BPJS Kesehatan</span>
            <span>Rekomendasi bacaan adaptif berbasis kompetensi kerja.</span>
          </footer>
        </main>
      </div>
      {selected && <BookModal key={selected.id} book={selected} onClose={() => setSelected(null)} onRead={openReader} />}
      {readingBook && <BookReader key={`reader-${readingBook.id}`} book={readingBook} onClose={() => setReadingBook(null)} />}
    </div>
  );
}
