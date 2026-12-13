// TrueType font reading (glyph ids, widths, metrics) and text shaping:
// measuring, line breaking and glyph encoding for the PDF.

export interface Font {
  bytes: Uint8Array;
  unitsPerEm: number;
  bbox: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  advances: Uint16Array;
  /** Unicode code point -> glyph id */
  cmap: Map<number, number>;
}

/** The parts of a TrueType font a PDF needs. */
export function parseFont(bytes: Uint8Array): Font {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o);
  const i16 = (o: number) => view.getInt16(o);
  const u32 = (o: number) => view.getUint32(o);

  const tables: Record<string, number> = {};
  for (let i = 0, n = u16(4); i < n; i++) {
    const rec = 12 + i * 16;
    tables[String.fromCharCode(...bytes.subarray(rec, rec + 4))] = u32(rec + 8);
  }
  for (const t of ["head", "hhea", "hmtx", "maxp", "cmap"]) {
    if (tables[t] === undefined) throw new Error(`Font has no ${t} table.`);
  }

  const head = tables.head;
  const ascent = i16(tables.hhea + 4);
  const numHMetrics = u16(tables.hhea + 34);
  const numGlyphs = u16(tables.maxp + 4);
  const os2 = tables["OS/2"];
  const advances = new Uint16Array(numGlyphs);
  for (let g = 0; g < numGlyphs; g++) advances[g] = u16(tables.hmtx + 4 * Math.min(g, numHMetrics - 1));

  return {
    bytes,
    unitsPerEm: u16(head + 18),
    bbox: [i16(head + 36), i16(head + 38), i16(head + 40), i16(head + 42)],
    ascent,
    descent: i16(tables.hhea + 6),
    capHeight: os2 !== undefined && u16(os2) >= 2 ? i16(os2 + 88) : ascent,
    advances,
    cmap: readCmap(view, tables.cmap),
  };
}

/** Unicode character map: full repertoire (format 12) or BMP (format 4). */
function readCmap(view: DataView, start: number): Map<number, number> {
  const u16 = (o: number) => view.getUint16(o);
  const i16 = (o: number) => view.getInt16(o);
  const u32 = (o: number) => view.getUint32(o);

  const subtables = [];
  for (let i = 0, n = u16(start + 2); i < n; i++) {
    const rec = start + 4 + i * 8;
    subtables.push({ platform: u16(rec), encoding: u16(rec + 2), offset: start + u32(rec + 4) });
  }
  const pick =
    subtables.find((s) => s.platform === 3 && s.encoding === 10 && u16(s.offset) === 12) ||
    subtables.find((s) => s.platform === 0 && u16(s.offset) === 12) ||
    subtables.find((s) => s.platform === 3 && s.encoding === 1 && u16(s.offset) === 4) ||
    subtables.find((s) => s.platform === 0 && u16(s.offset) === 4);
  if (!pick) throw new Error("Font has no Unicode character map.");

  const cmap = new Map<number, number>();
  const o = pick.offset;
  if (u16(o) === 12) {
    for (let i = 0, n = u32(o + 12); i < n; i++) {
      const g = o + 16 + i * 12;
      const first = u32(g);
      const last = u32(g + 4);
      const glyph = u32(g + 8);
      for (let c = first; c <= last; c++) cmap.set(c, glyph + (c - first));
    }
    return cmap;
  }

  const segX2 = u16(o + 6);
  const ends = o + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  for (let s = 0; s < segX2; s += 2) {
    const first = u16(starts + s);
    const last = u16(ends + s);
    const delta = i16(deltas + s);
    const rangeOffset = u16(rangeOffsets + s);
    for (let c = first; c <= last && c !== 0xffff; c++) {
      let glyph;
      if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
      else {
        glyph = u16(rangeOffsets + s + rangeOffset + 2 * (c - first));
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph) cmap.set(c, glyph);
    }
  }
  return cmap;
}

// Characters to drop or replace before looking for glyphs
const ZERO_WIDTH = /[\u200B-\u200F\u2060-\u2064\uFEFF\u00AD]/g;
const SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g;

export interface Line {
  text: string;
  /** Ends a paragraph or comes before a line break (not justified) */
  last: boolean;
}

/** Text shaping with one font: glyphs, widths and line breaks. */
export class Shaper {
  readonly scale: number;
  /** Glyph id -> code point, for every glyph used (for copy and paste) */
  readonly used = new Map<number, number>();

  constructor(readonly font: Font) {
    this.scale = 1000 / font.unitsPerEm;
  }

  /** Glyph ids for a string; characters the font lacks are left out. */
  glyphs(text: string): number[] {
    const out = [];
    for (const ch of text.replace(ZERO_WIDTH, "").replace(SPACES, " ")) {
      const code = ch.codePointAt(0)!;
      const glyph = this.font.cmap.get(code);
      if (!glyph) continue;
      if (!this.used.has(glyph)) this.used.set(glyph, code);
      out.push(glyph);
    }
    return out;
  }

  /** Width in points of a string at a font size. */
  width(text: string, size: number): number {
    let units = 0;
    for (const g of this.glyphs(text)) units += this.font.advances[g];
    return (units * size) / this.font.unitsPerEm;
  }

  /** Split a paragraph into lines that fit `maxWidth`. */
  wrap(text: string, size: number, maxWidth: number): Line[] {
    const lines: Line[] = [];
    for (const raw of String(text).split("\n")) {
      const words = raw.replace(ZERO_WIDTH, "").replace(SPACES, " ").split(" ").filter(Boolean);
      let line = "";
      for (let word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (this.width(candidate, size) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) lines.push({ text: line, last: false });
        // A word longer than the line (or text without spaces): break it
        while (this.width(word, size) > maxWidth) {
          let cut = 1;
          const chars = [...word];
          while (cut < chars.length && this.width(chars.slice(0, cut + 1).join(""), size) <= maxWidth) cut++;
          lines.push({ text: chars.slice(0, cut).join(""), last: false });
          word = chars.slice(cut).join("");
        }
        line = word;
      }
      if (line || !words.length) lines.push({ text: line, last: true });
    }
    return lines;
  }

  /** Cut a single line to `maxWidth`, adding an ellipsis. */
  fit(text: string, size: number, maxWidth: number): string {
    if (this.width(text, size) <= maxWidth) return text;
    const chars = [...text];
    while (chars.length && this.width(chars.join("") + "\u2026", size) > maxWidth) chars.pop();
    return chars.join("").trimEnd() + "\u2026";
  }

  /** The string as a PDF hex string body of two-byte glyph ids. */
  hex(text: string): string {
    return this.glyphs(text)
      .map((g) => g.toString(16).padStart(4, "0"))
      .join("");
  }
}
