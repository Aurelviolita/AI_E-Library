import { BookMarked, FileSearch, LayoutGrid, Library, Settings, UserCheck } from "lucide-react";

export const nav = [
  { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { id: "recommendations", label: "Rekomendasi", icon: BookMarked },
  { id: "mapping", label: "Pemetaan", icon: FileSearch },
  { id: "catalog", label: "Katalog", icon: Library },
  { id: "profile", label: "Profil", icon: UserCheck },
  { id: "settings", label: "Pengaturan", icon: Settings },
] as const;
