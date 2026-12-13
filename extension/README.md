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

The extension is not in the browser stores. In Firefox it installs with one click, signed by Mozilla; in Chromium-based browsers it is loaded in developer mode.

### Firefox, Waterfox and other Firefox-based browsers

1. Open the latest `webnovel_downloader-<version>.xpi` from the [releases](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases) (version 0.1.0: [webnovel_downloader-0.1.0.xpi](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases/download/extension-v0.1.0/webnovel_downloader-0.1.0.xpi)).
2. Firefox asks to allow installing add-ons from github.com the first time, then to add the extension: accept both.
3. If the toolbar window asks for it, click **Allow access** so the extension can read webnovel.com.

It stays installed. To update, install the newer `.xpi` the same way.

### Chrome, Chromium, Brave, Edge, Vivaldi

1. Download the latest `webnovel_downloader-<version>.zip` from the [releases](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases) and unzip it into a folder.
2. Open `chrome://extensions` (`brave://extensions`, `edge://extensions`...).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick that folder.

It stays installed. To update, replace the folder's files and click the reload button on the extension's card.

### Build it yourself

Needs [Node.js](https://nodejs.org/) 20 or later. From this `extension` folder:

```sh
npm install
npm run build
```

The extension is then in `dist/`. Load it in Chromium-based browsers as above (pick `dist/`), or in Firefox as a temporary add-on, which stays until the browser is closed: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...** and pick `dist/manifest.json`.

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

## Release

1. Set the new version in `package.json` and `static/manifest.json`, and note the changes in the [changelog](../CHANGELOG.md).
2. Commit, then tag and push the tag:

   ```sh
   git tag extension-v0.2.0
   git push origin extension-v0.2.0
   ```

The [release workflow](../.github/workflows/extension-release.yml) builds the extension and attaches `webnovel_downloader-<version>.zip` to a GitHub release for that tag.

To build the same zip locally: `npm run package` (into `artifacts/`).

For Firefox, sign the release's zip on [addons.mozilla.org](https://addons.mozilla.org/developers/): submit a new version "on your own" (unlisted), upload the zip and, when asked, the source code (`git archive --format=zip -o source.zip extension-vX.Y.Z:extension`). Once approved, download the signed `.xpi` (right click, save link) and attach it to the release as `webnovel_downloader-<version>.xpi`.
