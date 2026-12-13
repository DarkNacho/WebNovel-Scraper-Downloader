# WebNovel Scraper Downloader

Download the chapters you can read from [WebNovel](https://www.webnovel.com): the unlocked ones, and the ones your account has unlocked or paid for. Locked chapters are skipped, wherever they are in the book.

There are two ways to use it:

| | [Command-line tool](#command-line-tool) | [Browser extension](#browser-extension) |
|---|---|---|
| Folder | `cli/` (Python) | `extension/` (TypeScript) |
| Novels | EPUB or PDF | EPUB or PDF |
| Comics | PDF | not yet |
| Your session | `--login` reads it from your browser, or a cookies file | uses the browser's own session |
| Browsers | Firefox-based and Chromium-based, for `--login` | Firefox, Waterfox and Chromium-based |

Both read the book's table of contents, skip locked chapters, include auxiliary chapters (with the table of contents grouped by volume) and download several chapters at the same time.

## Quick start

Command-line tool:

```sh
pipx install "git+https://github.com/DarkNacho/WebNovel-Scraper-Downloader#subdirectory=cli"
webnovel-downloader https://www.webnovel.com/book/example-book --login
```

Browser extension: in Firefox, open [webnovel_downloader-0.1.0.xpi](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases/download/extension-v0.1.0/webnovel_downloader-0.1.0.xpi) and accept the installation. For Chromium-based browsers and building it yourself, see [Install](#install). Then open a book on WebNovel and click **Download book**.

## Command-line tool

A Python tool that downloads the chapters you can read from [WebNovel](https://www.webnovel.com): novels as an EPUB or a PDF, comics as a PDF. Install it with one command, or run it from the `cli` folder.

### Features

- **Scrapes Unlocked Chapters Only**: The scraper gathers every chapter you can read and skips the locked ones, wherever they are in the book; the skipped chapters are listed at the end.
- **Auxiliary Chapters**: Included, with the table of contents grouped by volume.
- **Fast**: The chapter list is read from the book's table of contents in one request, locked chapters are not even fetched, and several chapters are downloaded at the same time.
- **EPUB or PDF for novels**: a single EPUB file (default) or, with `-f pdf`, an A5 PDF with a clickable table of contents, page numbers and bookmarks by volume.
- **PDF for comics**: the chapters' pages in a single PDF file.

### Prerequisites

- **Python** 3.9 or later.
- **[pipx](https://pipx.pypa.io/)** (recommended): installs the tool with its own dependencies, apart from your other Python packages. Plain `pip` also works.

### Installation

Install it straight from GitHub; no need to download the code:

```sh
$ pipx install "git+https://github.com/DarkNacho/WebNovel-Scraper-Downloader#subdirectory=cli"
```

This adds the `webnovel-downloader` command. To update it later: `pipx reinstall webnovel-downloader`. To remove it: `pipx uninstall webnovel-downloader`.

Without pipx: `pip install "git+https://github.com/DarkNacho/WebNovel-Scraper-Downloader#subdirectory=cli"`.

Or, from a copy of this repository, run it without installing:

```sh
$ cd cli
$ pip install -r requirements.txt
$ python main.py <URL>
```

### Usage

Run the scraper with the following command, replacing the URL with the novel's or comic's link (from a copy of the repository, use `python main.py` instead of `webnovel-downloader`):

```sh
$ webnovel-downloader <URL> [-f {epub,pdf}] [-c COOKIES] [-o OUTPUT] [--checkpoint N] [-w WORKERS] [--login] [--browser BROWSER]
```

#### Arguments

- `url`: The URL of the WebNovel book or comic. Mobile (`m.webnovel.com`), language-prefixed (`/es/book/...`) and short (`wbnv.in/...`) links also work.
- `-f, --format`: `epub` (default) or `pdf`, for novels. Comics are always saved as PDF.
- `-c, --cookies`: Path to the cookies file (optional): a JSON object, or the raw `Cookie` header value copied from the browser.
- `-o, --output`: Output directory for the EPUB or PDF file (optional, default is the current directory).
- `--checkpoint`: Save the EPUB to disk every N chapters (optional, default 50). The file is always saved at the end, also if the download fails or is stopped with Ctrl+C. A PDF is written once, at the end (also then).
- `-w, --workers`: Chapters downloaded at the same time (optional, default 4).
- `--login`: Open a browser window to log in to WebNovel and save the session cookies to the `-c` file (default `cookies.json`). Without a URL it only logs in.
- `--browser`: Use only this browser with `--login` (name or path). By default every supported browser installed is tried, the default one first.

#### Example

```sh
$ webnovel-downloader https://www.webnovel.com/book/example-book -o /path/to/output/directory
```

```sh
$ webnovel-downloader https://www.webnovel.com/book/example-book -f pdf
```

```sh
$ webnovel-downloader https://www.webnovel.com/comic/example-comic -o /path/to/output/directory
```

### How to Get Cookies for Credentials

To get locked chapters, you need to provide your WebNovel session cookies. Using your credentials allows the scraper to access chapters you have unlocked or paid for.

#### Automatic: log in from a browser window

```sh
$ webnovel-downloader --login                                     # only log in, saves cookies.json
$ webnovel-downloader https://www.webnovel.com/book/example-book --login   # log in, then download
```

This first checks every supported browser installed for an existing WebNovel login, without opening any window, and uses the first one found. If none is logged in, WebNovel opens in your default browser (or, if that one fails, in the next browser found). Log in as usual, with any method (email, Google, Facebook...): the cookies are captured as soon as you are logged in and saved to `cookies.json` (or the file given with `-c`).

- **Firefox-based** (Firefox, Waterfox, LibreWolf, Floorp, Zen): the page opens in your own browser and profile, in a new tab if it is already running. The cookies are read from a copy of the profile's cookie files; the browser is never closed or modified.
- **Chromium-based** (Chromium, Chrome, Brave, Edge, Vivaldi): a window opens with a separate profile kept in `~/.webnovel-scraper/browser-profile`, and closes by itself once you are logged in.

Use `--browser` to use only one specific browser, e.g. `--browser chromium` or `--browser firefox`.

#### Manual: copy them from your browser


1. **Log in to WebNovel**: Open your web browser and log in to your WebNovel account.
2. **Open Developer Tools**: Press `F12` or right-click on the page and select `Inspect` to open the Developer Tools.
3. **Go to the Network Tab**: Click on the `Network` tab in the Developer Tools.
4. **Reload the Page**: Reload the WebNovel page to capture the network requests.
5. **Find the Request**: Look for a request to `webnovel.com` in the list of network requests.
6. **Copy Cookies**: Click on the request and go to the `Headers` tab. Scroll down to the `Request Headers` section and find the `Cookie` header. Copy the entire value of the `Cookie` header.
7. **Create the Cookies File**: Paste the copied value as-is into a text file (e.g. `cookies.txt`), or convert it to a `cookies.json` file in JSON format like this:

```json
{
  "e2": "",
  "e1": "",
  "webnovel_uuid": "",
  "_csrfToken": "",
  "webnovel-content-language": "",
  "webnovel-language": "",
  "bookCitysex": "",
  "checkInTip": "",
  "show_lib_tip": "",
  "uid": "",
  "ukey": "",
  "dontneedgoogleonetap": "",
  "QDReport_utm": "",
}
```

8. **Use the Cookies File**: Pass the path to the cookies file using the `-c` or `--cookies` argument when running the scraper.

This will allow the scraper to use your session cookies and access any unlocked or paid chapters.

### Notes
1. Locked chapters are skipped, not downloaded: only the chapters your account can read are included. If the table of contents cannot be read, the scraper walks the book chapter by chapter instead (slower), still skipping the locked ones.

2. Auxiliary chapters (e.g. a "Volume 0 : Auxiliary Volume") are included, in the order the site lists them, and the EPUB table of contents is grouped by volume when the book has more than one. They can only be found through the table of contents, so they are left out when the scraper has to walk the book chapter by chapter.

### Limitations

- PDF (novels): characters the bundled Noto Serif font does not have (e.g. Chinese, Japanese or Korean text, some symbols) are left out of the PDF. The EPUB keeps them all.
- PDF (novels): the file is written once, at the end of the download, not every `--checkpoint` chapters like the EPUB. If the download fails or is stopped with Ctrl+C, it is still written with the chapters downloaded so far.
- The PDF embeds the Noto Serif font, under the SIL Open Font License 1.1 (see `cli/webnovel_downloader/fonts/OFL.txt`).

## Browser extension

Download the WebNovel chapters you can read as an EPUB or a PDF, straight from your browser: no Python, no cookies to copy, nothing to install besides the extension.

It works with your own WebNovel session, so it gets exactly the chapters your account can read, unlocked or paid ones included. Locked chapters are skipped, wherever they are in the book.

### Features

- **A button on the book page**: a "Download book" button next to the book's own "Continue reading" and "Add to library" buttons, with the same look. On the table of contents page it is a floating "Book" button at the bottom right.
- **EPUB or PDF**: choose the format in the toolbar window (EPUB by default). The PDF is A5, with a clickable table of contents with page numbers and bookmarks by volume; its text can be searched and copied.
- **A toolbar button**: click the extension's icon on any book page, or any of its chapters, to see how many chapters you can read and download them.
- **Skips locked chapters** without stopping, and lists them at the end.
- **Auxiliary chapters included**, with the table of contents grouped by volume.
- **Fast**: several chapters are downloaded at the same time (set how many in the toolbar window). The format and this number are general settings, used for every book.
- **Stop and save**: stop at any time and keep what was downloaded so far.
- Book order, in both formats: cover, title and synopsis, table of contents, chapters.

### Install

The extension is not in the browser stores. In Firefox it installs with one click, signed by Mozilla; in Chromium-based browsers it is loaded in developer mode.

#### Firefox, Waterfox and other Firefox-based browsers

1. Open the latest `webnovel_downloader-<version>.xpi` from the [releases](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases) (version 0.1.0: [webnovel_downloader-0.1.0.xpi](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases/download/extension-v0.1.0/webnovel_downloader-0.1.0.xpi)).
2. Firefox asks to allow installing add-ons from github.com the first time, then to add the extension: accept both.
3. If the toolbar window asks for it, click **Allow access** so the extension can read webnovel.com.

It stays installed. To update, install the newer `.xpi` the same way.

#### Chrome, Chromium, Brave, Edge, Vivaldi

1. Download the latest `webnovel_downloader-<version>.zip` from the [releases](https://github.com/DarkNacho/WebNovel-Scraper-Downloader/releases) and unzip it into a folder.
2. Open `chrome://extensions` (`brave://extensions`, `edge://extensions`...).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick that folder.

It stays installed. To update, replace the folder's files and click the reload button on the extension's card.

#### Build it yourself

Needs [Node.js](https://nodejs.org/) 20 or later. From the `extension` folder:

```sh
npm install
npm run build
```

The extension is then in `dist/`. Load it in Chromium-based browsers as above (pick `dist/`), or in Firefox as a temporary add-on, which stays until the browser is closed: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...** and pick `dist/manifest.json`.

### Use

1. Log in to WebNovel as usual and open a book.
2. Click **Download book** next to the book's buttons, or the extension's icon in the toolbar and then **Download book**. The format (EPUB or PDF) is chosen in the toolbar window.
3. A panel at the bottom right shows the progress (with **Stop and save**). The file is saved like any other download.

If a WebNovel tab was already open when the extension was installed, reload it once.

### Limitations

- Novels only: comics are not supported yet (use the [command-line tool](#command-line-tool) for them).
- Works on `www.webnovel.com`, not on the mobile site (`m.webnovel.com`).
- The book is built in the tab: keep it open until the download finishes.
- PDF: characters the bundled font does not have (e.g. some symbols, Chinese, Japanese or Korean text) are left out of the PDF. The EPUB keeps them all.

### How it works

Everything happens inside the WebNovel tab, with your session; nothing is sent anywhere else.

The code, in `extension/`, follows the layout of the [command-line tool](cli/) (Python):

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

### Develop

- `npm run watch`: rebuild `dist/` on every change (reload the extension in the browser afterwards).
- `npm run typecheck`: check the types.
- `npm run lint`: the checks addons.mozilla.org runs, on `dist/`.

### Release

1. Set the new version in `package.json` and `static/manifest.json`, and note the changes in the [changelog](CHANGELOG.md).
2. Commit, then tag and push the tag:

   ```sh
   git tag extension-v0.2.0
   git push origin extension-v0.2.0
   ```

The [release workflow](.github/workflows/extension-release.yml) builds the extension and attaches `webnovel_downloader-<version>.zip` to a GitHub release for that tag.

To build the same zip locally: `npm run package` (into `artifacts/`).

For Firefox, sign the release's zip on [addons.mozilla.org](https://addons.mozilla.org/developers/): submit a new version "on your own" (unlisted), upload the zip and, when asked, the source code (`git archive --format=zip -o source.zip extension-vX.Y.Z:extension`). Once approved, download the signed `.xpi` (right click, save link) and attach it to the release as `webnovel_downloader-<version>.xpi`.

## Changes

See the [changelog](CHANGELOG.md).
