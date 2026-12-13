// Builds an EPUB 3 file (with an EPUB 2 toc.ncx for older readers) in the
// browser. The ZIP container is written here; compression uses the browser's
// native CompressionStream, so no library is needed.
"use strict";

const WNEpub = (() => {
  const encoder = new TextEncoder();

  // ---------------------------------------------------------------- ZIP ---

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function deflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function dosDateTime(date) {
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return [time, day];
  }

  /**
   * files: [{ name, data: string | Uint8Array, store?: boolean }]
   * Returns a Blob with the ZIP archive, entries in the given order.
   */
  async function zip(files, type) {
    const [time, day] = dosDateTime(new Date());
    const parts = [];
    const central = [];
    let offset = 0;

    for (const file of files) {
      const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
      const name = encoder.encode(file.name);
      const crc = crc32(data);
      let method = 0;
      let body = data;
      if (!file.store) {
        const deflated = await deflateRaw(data);
        if (deflated.length < data.length) {
          method = 8;
          body = deflated;
        }
      }

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true); // version needed
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, method, true);
      local.setUint16(10, time, true);
      local.setUint16(12, day, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, body.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, body);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true); // version made by
      entry.setUint16(6, 20, true); // version needed
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(10, method, true);
      entry.setUint16(12, time, true);
      entry.setUint16(14, day, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, body.length, true);
      entry.setUint32(24, data.length, true);
      entry.setUint16(28, name.length, true);
      entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), name);

      offset += 30 + name.length + body.length;
    }

    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type });
  }

  // -------------------------------------------------------------- XHTML ---

  const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

  function escapeXml(text) {
    return String(text ?? "")
      .replace(INVALID_XML_CHARS, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** Turn an HTML fragment (as the site sends it) into well-formed XHTML. */
  function htmlToXhtml(html) {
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

  function page(title, body, lang) {
    return (
      `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" ` +
      `lang="${escapeXml(lang)}" xml:lang="${escapeXml(lang)}">\n` +
      `<head><meta charset="utf-8"/><title>${escapeXml(title)}</title>` +
      `<link rel="stylesheet" type="text/css" href="style.css"/></head>\n` +
      `<body>${body}</body>\n</html>\n`
    );
  }

  function imageType(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return ["image/jpeg", "jpg"];
    if (bytes[0] === 0x89 && bytes[1] === 0x50) return ["image/png", "png"];
    if (bytes[0] === 0x47 && bytes[1] === 0x49) return ["image/gif", "gif"];
    if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return ["image/webp", "webp"];
    }
    return null;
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

  // --------------------------------------------------------------- EPUB ---

  const STYLE =
    "body { font-family: Arial, Helvetica, sans-serif; line-height: 1.5; }\n" +
    "p { text-align: justify; }\n" +
    ".center, .center p { text-align: center; }\n" +
    ".cover { text-align: center; margin: 0; padding: 0; }\n" +
    ".cover img { max-width: 100%; max-height: 100vh; }\n" +
    "nav ol { list-style: none; padding-left: 1em; }\n";

  /**
   * book: { id, title, author, language, url, synopsis, tags[],
   *         cover?: Uint8Array,
   *         chapters: [{ title, html, volume }] }   (html: XHTML fragment)
   * Reading order: cover, title and synopsis, table of contents, chapters.
   */
  async function build(book) {
    const lang = book.language || "en";
    const files = [
      { name: "mimetype", data: "application/epub+zip", store: true },
      {
        name: "META-INF/container.xml",
        data:
          `<?xml version="1.0" encoding="utf-8"?>\n` +
          `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
          `<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>` +
          `</rootfiles></container>\n`,
      },
      { name: "OEBPS/style.css", data: STYLE },
    ];

    const manifest = [
      `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
      `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
      `<item id="style" href="style.css" media-type="text/css"/>`,
    ];
    const spine = [];

    // Cover page
    const cover = book.cover && imageType(book.cover);
    if (cover) {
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
    let intro =
      `<div class="center"><h1>${escapeXml(book.title)}</h1>` +
      `<h3>By ${escapeXml(book.author)}</h3>` +
      `<p><a href="${escapeXml(book.url)}">Read Online</a></p></div>` +
      `<h1>Synopsis</h1><p>${escapeXml(book.synopsis || "").replace(/\n/g, "<br/>")}</p>`;
    if (book.tags && book.tags.length) {
      intro += `<p><b>Tags:</b> ${escapeXml(book.tags.join(" - "))}</p>`;
    }
    files.push({ name: "OEBPS/intro.xhtml", data: page("Introduction", intro, lang) });
    manifest.push(`<item id="intro" href="intro.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="intro"/>`, `<itemref idref="nav"/>`);

    // Chapters
    book.chapters.forEach((chapter, i) => {
      chapter.file = `chap_${String(i + 1).padStart(4, "0")}.xhtml`;
      const id = `chap${i + 1}`;
      files.push({
        name: `OEBPS/${chapter.file}`,
        data: page(chapter.title, `<h1>${escapeXml(chapter.title)}</h1>${chapter.html}`, lang),
      });
      manifest.push(`<item id="${id}" href="${chapter.file}" media-type="application/xhtml+xml"/>`);
      spine.push(`<itemref idref="${id}"/>`);
    });

    // Table of contents (nav.xhtml for EPUB 3, toc.ncx for EPUB 2 readers),
    // grouped by volume when the book has more than one.
    const volumes = groupByVolume(book.chapters);
    const grouped = volumes.length > 1;
    const li = (c) => `<li><a href="${c.file}">${escapeXml(c.title)}</a></li>`;
    let navList = `<li><a href="intro.xhtml">Introduction</a></li>`;
    for (const [name, chapters] of volumes) {
      navList += grouped
        ? `<li><span>${escapeXml(name || "Chapters")}</span><ol>${chapters.map(li).join("")}</ol></li>`
        : chapters.map(li).join("");
    }
    files.push({
      name: "OEBPS/nav.xhtml",
      data: page(
        "Table of Contents",
        `<nav epub:type="toc" id="toc"><h1>Table of Contents</h1><ol>${navList}</ol></nav>`,
        lang
      ),
    });

    let order = 0;
    const point = (label, src, inner = "") =>
      `<navPoint id="p${++order}" playOrder="${order}"><navLabel><text>${escapeXml(label)}</text>` +
      `</navLabel><content src="${src}"/>${inner}</navPoint>`;
    let navMap = point("Introduction", "intro.xhtml");
    for (const [name, chapters] of volumes) {
      if (grouped) {
        const head = point(name || "Chapters", chapters[0].file, "\u0000");
        const inner = chapters.map((c) => point(c.title, c.file)).join("");
        navMap += head.replace("\u0000", inner);
      } else {
        navMap += chapters.map((c) => point(c.title, c.file)).join("");
      }
    }
    const uid = `webnovel-${book.id}`;
    files.push({
      name: "OEBPS/toc.ncx",
      data:
        `<?xml version="1.0" encoding="utf-8"?>\n` +
        `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head>` +
        `<meta name="dtb:uid" content="${escapeXml(uid)}"/></head>` +
        `<docTitle><text>${escapeXml(book.title)}</text></docTitle><navMap>${navMap}</navMap></ncx>\n`,
    });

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

    // mimetype must be the first entry, stored uncompressed
    return zip(files, "application/epub+zip");
  }

  return { build, htmlToXhtml, escapeXml, crc32, zip };
})();
