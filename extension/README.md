# WebNovel Downloader (browser extension)

Download the WebNovel chapters you can read as an EPUB or a PDF, straight from your browser: no Python, no cookies to copy, nothing to install besides the extension.

It works with your own WebNovel session, so it gets exactly the chapters your account can read, unlocked or paid ones included. Locked chapters are skipped, wherever they are in the book.

## Features

- **A button on the book page**: a "Download book" button next to the book's own "Continue reading" and "Add to library" buttons, with the same look. On the table of contents page it is a floating "Book" button at the bottom right.
- **EPUB or PDF**: choose the format in the toolbar window (EPUB by default). The PDF is A5, with a clickable table of contents with page numbers and bookmarks by volume; its text can be searched and copied.
- **A toolbar button**: click the extension's icon on any book page, or any of its chapters, to see how many chapters you can read and download them.
- **Skips locked chapters** without stopping, and lists them at the end.
- **Auxiliary chapters included**, with the table of contents grouped by volume.
- **Fast**: several chapters are downloaded at the same time (set how many in the toolbar window). The format and this number are general settings, used for every book.
- **Stop and save**: stop at any time and keep what was downloaded so far.
- Book order, in both formats: cover, title and synopsis, table of contents, chapters.

## Install

The extension is written in TypeScript; build it first (needs [Node.js](https://nodejs.org/) 18 or later). From this folder:

```sh
npm install
npm run build
```

This writes the ready-to-load extension to `dist/`.

### Firefox, Waterfox and other Firefox-based browsers

While the extension is not published on addons.mozilla.org, load it as a temporary add-on (it stays until the browser is closed):

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and pick the `dist/manifest.json` file.
3. If the toolbar window asks for it, click **Allow access** so the extension can read webnovel.com.

### Chrome, Chromium, Brave, Edge, Vivaldi

1. Open `chrome://extensions` (`brave://extensions`, `edge://extensions`...).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the `dist` folder.

## Use

1. Log in to WebNovel as usual and open a book.
2. Click **Download book** next to the book's buttons, or the extension's icon in the toolbar and then **Download book**. The format (EPUB or PDF) is chosen in the toolbar window.
3. A panel at the bottom right shows the progress (with **Stop and save**). The file is saved like any other download.

If a WebNovel tab was already open when the extension was installed, reload it once.

## Limitations

- Novels only: comics are not supported yet (use the [command-line tool](../cli/README.md) for them).
- Works on `www.webnovel.com`, not on the mobile site (`m.webnovel.com`).
- The book is built in the tab: keep it open until the download finishes.
- PDF: characters the bundled font does not have (e.g. some symbols, Chinese, Japanese or Korean text) are left out of the PDF. The EPUB keeps them all.

## How it works

Everything happens inside the WebNovel tab, with your session; nothing is sent anywhere else.

The code follows the layout of the [command-line tool](../cli/) (Python):

```
src/
├── content.ts              entry point on webnovel.com: the page button and the popup's messages
├── popup.ts                entry point of the toolbar window
├── DownloadJob.ts          read the book, download its chapters, save the file (like main.py)
├── browser.ts              browser API, settings, messages between the page and the popup
├── page.ts                 which book the tab shows
├── models/                 data shapes (like models/ in Python)
│   ├── base.ts             info, chapters and table of contents shared by books and comics
│   └── book.ts             novels
├── scraper/                (like scraper/ in Python)
│   ├── WebNovelScraperBase.ts  requests with retries, info, table of contents, parallel download
│   └── BookScraper.ts      novels: their data and save() to EPUB or PDF
├── writers/
│   ├── zip.ts              ZIP and deflate with the browser's own compression
│   ├── epub/               EPUB: XHTML pages and the book
│   └── pdf/                PDF: font, text layout, images, bookmarks and the document
├── ui/                     the page button and card, the status shared with the popup
└── utils/text.ts           small text helpers
static/                     manifest, popup page, icons and font, copied as they are
```

The PDF embeds the Noto Serif font (`static/fonts/`, SIL Open Font License 1.1, see `OFL.txt`).

## Develop

- `npm run watch`: rebuild `dist/` on every change (reload the extension in the browser afterwards).
- `npm run typecheck`: check the types.
- `npm run lint`: the checks addons.mozilla.org runs, on `dist/`.

## Package for publishing

```sh
npm run package
```

It checks the types, builds and zips `dist/`.

Upload the zip from `artifacts/` to [addons.mozilla.org](https://addons.mozilla.org/developers/) (Firefox, Waterfox) or the [Chrome Web Store](https://chrome.google.com/webstore/devconsole) (Chrome, Brave, Edge).
