// The toolbar popup: the settings, and the download of the book open in the
// current tab (run by the tab's content script, so it goes on with the popup
// closed).
import { api, getSettings, type JobSnapshot, type MessageType } from "./browser";
import type { BookFormat } from "./scraper/BookScraper";
import { actionOf, h } from "./ui/dom";
import { status } from "./ui/status";

const SITE = "https://www.webnovel.com/";
const ORIGINS = ["https://www.webnovel.com/*", "https://book-pic.webnovel.com/*"];

const view = document.getElementById("view")!;
const workersSelect = document.getElementById("workers") as HTMLSelectElement;
const formatSelect = document.getElementById("format") as HTMLSelectElement;
let tab: chrome.tabs.Tab | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function show(...children: (Node | null)[]): void {
  view.replaceChildren(...children.filter((c): c is Node => c !== null));
}

/** A message with a button that runs `onClick`. */
function prompt(text: string, label: string, onClick: () => void): void {
  const button = h("button", { class: "btn" }, label);
  button.addEventListener("click", onClick);
  show(h("p", { class: "muted" }, text), button);
}

// --------------------------------------------------------------- setup ---

async function init(): Promise<void> {
  // General settings, shared by every book and tab; read when a download starts
  const { workers, format } = await getSettings();
  workersSelect.value = String(workers);
  formatSelect.value = format;
  workersSelect.addEventListener("change", () => api.storage.local.set({ workers: Number(workersSelect.value) }));
  formatSelect.addEventListener("change", () =>
    api.storage.local.set({ format: formatSelect.value as BookFormat })
  );

  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ? new URL(tab.url) : null;

  if (!url || url.origin + "/" !== SITE) {
    prompt("Open a book on WebNovel to download it.", "Go to webnovel.com", () => {
      api.tabs.create({ url: SITE });
      window.close();
    });
    return;
  }
  if (/\/comic\//.test(url.pathname)) {
    show(h("p", { class: "muted" }, "Comics are not supported yet: open a novel."));
    return;
  }

  // Firefox may install the extension without access to the site until the
  // user allows it.
  if (!(await api.permissions.contains({ origins: ORIGINS }))) {
    prompt("The extension needs access to webnovel.com to read the chapters you can see.", "Allow access", async () => {
      if (await api.permissions.request({ origins: ORIGINS })) {
        await api.tabs.reload(tab!.id!);
        window.close();
      }
    });
    return;
  }

  poll();
}

// --------------------------------------------------------------- state ---

async function send(type: MessageType): Promise<JobSnapshot | null> {
  try {
    return (await api.tabs.sendMessage(tab!.id!, { type })) ?? null;
  } catch {
    return null; // the page was open before the extension: no content script yet
  }
}

async function poll(): Promise<void> {
  render(await send("wn-status"));
  clearTimeout(timer);
  timer = setTimeout(poll, 500);
}

function render(state: JobSnapshot | null): void {
  if (!state) {
    prompt("Reload this page to start using the downloader on it.", "Reload page", async () => {
      await api.tabs.reload(tab!.id!);
      window.close();
    });
    return;
  }
  if (!state.onBookPage && !state.book) {
    show(h("p", { class: "muted" }, "Open a book (its page or any of its chapters) to download it."));
    return;
  }
  const { book } = state;
  show(
    h("h1", {}, book ? book.title : "Reading the book..."),
    book ? h("p", { class: "muted" }, book.author) : null,
    ...status(state)
  );
}

view.addEventListener("click", async (event) => {
  const action = actionOf(event);
  if (action === "start" || action === "stop") render(await send(`wn-${action}`));
});

init();
