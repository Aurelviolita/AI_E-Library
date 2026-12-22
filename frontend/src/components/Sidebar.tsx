import {
  BarChart3,
  BookOpen,
  Briefcase,
  Cpu,
  FileSearch,
  Library,
  LogOut,
  ShieldCheck,
  Users,
} from "lucide-react";
import { nav } from "../data/navigation";
import type { Page } from "../types";
import type { AdminTab } from "../pages/AdminDashboard";
import { Brand } from "./Brand";

const ADMIN_SECTION_ITEMS: { id: AdminTab; label: string; icon: typeof BarChart3 }[] = [
  { id: "overview", label: "Ringkasan & Grafik", icon: BarChart3 },
  { id: "users", label: "Manajemen Pegawai", icon: Users },
  { id: "roles", label: "Jabatan & Kompetensi", icon: Briefcase },
  { id: "catalog_admin", label: "Manajemen Katalog", icon: BookOpen },
  { id: "ai_rl", label: "Monitoring Sistem AI", icon: Cpu },
];

export function Sidebar({
  page,
  go,
  compact = false,
  isAdmin = false,
  adminTab = "overview",
  onSelectAdminTab,
  onLogout,
}: {
  page: Page;
  go: (page: Page) => void;
  compact?: boolean;
  toggle?: () => void;
  isAdmin?: boolean;
  adminTab?: AdminTab;
  onSelectAdminTab?: (tab: AdminTab) => void;
  onLogout?: () => void;
}) {
  return (
    <>
      {isAdmin ? (
        <div className="brand">
          <div className="brand-icon admin-brand-icon">
            <ShieldCheck size={20} />
          </div>
          {!compact && (
            <strong>
              Admin Hub
              <span>BPJS E-LIBRARY</span>
            </strong>
          )}
        </div>
      ) : (
        <Brand compact={compact} />
      )}

      <div className="nav-divider" />

      {isAdmin ? (
        <nav aria-label="Navigasi Administrator">
          {ADMIN_SECTION_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = page === "admin" && adminTab === id;
            return (
              <button
                key={id}
                title={compact ? label : undefined}
                aria-label={compact ? label : undefined}
                aria-current={active ? "page" : undefined}
                className={`nav-item ${active ? "active" : ""}`}
                onClick={() => onSelectAdminTab?.(id)}
              >
                <Icon size={18} strokeWidth={1.75} />
                {!compact && <span>{label}</span>}
              </button>
            );
          })}

          <div className="nav-divider nav-divider-sub" />

          <button
            title={compact ? "Pemetaan Buku Baru" : undefined}
            className={`nav-item ${page === "mapping" ? "active" : ""}`}
            onClick={() => go("mapping")}
          >
            <FileSearch size={18} strokeWidth={1.7} />
            {!compact && <span>Pemetaan Buku Baru</span>}
          </button>
          <button
            title={compact ? "Pratinjau Katalog" : undefined}
            className={`nav-item ${page === "catalog" ? "active" : ""}`}
            onClick={() => go("catalog")}
          >
            <Library size={18} strokeWidth={1.7} />
            {!compact && <span>Pratinjau Katalog</span>}
          </button>
        </nav>
      ) : (
        <nav aria-label="Navigasi utama">
          {nav
            .filter((n) => n.id !== "settings" && n.id !== "mapping")
            .map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                title={compact ? label : undefined}
                aria-label={compact ? label : undefined}
                aria-current={page === id ? "page" : undefined}
                className={`nav-item ${page === id ? "active" : ""}`}
                onClick={() => go(id)}
              >
                <Icon size={18} strokeWidth={1.7} />
                {!compact && <span>{label}</span>}
              </button>
            ))}
        </nav>
      )}

      <div className="sidebar-bottom">
        {onLogout && (
          <button
            type="button"
            className="nav-item sidebar-logout-btn"
            onClick={onLogout}
            title={compact ? "Keluar" : undefined}
            aria-label="Keluar dari sesi"
          >
            <LogOut size={18} strokeWidth={1.7} />
            {!compact && <span>Keluar</span>}
          </button>
        )}
      </div>
    </>
  );
}
