// Shared shapes for books and comics, like models/base.py in the Python tool.

/** What every WebNovel work (book or comic) has. */
export interface BaseInfo {
  id: string;
  title: string;
  author: string;
  language: string;
  synopsis: string;
  tags: string[];
  /** The work's page on webnovel.com */
  url: string;
  /** Cover image URL */
  cover: string;
}

/** The fields every chapter page carries (its `chapInfo`). */
export interface BaseChapter {
  chapterId: string;
  chapterName: string;
  chapterIndex: number;
  nextChapterId: string;
  /** 0 when the chapter is locked for the current user */
  isAuth: number;
}

/** One chapter as listed in the table of contents. */
export interface CatalogEntry {
  id: string;
  title: string;
  /** The number the site shows; null for auxiliary chapters */
  number: number | null;
  volume: string;
  /** Locked for the current user */
  locked: boolean;
}

/** Chapter counts shown before downloading. */
export interface CatalogCounts {
  total: number;
  readable: number;
  locked: number;
  auxiliary: number;
}

export interface DownloadedChapter<C extends BaseChapter> {
  entry: CatalogEntry;
  chapter: C;
}

export interface DownloadResult<C extends BaseChapter> {
  /** Downloaded chapters, in book order */
  chapters: DownloadedChapter<C>[];
  /** Locked chapters, in book order */
  skipped: CatalogEntry[];
  /** Set when the download stopped because a chapter could not be fetched */
  error: Error | null;
}

export function countCatalog(catalog: CatalogEntry[]): CatalogCounts {
  const locked = catalog.filter((e) => e.locked).length;
  return {
    total: catalog.length,
    readable: catalog.length - locked,
    locked,
    auxiliary: catalog.filter((e) => e.number === null).length,
  };
}
