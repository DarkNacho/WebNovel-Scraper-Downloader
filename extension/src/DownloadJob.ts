// The download of the book open in the tab, like main.py in the Python tool:
// read the book, download its chapters, save the file. Its state is what the
// in-page panel and the toolbar popup show.
import { api, getSettings, type JobSnapshot, type JobState } from "./browser";
import { type CatalogEntry, countCatalog } from "./models/base";
import { currentBookId } from "./page";
import { BookScraper } from "./scraper/BookScraper";
import { ownBytes } from "./utils/bytes";
import { describeSkipped } from "./utils/text";

const FONT = "fonts/NotoSerif-Regular.ttf";

async function loadFont(): Promise<Uint8Array> {
  const response = await fetch(api.runtime.getURL(FONT));
  return ownBytes(await response.arrayBuffer());
}

/** Saves a file to the browser's downloads, as a link to it would. */
function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class DownloadJob {
  readonly state: JobState = {
    bookId: null,
    phase: "idle",
    book: null,
    counts: null,
    progress: { done: 0, total: 0 },
    message: "",
  };
  private scraper: BookScraper | null = null;
  private catalog: CatalogEntry[] | null = null;
  /** Set while the book is being read */
  private loading: Promise<void> | null = null;
  private controller: AbortController | null = null;

  /** @param onChange called after every state change */
  constructor(private readonly onChange: () => void) {}

  get busy(): boolean {
    return this.state.phase === "downloading" || this.state.phase === "building";
  }

  snapshot(): JobSnapshot {
    return JSON.parse(JSON.stringify({ ...this.state, onBookPage: !!currentBookId() }));
  }

  private update(changes: Partial<JobState>): void {
    Object.assign(this.state, changes);
    this.onChange();
  }

  /** Book info and table of contents of the book in the address bar. */
  ensureBook(): Promise<void> | undefined {
    const bookId = currentBookId();
    if (!bookId) return;
    if (this.state.bookId !== bookId && !this.busy) {
      Object.assign(this.state, { bookId, phase: "idle", book: null, counts: null, message: "" });
      this.scraper = new BookScraper(bookId);
      this.catalog = null;
      this.loading = null;
    }
    if (this.loading) return this.loading;
    if (this.state.phase !== "idle" && this.state.phase !== "error") return;
    this.update({ phase: "loading", message: "Reading the table of contents..." });
    const scraper = this.scraper!;
    this.loading = (async () => {
      try {
        const [book, catalog] = await Promise.all([scraper.fetchInfo(), scraper.getCatalog()]);
        this.catalog = catalog;
        this.update({ phase: "ready", book, counts: countCatalog(catalog), message: "" });
      } catch (error) {
        this.loading = null;
        this.update({ phase: "error", message: `Could not read this book: ${message(error)}` });
      }
    })();
    return this.loading;
  }

  async start(): Promise<void> {
    if (this.busy) return;
    if (this.state.phase === "done") {
      // Read the table of contents again: chapters may have been unlocked
      Object.assign(this.state, { phase: "idle", message: "" });
      this.loading = null;
    }
    await this.ensureBook();
    if (this.state.phase !== "ready" && this.state.phase !== "done") return;

    const { workers, format } = await getSettings();
    const controller = (this.controller = new AbortController());
    const scraper = this.scraper!;
    const book = this.state.book!;
    this.update({
      phase: "downloading",
      progress: { done: 0, total: this.state.counts!.readable },
      message: "Downloading chapters...",
    });

    try {
      const result = await scraper.downloadChapters(this.catalog!, {
        workers,
        signal: controller.signal,
        onProgress: (done, total) => this.update({ progress: { done, total } }),
      });
      const stopped = controller.signal.aborted;

      // Same chapters either way: only the file built from them changes
      this.update({ phase: "building", message: `Building the ${format === "pdf" ? "PDF" : "EPUB"}...` });
      const saved = await scraper.save(book, result, format, loadFont);
      saveFile(saved.blob, saved.fileName);

      let text = `Saved ${result.chapters.length} chapters.`;
      if (result.skipped.length) {
        text += ` Skipped ${result.skipped.length} locked: ${describeSkipped(result.skipped)}.`;
      }
      if (stopped) text += " Stopped before the end.";
      if (result.error) text += ` Stopped by an error: ${result.error.message}`;
      this.update({ phase: "done", message: text });
    } catch (error) {
      this.update({ phase: "error", message: `Download failed: ${message(error)}` });
    } finally {
      this.controller = null;
    }
  }

  stop(): void {
    this.controller?.abort();
  }
}
