// What books and comics share, like scraper/WebNovelScraperBase.py in the
// Python tool: requests with the user's session (and retries), the work's
// info, its table of contents and its chapters, downloaded in parallel.
import type { BaseChapter, BaseInfo, CatalogEntry, DownloadResult } from "../models/base";
import { ownBytes } from "../utils/bytes";
import { clean } from "../utils/text";

export const ORIGIN = "https://www.webnovel.com";
const RETRIES = 4;

declare const content: { fetch: typeof fetch } | undefined;

// In Firefox, content-script requests made with content.fetch behave like the
// page's own (same origin, the user's cookies); elsewhere fetch does. The
// abort signal is not passed to content.fetch: a signal made in the
// extension's context may not be accepted by the page's fetch. Stopping still
// works, as no new chapter is requested once stopped.
const pageFetch: (url: string, init: RequestInit) => Promise<Response> =
  typeof content !== "undefined" && content && typeof content.fetch === "function"
    ? (url, { signal: _signal, ...init }) => content!.fetch(url, init)
    : (url, init) => fetch(url, init);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class HttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
  }
}

export interface DownloadOptions {
  /** Chapters fetched at the same time */
  workers?: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, entry: CatalogEntry) => void;
}

export abstract class WebNovelScraperBase<Info extends BaseInfo, Chapter extends BaseChapter> {
  constructor(readonly id: string) {}

  /** "book" or "comic", as in the work's URL */
  protected abstract readonly kind: string;
  /** Finds the work's data embedded in its page */
  protected abstract readonly infoRegex: RegExp;
  /** Finds the chapter's data embedded in a chapter page */
  protected abstract readonly chapterRegex: RegExp;
  protected abstract parseInfo(data: any, synopsis: string, tags: string[]): Info;
  protected abstract parseChapter(data: any): Chapter;

  get url(): string {
    return `${ORIGIN}/${this.kind}/${this.id}`;
  }

  // ------------------------------------------------------------ requests ---

  /** GET a page as text, retrying connection errors, 429 and 5xx. */
  protected async getText(url: string, signal?: AbortSignal): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await pageFetch(url, { credentials: "include", signal });
        if (response.ok) return await response.text();
        throw new HttpError(response.status, url);
      } catch (error) {
        if (signal?.aborted) throw error;
        const retryable = !(error instanceof HttpError) || error.status === 429 || error.status >= 500;
        if (!retryable || attempt >= RETRIES - 1) throw error;
        await sleep(1000 * 2 ** attempt);
      }
    }
  }

  /** The site embeds JS object literals; drop escapes JSON does not allow. */
  protected parseEmbedded(raw: string): any {
    return JSON.parse(raw.replace(/\\(?!["\\/bfnrtu])/g, ""));
  }

  protected parseHtml(html: string): Document {
    return new DOMParser().parseFromString(html, "text/html");
  }

  // ---------------------------------------------------------------- info ---

  async fetchInfo(signal?: AbortSignal): Promise<Info> {
    const html = await this.getText(this.url, signal);
    const match = html.match(this.infoRegex);
    if (!match) throw new Error("Book information not found on the page.");
    const doc = this.parseHtml(html);

    let synopsis = "";
    const synopsisEl = doc.querySelector(".g_txt_over p.c_000");
    if (synopsisEl) {
      for (const br of synopsisEl.querySelectorAll("br")) br.replaceWith("\n");
      synopsis = (synopsisEl.textContent ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .join("\n");
    }
    const tags = [...doc.querySelectorAll(".j_tagWrap a.fs12")]
      .map((a) => (a.textContent ?? "").replace(/#/g, "").trim())
      .filter(Boolean);

    return this.parseInfo(this.parseEmbedded(match[1]), synopsis, tags);
  }

  // ---------------------------------------------------- table of contents ---

  /**
   * Every published chapter in order, auxiliary volumes included, with its
   * lock state for the current user. Auxiliary chapters are not linked from
   * the regular ones, so this is the only way to find them.
   */
  async getCatalog(signal?: AbortSignal): Promise<CatalogEntry[]> {
    const doc = this.parseHtml(await this.getText(`${this.url}/catalog`, signal));
    const entries: CatalogEntry[] = [];
    for (const volume of doc.querySelectorAll(".volume-item")) {
      const heading = volume.querySelector("h4");
      const volumeName = heading ? clean(heading.textContent) : "";
      for (const li of volume.querySelectorAll("li[data-cid]")) {
        const id = li.getAttribute("data-cid")!;
        const num = clean(li.querySelector("i._num")?.textContent);
        const icons = [...li.querySelectorAll("use")].map(
          (u) => u.getAttribute("xlink:href") || u.getAttribute("href")
        );
        entries.push({
          id,
          title: clean(li.querySelector("a")?.getAttribute("title")) || id,
          number: /^\d+$/.test(num) ? Number(num) : null,
          volume: volumeName,
          locked: icons.includes("#i-lock"),
        });
      }
    }
    if (!entries.length) throw new Error("The table of contents could not be read.");
    return entries;
  }

  // ------------------------------------------------------------ chapters ---

  async fetchChapter(chapterId: string, signal?: AbortSignal): Promise<Chapter> {
    const html = await this.getText(`${this.url}/${chapterId}`, signal);
    const match = html.match(this.chapterRegex);
    if (!match) throw new Error(`Chapter ${chapterId}: content not found.`);
    return this.parseChapter(this.parseEmbedded(match[1]));
  }

  /**
   * Download every readable chapter of the catalog, `workers` at a time.
   * Locked chapters are not fetched. When `signal` is aborted it stops and
   * returns what was downloaded so far, keeping the book in order.
   */
  async downloadChapters(
    catalog: CatalogEntry[],
    { workers = 4, signal, onProgress }: DownloadOptions = {}
  ): Promise<DownloadResult<Chapter>> {
    const readable = catalog.filter((e) => !e.locked);
    const skipped = catalog.filter((e) => e.locked);
    const results: (Chapter | undefined)[] = new Array(readable.length);
    let next = 0;
    let done = 0;
    let failed = false; // one chapter failed for good: the others stop too

    const worker = async () => {
      while (next < readable.length && !failed && !signal?.aborted) {
        const index = next++;
        try {
          results[index] = await this.fetchChapter(readable[index].id, signal);
        } catch (error) {
          if (signal?.aborted) return;
          failed = true;
          throw error;
        }
        done++;
        onProgress?.(done, readable.length, readable[index]);
      }
    };

    const outcomes = await Promise.allSettled(
      Array.from({ length: Math.max(1, Math.min(workers, readable.length || 1)) }, worker)
    );
    const failure = outcomes.find((o): o is PromiseRejectedResult => o.status === "rejected");
    const chapters: DownloadResult<Chapter>["chapters"] = [];
    for (let i = 0; i < readable.length; i++) {
      const chapter = results[i];
      if (!chapter) {
        if (failure || signal?.aborted) break; // keep the book in order
        continue;
      }
      if (chapter.isAuth === 0) skipped.push(readable[i]); // locked after all
      else chapters.push({ entry: readable[i], chapter });
    }
    if (failure && !signal?.aborted && !chapters.length) throw failure.reason;
    skipped.sort((a, b) => catalog.indexOf(a) - catalog.indexOf(b));
    return { chapters, skipped, error: failure ? (failure.reason as Error) : null };
  }

  /** The cover image, or null if it cannot be downloaded. */
  async fetchCover(url: string, signal?: AbortSignal): Promise<Uint8Array | null> {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) return null;
      const bytes = ownBytes(await response.arrayBuffer());
      return bytes.length > 500 ? bytes : null;
    } catch {
      return null;
    }
  }
}
