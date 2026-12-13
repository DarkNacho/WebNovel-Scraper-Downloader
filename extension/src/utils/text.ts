import type { CatalogEntry } from "../models/base";

/** Collapse whitespace and trim. */
export const clean = (text: unknown): string => String(text ?? "").replace(/\s+/g, " ").trim();

/** [1, 2, 3, 5] -> "1-3, 5" */
export function ranges(numbers: number[]): string {
  const out: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
}

/** "36-40, 301, The Nightmare Spell": numbered chapters as ranges, others by title. */
export function describeSkipped(skipped: CatalogEntry[]): string {
  const numbered = skipped.flatMap((e) => (e.number === null ? [] : [e.number]));
  const others = skipped.filter((e) => e.number === null).map((e) => e.title);
  return [ranges(numbered), ...others].filter(Boolean).join(", ");
}

/** A safe file name for a book title. */
export function fileName(title: string, extension: string): string {
  return `${title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "").replace(/\s+/g, "_") || "book"}.${extension}`;
}

/** [[volume name, [items]]] in book order. */
export function groupByVolume<T extends { volume: string }>(items: T[]): [string, T[]][] {
  const volumes: [string, T[]][] = [];
  for (const item of items) {
    const name = item.volume || "";
    if (!volumes.length || volumes[volumes.length - 1][0] !== name) volumes.push([name, []]);
    volumes[volumes.length - 1][1].push(item);
  }
  return volumes;
}
