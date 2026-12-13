// Small DOM helpers shared by the in-page panel and the toolbar popup. Every
// element is built with DOM APIs, so page text is never parsed as HTML.
"use strict";

const WNUI = (() => {
  /** h("div", { class: "x", dataset: { action: "go" } }, "text", child) */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") el.className = value;
      else if (key === "dataset") Object.assign(el.dataset, value);
      else if (key === "style") el.style.cssText = value;
      else if (key === "disabled") el.disabled = true;
      else el.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === undefined || child === null || child === false) continue;
      el.append(child instanceof Node ? child : String(child));
    }
    return el;
  }

  const SVG = "http://www.w3.org/2000/svg";

  function icon(size = 18) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute(
      "d",
      "M12 3a1 1 0 0 1 1 1v9.59l3.3-3.3a1 1 0 1 1 1.4 1.42l-5 5a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 " +
        "1.4-1.42l3.3 3.3V4a1 1 0 0 1 1-1zM5 19h14a1 1 0 1 1 0 2H5a1 1 0 1 1 0-2z"
    );
    svg.append(path);
    return svg;
  }

  /**
   * The download status of a book: chapter counts, message, progress bar and
   * the action button (data-action "start" or "stop").
   */
  function status({ phase, counts, progress, message }) {
    const parts = [];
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
        h("button", { class: "btn", dataset: { action: "start" } }, phase === "done" ? "Download again" : "Download EPUB")
      );
    }
    return parts;
  }

  return { h, icon, status };
})();
