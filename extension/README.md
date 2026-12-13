# WebNovel Downloader (browser extension)

Download the WebNovel chapters you can read as an EPUB, straight from your browser: no Python, no cookies to copy, nothing to install besides the extension.

It works with your own WebNovel session, so it gets exactly the chapters your account can read, unlocked or paid ones included. Locked chapters are skipped, wherever they are in the book.

## Features

- **A button on the book page**: an "EPUB" button appears at the bottom right of every WebNovel book page (and its table of contents).
- **A toolbar button**: click the extension's icon on any book page, or any of its chapters, to see how many chapters you can read and download them.
- **Skips locked chapters** without stopping, and lists them at the end.
- **Auxiliary chapters included**, with the table of contents grouped by volume.
- **Fast**: several chapters are downloaded at the same time (set how many in the toolbar window).
- **Stop and save**: stop at any time and keep what was downloaded so far.
- EPUB order: cover, title and synopsis, table of contents, chapters.

## Install

### Firefox, Waterfox and other Firefox-based browsers

While the extension is not published on addons.mozilla.org, load it as a temporary add-on (it stays until the browser is closed):

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and pick the `manifest.json` file in this folder.
3. If the toolbar window asks for it, click **Allow access** so the extension can read webnovel.com.

### Chrome, Chromium, Brave, Edge, Vivaldi

1. Open `chrome://extensions` (`brave://extensions`, `edge://extensions`...).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this `extension` folder.

## Use

1. Log in to WebNovel as usual and open a book.
2. Click the **EPUB** button at the bottom right of the page, or the extension's icon in the toolbar.
3. Click **Download EPUB**. The file is saved like any other download.

If a WebNovel tab was already open when the extension was installed, reload it once.

## Limitations

- Novels only: comics are not supported yet (use the Python tool for them).
- Works on `www.webnovel.com`, not on the mobile site (`m.webnovel.com`).
- The book is built in the tab: keep it open until the download finishes.

## How it works

Everything happens inside the WebNovel tab, with your session; nothing is sent anywhere else.

- `src/webnovel.js` reads the book, its table of contents (every chapter, its volume and whether it is locked for you) and the chapters.
- `src/epub.js` builds the EPUB, with the browser's own compression.
- `src/content.js` adds the button on the page and answers the toolbar window (`popup/`).

## Package for publishing

From this folder:

```sh
zip -r ../webnovel-downloader.zip . -x README.md
```

Upload the zip to [addons.mozilla.org](https://addons.mozilla.org/developers/) (Firefox, Waterfox) or the [Chrome Web Store](https://chrome.google.com/webstore/devconsole) (Chrome, Brave, Edge).
