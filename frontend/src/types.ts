export type Page = "admin" | "dashboard" | "recommendations" | "mapping" | "catalog" | "profile" | "settings";
export type Book = {
  id: string;
  title: string;
  author: string;
  year: number | string;
  score?: number;
  tags: string[];
  category: string;
  sourceUrl?: string | null;
  pdfUrl?: string | null;
  abstract?: string | null;
  isPdfModule?: boolean;
  fileSizeKb?: number;
};
export type OpenBook = (book: Book) => void;
export type ReadBook = (book: Book) => void;
