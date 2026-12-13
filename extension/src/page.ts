// Where the tab is on webnovel.com.
import { BookScraper } from "./scraper/BookScraper";

/** The id of the book in the address bar (its page or any of its chapters). */
export const currentBookId = (): string | null => BookScraper.idFromUrl(location.pathname);

/** Book page or its table of contents (not a chapter being read). */
export function onBookPage(): boolean {
  const parts = location.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("book");
  if (i < 0 || !currentBookId()) return false;
  const rest = parts.slice(i + 2);
  return rest.length === 0 || (rest.length === 1 && rest[0] === "catalog");
}
