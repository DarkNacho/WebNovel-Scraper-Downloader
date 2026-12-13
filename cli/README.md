# WebNovel Scraper Downloader: command-line tool

A Python tool that downloads the chapters you can read from [WebNovel](https://www.webnovel.com): novels as an EPUB book, comics as a PDF. Run the commands below from this `cli` folder.

Prefer not to install Python? See the [browser extension](../extension/README.md).

## Features

- **Scrapes Unlocked Chapters Only**: The scraper gathers every chapter you can read and skips the locked ones, wherever they are in the book; the skipped chapters are listed at the end.
- **Auxiliary Chapters**: Included, with the table of contents grouped by volume.
- **Fast**: The chapter list is read from the book's table of contents in one request, locked chapters are not even fetched, and several chapters are downloaded at the same time.
- **EPUB File Creation**: Downloaded chapters of novels into a single EPUB file.
- **PDF File Creation**: Downloaded chapters of comics into a single PDF file.

## Prerequisites

- **Python**: Ensure you have Python installed (version 3+ recommended).
- **Dependencies**: Required packages are listed in `requirements.txt`.

## Installation

From this `cli` folder, install the required packages:

```sh
$ cd cli
$ pip install -r requirements.txt
```

## Usage

Run the scraper with the following command, replacing the URL with the novel's or comic's link:

```sh
$ python main.py <URL> [-c COOKIES] [-o OUTPUT] [--checkpoint N] [-w WORKERS] [--login] [--browser BROWSER]
```

### Arguments

- `url`: The URL of the WebNovel book or comic. Mobile (`m.webnovel.com`), language-prefixed (`/es/book/...`) and short (`wbnv.in/...`) links also work.
- `-c, --cookies`: Path to the cookies file (optional): a JSON object, or the raw `Cookie` header value copied from the browser.
- `-o, --output`: Output directory for the EPUB or PDF file (optional, default is the current directory).
- `--checkpoint`: Save the EPUB to disk every N chapters (optional, default 50). The file is always saved at the end, also if the download fails or is stopped with Ctrl+C.
- `-w, --workers`: Chapters downloaded at the same time (optional, default 4).
- `--login`: Open a browser window to log in to WebNovel and save the session cookies to the `-c` file (default `cookies.json`). Without a URL it only logs in.
- `--browser`: Use only this browser with `--login` (name or path). By default every supported browser installed is tried, the default one first.

### Example

```sh
$ python main.py https://www.webnovel.com/book/example-book -o /path/to/output/directory
```

```sh
$ python main.py https://www.webnovel.com/comic/example-comic -o /path/to/output/directory
```

## How to Get Cookies for Credentials

To get locked chapters, you need to provide your WebNovel session cookies. Using your credentials allows the scraper to access chapters you have unlocked or paid for.

### Automatic: log in from a browser window

```sh
$ python main.py --login                                     # only log in, saves cookies.json
$ python main.py https://www.webnovel.com/book/example-book --login   # log in, then download
```

This first checks every supported browser installed for an existing WebNovel login, without opening any window, and uses the first one found. If none is logged in, WebNovel opens in your default browser (or, if that one fails, in the next browser found). Log in as usual, with any method (email, Google, Facebook...): the cookies are captured as soon as you are logged in and saved to `cookies.json` (or the file given with `-c`).

- **Firefox-based** (Firefox, Waterfox, LibreWolf, Floorp, Zen): the page opens in your own browser and profile, in a new tab if it is already running. The cookies are read from a copy of the profile's cookie files; the browser is never closed or modified.
- **Chromium-based** (Chromium, Chrome, Brave, Edge, Vivaldi): a window opens with a separate profile kept in `~/.webnovel-scraper/browser-profile`, and closes by itself once you are logged in.

Use `--browser` to use only one specific browser, e.g. `--browser chromium` or `--browser firefox`.

### Manual: copy them from your browser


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

## Notes
1. Locked chapters are skipped, not downloaded: only the chapters your account can read are included. If the table of contents cannot be read, the scraper walks the book chapter by chapter instead (slower), still skipping the locked ones.

2. Auxiliary chapters (e.g. a "Volume 0 : Auxiliary Volume") are included, in the order the site lists them, and the EPUB table of contents is grouped by volume when the book has more than one. They can only be found through the table of contents, so they are left out when the scraper has to walk the book chapter by chapter.
