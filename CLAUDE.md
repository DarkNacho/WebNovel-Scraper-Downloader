# WebNovel Scraper Downloader

Downloads the chapters a user can read on www.webnovel.com (free, unlocked or
paid with their account) and builds an EPUB or PDF. Locked chapters are
skipped, never bypassed. Two tools in one repository, each in its own folder:

| | `cli/` | `extension/` |
|---|---|---|
| What | Python command-line tool, package `webnovel_downloader` | Browser extension, MV3, Firefox + Chromium |
| Output | novels EPUB (ebooklib) or PDF (fpdf2); comics PDF | novels EPUB or PDF (own writers, no libraries) |
| Session | cookies file, or `--login` reads it from an installed browser | the tab's own session |
| Version | `cli/pyproject.toml` (CalVer, e.g. 2026.12.13) | `extension/package.json` and `extension/static/manifest.json` (both!) |

User docs: `README.md` (overview, then both tools in full), `cli/README.md` and
`extension/README.md` (same content per tool: keep the three in step), and
`CHANGELOG.md`.

The maintainer writes in Spanish: reply in Spanish; code, commits and docs in English.

## How WebNovel works (both tools rely on this)

- Book page `/book/<id>` embeds `g_data.book = {...}, g_data.`; chapter pages
  `/book/<id>/<chapterId>` embed `var chapInfo = {...};`. They are JS object
  literals: drop invalid escapes with the regex `\\(?!["\\/bfnrtu])` before JSON parsing.
- `/book/<id>/catalog` lists every chapter: `.volume-item` > `li[data-cid]`,
  number in `i._num` (none for auxiliary chapters), `use[href="#i-lock"]` when
  locked for this user, volume name in `h4`. Auxiliary chapters ("Volume 0")
  are only reachable from the catalog. `chapInfo.isAuth == 0` means locked.
- Cover: `https://book-pic.webnovel.com/bookcover/<id>`.
- Cloudflare guards the site. The CLI passes it by impersonating Chrome with
  curl_cffi. Do not try other ways around bot detection (user agent spoofing
  for headless browsers etc.).

## cli/

```
cli/main.py                          python main.py ... (no install needed)
cli/webnovel_downloader/cli.py       argparse, main() = the webnovel-downloader command
  scraper/WebNovelScraperBase.py     requests with retries, catalog, parallel download
  scraper/BookScraper.py             novels: save() -> save_epub() / save_pdf()
  scraper/ComicScraper.py            comics -> PDF
  scraper/browser_login.py           --login: Gecko profiles (cookies.sqlite) or Chromium via CDP
  writers/pdf.py                     novel PDF with fpdf2 (layout copied from the extension)
  models/                            pydantic models
  fonts/                             Noto Serif + OFL.txt, shipped with the package
```

- Install for users: `pipx install "git+https://github.com/DarkNacho/WebNovel-Scraper-Downloader#subdirectory=cli"`.
- Dev: `cd cli && pip install -r requirements.txt && python main.py <url> [-f pdf] [--login]`.
- `cli/cookies.json` holds the maintainer's WebNovel session (gitignored, mode
  600): never print its values or commit it.
- No automated tests. Check changes with a real download, e.g. book
  32891601200301205 (387 chapters, 342 readable, 45 locked for the maintainer's account).

## extension/

```
extension/src/content.ts     entry on www.webnovel.com: page button + popup messages
extension/src/popup.ts       toolbar window (format and workers settings)
  DownloadJob.ts             state machine: read book, download, save (like cli.py)
  scraper/                   same split as the CLI: base class + BookScraper
  writers/epub, writers/pdf  EPUB (own ZIP) and PDF (own font embedding, layout, outline)
  ui/                        page button and card (shadow DOM), shared status view
extension/static/            manifest, popup.html/css, icons, font: copied to dist/
extension/build.mjs          esbuild -> dist/
```

- `npm install`, `npm run build` (-> `dist/`), `npm run watch`, `npm run typecheck`,
  `npm run lint` (web-ext lint, the AMO checks), `npm run package` (zip in `artifacts/`).
- Load in Firefox: about:debugging > Load Temporary Add-on > `dist/manifest.json`
  or the zip. Chromium: Load unpacked > `dist/`.

Traps already hit, keep them fixed:

- **Firefox content scripts**: buffers from fetch/Blob/canvas can belong to the
  page; `slice`/`subarray` on them throws "Permission denied to access property
  constructor". Copy them with `ownBytes()` (`src/utils/bytes.ts`).
- **Firefox**: `content.fetch` makes same-origin requests with the user's cookies;
  do not pass it an AbortSignal. MV3 host permissions may need granting (popup
  has "Allow access").
- **Chromium** refuses content scripts with literal U+FFFE/U+FFFF: sources use
  `\u` escapes and esbuild builds with `charset: "ascii"`.
- The EPUB and PDF output were checked byte for byte when porting JS to TS:
  layout changes are deliberate, not side effects of refactors.
- Keep the gecko id `webnovel-downloader@darknacho.github.io`: AMO ties versions to it.

## Releases and branches

- Branches: `main` (stable), `browser-extension` (extension work), `cli-package`
  (CLI work). Every branch holds the whole repo; work only in the tool's folder,
  merge `main` in before starting, merge back to `main` when done.
- Extension release: bump both version files, update CHANGELOG, tag
  `extension-vX.Y.Z` and push it: `.github/workflows/extension-release.yml`
  builds and attaches the zip to a GitHub release (it checks the tag matches).
  Then Firefox signing, by the maintainer on addons.mozilla.org: new version
  "on your own" (unlisted), upload the zip plus the source zip
  (`git archive --format=zip -o source.zip extension-vX.Y.Z:extension`); when
  approved (0.1.0 took minutes) attach the signed `.xpi` to the release as
  `webnovel_downloader-<version>.xpi` (`gh release upload`) and update the
  version in the README's direct `.xpi` link.
- CLI release: tag `cli-vYYYY.MM.DD`, `gh release create` with notes giving the
  pinned pipx command (`...@cli-vYYYY.MM.DD#subdirectory=cli`).
- Commit, push, tag or publish only when the maintainer asks.

## Status (2026-12-13)

Released: extension 0.1.0 (`extension-v0.1.0`: zip, and the `.xpi` signed by
Mozilla as an unlisted add-on, installable with one click in Firefox) and
command-line tool 2026.12.13 (`cli-v2026.12.13`).

Next ideas, none started:
- Manifest `strict_min_version` 128 -> 140: AMO warns that
  `data_collection_permissions` needs Firefox 140 (Android 142).
- No LICENSE yet: the maintainer has to choose one.
- Extension: comics, m.webnovel.com; automatic updates in Firefox (`update_url`).
