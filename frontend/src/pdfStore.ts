import { IS_STATIC_MODE } from "./api";
import type { Book } from "./types";

export type PdfModule = {
  id: string;
  title: string;
  author: string;
  year: string;
  category: string;
  competency_id: string;
  competency_name: string;
  description: string;
  pdf_url: string;
  is_builtin: boolean;
  file_size_kb: number;
  created_at: string;
};

export type CreatePdfModuleInput = {
  file: File;
  title: string;
  author: string;
  year: string;
  category: string;
  competency_id: string;
  competency_name: string;
  description: string;
};

const DB_NAME = "elibrary_pdf_modules_v1";
const STORE_NAME = "modules";
const DB_VERSION = 1;
const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB

type StoredPdfRecord = {
  id: string;
  title: string;
  author: string;
  year: string;
  category: string;
  competency_id: string;
  competency_name: string;
  description: string;
  file_size_kb: number;
  created_at: string;
  blob: Blob;
};

const blobUrlCache = new Map<string, string>();

export function getBuiltinPdfModules(): PdfModule[] {
  const base = import.meta.env.BASE_URL || "/";
  return [
    {
      id: "PDF-BUILTIN-01",
      title: "Panduan Praktis Manajemen Pengadaan (Procurement)",
      author: "Tim Pengembangan Kompetensi",
      year: "2026",
      category: "Modul PDF Internal",
      competency_id: "C050",
      competency_name: "Procurement",
      description:
        "Modul pembelajaran penuh 4 halaman membahas siklus end-to-end pengadaan strategis, penyusunan HPS berbasis Total Cost of Ownership, evaluasi penawaran teknis-komersial, pengendalian SLA kontrak vendor, serta checklist kesiapan analis pengadaan.",
      pdf_url: `${base}sample-pdfs/modul-pengadaan-strategis.pdf`,
      is_builtin: true,
      file_size_kb: 12,
      created_at: "2026-01-15T00:00:00Z",
    },
    {
      id: "PDF-BUILTIN-02",
      title: "Modul Ringkas Manajemen Risiko & Tata Kelola",
      author: "Divisi Tata Kelola & Kepatuhan",
      year: "2026",
      category: "Modul PDF Internal",
      competency_id: "C052",
      competency_name: "Risk Management",
      description:
        "Modul pembelajaran penuh 3 halaman mengenai lima pilar tata kelola organisasi, penyusunan Risk Register hidup (Sebab -> Peristiwa -> Dampak), matriks respons risiko 4T, serta penetapan Key Risk Indicator (KRI) untuk peran strategis.",
      pdf_url: `${base}sample-pdfs/modul-manajemen-risiko-tata-kelola.pdf`,
      is_builtin: true,
      file_size_kb: 9,
      created_at: "2026-01-16T00:00:00Z",
    },
  ];
}

export function pdfModuleToBook(mod: PdfModule): Book {
  return {
    id: mod.id,
    title: mod.title,
    author: mod.author,
    year: mod.year,
    category: mod.category || "Modul PDF Internal",
    tags: [mod.competency_name || mod.competency_id].filter(Boolean),
    pdfUrl: mod.pdf_url,
    abstract: mod.description,
    isPdfModule: true,
    fileSizeKb: mod.file_size_kb,
  };
}

function openPdfDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Browser tidak mendukung penyimpanan PDF lokal."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Gagal membuka database PDF lokal."));
  });
}

function resolveBlobUrl(id: string, blob: Blob): string {
  const cached = blobUrlCache.get(id);
  if (cached) return cached;
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(id, url);
  return url;
}

async function listStaticUploadedPdfModules(): Promise<PdfModule[]> {
  try {
    const db = await openPdfDb();
    const records = await new Promise<StoredPdfRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredPdfRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records
      .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
      .map((rec) => ({
        id: rec.id,
        title: rec.title,
        author: rec.author,
        year: rec.year,
        category: rec.category || "Modul PDF Internal",
        competency_id: rec.competency_id,
        competency_name: rec.competency_name,
        description: rec.description,
        pdf_url: resolveBlobUrl(rec.id, rec.blob),
        is_builtin: false,
        file_size_kb: rec.file_size_kb,
        created_at: rec.created_at,
      }));
  } catch {
    return [];
  }
}

export async function listPdfModules(signal?: AbortSignal): Promise<PdfModule[]> {
  const builtins = getBuiltinPdfModules();
  if (IS_STATIC_MODE) {
    const uploaded = await listStaticUploadedPdfModules();
    return [...uploaded, ...builtins];
  }
  try {
    const res = await fetch("/api/v1/pdf-modules", { signal, cache: "no-store" });
    if (!res.ok) return builtins;
    const data = (await res.json()) as { modules?: PdfModule[] };
    const uploaded = Array.isArray(data.modules) ? data.modules : [];
    return [...uploaded, ...builtins];
  } catch {
    return builtins;
  }
}

export async function uploadPdfModule(input: CreatePdfModuleInput): Promise<PdfModule> {
  const { file } = input;
  if (!file) throw new Error("Pilih file PDF terlebih dahulu.");
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith(".pdf") && file.type !== "application/pdf") {
    throw new Error("Format file harus PDF (.pdf).");
  }
  if (file.size <= 0) {
    throw new Error("File PDF kosong.");
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("Ukuran file PDF maksimal 20 MB.");
  }

  const title = input.title.trim() || file.name.replace(/\.pdf$/i, "");
  const author = input.author.trim() || "Tim Internal";
  const year = input.year.trim() || String(new Date().getFullYear());
  const category = input.category.trim() || "Modul PDF Internal";
  const description =
    input.description.trim() ||
    `Modul PDF internal "${title}" yang diunggah untuk dibaca penuh di dalam aplikasi e-Library.`;

  if (IS_STATIC_MODE) {
    const id = `PDF-USR-${Date.now()}`;
    const blob = new Blob([await file.arrayBuffer()], { type: "application/pdf" });
    const record: StoredPdfRecord = {
      id,
      title,
      author,
      year,
      category,
      competency_id: input.competency_id,
      competency_name: input.competency_name,
      description,
      file_size_kb: Math.max(1, Math.round(file.size / 1024)),
      created_at: new Date().toISOString(),
      blob,
    };
    const db = await openPdfDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Gagal menyimpan PDF di perangkat."));
    });
    db.close();
    return {
      id: record.id,
      title: record.title,
      author: record.author,
      year: record.year,
      category: record.category,
      competency_id: record.competency_id,
      competency_name: record.competency_name,
      description: record.description,
      pdf_url: resolveBlobUrl(record.id, record.blob),
      is_builtin: false,
      file_size_kb: record.file_size_kb,
      created_at: record.created_at,
    };
  }

  const form = new FormData();
  form.append("file", file);
  form.append("title", title);
  form.append("author", author);
  form.append("year", year);
  form.append("category", category);
  form.append("competency_id", input.competency_id);
  form.append("competency_name", input.competency_name);
  form.append("description", description);

  const res = await fetch("/api/v1/pdf-modules", {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Gagal mengunggah modul PDF.");
  }
  const data = (await res.json()) as { module: PdfModule };
  return data.module;
}

export async function deletePdfModule(moduleId: string): Promise<void> {
  if (IS_STATIC_MODE) {
    const cachedUrl = blobUrlCache.get(moduleId);
    if (cachedUrl) {
      URL.revokeObjectURL(cachedUrl);
      blobUrlCache.delete(moduleId);
    }
    const db = await openPdfDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(moduleId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Gagal menghapus modul PDF."));
    });
    db.close();
    return;
  }
  const res = await fetch(`/api/v1/pdf-modules/${encodeURIComponent(moduleId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Gagal menghapus modul PDF.");
  }
}
