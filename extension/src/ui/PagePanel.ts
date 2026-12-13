// The downloader on the book's page: a "Download book" button next to the
// site's own buttons, and a card with the download status.
import type { DownloadJob } from "../DownloadJob";
import { currentBookId, onBookPage } from "../page";
import { actionOf, h, icon } from "./dom";
import { PANEL_CSS } from "./panel.css";
import { status } from "./status";

export class PagePanel {
  private host: HTMLElement | null = null;
  private view: HTMLElement | null = null;
  /** The status card is shown */
  private open = false;

  constructor(private readonly job: DownloadJob) {}

  /** The card, in a shadow root so the page's styles do not apply. */
  private mount(): HTMLElement {
    if (this.view) return this.view;
    this.host = document.createElement("webnovel-downloader");
    const root = this.host.attachShadow({ mode: "open" });
    root.append(h("style", {}, PANEL_CSS));
    this.view = h("div");
    root.append(this.view);
    document.documentElement.appendChild(this.host);
    root.addEventListener("click", (event) => {
      const action = actionOf(event);
      if (action === "open") {
        this.open = true;
        this.render();
        this.job.ensureBook();
      } else if (action === "close") {
        this.open = false;
        this.render();
      } else if (action === "start") this.job.start();
      else if (action === "stop") this.job.stop();
    });
    return this.view;
  }

  /**
   * A "Download book" button next to the book's own buttons ("Continue
   * reading", "In library"), with the site's own button class so it looks
   * like them. Null where the page has no such buttons.
   */
  private inlineButton(): HTMLElement | null {
    const bar = onBookPage() ? document.querySelector("._bts") : null;
    if (!bar) return null;
    let button = bar.querySelector<HTMLElement>(".wn-epub-btn");
    if (!button) {
      button = h("a", { class: "bt wn-epub-btn", href: "#", role: "button", title: "Download this book" });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        if (this.job.busy || this.job.state.phase === "loading") return;
        this.open = true;
        this.job.start();
      });
      bar.append(button);
    }
    return button;
  }

  private inlineLabel(): string {
    const { phase, progress } = this.job.state;
    if (phase === "loading" && this.open) return "Loading...";
    if (phase === "downloading") return `Downloading ${progress.done}/${progress.total}`;
    if (phase === "building") return "Saving...";
    return "Download book";
  }

  render(): void {
    const { job } = this;
    const inline = this.inlineButton();
    if (inline) {
      const label = this.inlineLabel();
      if (inline.textContent !== label) inline.textContent = label;
    }

    if (!onBookPage() && !job.busy) {
      if (this.host) this.host.style.display = "none";
      return;
    }
    const view = this.mount();
    this.host!.style.display = "";

    if (!this.open && !job.busy) {
      // The floating button is only needed where the page has no buttons
      // to sit next to (e.g. the table of contents).
      view.replaceChildren(inline ? "" : h("button", { class: "fab", dataset: { action: "open" } }, icon(), "Book"));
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
          h("span", { class: "title" }, job.state.book ? job.state.book.title : "WebNovel Downloader"),
          job.busy ? null : h("button", { class: "close", title: "Close", dataset: { action: "close" } }, "\u00D7")
        ),
        status(job.state)
      )
    );
  }

  /** WebNovel changes pages without reloading at times: follow the address. */
  watch(): void {
    let lastPath = location.pathname;
    setInterval(() => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        if (!this.job.busy && this.job.state.bookId !== currentBookId()) this.open = false;
        this.render();
      } else if (onBookPage() && document.querySelector("._bts") && !document.querySelector(".wn-epub-btn")) {
        this.render(); // the site redrew its buttons: add ours again
      }
    }, 1000);
  }
}
