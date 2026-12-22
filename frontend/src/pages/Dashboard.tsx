import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { Book, OpenBook, Page, ReadBook } from "../types";
import { fromCatalog, searchCatalog, type DevelopmentGoal, type Health, type UserSession } from "../api";
import { Cover } from "../components/Cover";
import { SimulationSection } from "../components/SimulationSection";

export function Dashboard({
  go,
  open,
  readBook,
  session,
  targetRoleId,
  onTargetRoleChange,
  developmentGoal,
  onDevelopmentGoalChange,
  profileVersion,
  onProfileUpdated,
}: {
  go: (p: Page) => void;
  open: OpenBook;
  readBook?: ReadBook;
  health?: Health | null;
  session: UserSession;
  targetRoleId?: string;
  onTargetRoleChange?: (roleId: string) => void;
  developmentGoal?: DevelopmentGoal;
  onDevelopmentGoalChange?: (goal: DevelopmentGoal) => void;
  profileVersion?: number;
  onProfileUpdated?: () => void;
}) {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [attempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    searchCatalog("", "Semua", 0, "newest", controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setBooks(result.books.map(fromCatalog));
      })
      .catch(() => {
        /* Hero bookshelf falls back gracefully if catalog fails */
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <div className="hero-kicker">
            <span />
            PERPUSTAKAAN BERBASIS KOMPETENSI
          </div>
          <h1>
            Temukan buku{" "}
            <br />
            untuk kompetensi{" "}
            <br />
            <em>Anda.</em>
          </h1>
          <p>
            Rekomendasi bacaan adaptif sesuai profil jabatan, kompetensi aktual, dan tujuan pengembangan karier Anda.
          </p>
          <button
            className="btn btn-gold"
            onClick={() => {
              const el = document.getElementById("rekomendasi-kompetensi");
              if (el) {
                el.scrollIntoView({ behavior: "smooth" });
              } else {
                go("recommendations");
              }
            }}
          >
            Lihat rekomendasi saya <ArrowUpRight size={18} />
          </button>
          <span className="hero-footnote">Bacaan yang tepat. Perspektif yang lebih luas.</span>
        </div>
        <div className="hero-library" aria-hidden="true">
          <span className="shelf-caption">SEBUAH KOLEKSI UNTUK BERTUMBUH</span>
          <div className="shelf-backdrop" />
          <div className="hero-volumes">
            {books?.slice(0, 3).map((book, index) => (
              <Cover
                key={book.id}
                book={book}
                variant={index + 1}
                className={["volume-one", "volume-two", "volume-three"][index]}
              />
            ))}
          </div>
          <div className="shelf-ledge" />
          <span className="shelf-number">PILIHAN PUSTAKA · 01 / 03</span>
        </div>
      </section>

      <div id="rekomendasi-kompetensi">
        <SimulationSection
          open={open}
          readBook={readBook}
          session={session}
          hideTopCallout={true}
          targetRoleId={targetRoleId}
          onTargetRoleChange={onTargetRoleChange}
          developmentGoal={developmentGoal}
          onDevelopmentGoalChange={onDevelopmentGoalChange}
          profileVersion={profileVersion}
          onProfileUpdated={onProfileUpdated}
        />
      </div>
    </>
  );
}
