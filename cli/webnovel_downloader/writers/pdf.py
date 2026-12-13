"""Novels as PDF, with fpdf2: the same layout as the browser extension's.

A5 pages: cover, title and synopsis (kept on one page), a table of contents
with page numbers and links, then the chapters, justified, with page numbers
and bookmarks by volume. The Noto Serif font is embedded, so any language it
covers prints, and the text can be searched and copied.
"""

import logging
import re
from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
from typing import List, Optional

from bs4 import BeautifulSoup
from fpdf import FPDF
from fpdf.enums import XPos, YPos

FONT = Path(__file__).resolve().parent.parent / "fonts" / "NotoSerif-Regular.ttf"

# In points, as in the extension: A5
PAGE_W, PAGE_H = 420, 595
MARGIN_X, MARGIN_TOP, MARGIN_BOTTOM = 46, 52, 56
BODY, BODY_LEADING = 11, 16
SMALL = 9
HEADING, HEADING_LEADING = 17, 22
TITLE, TITLE_LEADING = 22, 28
PARAGRAPH_GAP = 6

# Characters the font does not print: invisible ones are dropped, the many
# kinds of space become a normal one.
ZERO_WIDTH = re.compile("[​-‏⁠-⁤﻿­]")
SPACES = re.compile("[  -   　\t]")


@dataclass
class PdfChapter:
    title: str
    paragraphs: List[str]
    volume: str = ""
    page: int = 0  # set when it is laid out


@dataclass
class PdfBook:
    title: str
    author: str
    url: str
    synopsis: str = ""
    tags: List[str] = field(default_factory=list)
    cover: Optional[bytes] = None
    chapters: List[PdfChapter] = field(default_factory=list)


def paragraphs_from_html(html: str) -> List[str]:
    """Paragraphs of plain text from a chapter's HTML (line breaks kept)."""
    soup = BeautifulSoup(html, "html.parser")
    for br in soup.find_all("br"):
        br.replace_with("\n")
    blocks = soup.find_all(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre"])
    paragraphs = []
    for block in blocks or [soup]:
        lines = (re.sub(r"\s+", " ", line).strip() for line in block.get_text().split("\n"))
        text = "\n".join(lines).strip()
        if text:
            paragraphs.append(text)
    return paragraphs


def _clean(text: str) -> str:
    return SPACES.sub(" ", ZERO_WIDTH.sub("", text))


def group_by_volume(chapters: List[PdfChapter]):
    """[(volume name, [chapters])] in book order."""
    volumes = []
    for chapter in chapters:
        if not volumes or volumes[-1][0] != chapter.volume:
            volumes.append((chapter.volume, []))
        volumes[-1][1].append(chapter)
    return volumes


class _BookPdf(FPDF):
    def __init__(self):
        super().__init__(orientation="P", unit="pt", format=(PAGE_W, PAGE_H))
        self.set_margins(MARGIN_X, MARGIN_TOP, MARGIN_X)
        self.set_auto_page_break(True, margin=MARGIN_BOTTOM)
        self.add_font("Serif", "", str(FONT))
        self.set_font("Serif", size=BODY)
        self.set_creator("WebNovel Downloader")
        self.numbered = False  # page numbers only on chapter pages

    def footer(self):
        if not self.numbered:
            return
        self.set_font("Serif", size=SMALL)
        self.set_y(-(MARGIN_BOTTOM - 28) - SMALL)
        self.cell(0, SMALL, str(self.page_no()), align="C")

    def fit(self, text: str, width: float) -> str:
        """The text on one line, cut with an ellipsis if it is too wide."""
        if self.get_string_width(text) <= width:
            return text
        while text and self.get_string_width(text + "…") > width:
            text = text[:-1]
        return text.rstrip() + "…"

    def paragraph(self, text: str, size: float, leading: float, align: str = "L", gap: float = PARAGRAPH_GAP):
        self.set_font("Serif", size=size)
        self.multi_cell(0, leading, text, align=align, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.ln(gap)

    def measure(self, text: str, size: float, leading: float, gap: float) -> float:
        self.set_font("Serif", size=size)
        lines = self.multi_cell(0, leading, text, dry_run=True, output="LINES")
        return len(lines) * leading + gap


def _toc_renderer(chapters: List[PdfChapter]):
    """Draws the table of contents: one line per entry, grouped by volume."""
    volumes = group_by_volume(chapters)
    grouped = len(volumes) > 1

    def render(pdf: _BookPdf, _outline=None):
        pdf.set_x(pdf.l_margin)  # drawn last: the cursor is wherever the book ended
        pdf.paragraph("Table of Contents", HEADING, HEADING_LEADING, gap=14)
        pdf.set_font("Serif", size=BODY)
        indent = 12 if grouped else 0
        for name, items in volumes:
            if grouped:
                pdf.cell(0, BODY_LEADING, pdf.fit(name or "Chapters", pdf.epw), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            for chapter in items:
                number = str(chapter.page)
                width = pdf.epw - indent - pdf.get_string_width(number) - 12
                link = pdf.add_link(page=chapter.page) if chapter.page else None
                pdf.set_x(pdf.l_margin + indent)
                pdf.cell(width, BODY_LEADING, pdf.fit(chapter.title, width), link=link or "")
                pdf.cell(0, BODY_LEADING, number, align="R", link=link or "", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    return render


def write_pdf(book: PdfBook, path: str) -> None:
    # Characters the font lacks are left out; one warning each is enough noise
    logging.getLogger("fpdf").setLevel(logging.ERROR)
    chapters = [
        PdfChapter(_clean(c.title), [_clean(p) for p in c.paragraphs], c.volume) for c in book.chapters
    ]

    pdf = _BookPdf()
    pdf.set_title(book.title)
    pdf.set_author(book.author)

    # Cover
    if book.cover:
        try:
            pdf.add_page()
            image = BytesIO(book.cover)
            pdf.image(image, x=0, y=0, w=pdf.w, h=pdf.h, keep_aspect_ratio=True)
        except Exception as e:  # no cover page rather than no book
            print(f"Warning: the cover could not be added ({e})")

    # Title page: title, author, link, synopsis and tags
    pdf.add_page()
    pdf.start_section("Introduction")
    pdf.ln(6)
    pdf.paragraph(_clean(book.title), TITLE, TITLE_LEADING, align="C", gap=10)
    pdf.paragraph(f"By {_clean(book.author)}", BODY, BODY_LEADING, align="C", gap=6)
    pdf.set_font("Serif", size=SMALL)
    pdf.ln(BODY_LEADING - SMALL)
    pdf.cell(0, SMALL + 3, "Read Online", align="C", link=book.url, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(16)
    pdf.paragraph("Synopsis", HEADING, HEADING_LEADING, gap=6)

    # The largest size (down to 8 pt) at which the synopsis and tags fit
    synopsis = [_clean(p) for p in (book.synopsis or "").split("\n") if p.strip()]
    tags = f"Tags: {' - '.join(book.tags)}" if book.tags else ""
    leading = lambda size: round(size * 1.45, 1)
    available = pdf.h - MARGIN_BOTTOM - pdf.get_y()
    size = BODY
    while size > 8:
        tag_size = max(7, size - 1.5)
        gap = round(size * 0.5)
        height = sum(pdf.measure(p, size, leading(size), gap) for p in synopsis)
        if tags:
            height += gap + pdf.measure(tags, tag_size, leading(tag_size), 0)
        if height <= available:
            break
        size -= 0.5
    gap = round(size * 0.5)
    for para in synopsis:
        pdf.paragraph(para, size, leading(size), align="J", gap=gap)
    if tags:
        pdf.ln(gap)
        tag_size = max(7, size - 1.5)
        pdf.paragraph(tags, tag_size, leading(tag_size), gap=0)

    # Table of contents: its page count comes from a dry run (every entry
    # takes one line, whatever the page numbers), so pages can be reserved
    # now and it is drawn at the end, when the chapters' pages are known.
    render_toc = _toc_renderer(chapters)
    dry = _BookPdf()
    dry.add_page()
    for chapter in chapters:
        chapter.page = 99999  # the widest page number
    render_toc(dry)
    toc_pages = dry.page

    pdf.add_page()
    pdf.start_section("Table of Contents")
    pdf.insert_toc_placeholder(render_toc, pages=toc_pages)

    # Chapters, each from a new page (the placeholder already started one)
    volumes = group_by_volume(chapters)
    grouped = len(volumes) > 1
    pdf.numbered = True
    first = True
    for name, items in volumes:
        for i, chapter in enumerate(items):
            if not first:
                pdf.add_page()
            first = False
            chapter.page = pdf.page_no()
            if grouped and i == 0:
                pdf.start_section(name or "Chapters", level=0)
            pdf.start_section(chapter.title, level=1 if grouped else 0)
            pdf.ln(20)
            pdf.paragraph(chapter.title, HEADING, HEADING_LEADING, gap=14)
            for para in chapter.paragraphs:
                pdf.paragraph(para, BODY, BODY_LEADING, align="J")

    pdf.output(path)
