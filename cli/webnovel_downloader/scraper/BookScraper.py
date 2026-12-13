import os
from typing import Dict, Iterator
from ..models.book import Info, Chapter
from .WebNovelScraperBase import WebNovelScraperBase
import re
from ebooklib import epub

from ..writers.pdf import PdfBook, PdfChapter, paragraphs_from_html, write_pdf


class BookScraper(WebNovelScraperBase):
    url: str
    headers: Dict[str, str]
    cookies: Dict[str, str]
    info: Info

    # Write the EPUB to disk every N chapters (and always at the end)
    CHECKPOINT_EVERY = 50

    def get_info_regex(self) -> str:
        return r"g_data\.book\s*=\s*(\{.*?\})\s*,\s*g_data\."

    def parse_info(self, info_dict: dict) -> Info:
        book_info = info_dict["bookInfo"]
        book_info["synopsis"] = info_dict.get("synopsis", "")
        book_info["tags"] = info_dict.get("tags", [])
        return Info(**book_info)

    def get_chapter_info_regex(self) -> str:
        return r"var chapInfo\s*=\s*(\{.*?\});"

    def parse_chapter_info(self, chap_info_dict: dict) -> Chapter:
        return Chapter(**chap_info_dict["chapterInfo"])

    def file_path(self, output_path: str, extension: str) -> str:
        invalid_chars = r'[<>:"/\\|?*]'
        filename = re.sub(invalid_chars, "", f"{self.info.bookName}.{extension}")
        return os.path.join(output_path, filename.replace(" ", "_"))

    def get_cover(self):
        """The cover image, or None (a failed download must not stop the book)."""
        try:
            cover_resp = self._get(self.info.cover)
            if cover_resp.status_code == 200 and len(cover_resp.content) > 500:
                return cover_resp.content
        except Exception as e:
            print(f"Warning: could not download the cover ({e})")
        return None

    def save(self, output_path: str = ".", file_format: str = "epub"):
        """Download the book into an EPUB (default) or a PDF file."""
        os.makedirs(output_path, exist_ok=True)
        if file_format == "pdf":
            return self.save_pdf(output_path)
        return self.save_epub(output_path)

    def save_pdf(self, output_path: str):
        # A PDF cannot be extended, so it is written once, at the end (also
        # on error or Ctrl+C, with the chapters downloaded so far).
        filepath = self.file_path(output_path, "pdf")
        book = PdfBook(
            title=self.info.bookName,
            author=self.info.authorName,
            url=self.url,
            synopsis=self.info.synopsis or "",
            tags=list(self.info.tags or []),
            cover=self.get_cover(),
        )
        count = 0
        try:
            for chapter_info in self.get_all_chapters():
                count += 1
                print(f"[{count}] Fetching chapter: {chapter_info.chapterName}")
                book.chapters.append(
                    PdfChapter(
                        title=chapter_info.chapterName,
                        paragraphs=paragraphs_from_html(chapter_info.get_full_content()),
                        volume=self.volume_of.get(chapter_info.chapterId, ""),
                    )
                )
        finally:
            print(f"Building the PDF ({count} chapters)...")
            write_pdf(book, filepath)
            print(f"Total chapters saved: {count}")
            print(f"PDF saved at {filepath}")

    def save_epub(self, output_path: str):
        book = epub.EpubBook()

        # Set metadata
        book.set_identifier(self.info.bookId)
        book.set_title(self.info.bookName)
        book.set_language("en")
        book.add_author(self.info.authorName)

        # Add cover image (optional: a failed download must not stop the book)
        cover = self.get_cover()
        has_cover = cover is not None
        if has_cover:
            book.set_cover(f"cover_{self.info.bookId}.jpg", cover)

        # Define CSS style
        style = "BODY { font-family: Arial, Helvetica, sans-serif; }"
        nav_css = epub.EpubItem(
            uid="style_nav",
            file_name="style/nav.css",
            media_type="text/css",
            content=style,
        )
        book.add_item(nav_css)

        # Book text: justified paragraphs (linked from the intro and chapters)
        text_css = epub.EpubItem(
            uid="style_text",
            file_name="style/text.css",
            media_type="text/css",
            content="p { text-align: justify; }",
        )
        book.add_item(text_css)

        # Add default NCX and Nav file (the nav is the visible index page)
        book.add_item(epub.EpubNcx())
        nav = epub.EpubNav()
        nav.title = "Table of Contents"
        book.add_item(nav)


        # Add title, synopsis and tags as introduction (the cover has its own
        # page, created by set_cover)
        synopsis_html = (self.info.synopsis or "").replace("\n", "<br>")
        intro_content = (
            f'<div style="text-align:center;">'
            f'<h1>{self.info.bookName}</h1>'
            f'<h3>By {self.info.authorName}</h3>'
            f'<a href="{self.url}" style="font-size:1.1em;">Read Online</a>'
            f'</div>'
            f'<h1>Synopsis</h1><p>{synopsis_html}</p>'
        )

        if self.info.tags:
            tags_str = " - ".join(self.info.tags)
            intro_content += f'<p><b>Tags:</b> {tags_str}</p>'
            
        intro = epub.EpubHtml(
            title="Introduction",
            file_name="intro.xhtml",
            lang="en",
            content=intro_content
        )
        intro.add_item(text_css)
        book.add_item(intro)
        

        # Initialize chapter items list
        chapter_items = [intro]

        # Write to the file
        filepath = self.file_path(output_path, "epub")

        # chapter item -> volume name, to group the table of contents
        chapter_volume = {}

        def build_toc():
            volumes = []  # [(volume name, [chapters])] in book order
            for item in chapter_items[1:]:
                name = chapter_volume.get(item, "")
                if not volumes or volumes[-1][0] != name:
                    volumes.append((name, []))
                volumes[-1][1].append(item)
            if len(volumes) <= 1:  # a single volume: keep a flat list
                return tuple(chapter_items)
            return (intro,) + tuple(
                (epub.Section(name or "Chapters"), items) for name, items in volumes
            )

        def write_checkpoint():
            # Reading order: cover, title and synopsis, index, chapters
            book.spine = (
                (["cover"] if has_cover else []) + [intro, "nav"] + chapter_items[1:]
            )
            book.toc = build_toc()
            epub.write_epub(filepath, book)

        # Rewriting the whole EPUB after every chapter made the download
        # quadratic; save every CHECKPOINT_EVERY chapters and always at the end
        # (also on error or Ctrl+C) instead.
        count = 0
        try:
            for chapter_info in self.get_all_chapters():
                count += 1
                print(f"[{count}] Fetching chapter: {chapter_info.chapterName}")
                chapter = epub.EpubHtml(
                    title=chapter_info.chapterName,
                    file_name=f"chap_{chapter_info.chapterIndex}_{count}.xhtml",
                    lang="en",
                )
                chapter.content = (
                    f"<h1>{chapter_info.chapterName}</h1>{chapter_info.get_full_content()}"
                )
                chapter.add_item(text_css)
                book.add_item(chapter)
                chapter_items.append(chapter)
                chapter_volume[chapter] = self.volume_of.get(chapter_info.chapterId, "")

                if count % self.CHECKPOINT_EVERY == 0:
                    write_checkpoint()
                    print(f"  -> Partial save ({count} chapters)")
        finally:
            write_checkpoint()
            print(f"Total chapters saved: {count}")
            print(f"EPUB saved at {filepath}")
