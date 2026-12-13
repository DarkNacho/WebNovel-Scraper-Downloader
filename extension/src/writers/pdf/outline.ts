// PDF bookmarks (the outline shown in the reader's side panel).
import { type PdfDocument, pdfString } from "./document";

export interface OutlineItem {
  title: string;
  /** A /Dest entry */
  dest: string;
  /** Shown collapsed */
  children?: OutlineItem[];
}

/** Write the outline tree; returns the id of its root. */
export function writeOutline(pdf: PdfDocument, items: OutlineItem[]): number {
  const rootId = pdf.reserve();
  const level = writeItems(pdf, items, rootId);
  pdf.set(rootId, `<< /Type /Outlines /First ${level.first} 0 R /Last ${level.last} 0 R /Count ${items.length} >>`);
  return rootId;
}

function writeItems(pdf: PdfDocument, items: OutlineItem[], parentId: number): { first: number; last: number } {
  const ids = items.map(() => pdf.reserve());
  items.forEach((item, i) => {
    let kids = "";
    if (item.children) {
      const child = writeItems(pdf, item.children, ids[i]);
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
  });
  return { first: ids[0], last: ids[ids.length - 1] };
}
