// Builds a PDF book without libraries: A5 pages, the font embedded (any
// language it covers prints, and the text can be searched and copied), a
// clickable table of contents with page numbers and bookmarks by volume.
// Order: cover, title and synopsis, table of contents, chapters.
import { groupByVolume } from "../../utils/text";
import { PdfDocument, pdfString, pdfUri } from "./document";
import { embedFont } from "./embed";
import { parseFont, Shaper } from "./font";
import { type JpegInfo, jpegSize } from "./images";
import {
  BODY,
  HEADING,
  Layout,
  MARGIN_BOTTOM,
  MARGIN_X,
  num,
  PAGE_H,
  PAGE_W,
  type Page,
  SMALL,
  TEXT_W,
  type TextStyle,
  TITLE,
} from "./layout";
import { type OutlineItem, writeOutline } from "./outline";

export interface PdfChapter {
  title: string;
  paragraphs: string[];
  volume: string;
}

export interface PdfBook {
  title: string;
  author: string;
  url: string;
  synopsis: string;
  tags: string[];
  /** JPEG image */
  cover: Uint8Array | null;
  chapters: PdfChapter[];
}

interface PlacedChapter extends PdfChapter {
  /** First page, counted from the first chapter page */
  startIndex: number;
}

export async function buildPdf(book: PdfBook, fontBytes: Uint8Array): Promise<Blob> {
  const shaper = new Shaper(parseFont(fontBytes));
  const pages: Page[] = [];

  const cover = book.cover ? jpegSize(book.cover) : null;
  layoutFrontMatter(new Layout(shaper, pages), book, cover);

  // Chapters are laid out before the table of contents, to know their pages
  const chapterPages: Page[] = [];
  const chapters = layoutChapters(new Layout(shaper, chapterPages), book.chapters);

  // Table of contents. Every entry takes exactly one line, so a dry run
  // gives its page count, and with it the chapters' page numbers.
  const toc = tableOfContents(shaper, chapters);
  const tocPageCount = toc([], 0);
  const chapterOffset = pages.length + tocPageCount;
  toc(pages, chapterOffset);
  pages.push(...chapterPages);
  addPageNumbers(shaper, pages);

  return writePdf(book, shaper, pages, cover, chapters, chapterOffset, tocPageCount);
}

// ---------------------------------------------------------------- layout ---

/** Cover page, then title, author, link and synopsis. */
function layoutFrontMatter(front: Layout, book: PdfBook, cover: JpegInfo | null): void {
  const { shaper } = front;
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

  // Keep the synopsis on the title page: the largest size (down to 8 pt) at
  // which it and the tags fit; only a very long one goes on.
  const synopsis = String(book.synopsis || "").split("\n").filter(Boolean);
  const tags = book.tags && book.tags.length ? `Tags: ${book.tags.join(" - ")}` : "";
  const styleFor = (size: number): TextStyle => ({ size, leading: Math.round(size * 1.45 * 10) / 10 });
  const gapFor = (size: number) => Math.round(size * 0.5);
  const tagSizeFor = (size: number) => Math.max(7, size - 1.5);
  const available = front.y - MARGIN_BOTTOM;
  let size = BODY.size;
  for (; size > 8; size -= 0.5) {
    const height =
      synopsis.reduce((sum, para) => sum + front.measure(para, styleFor(size), gapFor(size)), 0) +
      (tags ? front.measure(tags, styleFor(tagSizeFor(size)), 0) + gapFor(size) : 0);
    if (height <= available) break;
  }
  for (const para of synopsis) front.paragraph(para, styleFor(size), { align: "justify", gapAfter: gapFor(size) });
  if (tags) {
    front.space(gapFor(size));
    front.paragraph(tags, styleFor(tagSizeFor(size)), { gapAfter: 0 });
  }
}

/** Every chapter from a new page, justified. */
function layoutChapters(body: Layout, chapters: PdfChapter[]): PlacedChapter[] {
  return chapters.map((chapter) => {
    const placed = { ...chapter, startIndex: body.pages.length };
    body.newPage();
    body.space(20);
    body.paragraph(chapter.title, HEADING, { gapAfter: 14 });
    for (const para of chapter.paragraphs) body.paragraph(para, BODY, { align: "justify" });
    return placed;
  });
}

/**
 * Returns a function that lays out the table of contents on `target` (one
 * line per entry, grouped by volume) and returns how many pages it took.
 */
function tableOfContents(shaper: Shaper, chapters: PlacedChapter[]) {
  const volumes = groupByVolume(chapters);
  const grouped = volumes.length > 1;
  const entries: ({ volume: string } | { chapter: PlacedChapter })[] = [];
  for (const [name, items] of volumes) {
    if (grouped) entries.push({ volume: name || "Chapters" });
    for (const chapter of items) entries.push({ chapter });
  }

  return (target: Page[], chapterOffset: number): number => {
    const before = target.length;
    const toc = new Layout(shaper, target);
    toc.newPage({ numbered: false });
    toc.paragraph("Table of Contents", HEADING, { gapAfter: 14 });
    for (const entry of entries) {
      toc.room(BODY.leading);
      toc.y -= BODY.leading;
      if ("volume" in entry) {
        toc.text(shaper.fit(entry.volume, BODY.size, TEXT_W), { size: BODY.size });
        continue;
      }
      const pageIndex = chapterOffset + entry.chapter.startIndex;
      const pageNumber = String(pageIndex + 1);
      const numberW = shaper.width(pageNumber, BODY.size);
      const indent = grouped ? 12 : 0;
      const title = shaper.fit(entry.chapter.title, BODY.size, TEXT_W - indent - numberW - 12);
      toc.text(title, { size: BODY.size, x: MARGIN_X + indent });
      toc.text(pageNumber, { size: BODY.size, align: "right" });
      toc.page.links.push({ rect: [MARGIN_X, toc.y - 4, PAGE_W - MARGIN_X, toc.y + BODY.size], pageIndex });
    }
    return target.length - before;
  };
}

/** Page numbers at the bottom of chapter pages. */
function addPageNumbers(shaper: Shaper, pages: Page[]): void {
  pages.forEach((page, i) => {
    if (!page.numbered) return;
    const label = String(i + 1);
    const hex = shaper.hex(label);
    const w = shaper.width(label, SMALL.size);
    page.ops.push(`BT /F1 ${SMALL.size} Tf ${num((PAGE_W - w) / 2)} ${num(MARGIN_BOTTOM - 28)} Td <${hex}> Tj ET`);
  });
}

// ----------------------------------------------------------------- write ---

async function writePdf(
  book: PdfBook,
  shaper: Shaper,
  pages: Page[],
  cover: JpegInfo | null,
  chapters: PlacedChapter[],
  chapterOffset: number,
  tocPageCount: number
): Promise<Blob> {
  const pdf = new PdfDocument();
  const catalogId = pdf.reserve();
  const pagesId = pdf.reserve();
  const pageIds = pages.map(() => pdf.reserve());

  const fontId = await embedFont(pdf, shaper);

  let imageId: number | null = null;
  if (cover && book.cover) {
    const colors = cover.components === 1 ? "/DeviceGray" : cover.components === 4 ? "/DeviceCMYK" : "/DeviceRGB";
    imageId = await pdf.addStream(
      `/Type /XObject /Subtype /Image /Width ${cover.width} /Height ${cover.height} ` +
        `/ColorSpace ${colors} /BitsPerComponent 8 /Filter /DCTDecode`,
      book.cover,
      false
    );
  }

  const dest = (index: number) => `/Dest [${pageIds[index]} 0 R /XYZ null null null]`;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const contents = await pdf.addStream("", page.ops.join("\n"));
    const annots = page.links.map((link) => {
      const rect = `/Rect [${link.rect.map(num).join(" ")}]`;
      const target = link.uri !== undefined ? `/A << /S /URI /URI ${pdfUri(link.uri)} >>` : dest(link.pageIndex!);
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
  const volumes = groupByVolume(chapters);
  const outline: OutlineItem[] = [
    { title: "Introduction", dest: dest(cover ? 1 : 0) },
    { title: "Table of Contents", dest: dest(chapterOffset - tocPageCount) },
  ];
  for (const [name, items] of volumes) {
    const children = items.map((c) => ({ title: c.title, dest: dest(chapterOffset + c.startIndex) }));
    if (volumes.length > 1) outline.push({ title: name || "Chapters", dest: children[0].dest, children });
    else outline.push(...children);
  }
  const outlineId = writeOutline(pdf, outline);

  pdf.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R /Outlines ${outlineId} 0 R /PageMode /UseOutlines >>`);
  const infoId = pdf.add(
    `<< /Title ${pdfString(book.title)} /Author ${pdfString(book.author)} ` +
      `/Creator ${pdfString("WebNovel Downloader")} >>`
  );
  return pdf.toBlob(catalogId, infoId);
}
