// Small DOM helpers shared by the in-page panel and the toolbar popup. Every
// element is built with DOM APIs, so page text is never parsed as HTML.

type Child = Node | string | number | null | undefined | false;

interface Props {
  class?: string;
  dataset?: Record<string, string>;
  style?: string;
  disabled?: boolean;
  [attribute: string]: unknown;
}

/** h("div", { class: "x", dataset: { action: "go" } }, "text", child) */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = String(value);
    else if (key === "dataset") Object.assign(el.dataset, value);
    else if (key === "style") el.style.cssText = String(value);
    else if (key === "disabled") (el as HTMLButtonElement).disabled = true;
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

const SVG = "http://www.w3.org/2000/svg";

/** The download icon. */
export function icon(size = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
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

/** The data-action of the clicked element (or one of its parents). */
export function actionOf(event: Event): string | undefined {
  const target = event.target as Element | null;
  return target?.closest<HTMLElement>("[data-action]")?.dataset.action;
}
