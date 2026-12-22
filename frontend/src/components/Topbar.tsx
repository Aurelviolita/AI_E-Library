import { ChevronRight, Menu, Settings, ShieldCheck, User } from "lucide-react";
import type { Ref } from "react";
import { nav } from "../data/navigation";
import type { Page } from "../types";
import type { AdminTab } from "../pages/AdminDashboard";
import type { UserSession } from "../api";

const ADMIN_TAB_LABELS: Record<AdminTab, string> = {
  overview: "Ringkasan & Grafik",
  users: "Manajemen Pegawai",
  roles: "Jabatan & Kompetensi",
  catalog_admin: "Manajemen Katalog",
  ai_rl: "Monitoring Sistem AI",
};

export function Topbar({
  page,
  menuButton,
  onMenu,
  session,
  onOpenProfile,
  onOpenSettings,
  isAdmin = false,
  adminTab = "overview"
}: {
  page: Page;
  menuButton: Ref<HTMLButtonElement>;
  onMenu: () => void;
  onSearch?: (query: string) => void;
  session: UserSession;
  onLogout?: () => void;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
  isAdmin?: boolean;
  adminTab?: AdminTab;
}) {
  const currentLabel =
    page === "admin"
      ? ADMIN_TAB_LABELS[adminTab]
      : nav.find((item) => item.id === page)?.label ?? "";

  return (
    <header className={`topbar ${isAdmin ? "topbar-admin" : ""}`}>
      <button ref={menuButton} className="mobile-menu icon-button" onClick={onMenu} aria-label="Buka menu navigasi">
        <Menu size={22} />
      </button>

      <div className="breadcrumb">
        {isAdmin ? (
          <>
            <span className="admin-topbar-pill">SUPER ADMIN</span>
            <ChevronRight size={13} />
            <strong>{currentLabel}</strong>
          </>
        ) : (
          <>
            <span>e-Library</span>
            <ChevronRight size={13} />
            <strong>{currentLabel}</strong>
          </>
        )}
      </div>

      <div className="topbar-session-area">
        {onOpenSettings && (
          <button
            type="button"
            className={`topbar-icon-btn ${page === "settings" ? "active" : ""}`}
            onClick={onOpenSettings}
            title="Pengaturan & Status Sistem"
            aria-label="Pengaturan & Status Sistem"
          >
            <Settings size={16} />
          </button>
        )}

        {!isAdmin && onOpenProfile ? (
          <button
            type="button"
            className="topbar-session-badge is-clickable"
            onClick={onOpenProfile}
            title="Buka Profil & Kompetensi Saya"
          >
            <div className="topbar-user-avatar">
              <User size={15} />
            </div>
            <div className="topbar-user-info">
              <span className="topbar-user-name">{session.name}</span>
              <span className="topbar-user-role">{session.current_role}</span>
            </div>
          </button>
        ) : (
          <div className={`topbar-session-badge ${isAdmin ? "is-admin" : ""}`}>
            <div className="topbar-user-avatar">
              {isAdmin ? <ShieldCheck size={15} /> : <User size={15} />}
            </div>
            <div className="topbar-user-info">
              <span className="topbar-user-name">{session.name}</span>
              <span className="topbar-user-role">{session.current_role}</span>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
