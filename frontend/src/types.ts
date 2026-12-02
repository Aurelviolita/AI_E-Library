export type Page = "admin" | "dashboard" | "recommendations" | "mapping" | "catalog" | "profile" | "settings";
export type Book = {
  id: string;
  title: string;
  author: string;
  year: number | string;
  score?: number;
  tags: string[];
  category: string;
};
export type OpenBook = (book: Book) => void;
