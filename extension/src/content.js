// Runs on www.webnovel.com: a floating "Download EPUB" button on book pages,
// the download itself, and the state the toolbar popup shows.
"use strict";

(() => {
  const api = globalThis.browser ?? globalThis.chrome;

  // ------------------------------------------------------------ state ---

  const state = {
    bookId: null,
    phase: "idle", // idle | loading | ready | downloading | building | done | error
    book: null,
    counts: null, // { total, readable, locked, auxiliary }
    progress: { done: 0, total: 0 },
    message: "",
  };
  let catalog = null;
  let loading = null; // promise while the book is being read
  let controller = null;

  const busy = () => ["downloading", "building"].includes(state.phase);

  function snapshot() {
    return JSON.parse(JSON.stringify({ ...state, onBookPage: !!currentBookId() }));
  }

  function update(changes) {
    Object.assign(state, changes);
    render();
  }

  function currentBookId() {
    return WN.bookIdFromUrl(location.pathname);
  }

  /** Book info and table of contents of the book in the address bar. */
  async function ensureBook() {
    const bookId = currentBookId();
    if (!bookId) return;
    if (state.bookId !== bookId && !busy()) {
      Object.assign(state, { bookId, phase: "idle", book: null, counts: null, message: "" });
      catalog = null;
      loading = null;
    }
    if (loading) return loading;
    if (state.phase !== "idle" && state.phase !== "error") return;
    update({ phase: "loading", message: "Reading the table of contents..." });
    loading = (async () => {
      try {
        const [book, entries] = await Promise.all([WN.getBook(bookId), WN.getCatalog(bookId)]);
        catalog = entries;
        const locked = entries.filter((e) => e.locked).length;
        update({
          phase: "ready",
          book,
          counts: {
            total: entries.length,
            readable: entries.length - locked,
            locked,
            auxiliary: entries.filter((e) => e.number === null).length,
          },
          message: "",
        });
      } catch (error) {
        loading = null;
        update({ phase: "error", message: `Could not read this book: ${error.message}` });
      }
    })();
    return loading;
  }

  async function start() {
    if (busy()) return;
    if (state.phase === "done") {
      // Read the table of contents again: chapters may have been unlocked
      Object.assign(state, { phase: "idle", message: "" });
      loading = null;
    }
    await ensureBook();
    if (state.phase !== "ready" && state.phase !== "done") return;

    const { workers } = await api.storage.local.get({ workers: 4 });
    controller = new AbortController();
    const { book } = state;
    update({
      phase: "downloading",
      progress: { done: 0, total: state.counts.readable },
      message: "Downloading chapters...",
    });

    try {
      const result = await WN.downloadChapters(book.id, catalog, {
        workers,
        signal: controller.signal,
        onProgress: (done, total) => update({ progress: { done, total } }),
      });
      const stopped = controller.signal.aborted;

      update({ phase: "building", message: "Building the EPUB..." });
      const cover = await WN.getCover(book.cover);
      const blob = await WNEpub.build({
        ...book,
        cover,
        chapters: result.chapters.map(({ entry, chapter }) => ({
          title: String(chapter.chapterName || entry.title).replace(/\s+/g, " ").trim(),
          html: WNEpub.htmlToXhtml(WN.chapterHtml(chapter)),
          volume: entry.volume,
        })),
      });
      saveFile(blob, WN.fileName(book.title));

      let message = `Saved ${result.chapters.length} chapters.`;
      if (result.skipped.length) {
        message += ` Skipped ${result.skipped.length} locked: ${WN.describeSkipped(result.skipped)}.`;
      }
      if (stopped) message += " Stopped before the end.";
      if (result.error) message += ` Stopped by an error: ${result.error.message}`;
      update({ phase: "done", message });
    } catch (error) {
      update({ phase: "error", message: `Download failed: ${error.message}` });
    } finally {
      controller = null;
    }
  }

  function stop() {
    if (controller) controller.abort();
  }

  function saveFile(blob, name) {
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

  // ------------------------------------------------------- popup link ---

  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== "string") return;
    if (message.type === "wn-status") ensureBook();
    else if (message.type === "wn-start") start();
    else if (message.type === "wn-stop") stop();
    else return;
    sendResponse(snapshot());
  });

  // --------------------------------------------------------- page UI ---

  const { h, icon } = WNUI;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .fab { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; display: flex; gap: 8px;
      align-items: center; padding: 10px 16px; border: 0; border-radius: 999px; cursor: pointer;
      background: #2f5bea; color: #fff; font-size: 14px; font-weight: 600;
      box-shadow: 0 6px 20px rgba(0,0,0,.25); }
    .fab:hover { background: #2448c4; }
    .card { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: 300px;
      padding: 14px 16px; border-radius: 12px; background: #fff; color: #1c1f26;
      box-shadow: 0 10px 30px rgba(0,0,0,.25); font-size: 13px; line-height: 1.4; }
    .head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-weight: 700; }
    .head .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .close { border: 0; background: none; cursor: pointer; font-size: 18px; line-height: 1; color: #6b7280; }
    p { margin: 0; }
    .muted { color: #6b7280; }
    .msg { margin: 6px 0; word-break: break-word; }
    .msg.error { color: #b42318; }
    .bar { height: 6px; border-radius: 3px; background: #e5e7eb; overflow: hidden; margin: 8px 0 4px; }
    .bar > div { height: 100%; background: #2f5bea; transition: width .2s; }
    .btn { width: 100%; margin-top: 10px; padding: 8px 10px; border-radius: 8px; border: 0; cursor: pointer;
      font-size: 13px; font-weight: 600; background: #2f5bea; color: #fff; }
    .btn:hover { background: #2448c4; }
    .btn.secondary { background: #eef0f4; color: #1c1f26; }
    .btn.secondary:hover { background: #e2e5eb; }
    .btn:disabled { opacity: .5; cursor: default; }
  `;

  let host = null;
  let root = null;
  let view = null;
  let open = false;

  /** Book page or its table of contents (not a chapter being read). */
  function onBookPage() {
    const parts = location.pathname.split("/").filter(Boolean);
    const i = parts.indexOf("book");
    if (i < 0 || !currentBookId()) return false;
    const rest = parts.slice(i + 2);
    return rest.length === 0 || (rest.length === 1 && rest[0] === "catalog");
  }

  function mount() {
    if (host) return;
    host = document.createElement("webnovel-downloader");
    root = host.attachShadow({ mode: "open" });
    root.append(h("style", {}, CSS));
    view = h("div");
    root.append(view);
    document.documentElement.appendChild(host);
    root.addEventListener("click", (event) => {
      const action = event.target.closest("[data-action]")?.dataset.action;
      if (action === "open") {
        open = true;
        render();
        ensureBook();
      } else if (action === "close") {
        open = false;
        render();
      } else if (action === "start") start();
      else if (action === "stop") stop();
    });
  }

  /**
   * A "Download EPUB" button next to the book's own buttons ("Continue
   * reading", "In library"), with the site's own button class so it looks
   * like them. Null where the page has no such buttons.
   */
  function inlineButton() {
    const bar = onBookPage() ? document.querySelector("._bts") : null;
    if (!bar) return null;
    let button = bar.querySelector(".wn-epub-btn");
    if (!button) {
      button = h("a", { class: "bt wn-epub-btn", href: "#", role: "button", title: "Download this book as an EPUB" });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        if (busy() || state.phase === "loading") return;
        open = true;
        start();
      });
      bar.append(button);
    }
    return button;
  }

  function inlineLabel() {
    const { phase, progress } = state;
    if (phase === "loading" && open) return "Loading...";
    if (phase === "downloading") return `EPUB ${progress.done}/${progress.total}`;
    if (phase === "building") return "Saving...";
    return "Download EPUB";
  }

  function render() {
    const inline = inlineButton();
    if (inline) {
      const label = inlineLabel();
      if (inline.textContent !== label) inline.textContent = label;
    }

    const visible = onBookPage() || busy();
    if (!visible) {
      if (host) host.style.display = "none";
      return;
    }
    mount();
    host.style.display = "";

    if (!open && !busy()) {
      // The floating button is only needed where the page has no buttons
      // to sit next to (e.g. the table of contents).
      view.replaceChildren(
        inline ? "" : h("button", { class: "fab", dataset: { action: "open" } }, icon(), "EPUB")
      );
      return;
    }
    view.replaceChildren(
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "head" },
          icon(),
          h("span", { class: "title" }, state.book ? state.book.title : "WebNovel Downloader"),
          busy() ? null : h("button", { class: "close", title: "Close", dataset: { action: "close" } }, "×")
        ),
        WNUI.status(state)
      )
    );
  }

  // WebNovel changes pages without reloading at times: follow the address.
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      if (!busy() && state.bookId !== currentBookId()) open = false;
      render();
    } else if (onBookPage() && document.querySelector("._bts") && !document.querySelector(".wn-epub-btn")) {
      render(); // the site redrew its buttons: add ours again
    }
  }, 1000);

  render();
})();
