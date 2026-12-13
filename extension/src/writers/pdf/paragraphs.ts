/** Paragraphs of plain text from a chapter's HTML (line breaks kept). */
export function paragraphsFromHtml(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, "text/html");
  const out: string[] = [];
  const blocks = doc.body.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre");
  const nodes: Element[] = blocks.length ? [...blocks] : [doc.body];
  for (const node of nodes) {
    for (const br of node.querySelectorAll("br")) br.replaceWith("\n");
    const text = (node.textContent ?? "")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .join("\n")
      .trim();
    if (text) out.push(text);
  }
  return out;
}
