from abc import ABC, abstractmethod
import re
from typing import Dict, Iterator
from models.base import BaseInfo, BaseChapter

from curl_cffi import requests as cffi_requests
from bs4 import BeautifulSoup
import demjson3


class WebNovelScraperBase(ABC):
    url: str
    headers: Dict[str, str]
    cookies: Dict[str, str]
    info: BaseInfo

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
        self.scraper = cffi_requests.Session(impersonate="chrome")
        self.scraper.cookies.update(self.cookies)
        self.info = self._fetch_info()
        print(f"Fetching info for: {self.info.name}")
        print(f"Author: {self.info.authorName}")
        print(f"Total Chapters: {getattr(self.info, 'totalChapterNum', 'N/A')}")
        print(f"Tags: {', '.join(self.info.tags)}")
        print(f"Synopsis: {self.info.synopsis}")


    def _clean_json(self, json_data: str) -> str:
        # Remove invalid escape sequences
        json_data = re.sub(r'\\(?!["\\/bfnrtu])', "", json_data)
        return json_data

    def _fetch_info(self) -> BaseInfo:

        response = self.scraper.get(self.url, headers=self.headers)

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
        response = self.scraper.get(f"{self.url}/{chapterId}", headers=self.headers)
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

    def get_all_chapters(self) -> Iterator[BaseChapter]:
        chapterId = self.info.firstChapterId
        while chapterId and str(chapterId) not in ("-1", "0"):
            chapter_info = self._fetch_chapter_info(chapterId)

            if chapter_info.isAuth == 0:
                # The chapter is locked: stop here
                print(f"Stopped: chapter '{chapter_info.chapterName}' is locked.")
                break
            yield chapter_info
            chapterId = chapter_info.nextChapterId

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
