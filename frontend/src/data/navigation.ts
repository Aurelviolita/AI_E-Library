import { FileSearch, LayoutGrid, Library, Settings, Sparkles, UserCheck } from "lucide-react";

export const nav = [
  { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { id: "recommendations", label: "Rekomendasi", icon: Sparkles },
  { id: "mapping", label: "Pemetaan", icon: FileSearch },
  { id: "catalog", label: "Katalog", icon: Library },
  { id: "profile", label: "Profil", icon: UserCheck },
  { id: "settings", label: "Pengaturan", icon: Settings },
] as const;
