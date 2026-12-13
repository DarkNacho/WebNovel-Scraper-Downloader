// XHTML helpers for EPUB pages.

const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function escapeXml(text: unknown): string {
  return String(text ?? "")
    .replace(INVALID_XML_CHARS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Turn an HTML fragment (as the site sends it) into well-formed XHTML. */
export function htmlToXhtml(html: string): string {
  const doc = new DOMParser().parseFromString(
    `<!DOCTYPE html><html><body>${String(html).replace(INVALID_XML_CHARS, "")}</body></html>`,
    "text/html"
  );
  for (const el of doc.body.querySelectorAll("script, style, iframe, object, embed")) el.remove();
  const serializer = new XMLSerializer();
  return [...doc.body.childNodes]
    .map((node) => serializer.serializeToString(node))
    .join("")
    .replaceAll(' xmlns="http://www.w3.org/1999/xhtml"', "");
}

/** A complete XHTML page linking the book's stylesheet. */
export function page(title: string, body: string, lang: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" ` +
    `lang="${escapeXml(lang)}" xml:lang="${escapeXml(lang)}">\n` +
    `<head><meta charset="utf-8"/><title>${escapeXml(title)}</title>` +
    `<link rel="stylesheet" type="text/css" href="style.css"/></head>\n` +
    `<body>${body}</body>\n</html>\n`
  );
}

/** [media type, file extension] of an image, from its first bytes. */
export function imageType(bytes: Uint8Array): [string, string] | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return ["image/jpeg", "jpg"];
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return ["image/png", "png"];
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return ["image/gif", "gif"];
  if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return ["image/webp", "webp"];
  }
  return null;
}
