// Novels, like scraper/BookScraper.py in the Python tool: how a book's data
// is read, and save(), which turns the downloaded chapters into a file.
import type { DownloadResult } from "../models/base";
import { type BookChapter, type BookInfo, chapterHtml } from "../models/book";
import { clean, fileName } from "../utils/text";
import { buildEpub } from "../writers/epub/EpubWriter";
import { htmlToXhtml } from "../writers/epub/xhtml";
import { toJpeg } from "../writers/pdf/images";
import { paragraphsFromHtml } from "../writers/pdf/paragraphs";
import { buildPdf } from "../writers/pdf/PdfWriter";
import { WebNovelScraperBase } from "./WebNovelScraperBase";

export type BookFormat = "epub" | "pdf";

export interface SavedBook {
  blob: Blob;
  fileName: string;
}

export class BookScraper extends WebNovelScraperBase<BookInfo, BookChapter> {
  protected readonly kind = "book";
  protected readonly infoRegex = /g_data\.book\s*=\s*(\{[\s\S]*?\})\s*,\s*g_data\./;
  protected readonly chapterRegex = /var chapInfo\s*=\s*(\{[\s\S]*?\});/;

  /** The book id in a WebNovel URL or path, or null. */
  static idFromUrl(url: string): string | null {
    const match = String(url).match(/\/book\/(?:[^/?#]*_)?(\d{6,})/);
    return match ? match[1] : null;
  }

  protected parseInfo(data: any, synopsis: string, tags: string[]): BookInfo {
    const info = data.bookInfo;
    return {
      id: String(info.bookId),
      title: clean(info.bookName),
      author: clean(info.authorName),
      language: info.languageName || "en",
      totalChapters: info.totalChapterNum ?? info.chapterNum ?? null,
      synopsis,
      tags,
      url: `${this.url}`,
      cover: `https://book-pic.webnovel.com/bookcover/${info.bookId}`,
    };
  }

  protected parseChapter(data: any): BookChapter {
    return data.chapterInfo;
  }

  /**
   * Build the book file from the downloaded chapters. The download is the
   * same for every format; only the file built from it changes.
   */
  async save(
    info: BookInfo,
    result: DownloadResult<BookChapter>,
    format: BookFormat,
    loadFont: () => Promise<Uint8Array>
  ): Promise<SavedBook> {
    const cover = await this.fetchCover(info.cover);
    const title = ({ entry, chapter }: DownloadResult<BookChapter>["chapters"][number]) =>
      String(chapter.chapterName || entry.title).replace(/\s+/g, " ").trim();

    if (format === "pdf") {
      const blob = await buildPdf(
        {
          ...info,
          cover: await toJpeg(cover),
          chapters: result.chapters.map((c) => ({
            title: title(c),
            paragraphs: paragraphsFromHtml(chapterHtml(c.chapter)),
            volume: c.entry.volume,
          })),
        },
        await loadFont()
      );
      return { blob, fileName: fileName(info.title, "pdf") };
    }

    const blob = await buildEpub({
      ...info,
      cover,
      chapters: result.chapters.map((c) => ({
        title: title(c),
        html: htmlToXhtml(chapterHtml(c.chapter)),
        volume: c.entry.volume,
      })),
    });
    return { blob, fileName: fileName(info.title, "epub") };
  }
}
