// Page geometry and the text layout engine: pages of drawing operators,
// filled top to bottom, with automatic page breaks and justification.
import type { Shaper } from "./font";

// A5, in points
export const PAGE_W = 420;
export const PAGE_H = 595;
export const MARGIN_X = 46;
export const MARGIN_TOP = 52;
export const MARGIN_BOTTOM = 56;
export const TEXT_W = PAGE_W - 2 * MARGIN_X;

export interface TextStyle {
  size: number;
  leading: number;
}

export const BODY: TextStyle = { size: 11, leading: 16 };
export const SMALL: TextStyle = { size: 9, leading: 13 };
export const HEADING: TextStyle = { size: 17, leading: 22 };
export const TITLE: TextStyle = { size: 22, leading: 28 };
export const PARAGRAPH_GAP = 6;

/** A number for a PDF operator: at most two decimals. */
export const num = (n: number): string => (Math.round(n * 100) / 100).toString();

export type Align = "left" | "center" | "right" | "justify";

export interface PageLink {
  rect: [number, number, number, number];
  /** External link */
  uri?: string;
  /** Link to another page of the document */
  pageIndex?: number;
}

export interface Page {
  ops: string[];
  links: PageLink[];
  /** Gets a page number at the bottom */
  numbered: boolean;
  /** Shows the cover image */
  image?: boolean;
}

export interface TextOptions {
  size: number;
  x?: number;
  y?: number;
  align?: Align;
  width?: number;
}

/** Lays text out on pages, top to bottom. */
export class Layout {
  page!: Page;
  y = 0;

  constructor(readonly shaper: Shaper, readonly pages: Page[]) {}

  newPage({ numbered = true } = {}): Page {
    this.page = { ops: [], links: [], numbered };
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN_TOP;
    return this.page;
  }

  /** Make room for `height` points, starting a new page if needed. */
  room(height: number): void {
    if (!this.page || this.y - height < MARGIN_BOTTOM) this.newPage();
  }

  space(points: number): void {
    this.y -= points;
  }

  /** One line of text at the current position. */
  text(str: string, { size, x = MARGIN_X, y = this.y, align = "left", width = TEXT_W }: TextOptions): void {
    const hex = this.shaper.hex(str);
    if (!hex) return;
    if (align === "justify") {
      // Embedded (two-byte) fonts ignore the PDF word-spacing operator, so the
      // extra space goes after each space glyph as a TJ adjustment.
      const words = str.split(" ");
      const extra = words.length > 1 ? (width - this.shaper.width(str, size)) / (words.length - 1) : 0;
      if (extra > 0) {
        const space = this.shaper.hex(" ");
        const shift = num((-extra * 1000) / size);
        const parts = words.map((w, i) => `<${this.shaper.hex(w)}${i < words.length - 1 ? space : ""}>`);
        this.page.ops.push(`BT /F1 ${size} Tf ${num(x)} ${num(y)} Td [${parts.join(` ${shift} `)}] TJ ET`);
        return;
      }
      align = "left";
    }
    let left = x;
    if (align !== "left") {
      const w = this.shaper.width(str, size);
      left = align === "center" ? x + (width - w) / 2 : x + width - w;
    }
    this.page.ops.push(`BT /F1 ${size} Tf ${num(left)} ${num(y)} Td <${hex}> Tj ET`);
  }

  /**
   * A wrapped block of text. With "justify" every line but the last of each
   * paragraph (or before a line break) fills the whole width.
   */
  paragraph(text: string, style: TextStyle, { align = "left" as Align, gapAfter = PARAGRAPH_GAP } = {}): number {
    const lines = this.shaper.wrap(text, style.size, TEXT_W);
    for (const line of lines) {
      this.room(style.leading);
      this.y -= style.leading;
      const lineAlign = align === "justify" ? (line.last ? "left" : "justify") : align;
      this.text(line.text, { size: style.size, align: lineAlign });
    }
    this.y -= gapAfter;
    return lines.length;
  }

  /** Height a paragraph() call would take, without drawing it. */
  measure(text: string, style: TextStyle, gapAfter = PARAGRAPH_GAP): number {
    return this.shaper.wrap(text, style.size, TEXT_W).length * style.leading + gapAfter;
  }
}
