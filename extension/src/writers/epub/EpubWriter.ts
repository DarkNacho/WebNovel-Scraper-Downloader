// Builds an EPUB 3 book (with an EPUB 2 toc.ncx for older readers).
// Reading order: cover, title and synopsis, table of contents, chapters.
import { groupByVolume } from "../../utils/text";
import { type ZipFile, zip } from "../zip";
import { escapeXml, imageType, page } from "./xhtml";

export interface EpubChapter {
  title: string;
  /** Chapter body as an XHTML fragment */
  html: string;
  volume: string;
}

export interface EpubBook {
  id: string;
  title: string;
  author: string;
  language: string;
  url: string;
  synopsis: string;
  tags: string[];
  cover: Uint8Array | null;
  chapters: EpubChapter[];
}

const STYLE =
  "body { font-family: Arial, Helvetica, sans-serif; line-height: 1.5; }\n" +
  "p { text-align: justify; }\n" +
  ".center, .center p { text-align: center; }\n" +
  ".cover { text-align: center; margin: 0; padding: 0; }\n" +
  ".cover img { max-width: 100%; max-height: 100vh; }\n" +
  "nav ol { list-style: none; padding-left: 1em; }\n";

const CONTAINER =
  `<?xml version="1.0" encoding="utf-8"?>\n` +
  `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
  `<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>` +
  `</rootfiles></container>\n`;

interface PlacedChapter extends EpubChapter {
  file: string;
}

export async function buildEpub(book: EpubBook): Promise<Blob> {
  const lang = book.language || "en";
  const files: ZipFile[] = [
    // mimetype must be the first entry, stored uncompressed
    { name: "mimetype", data: "application/epub+zip", store: true },
    { name: "META-INF/container.xml", data: CONTAINER },
    { name: "OEBPS/style.css", data: STYLE },
  ];
  const manifest = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="style" href="style.css" media-type="text/css"/>`,
  ];
  const spine: string[] = [];

  // Cover page
  const cover = book.cover && imageType(book.cover);
  if (cover && book.cover) {
    const [mediaType, ext] = cover;
    files.push({ name: `OEBPS/cover.${ext}`, data: book.cover, store: true });
    files.push({
      name: "OEBPS/cover.xhtml",
      data: page("Cover", `<div class="cover"><img src="cover.${ext}" alt="Cover"/></div>`, lang),
    });
    manifest.push(
      `<item id="cover-image" href="cover.${ext}" media-type="${mediaType}" properties="cover-image"/>`,
      `<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`
    );
    spine.push(`<itemref idref="cover"/>`);
  }

  // Title and synopsis
  files.push({ name: "OEBPS/intro.xhtml", data: page("Introduction", introBody(book), lang) });
  manifest.push(`<item id="intro" href="intro.xhtml" media-type="application/xhtml+xml"/>`);
  spine.push(`<itemref idref="intro"/>`, `<itemref idref="nav"/>`);

  // Chapters
  const chapters: PlacedChapter[] = book.chapters.map((chapter, i) => ({
    ...chapter,
    file: `chap_${String(i + 1).padStart(4, "0")}.xhtml`,
  }));
  chapters.forEach((chapter, i) => {
    files.push({
      name: `OEBPS/${chapter.file}`,
      data: page(chapter.title, `<h1>${escapeXml(chapter.title)}</h1>${chapter.html}`, lang),
    });
    manifest.push(`<item id="chap${i + 1}" href="${chapter.file}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="chap${i + 1}"/>`);
  });

  // Table of contents, grouped by volume when the book has more than one
  const uid = `webnovel-${book.id}`;
  files.push({ name: "OEBPS/nav.xhtml", data: navPage(chapters, lang) });
  files.push({ name: "OEBPS/toc.ncx", data: ncx(chapters, uid, book.title) });

  const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  files.push({
    name: "OEBPS/content.opf",
    data:
      `<?xml version="1.0" encoding="utf-8"?>\n` +
      `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" ` +
      `xml:lang="${escapeXml(lang)}">\n` +
      `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
      `<dc:identifier id="bookid">${escapeXml(uid)}</dc:identifier>` +
      `<dc:title>${escapeXml(book.title)}</dc:title>` +
      `<dc:creator>${escapeXml(book.author)}</dc:creator>` +
      `<dc:language>${escapeXml(lang)}</dc:language>` +
      `<dc:source>${escapeXml(book.url)}</dc:source>` +
      `<meta property="dcterms:modified">${modified}</meta>` +
      (cover ? `<meta name="cover" content="cover-image"/>` : "") +
      `</metadata>\n<manifest>${manifest.join("")}</manifest>\n` +
      `<spine toc="ncx">${spine.join("")}</spine>\n</package>\n`,
  });

  return zip(files, "application/epub+zip");
}

function introBody(book: EpubBook): string {
  let intro =
    `<div class="center"><h1>${escapeXml(book.title)}</h1>` +
    `<h3>By ${escapeXml(book.author)}</h3>` +
    `<p><a href="${escapeXml(book.url)}">Read Online</a></p></div>` +
    `<h1>Synopsis</h1><p>${escapeXml(book.synopsis || "").replace(/\n/g, "<br/>")}</p>`;
  if (book.tags && book.tags.length) intro += `<p><b>Tags:</b> ${escapeXml(book.tags.join(" - "))}</p>`;
  return intro;
}

/** nav.xhtml, the EPUB 3 table of contents (also shown as a page). */
function navPage(chapters: PlacedChapter[], lang: string): string {
  const volumes = groupByVolume(chapters);
  const grouped = volumes.length > 1;
  const li = (c: PlacedChapter) => `<li><a href="${c.file}">${escapeXml(c.title)}</a></li>`;
  let list = `<li><a href="intro.xhtml">Introduction</a></li>`;
  for (const [name, items] of volumes) {
    list += grouped
      ? `<li><span>${escapeXml(name || "Chapters")}</span><ol>${items.map(li).join("")}</ol></li>`
      : items.map(li).join("");
  }
  return page(
    "Table of Contents",
    `<nav epub:type="toc" id="toc"><h1>Table of Contents</h1><ol>${list}</ol></nav>`,
    lang
  );
}

/** toc.ncx, the EPUB 2 table of contents for older readers. */
function ncx(chapters: PlacedChapter[], uid: string, title: string): string {
  const volumes = groupByVolume(chapters);
  const grouped = volumes.length > 1;
  let order = 0;
  const point = (label: string, src: string, children: () => string = () => "") => {
    const n = ++order; // a parent comes before its children
    return (
      `<navPoint id="p${n}" playOrder="${n}"><navLabel><text>${escapeXml(label)}</text>` +
      `</navLabel><content src="${src}"/>${children()}</navPoint>`
    );
  };
  const points = (items: PlacedChapter[]) => items.map((c) => point(c.title, c.file)).join("");

  let navMap = point("Introduction", "intro.xhtml");
  for (const [name, items] of volumes) {
    navMap += grouped ? point(name || "Chapters", items[0].file, () => points(items)) : points(items);
  }
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head>` +
    `<meta name="dtb:uid" content="${escapeXml(uid)}"/></head>` +
    `<docTitle><text>${escapeXml(title)}</text></docTitle><navMap>${navMap}</navMap></ncx>\n`
  );
}
