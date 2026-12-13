from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import re
import threading
import time
from typing import Dict, Iterator, List, Optional
from ..models.base import BaseInfo, BaseChapter

from curl_cffi import requests as cffi_requests
from bs4 import BeautifulSoup
import demjson3


@dataclass
class CatalogEntry:
    chapterId: str
    title: str
    locked: bool
    position: int  # order in the book, from 1
    number: Optional[int] = None  # number shown by the site; None for auxiliary chapters
    volume: str = ""


def _ranges(numbers: List[int]) -> str:
    """[1, 2, 3, 5] -> '1-3, 5'"""
    out = []
    for n in sorted(numbers):
        if out and n == out[-1][1] + 1:
            out[-1][1] = n
        else:
            out.append([n, n])
    return ", ".join(str(a) if a == b else f"{a}-{b}" for a, b in out)


class WebNovelScraperBase(ABC):
    url: str
    headers: Dict[str, str]
    cookies: Dict[str, str]
    info: BaseInfo

    # Chapters downloaded at the same time
    WORKERS = 4
    # Attempts per request on connection errors, 429 and 5xx responses
    RETRIES = 4

    def __init__(self, url: str, cookies: dict = None):
        self.url = url.rstrip("/")
        # curl_cffi impersonates a real Chrome TLS/HTTP2 fingerprint, so it gets
        # past Cloudflare without a challenge. Do not override the User-Agent:
        # it must match the impersonated browser.
        self.headers = {
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.webnovel.com/",
        }
        self.cookies = cookies or {}
        # curl_cffi sessions must not be shared between threads: one per thread
        self._local = threading.local()
        self.skipped_chapters: List[CatalogEntry] = []
        # chapterId -> volume name, when the table of contents was read
        self.volume_of: Dict[str, str] = {}
        self.info = self._fetch_info()
        print(f"Fetching info for: {self.info.name}")
        print(f"Author: {self.info.authorName}")
        print(f"Total Chapters: {getattr(self.info, 'totalChapterNum', 'N/A')}")
        print(f"Tags: {', '.join(self.info.tags)}")
        print(f"Synopsis: {self.info.synopsis}")


    @property
    def scraper(self) -> cffi_requests.Session:
        """This thread's HTTP session."""
        session = getattr(self._local, "session", None)
        if session is None:
            session = cffi_requests.Session(impersonate="chrome")
            session.cookies.update(self.cookies)
            self._local.session = session
        return session

    def _get(self, url: str, **kwargs):
        """GET with retries and exponential backoff."""
        kwargs.setdefault("headers", self.headers)
        kwargs.setdefault("timeout", 30)
        for attempt in range(self.RETRIES):
            last = attempt == self.RETRIES - 1
            try:
                response = self.scraper.get(url, **kwargs)
            except Exception:
                if last:
                    raise
            else:
                if response.status_code != 429 and response.status_code < 500:
                    return response
                if last:
                    return response
            time.sleep(2**attempt)

    def _clean_json(self, json_data: str) -> str:
        # Remove invalid escape sequences
        json_data = re.sub(r'\\(?!["\\/bfnrtu])', "", json_data)
        return json_data

    def _fetch_info(self) -> BaseInfo:

        response = self._get(self.url)

        soup = BeautifulSoup(response.content, "html.parser")


        # Extract synopsis
        synopsis_div = soup.find("div", class_="g_txt_over")
        synopsis = ""
        if synopsis_div:
            synopsis_p = synopsis_div.find("p", class_="c_000")
            if synopsis_p:
                for br in synopsis_p.find_all("br"):
                    br.replace_with("\n")
                synopsis = synopsis_p.get_text(separator="\n", strip=True)
        # Extract tags
        tags = []
        tag_wrap = soup.find("div", class_="j_tagWrap")
        if tag_wrap:
            tag_links = tag_wrap.find_all("a", class_="fs12")
            tags = [a.get_text(strip=True).replace("#", "").strip() for a in tag_links]



        script_tag = soup.find("script", string=re.compile(self.get_info_regex()))
        if script_tag:
            script_content = script_tag.string

            match = re.search(self.get_info_regex(), script_content, re.DOTALL)

            if match:
                json_data = match.group(1)
                json_data = self._clean_json(json_data)
                info_dict = demjson3.decode(json_data)
                info_dict["synopsis"] = synopsis
                info_dict["tags"] = tags
                return self.parse_info(info_dict)

            else:
                raise ValueError("Info not found.")
        else:
            raise ValueError("No <script> tag containing info was found.")

    def _fetch_chapter_info(self, chapterId) -> BaseChapter:
        response = self._get(f"{self.url}/{chapterId}")
        soup = BeautifulSoup(response.content, "html.parser")

        script_tag = soup.find(
            "script", string=re.compile(self.get_chapter_info_regex())
        )
        if script_tag:
            script_content = script_tag.string

            match = re.search(self.get_chapter_info_regex(), script_content, re.DOTALL)

            if match:
                json_data = match.group(1)
                json_data = self._clean_json(json_data)
                chap_info_dict = demjson3.decode(json_data)
                return self.parse_chapter_info(chap_info_dict)

            else:
                raise ValueError("Chapter info not found.")
        else:
            raise ValueError(
                f"No <script> tag containing chapter info was found for chapter "
                f"{chapterId} (HTTP {response.status_code})."
            )

    def get_info(self) -> BaseInfo:
        return self.info

    def get_catalog(self) -> Optional[List[CatalogEntry]]:
        """Every published chapter in order, with its lock state for the
        current user, from the table of contents page (one request).
        None if the page cannot be read."""
        try:
            response = self._get(f"{self.url}/catalog")
            if response.status_code != 200:
                return None
            soup = BeautifulSoup(response.content, "html.parser")
        except Exception:
            return None
        entries = []
        # Every volume, auxiliary ones included (e.g. "Volume 0 : Auxiliary
        # Volume"): those chapters are not linked from the regular chapters,
        # so they can only be found here.
        for volume in soup.select(".volume-item"):
            h4 = volume.find("h4")
            volume_name = " ".join(h4.get_text(" ", strip=True).split()) if h4 else ""
            for li in volume.select("li[data-cid]"):
                a = li.find("a")
                num = li.select_one("i._num")
                num = num.get_text(strip=True) if num else ""
                icons = [u.get("xlink:href") or u.get("href") for u in li.find_all("use")]
                entries.append(
                    CatalogEntry(
                        chapterId=li["data-cid"],
                        title=(a.get("title") if a else "") or li["data-cid"],
                        locked="#i-lock" in icons,
                        position=len(entries) + 1,
                        number=int(num) if num.isdigit() else None,
                        volume=volume_name,
                    )
                )
        return entries or None

    def get_all_chapters(self) -> Iterator[BaseChapter]:
        """Yield every chapter the user can read, in order. Locked chapters
        are skipped (not fetched when the table of contents is available) and
        listed in self.skipped_chapters."""
        self.skipped_chapters = []
        self.volume_of = {}
        catalog = self.get_catalog()
        if catalog:
            self.volume_of = {e.chapterId: e.volume for e in catalog}
            yield from self._chapters_from_catalog(catalog)
        else:
            print("Table of contents not available: walking chapter by chapter.")
            yield from self._chapters_by_walking()
        if self.skipped_chapters:
            numbered = [e.number for e in self.skipped_chapters if e.number is not None]
            others = [e.title for e in self.skipped_chapters if e.number is None]
            print(
                f"Skipped {len(self.skipped_chapters)} locked chapters: "
                + ", ".join(filter(None, [_ranges(numbered), *others]))
            )

    def _chapters_from_catalog(self, catalog: List[CatalogEntry]):
        readable = []
        for entry in catalog:
            (self.skipped_chapters if entry.locked else readable).append(entry)
        auxiliary = sum(1 for e in catalog if e.number is None)
        print(
            f"{len(catalog)} chapters published"
            + (f" ({auxiliary} auxiliary)" if auxiliary else "")
            + f": {len(readable)} readable, {len(catalog) - len(readable)} locked."
        )
        # Fetch in parallel but yield in order; the window bounds how far
        # ahead the downloads run.
        window = self.WORKERS * 4
        pool = ThreadPoolExecutor(max_workers=self.WORKERS)
        try:
            futures = [pool.submit(self._fetch_chapter_info, e.chapterId) for e in readable[:window]]
            for i, entry in enumerate(readable):
                if i + window < len(readable):
                    futures.append(
                        pool.submit(self._fetch_chapter_info, readable[i + window].chapterId)
                    )
                chapter = futures[i].result()
                futures[i] = None
                if chapter.isAuth == 0:  # locked after all
                    self.skipped_chapters.append(entry)
                    continue
                yield chapter
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        self.skipped_chapters.sort(key=lambda e: e.position)

    def _chapters_by_walking(self):
        chapterId = self.info.firstChapterId
        number = 0
        while chapterId and str(chapterId) not in ("-1", "0"):
            number += 1
            chapter = self._fetch_chapter_info(chapterId)
            if chapter.isAuth == 0:
                # Locked: skip it, the page still links to the next chapter
                self.skipped_chapters.append(
                    CatalogEntry(chapter.chapterId, chapter.chapterName, True, number, number)
                )
            else:
                yield chapter
            chapterId = chapter.nextChapterId

    @abstractmethod
    def get_info_regex(self) -> str:
        pass

    @abstractmethod
    def parse_info(self, info_dict: dict) -> BaseInfo:
        pass

    @abstractmethod
    def get_chapter_info_regex(self) -> str:
        pass

    @abstractmethod
    def parse_chapter_info(self, chap_info_dict: dict) -> BaseChapter:
        pass

    @abstractmethod
    def save(self, output_path: str = "."):
        pass
