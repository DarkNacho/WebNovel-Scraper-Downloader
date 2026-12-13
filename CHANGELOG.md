# Changelog

## 2026-12-13: extension 0.1.0, command-line tool 2026.12.13

- Command-line tool: novels can be saved as PDF with `-f pdf` (`--format`): A5, with a clickable table of contents, page numbers and bookmarks by volume, the same layout as the browser extension's.
- Command-line tool: install it from GitHub with `pipx install "git+https://github.com/DarkNacho/WebNovel-Scraper-Downloader#subdirectory=cli"`, which adds the `webnovel-downloader` command. `python main.py` from the `cli` folder still works. Its code is now the `webnovel_downloader` package.
- The project is split into two folders: `cli/` (the Python tool) and `extension/` (the browser extension). Run the Python tool from `cli/`.
- Browser extension (beta) for Firefox-based and Chromium-based browsers: download a book as an EPUB or a PDF from a button on its page or in the toolbar, with your own WebNovel session. Novels only.

## 2026-12-13

**New**
- `--login`: log in to WebNovel from a browser window and save the session cookies automatically. Works with Firefox-based (Firefox, Waterfox, LibreWolf, Floorp, Zen) and Chromium-based (Chromium, Chrome, Brave, Edge, Vivaldi) browsers; by default each installed browser is tried, the default one first, and an existing login is reused without opening any window.
- Locked chapters are skipped instead of stopping the download, so unlocked chapters after a locked one are no longer lost. The skipped chapters are listed at the end.
- Auxiliary chapters are included, and the EPUB table of contents is grouped by volume.
- `-w, --workers`: download several chapters at the same time (default 4).
- `--checkpoint`: choose how often the EPUB is saved to disk (default every 50 chapters).
- Mobile (`m.webnovel.com`), language-prefixed (`/es/book/...`) and short (`wbnv.in/...`) URLs are accepted.
- The cookies file can also be the raw `Cookie` header value copied from the browser.

**Changed**
- Much faster downloads: the chapter list is read from the book's table of contents in one request, locked chapters are not fetched, chapters download in parallel, and the EPUB is no longer rewritten after every chapter.
- Cloudflare is passed by impersonating Chrome with `curl_cffi` (replaces `cloudscraper`).
- Failed requests (connection errors, 429, 5xx) are retried.
- The EPUB is saved at the end even if the download fails or is stopped with Ctrl+C.
- New EPUB order: cover page, then title and synopsis, then the table of contents, then the chapters.

**Fixed**
- Crash when a book does not report its total number of chapters.
- Backslashes and blank lines inside the chapter text were removed.
- The download failed if the output folder did not exist.
- The EPUB is still created when the cover cannot be downloaded.

## 2025-12-05
- Introduction page in the EPUB with cover, book name, author, a "Read Online" link, synopsis and tags.

## 2025-05-22
- Updated to work with Cloudflare.

## 2024-11-09
- Comics support (PDF output).
- Cookies support, to download chapters unlocked with your account.
- The output file is updated each time a chapter is downloaded.

## 2024-11-08
- First version: downloads the unlocked chapters of a WebNovel book into an EPUB.
