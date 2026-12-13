import argparse
import json
import re

from curl_cffi import requests as cffi_requests

from .scraper.BookScraper import BookScraper
from .scraper.ComicScraper import ComicScraper
from .scraper.browser_login import login_and_get_cookies, save_cookies


def load_cookies(path: str) -> dict:
    """Load cookies from a JSON object or from a raw `Cookie:` header string
    (`name=value; name2=value2`, as copied from the browser)."""
    with open(path, "r", encoding="utf-8") as f:
        raw = f.read().strip()
    try:
        cookies = json.loads(raw)
        if isinstance(cookies, dict):
            return cookies
    except json.JSONDecodeError:
        pass
    cookies = {}
    for item in raw.split(";"):
        if "=" in item:
            k, v = item.split("=", 1)
            cookies[k.strip()] = v.strip()
    return cookies


URL_RE = re.compile(
    r"https?://(?:www\.|m\.)?webnovel\.com/(?:[a-z]{2}/)?(book|comic)/[^/?#\s\"']+"
)


def resolve_url(url: str, cookies: dict) -> tuple[str, str]:
    """Expand short links (wbnv.in) and normalize mobile / language-prefixed
    URLs to the desktop form the scraper understands."""
    match = URL_RE.search(url)
    if not match:
        session = cffi_requests.Session(impersonate="chrome")
        session.cookies.update(cookies)
        resp = session.get(url, allow_redirects=True)
        match = URL_RE.search(resp.url) or URL_RE.search(resp.text)
        if not match:
            raise ValueError(
                "Invalid URL. Please provide a valid WebNovel book or comic URL."
            )
    resolved = match.group(0)
    resolved = resolved.replace("http://", "https://").replace(
        "://m.webnovel.com", "://www.webnovel.com"
    )
    return resolved, match.group(1)


def main() -> None:
    """The `webnovel-downloader` command."""
    parser = argparse.ArgumentParser(description="Get book information from WebNovel.")
    parser.add_argument(
        "url",
        type=str,
        nargs="?",
        help="The URL of the WebNovel book or comic (short links work)",
    )
    parser.add_argument(
        "-c",
        "--cookies",
        type=str,
        help="Path to the cookies file (JSON, or the raw Cookie header string)",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=str,
        default=".",
        help="Output directory for the EPUB or PDF file",
    )
    parser.add_argument(
        "-f",
        "--format",
        choices=["epub", "pdf"],
        default="epub",
        help="File format for novels (default: %(default)s); comics are always PDF",
    )
    parser.add_argument(
        "--checkpoint",
        type=int,
        default=BookScraper.CHECKPOINT_EVERY,
        help="Save the EPUB to disk every N chapters (default: %(default)s); a PDF is written at the end",
    )
    parser.add_argument(
        "-w",
        "--workers",
        type=int,
        default=BookScraper.WORKERS,
        help="Chapters downloaded at the same time (default: %(default)s)",
    )
    parser.add_argument(
        "--login",
        action="store_true",
        help="Open a browser window to log in to WebNovel and save the session "
        "cookies to the -c file (default: cookies.json)",
    )
    parser.add_argument(
        "--browser",
        type=str,
        help="Use only this browser with --login (name or path, Firefox- or "
        "Chromium-based); by default every supported browser is tried, the "
        "system default first",
    )
    args = parser.parse_args()
    if not args.url and not args.login:
        parser.error("a URL is required (or use --login to only log in)")

    if args.login:
        cookies_path = args.cookies or "cookies.json"
        cookies = login_and_get_cookies(browser=args.browser)
        save_cookies(cookies, cookies_path)
        print(f"Cookies saved to {cookies_path}")
        if not args.url:
            return
    else:
        cookies = load_cookies(args.cookies) if args.cookies else {}

    url, kind = resolve_url(args.url, cookies)
    if url != args.url:
        print(f"Resolved URL: {url}")

    if kind == "book":
        scraper = BookScraper(url, cookies=cookies)
        scraper.CHECKPOINT_EVERY = max(1, args.checkpoint)
    else:
        scraper = ComicScraper(url, cookies=cookies)
    scraper.WORKERS = max(1, args.workers)

    if kind == "book":
        scraper.save(args.output, args.format)
    else:
        scraper.save(args.output)
