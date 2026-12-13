// What the content script and the popup share: the browser API, the settings
// and the messages between them.
import type { CatalogCounts } from "./models/base";
import type { BookInfo } from "./models/book";
import type { BookFormat } from "./scraper/BookScraper";

declare const browser: typeof chrome | undefined;

/** `browser` in Firefox, `chrome` in Chromium; both return promises in MV3. */
export const api: typeof chrome = typeof browser !== "undefined" ? browser : chrome;

/** General settings, shared by every book and tab; read when a download starts. */
export interface Settings {
  /** Chapters downloaded at the same time */
  workers: number;
  format: BookFormat;
}

export const DEFAULT_SETTINGS: Settings = { workers: 4, format: "epub" };

export async function getSettings(): Promise<Settings> {
  return (await api.storage.local.get(DEFAULT_SETTINGS)) as Settings;
}

export type Phase = "idle" | "loading" | "ready" | "downloading" | "building" | "done" | "error";

/** The download state of the book open in a tab. */
export interface JobState {
  bookId: string | null;
  phase: Phase;
  book: BookInfo | null;
  counts: CatalogCounts | null;
  progress: { done: number; total: number };
  message: string;
}

/** What the content script answers to every message. */
export interface JobSnapshot extends JobState {
  onBookPage: boolean;
}

export type MessageType = "wn-status" | "wn-start" | "wn-stop";

export interface Message {
  type: MessageType;
}
