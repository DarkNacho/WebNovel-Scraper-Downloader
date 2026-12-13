// Novels, like models/book.py in the Python tool.
import type { BaseChapter, BaseInfo } from "./base";

export interface BookInfo extends BaseInfo {
  totalChapters: number | null;
}

/** One paragraph of a chapter. */
export interface ChapterContent {
  content: string;
}

export interface BookChapter extends BaseChapter {
  contents: ChapterContent[];
}

/** The chapter text as an HTML fragment, one <p> per paragraph. */
export function chapterHtml(chapter: BookChapter): string {
  return (chapter.contents || [])
    .map(({ content: text = "" }) => {
      const t = text.trim();
      return t.startsWith("<p>") || t.endsWith("</p>") ? text : `<p>${text}</p>`;
    })
    .join("\n");
}
