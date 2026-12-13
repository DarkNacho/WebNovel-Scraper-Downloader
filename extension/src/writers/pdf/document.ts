// Low-level PDF file writing: numbered objects, streams and the xref table.
import { deflate } from "../zip";

const encoder = new TextEncoder();

/** A text string for PDF metadata and bookmarks: UTF-16BE hex, any character. */
export function pdfString(text: string): string {
  let hex = "FEFF";
  for (const ch of String(text)) {
    const code = ch.codePointAt(0)!;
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

/** A URI as a PDF literal string (ASCII). */
export const pdfUri = (uri: string): string => `(${encodeURI(uri).replace(/[\\()]/g, "\\$&")})`;

interface PdfObject {
  dict: string;
  stream?: Uint8Array;
}

/** Collects numbered objects and writes the file. Object ids start at 1. */
export class PdfDocument {
  private objects: (PdfObject | null)[] = [];

  /** An id for an object written later with set(). */
  reserve(): number {
    this.objects.push(null);
    return this.objects.length;
  }

  set(id: number, dict: string, stream?: Uint8Array): number {
    this.objects[id - 1] = { dict, stream };
    return id;
  }

  add(dict: string, stream?: Uint8Array): number {
    return this.set(this.reserve(), dict, stream);
  }

  /** A stream object; compressed unless `compress` is false. */
  async addStream(dict: string, data: string | Uint8Array, compress = true): Promise<number> {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    const body = compress ? await deflate(bytes) : bytes;
    const filter = compress ? " /Filter /FlateDecode" : "";
    return this.add(`<< ${dict} /Length ${body.length}${filter} >>`, body);
  }

  toBlob(rootId: number, infoId: number): Blob {
    const parts: Uint8Array[] = [];
    let offset = 0;
    const push = (chunk: string | Uint8Array) => {
      const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
      parts.push(bytes);
      offset += bytes.length;
    };
    push("%PDF-1.7\n%\u00E2\u00E3\u00CF\u00D3\n");
    const offsets: number[] = [];
    this.objects.forEach((obj, i) => {
      if (!obj) throw new Error(`PDF object ${i + 1} was reserved but never written.`);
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
    return new Blob(parts as BlobPart[], { type: "application/pdf" });
  }
}
