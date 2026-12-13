// The download status of a book, shown by the in-page panel and the popup.
import type { JobState } from "../browser";
import { h } from "./dom";

/**
 * Chapter counts, message, progress bar and the action button
 * (data-action "start" or "stop").
 */
export function status({ phase, counts, progress, message }: JobState): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (counts) {
    parts.push(
      h(
        "p",
        { class: "muted" },
        `${counts.readable} of ${counts.total} chapters readable` +
          (counts.locked ? `, ${counts.locked} locked` : "") +
          (counts.auxiliary ? ` (${counts.auxiliary} auxiliary)` : "")
      )
    );
  }
  if (message && phase !== "loading") {
    parts.push(h("p", { class: phase === "error" ? "msg error" : "msg" }, message));
  }
  if (phase === "downloading" || phase === "building") {
    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    parts.push(
      h("div", { class: "bar" }, h("div", { style: `width:${phase === "building" ? 100 : pct}%` })),
      h("p", { class: "muted" }, `${progress.done} / ${progress.total} chapters`)
    );
  }
  if (phase === "downloading") {
    parts.push(h("button", { class: "btn secondary", dataset: { action: "stop" } }, "Stop and save"));
  } else if (phase === "loading" || phase === "building") {
    parts.push(h("button", { class: "btn", disabled: true }, phase === "loading" ? "Loading..." : "Saving..."));
  } else if (phase === "ready" || phase === "done" || phase === "error") {
    parts.push(
      h("button", { class: "btn", dataset: { action: "start" } }, phase === "done" ? "Download again" : "Download book")
    );
  }
  return parts;
}
