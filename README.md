# WebNovel Scraper Downloader

Download the chapters you can read from [WebNovel](https://www.webnovel.com): the unlocked ones, and the ones your account has unlocked or paid for. Locked chapters are skipped, wherever they are in the book.

There are two ways to use it:

| | [Command-line tool](cli/README.md) | [Browser extension](extension/README.md) |
|---|---|---|
| Folder | `cli/` (Python) | `extension/` (TypeScript) |
| Novels | EPUB | EPUB or PDF |
| Comics | PDF | not yet |
| Your session | `--login` reads it from your browser, or a cookies file | uses the browser's own session |
| Browsers | Firefox-based and Chromium-based, for `--login` | Firefox, Waterfox and Chromium-based |

Both read the book's table of contents, skip locked chapters, include auxiliary chapters (with the table of contents grouped by volume) and download several chapters at the same time.

## Quick start

Command-line tool:

```sh
cd cli
pip install -r requirements.txt
python main.py https://www.webnovel.com/book/example-book --login
```

Browser extension:

```sh
cd extension
npm install
npm run build
```

Then load `extension/dist` in the browser (see [its README](extension/README.md)), open a book on WebNovel and click **Download book**.

## Changes

See the [changelog](CHANGELOG.md).
