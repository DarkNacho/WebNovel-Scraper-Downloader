// Builds a PDF book in the browser, without libraries: A5 pages, an embedded
// TrueType font (so any language the font covers prints, and the text can
// be searched and copied), a clickable table of contents with page numbers
// and bookmarks grouped by volume.
// Order: cover, title and synopsis, table of contents, chapters.
"use strict";

const WNPdf = (() => {
  const encoder = new TextEncoder();

  // A5, in points
  const PAGE_W = 420;
  const PAGE_H = 595;
  const MARGIN_X = 46;
  const MARGIN_TOP = 52;
  const MARGIN_BOTTOM = 56;
  const TEXT_W = PAGE_W - 2 * MARGIN_X;

  const BODY = { size: 11, leading: 16 };
  const SMALL = { size: 9, leading: 13 };
  const HEADING = { size: 17, leading: 22 };
  const TITLE = { size: 22, leading: 28 };
  const PARAGRAPH_GAP = 6;

  // ---------------------------------------------------------- TrueType ---

  /** The parts of a TrueType font a PDF needs: glyph ids, widths, metrics. */
  function parseFont(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (o) => view.getUint16(o);
    const i16 = (o) => view.getInt16(o);
    const u32 = (o) => view.getUint32(o);

    const tables = {};
    for (let i = 0, n = u16(4); i < n; i++) {
      const rec = 12 + i * 16;
      const tag = String.fromCharCode(...bytes.subarray(rec, rec + 4));
      tables[tag] = u32(rec + 8);
    }
    for (const t of ["head", "hhea", "hmtx", "maxp", "cmap"]) {
      if (tables[t] === undefined) throw new Error(`Font has no ${t} table.`);
    }

    const head = tables.head;
    const unitsPerEm = u16(head + 18);
    const bbox = [i16(head + 36), i16(head + 38), i16(head + 40), i16(head + 42)];
    const ascent = i16(tables.hhea + 4);
    const descent = i16(tables.hhea + 6);
    const numHMetrics = u16(tables.hhea + 34);
    const numGlyphs = u16(tables.maxp + 4);
    let capHeight = ascent;
    if (tables["OS/2"] !== undefined && u16(tables["OS/2"]) >= 2) capHeight = i16(tables["OS/2"] + 88);

    const advances = new Uint16Array(numGlyphs);
    for (let g = 0; g < numGlyphs; g++) {
      advances[g] = u16(tables.hmtx + 4 * Math.min(g, numHMetrics - 1));
    }

    // Character map: Unicode full repertoire (3,10 format 12) or BMP (format 4)
    const cmap = new Map();
    const cmapStart = tables.cmap;
    const subtables = [];
    for (let i = 0, n = u16(cmapStart + 2); i < n; i++) {
      const rec = cmapStart + 4 + i * 8;
      subtables.push({ platform: u16(rec), encoding: u16(rec + 2), offset: cmapStart + u32(rec + 4) });
    }
    const pick =
      subtables.find((s) => s.platform === 3 && s.encoding === 10 && u16(s.offset) === 12) ||
      subtables.find((s) => s.platform === 0 && u16(s.offset) === 12) ||
      subtables.find((s) => s.platform === 3 && s.encoding === 1 && u16(s.offset) === 4) ||
      subtables.find((s) => s.platform === 0 && u16(s.offset) === 4);
    if (!pick) throw new Error("Font has no Unicode character map.");
    const o = pick.offset;
    if (u16(o) === 12) {
      for (let i = 0, n = u32(o + 12); i < n; i++) {
        const g = o + 16 + i * 12;
        const start = u32(g);
        const end = u32(g + 4);
        const glyph = u32(g + 8);
        for (let c = start; c <= end; c++) cmap.set(c, glyph + (c - start));
      }
    } else {
      const segX2 = u16(o + 6);
      const ends = o + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const rangeOffsets = deltas + segX2;
      for (let s = 0; s < segX2; s += 2) {
        const start = u16(starts + s);
        const end = u16(ends + s);
        const delta = i16(deltas + s);
        const rangeOffset = u16(rangeOffsets + s);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let glyph;
          if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
          else {
            const at = rangeOffsets + s + rangeOffset + 2 * (c - start);
            glyph = u16(at);
            if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
          }
          if (glyph) cmap.set(c, glyph);
        }
      }
    }

    return { bytes, unitsPerEm, bbox, ascent, descent, capHeight, advances, cmap };
  }

  // Characters to drop or replace before looking for glyphs
  const ZERO_WIDTH = /[​-‏⁠-⁤﻿­]/g;
  const SPACES = /[  -   　\t]/g;

  /** Text shaping for one font: glyph runs and their widths. */
  class Shaper {
    constructor(font) {
      this.font = font;
      this.scale = 1000 / font.unitsPerEm;
      this.used = new Map(); // glyph id -> code point (for copy & paste)
      this.space = font.cmap.get(32) || 0;
    }

    /** [glyph ids] for a string; characters the font lacks are left out. */
    glyphs(text) {
      const out = [];
      for (const ch of text.replace(ZERO_WIDTH, "").replace(SPACES, " ")) {
        const code = ch.codePointAt(0);
        const glyph = this.font.cmap.get(code);
        if (!glyph) continue;
        if (!this.used.has(glyph)) this.used.set(glyph, code);
        out.push(glyph);
      }
      return out;
    }

    /** Width in points of a string at a font size. */
    width(text, size) {
      let units = 0;
      for (const g of this.glyphs(text)) units += this.font.advances[g];
      return (units * size) / this.font.unitsPerEm;
    }

    /**
     * Split a paragraph into lines that fit `maxWidth`: [{ text, last }],
     * `last` marking the line that ends a paragraph or a forced line break
     * (those are not justified).
     */
    wrap(text, size, maxWidth) {
      const lines = [];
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
    fit(text, size, maxWidth) {
      if (this.width(text, size) <= maxWidth) return text;
      const chars = [...text];
      while (chars.length && this.width(chars.join("") + "…", size) > maxWidth) chars.pop();
      return chars.join("").trimEnd() + "…";
    }

    hex(text) {
      return this.glyphs(text)
        .map((g) => g.toString(16).padStart(4, "0"))
        .join("");
    }
  }

  // ------------------------------------------------------------ layout ---

  const num = (n) => (Math.round(n * 100) / 100).toString();

  /** Lays text out on pages. Each page: { ops: [], links: [], number }. */
  class Layout {
    constructor(shaper, pages) {
      this.shaper = shaper;
      this.pages = pages;
      this.page = null;
      this.y = 0;
    }

    newPage({ numbered = true } = {}) {
      this.page = { ops: [], links: [], numbered };
      this.pages.push(this.page);
      this.y = PAGE_H - MARGIN_TOP;
      return this.page;
    }

    /** Make room for `height` points, starting a new page if needed. */
    room(height) {
      if (!this.page || this.y - height < MARGIN_BOTTOM) this.newPage();
    }

    text(str, { size, x = MARGIN_X, y = this.y, align = "left", width = TEXT_W }) {
      const hex = this.shaper.hex(str);
      if (!hex) return;
      if (align === "justify") {
        // Embedded (two-byte) fonts ignore the PDF word-spacing operator, so
        // the extra space goes after each space glyph as a TJ adjustment.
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
     * A wrapped block of text. With align "justify" every line but the last
     * of each paragraph (or before a line break) fills the whole width.
     */
    paragraph(text, style, { align = "left", gapAfter = PARAGRAPH_GAP } = {}) {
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
    measure(text, style, gapAfter = PARAGRAPH_GAP) {
      return this.shaper.wrap(text, style.size, TEXT_W).length * style.leading + gapAfter;
    }

    space(points) {
      this.y -= points;
    }
  }

  // -------------------------------------------------------- PDF objects ---

  function pdfString(text) {
    // UTF-16BE with a byte order mark, as hex: safe for any character
    let hex = "FEFF";
    for (const ch of String(text)) {
      const code = ch.codePointAt(0);
      if (code > 0xffff) {
        const c = code - 0x10000;
        hex += (0xd800 + (c >> 10)).toString(16).padStart(4, "0");
        hex += (0xdc00 + (c & 0x3ff)).toString(16).padStart(4, "0");
      } else {
        hex += code.toString(16).padStart(4, "0");
      }
    }
    return `<${hex.toUpperCase()}>`;
  }

  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  class PdfWriter {
    constructor() {
      this.objects = []; // index = object number - 1; { dict, stream? }
    }

    reserve() {
      this.objects.push(null);
      return this.objects.length;
    }

    set(id, dict, stream) {
      this.objects[id - 1] = { dict, stream };
      return id;
    }

    add(dict, stream) {
      return this.set(this.reserve(), dict, stream);
    }

    async addStream(dict, data, compress = true) {
      const bytes = typeof data === "string" ? encoder.encode(data) : data;
      const body = compress ? await deflate(bytes) : bytes;
      const filter = compress ? " /Filter /FlateDecode" : "";
      return this.add(`<< ${dict} /Length ${body.length}${filter} >>`, body);
    }

    toBlob(rootId, infoId) {
      const parts = [];
      let offset = 0;
      const push = (chunk) => {
        const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
        parts.push(bytes);
        offset += bytes.length;
      };
      push("%PDF-1.7\n%âãÏÓ\n");
      const offsets = [];
      this.objects.forEach((obj, i) => {
        offsets.push(offset);
        push(`${i + 1} 0 obj\n${obj.dict}\n`);
        if (obj.stream) {
          push("stream\n");
          push(obj.stream);
          push("\nendstream\n");
        }
        push("endobj\n");
      });
      const xref = offset;
      let table = `xref\n0 ${this.objects.length + 1}\n0000000000 65535 f \n`;
      for (const o of offsets) table += `${String(o).padStart(10, "0")} 00000 n \n`;
      push(table);
      push(`trailer\n<< /Size ${this.objects.length + 1} /Root ${rootId} 0 R /Info ${infoId} 0 R >>\n`);
      push(`startxref\n${xref}\n%%EOF\n`);
      return new Blob(parts, { type: "application/pdf" });
    }
  }

  /** Width and height of a baseline/progressive JPEG, or null. */
  function jpegSize(bytes) {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const length = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return {
          height: (bytes[i + 5] << 8) | bytes[i + 6],
          width: (bytes[i + 7] << 8) | bytes[i + 8],
          components: bytes[i + 9],
        };
      }
      i += 2 + length;
    }
    return null;
  }

  /** Paragraphs of plain text from a chapter's HTML (line breaks kept). */
  function paragraphsFromHtml(html) {
    const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, "text/html");
    const out = [];
    const blocks = doc.body.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre");
    const nodes = blocks.length ? [...blocks] : [doc.body];
    for (const node of nodes) {
      for (const br of node.querySelectorAll("br")) br.replaceWith("\n");
      const text = node.textContent
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .join("\n")
        .trim();
      if (text) out.push(text);
    }
    return out;
  }

  /** [[volume name, [chapters]]] in book order. */
  function groupByVolume(chapters) {
    const volumes = [];
    for (const chapter of chapters) {
      const name = chapter.volume || "";
      if (!volumes.length || volumes[volumes.length - 1][0] !== name) volumes.push([name, []]);
      volumes[volumes.length - 1][1].push(chapter);
    }
    return volumes;
  }

  // -------------------------------------------------------------- build ---

  /**
   * book: { title, author, url, synopsis, tags[], cover?: Uint8Array (JPEG),
   *         chapters: [{ title, volume, paragraphs: [string] }] }
   * fontBytes: a TrueType font file.
   */
  async function build(book, fontBytes) {
    const font = parseFont(fontBytes);
    const shaper = new Shaper(font);
    const pages = [];

    // Front matter: cover and title page
    const front = new Layout(shaper, pages);
    const cover = book.cover ? jpegSize(book.cover) : null;
    if (cover) {
      const page = front.newPage({ numbered: false });
      const scale = Math.min(PAGE_W / cover.width, PAGE_H / cover.height);
      const w = cover.width * scale;
      const h = cover.height * scale;
      page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num((PAGE_W - w) / 2)} ${num((PAGE_H - h) / 2)} cm /Im1 Do Q`);
      page.image = true;
    }
    front.newPage({ numbered: false });
    front.space(6);
    front.paragraph(book.title, TITLE, { align: "center", gapAfter: 10 });
    front.paragraph(`By ${book.author}`, BODY, { align: "center", gapAfter: 6 });
    front.room(BODY.leading);
    front.y -= BODY.leading;
    front.text("Read Online", { size: SMALL.size, align: "center" });
    const linkW = shaper.width("Read Online", SMALL.size);
    front.page.links.push({
      rect: [(PAGE_W - linkW) / 2, front.y - 3, (PAGE_W + linkW) / 2, front.y + SMALL.size],
      uri: book.url,
    });
    front.space(16);
    front.paragraph("Synopsis", HEADING, { gapAfter: 6 });

    // Keep the synopsis on the title page: the largest size (down to 8 pt)
    // at which it and the tags fit; only a very long one goes on.
    const synopsis = String(book.synopsis || "").split("\n").filter(Boolean);
    const tags = book.tags && book.tags.length ? `Tags: ${book.tags.join(" - ")}` : "";
    const styleFor = (size) => ({ size, leading: Math.round(size * 1.45 * 10) / 10 });
    const gapFor = (size) => Math.round(size * 0.5);
    const available = front.y - MARGIN_BOTTOM;
    let size = BODY.size;
    for (; size > 8; size -= 0.5) {
      const tagSize = Math.max(7, size - 1.5);
      const height =
        synopsis.reduce((sum, para) => sum + front.measure(para, styleFor(size), gapFor(size)), 0) +
        (tags ? front.measure(tags, styleFor(tagSize), 0) + gapFor(size) : 0);
      if (height <= available) break;
    }
    for (const para of synopsis) {
      front.paragraph(para, styleFor(size), { align: "justify", gapAfter: gapFor(size) });
    }
    if (tags) {
      front.space(gapFor(size));
      front.paragraph(tags, styleFor(Math.max(7, size - 1.5)), { gapAfter: 0 });
    }

    // Chapters are laid out before the table of contents, to know their pages
    const chapterPages = [];
    const body = new Layout(shaper, chapterPages);
    for (const chapter of book.chapters) {
      chapter.startIndex = chapterPages.length;
      body.newPage();
      body.space(20);
      body.paragraph(chapter.title, HEADING, { gapAfter: 14 });
      for (const para of chapter.paragraphs) body.paragraph(para, BODY, { align: "justify" });
    }

    // Table of contents: one line per entry, grouped by volume
    const volumes = groupByVolume(book.chapters);
    const grouped = volumes.length > 1;
    const entries = [];
    for (const [name, chapters] of volumes) {
      if (grouped) entries.push({ volume: name || "Chapters" });
      for (const chapter of chapters) entries.push({ chapter });
    }
    const layoutToc = (target, chapterOffset) => {
      const toc = new Layout(shaper, target);
      toc.newPage({ numbered: false });
      toc.paragraph("Table of Contents", HEADING, { gapAfter: 14 });
      for (const entry of entries) {
        toc.room(BODY.leading);
        toc.y -= BODY.leading;
        if (entry.volume) {
          toc.text(shaper.fit(entry.volume, BODY.size, TEXT_W), { size: BODY.size });
          continue;
        }
        const pageNumber = String(chapterOffset + entry.chapter.startIndex + 1);
        const numberW = shaper.width(pageNumber, BODY.size);
        const indent = grouped ? 12 : 0;
        const title = shaper.fit(entry.chapter.title, BODY.size, TEXT_W - indent - numberW - 12);
        toc.text(title, { size: BODY.size, x: MARGIN_X + indent });
        toc.text(pageNumber, { size: BODY.size, align: "right" });
        toc.page.links.push({
          rect: [MARGIN_X, toc.y - 4, PAGE_W - MARGIN_X, toc.y + BODY.size],
          pageIndex: chapterOffset + entry.chapter.startIndex,
        });
      }
    };
    // Every entry takes exactly one line, so a dry run gives the page count
    const dryRun = [];
    layoutToc(dryRun, 0);
    const tocPageCount = dryRun.length;
    const chapterOffset = pages.length + tocPageCount;
    layoutToc(pages, chapterOffset);
    pages.push(...chapterPages);

    // Page numbers at the bottom of chapter pages
    pages.forEach((page, i) => {
      if (!page.numbered) return;
      const label = String(i + 1);
      const hex = shaper.hex(label);
      const w = shaper.width(label, SMALL.size);
      page.ops.push(`BT /F1 ${SMALL.size} Tf ${num((PAGE_W - w) / 2)} ${num(MARGIN_BOTTOM - 28)} Td <${hex}> Tj ET`);
    });

    // ---- write the PDF
    const pdf = new PdfWriter();
    const catalogId = pdf.reserve();
    const pagesId = pdf.reserve();
    const pageIds = pages.map(() => pdf.reserve());

    // Font: Type0 / CIDFontType2 with the whole TrueType file embedded
    const s = shaper.scale;
    const fontFile = await pdf.addStream(`/Length1 ${font.bytes.length}`, font.bytes);
    const descriptor = pdf.add(
      `<< /Type /FontDescriptor /FontName /WNBookFont /Flags 6 ` +
        `/FontBBox [${font.bbox.map((v) => Math.round(v * s)).join(" ")}] /ItalicAngle 0 ` +
        `/Ascent ${Math.round(font.ascent * s)} /Descent ${Math.round(font.descent * s)} ` +
        `/CapHeight ${Math.round(font.capHeight * s)} /StemV 80 /FontFile2 ${fontFile} 0 R >>`
    );
    const used = [...shaper.used.keys()].sort((a, b) => a - b);
    const widths = used.map((g) => `${g} [${Math.round(font.advances[g] * s)}]`).join(" ");
    const cidFont = pdf.add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /WNBookFont ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/FontDescriptor ${descriptor} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`
    );
    const utf16 = (code) => {
      if (code <= 0xffff) return code.toString(16).padStart(4, "0");
      const c = code - 0x10000;
      return (0xd800 + (c >> 10)).toString(16) + (0xdc00 + (c & 0x3ff)).toString(16);
    };
    let bfchars = "";
    for (let i = 0; i < used.length; i += 100) {
      const chunk = used.slice(i, i + 100);
      bfchars += `${chunk.length} beginbfchar\n`;
      bfchars += chunk.map((g) => `<${g.toString(16).padStart(4, "0")}> <${utf16(shaper.used.get(g))}>`).join("\n");
      bfchars += "\nendbfchar\n";
    }
    const toUnicode = await pdf.addStream(
      "",
      "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
        "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n" +
        "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n" +
        bfchars +
        "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n"
    );
    const fontId = pdf.add(
      `<< /Type /Font /Subtype /Type0 /BaseFont /WNBookFont /Encoding /Identity-H ` +
        `/DescendantFonts [${cidFont} 0 R] /ToUnicode ${toUnicode} 0 R >>`
    );

    let imageId = null;
    if (cover) {
      const colors = cover.components === 1 ? "/DeviceGray" : cover.components === 4 ? "/DeviceCMYK" : "/DeviceRGB";
      imageId = await pdf.addStream(
        `/Type /XObject /Subtype /Image /Width ${cover.width} /Height ${cover.height} ` +
          `/ColorSpace ${colors} /BitsPerComponent 8 /Filter /DCTDecode`,
        book.cover,
        false
      );
    }

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const contents = await pdf.addStream("", page.ops.join("\n"));
      const annots = page.links.map((link) => {
        const rect = `/Rect [${link.rect.map(num).join(" ")}]`;
        const target =
          link.uri !== undefined
            ? `/A << /S /URI /URI (${encodeURI(link.uri).replace(/[\\()]/g, "\\$&")}) >>`
            : `/Dest [${pageIds[link.pageIndex]} 0 R /XYZ null null null]`;
        return pdf.add(`<< /Type /Annot /Subtype /Link ${rect} /Border [0 0 0] ${target} >>`);
      });
      const xobject = page.image ? ` /XObject << /Im1 ${imageId} 0 R >>` : "";
      pdf.set(
        pageIds[i],
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
          `/Resources << /Font << /F1 ${fontId} 0 R >>${xobject} >> /Contents ${contents} 0 R` +
          (annots.length ? ` /Annots [${annots.map((a) => `${a} 0 R`).join(" ")}]` : "") +
          ` >>`
      );
    }
    pdf.set(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);

    // Bookmarks: Introduction, Table of Contents, then chapters (by volume)
    const outlineId = pdf.reserve();
    const dest = (index) => `/Dest [${pageIds[index]} 0 R /XYZ null null null]`;
    const introIndex = cover ? 1 : 0;
    const top = [
      { title: "Introduction", dest: dest(introIndex) },
      { title: "Table of Contents", dest: dest(chapterOffset - tocPageCount) },
    ];
    for (const [name, chapters] of volumes) {
      const items = chapters.map((c) => ({ title: c.title, dest: dest(chapterOffset + c.startIndex) }));
      if (grouped) top.push({ title: name || "Chapters", dest: items[0].dest, children: items });
      else top.push(...items);
    }
    const writeItems = (items, parentId) => {
      const ids = items.map(() => pdf.reserve());
      let count = 0;
      items.forEach((item, i) => {
        let kids = "";
        if (item.children) {
          const child = writeItems(item.children, ids[i]);
          kids = ` /First ${child.first} 0 R /Last ${child.last} 0 R /Count -${item.children.length}`;
        }
        pdf.set(
          ids[i],
          `<< /Title ${pdfString(item.title)} /Parent ${parentId} 0 R ${item.dest}` +
            (i > 0 ? ` /Prev ${ids[i - 1]} 0 R` : "") +
            (i < items.length - 1 ? ` /Next ${ids[i + 1]} 0 R` : "") +
            kids +
            ` >>`
        );
        count++;
      });
      return { first: ids[0], last: ids[ids.length - 1], count };
    };
    const outline = writeItems(top, outlineId);
    pdf.set(
      outlineId,
      `<< /Type /Outlines /First ${outline.first} 0 R /Last ${outline.last} 0 R /Count ${outline.count} >>`
    );

    pdf.set(
      catalogId,
      `<< /Type /Catalog /Pages ${pagesId} 0 R /Outlines ${outlineId} 0 R /PageMode /UseOutlines >>`
    );
    const infoId = pdf.add(
      `<< /Title ${pdfString(book.title)} /Author ${pdfString(book.author)} ` +
        `/Creator ${pdfString("WebNovel Downloader")} >>`
    );
    return pdf.toBlob(catalogId, infoId);
  }

  return { build, paragraphsFromHtml, parseFont, jpegSize };
})();
