// Reads WebNovel books from inside www.webnovel.com, with the user's own
// session: book info, the table of contents (every chapter, its volume and
// whether it is locked for this user) and the chapters themselves.
"use strict";

const WN = (() => {
  const ORIGIN = "https://www.webnovel.com";
  const RETRIES = 4;

  // In Firefox, content-script requests made with content.fetch behave like
  // the page's own (same origin, the user's cookies); elsewhere fetch does.
  // (The abort signal is not passed to content.fetch: a signal made in the
  // extension's context may not be accepted by the page's fetch. Stopping
  // still works, as no new chapter is requested once stopped.)
  const firefoxPageFetch =
    typeof content !== "undefined" && content && typeof content.fetch === "function";
  const pageFetch = firefoxPageFetch
    ? (url, { signal, ...init }) => content.fetch(url, init)
    : (url, init) => fetch(url, init);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  class HttpError extends Error {
    constructor(status, url) {
      super(`HTTP ${status} for ${url}`);
      this.status = status;
    }
  }

  /** GET a page as text, retrying connection errors, 429 and 5xx. */
  async function getText(url, signal) {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await pageFetch(url, { credentials: "include", signal });
        if (response.ok) return await response.text();
        throw new HttpError(response.status, url);
      } catch (error) {
        if (signal && signal.aborted) throw error;
        const retryable = !(error instanceof HttpError) || error.status === 429 || error.status >= 500;
        if (!retryable || attempt >= RETRIES - 1) throw error;
        await sleep(1000 * 2 ** attempt);
      }
    }
  }

  /** The site embeds JS object literals; drop escapes JSON does not allow. */
  function parseEmbedded(raw) {
    return JSON.parse(raw.replace(/\\(?!["\\/bfnrtu])/g, ""));
  }

  const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

  function bookIdFromUrl(url) {
    const match = String(url).match(/\/book\/(?:[^/?#]*_)?(\d{6,})/);
    return match ? match[1] : null;
  }

  function parseHtml(html) {
    return new DOMParser().parseFromString(html, "text/html");
  }

  async function getBook(bookId, signal) {
    const url = `${ORIGIN}/book/${bookId}`;
    const html = await getText(url, signal);
    const match = html.match(/g_data\.book\s*=\s*(\{[\s\S]*?\})\s*,\s*g_data\./);
    if (!match) throw new Error("Book information not found on the page.");
    const info = parseEmbedded(match[1]).bookInfo;
    const doc = parseHtml(html);

    let synopsis = "";
    const synopsisEl = doc.querySelector(".g_txt_over p.c_000");
    if (synopsisEl) {
      for (const br of synopsisEl.querySelectorAll("br")) br.replaceWith("\n");
      synopsis = synopsisEl.textContent
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .join("\n");
    }
    const tags = [...doc.querySelectorAll(".j_tagWrap a.fs12")]
      .map((a) => a.textContent.replace(/#/g, "").trim())
      .filter(Boolean);

    return {
      id: String(info.bookId),
      title: clean(info.bookName),
      author: clean(info.authorName),
      language: info.languageName || "en",
      totalChapters: info.totalChapterNum ?? info.chapterNum ?? null,
      synopsis,
      tags,
      url,
      cover: `https://book-pic.webnovel.com/bookcover/${info.bookId}`,
    };
  }

  /**
   * Every published chapter in order, auxiliary volumes included, with its
   * lock state for the current user: [{ id, title, number, volume, locked }]
   * (number is the one the site shows; null for auxiliary chapters).
   */
  async function getCatalog(bookId, signal) {
    const doc = parseHtml(await getText(`${ORIGIN}/book/${bookId}/catalog`, signal));
    const entries = [];
    for (const volume of doc.querySelectorAll(".volume-item")) {
      const heading = volume.querySelector("h4");
      const volumeName = heading ? clean(heading.textContent) : "";
      for (const li of volume.querySelectorAll("li[data-cid]")) {
        const link = li.querySelector("a");
        const num = clean(li.querySelector("i._num")?.textContent);
        const icons = [...li.querySelectorAll("use")].map(
          (u) => u.getAttribute("xlink:href") || u.getAttribute("href")
        );
        entries.push({
          id: li.getAttribute("data-cid"),
          title: clean(link?.getAttribute("title")) || li.getAttribute("data-cid"),
          number: /^\d+$/.test(num) ? Number(num) : null,
          volume: volumeName,
          locked: icons.includes("#i-lock"),
        });
      }
    }
    if (!entries.length) throw new Error("The table of contents could not be read.");
    return entries;
  }

  async function getChapter(bookId, chapterId, signal) {
    const html = await getText(`${ORIGIN}/book/${bookId}/${chapterId}`, signal);
    const match = html.match(/var chapInfo\s*=\s*(\{[\s\S]*?\});/);
    if (!match) throw new Error(`Chapter ${chapterId}: content not found.`);
    return parseEmbedded(match[1]).chapterInfo;
  }

  /** The chapter text as an HTML fragment, one <p> per paragraph. */
  function chapterHtml(chapter) {
    return (chapter.contents || [])
      .map(({ content: text = "" }) => {
        const t = text.trim();
        return t.startsWith("<p>") || t.endsWith("</p>") ? text : `<p>${text}</p>`;
      })
      .join("\n");
  }

  /**
   * Download every readable chapter of the catalog, `workers` at a time.
   * Returns { chapters: [{ entry, chapter }] in book order, skipped: [entry] }.
   * When `signal` is aborted it stops and returns what was downloaded so far.
   */
  async function downloadChapters(bookId, catalog, { workers = 4, signal, onProgress } = {}) {
    const readable = catalog.filter((e) => !e.locked);
    const skipped = catalog.filter((e) => e.locked);
    const results = new Array(readable.length);
    let next = 0;
    let done = 0;
    let failed = false; // one chapter failed for good: the others stop too

    async function worker() {
      while (next < readable.length && !failed && !(signal && signal.aborted)) {
        const index = next++;
        try {
          results[index] = await getChapter(bookId, readable[index].id, signal);
        } catch (error) {
          if (signal && signal.aborted) return;
          failed = true;
          throw error;
        }
        done++;
        if (onProgress) onProgress(done, readable.length, readable[index]);
      }
    }

    const failures = await Promise.allSettled(
      Array.from({ length: Math.max(1, Math.min(workers, readable.length || 1)) }, worker)
    );
    const failure = failures.find((f) => f.status === "rejected");
    const chapters = [];
    for (let i = 0; i < readable.length; i++) {
      const chapter = results[i];
      if (!chapter) {
        if (failure || (signal && signal.aborted)) break; // keep the book in order
        continue;
      }
      if (chapter.isAuth === 0) skipped.push(readable[i]); // locked after all
      else chapters.push({ entry: readable[i], chapter });
    }
    if (failure && !(signal && signal.aborted) && !chapters.length) throw failure.reason;
    skipped.sort((a, b) => catalog.indexOf(a) - catalog.indexOf(b));
    return { chapters, skipped, error: failure ? failure.reason : null };
  }

  /** [1, 2, 3, 5] -> "1-3, 5" */
  function ranges(numbers) {
    const out = [];
    for (const n of [...numbers].sort((a, b) => a - b)) {
      const last = out[out.length - 1];
      if (last && n === last[1] + 1) last[1] = n;
      else out.push([n, n]);
    }
    return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
  }

  function describeSkipped(skipped) {
    const numbered = skipped.filter((e) => e.number !== null).map((e) => e.number);
    const others = skipped.filter((e) => e.number === null).map((e) => e.title);
    return [ranges(numbered), ...others].filter(Boolean).join(", ");
  }

  async function getCover(url, signal) {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) return null;
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length > 500 ? bytes : null;
    } catch {
      return null;
    }
  }

  function fileName(title, extension = "epub") {
    return `${title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "").replace(/\s+/g, "_") || "book"}.${extension}`;
  }

  return {
    bookIdFromUrl,
    getBook,
    getCatalog,
    getChapter,
    chapterHtml,
    downloadChapters,
    describeSkipped,
    getCover,
    fileName,
  };
})();
