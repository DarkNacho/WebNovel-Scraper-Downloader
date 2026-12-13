// Embeds the TrueType font as a Type0 / CIDFontType2 font, with a ToUnicode
// map so the text can be searched and copied.
import type { PdfDocument } from "./document";
import type { Shaper } from "./font";

const FONT_NAME = "/WNBookFont";

function utf16(code: number): string {
  if (code <= 0xffff) return code.toString(16).padStart(4, "0");
  const c = code - 0x10000;
  return (0xd800 + (c >> 10)).toString(16) + (0xdc00 + (c & 0x3ff)).toString(16);
}

/** Write the font objects; returns the id of the font to use in pages. */
export async function embedFont(pdf: PdfDocument, shaper: Shaper): Promise<number> {
  const { font, scale: s } = shaper;

  const fontFile = await pdf.addStream(`/Length1 ${font.bytes.length}`, font.bytes);
  const descriptor = pdf.add(
    `<< /Type /FontDescriptor /FontName ${FONT_NAME} /Flags 6 ` +
      `/FontBBox [${font.bbox.map((v) => Math.round(v * s)).join(" ")}] /ItalicAngle 0 ` +
      `/Ascent ${Math.round(font.ascent * s)} /Descent ${Math.round(font.descent * s)} ` +
      `/CapHeight ${Math.round(font.capHeight * s)} /StemV 80 /FontFile2 ${fontFile} 0 R >>`
  );

  // Widths of the glyphs actually used
  const used = [...shaper.used.keys()].sort((a, b) => a - b);
  const widths = used.map((g) => `${g} [${Math.round(font.advances[g] * s)}]`).join(" ");
  const cidFont = pdf.add(
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${FONT_NAME} ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
      `/FontDescriptor ${descriptor} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`
  );

  // Glyph -> Unicode, for search and copy & paste
  let bfchars = "";
  for (let i = 0; i < used.length; i += 100) {
    const chunk = used.slice(i, i + 100);
    bfchars += `${chunk.length} beginbfchar\n`;
    bfchars += chunk.map((g) => `<${g.toString(16).padStart(4, "0")}> <${utf16(shaper.used.get(g)!)}>`).join("\n");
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

  return pdf.add(
    `<< /Type /Font /Subtype /Type0 /BaseFont ${FONT_NAME} /Encoding /Identity-H ` +
      `/DescendantFonts [${cidFont} 0 R] /ToUnicode ${toUnicode} 0 R >>`
  );
}
