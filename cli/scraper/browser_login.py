"""Log in to WebNovel in a real browser and capture the session cookies.

Two browser families are supported, both without automating the browser, so
any login method works (email, Google, Facebook, Apple):

* Firefox-based (Firefox, Waterfox, LibreWolf, Floorp, Zen): the page opens in
  the user's own browser and profile (a new tab if it is already running).
  The cookies are read from a copy of the profile's cookie database, plus the
  session-store file for session cookies, which Firefox keeps only there. The
  browser is never closed or modified.

* Chromium-based (Chromium, Chrome, Brave, Edge, Vivaldi): the browser starts
  with a separate profile and the DevTools port open; the cookies are read
  over the DevTools protocol and the window is closed once logged in. The
  profile is kept, so the next time the user is usually still logged in.

With no browser given, every supported browser installed is first checked
for an existing login, without opening any window. If none is logged in, the
login page opens in the system's default browser, or, if that one fails, in
the next browser found.
"""

import configparser
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from curl_cffi.requests import WebSocket

LOGIN_URL = "https://www.webnovel.com/"
CHROMIUM_PROFILE_DIR = Path.home() / ".webnovel-scraper" / "browser-profile"

# Present only once the user is logged in (anonymous visitors only get
# _csrfToken, webnovel_uuid and __cf_bm).
LOGIN_COOKIES = ("uid", "ukey")

# Cloudflare cookies are bound to the browser's own fingerprint; sending them
# from the scraper (a different fingerprint) can trigger a challenge.
SKIP_COOKIES = ("cf_clearance", "__cf_bm")

POLL_SECONDS = 2

_HOME = Path.home()
_APPDATA = Path(os.environ.get("APPDATA", _HOME / "AppData" / "Roaming"))
_MAC = _HOME / "Library" / "Application Support"

# Firefox-based browsers: executable names and the folders holding profiles.ini
GECKO_BROWSERS = {
    "waterfox": (
        ("waterfox",),
        (_HOME / ".waterfox", _MAC / "Waterfox", _APPDATA / "Waterfox"),
    ),
    "firefox": (
        ("firefox", "firefox-esr"),
        (
            _HOME / ".mozilla" / "firefox",
            _HOME / ".var/app/org.mozilla.firefox/.mozilla/firefox",
            _HOME / "snap/firefox/common/.mozilla/firefox",
            _MAC / "Firefox",
            _APPDATA / "Mozilla" / "Firefox",
        ),
    ),
    "librewolf": (
        ("librewolf",),
        (
            _HOME / ".librewolf",
            _HOME / ".var/app/io.gitlab.librewolf-community/.librewolf",
            _MAC / "librewolf",
            _APPDATA / "librewolf",
        ),
    ),
    "floorp": (("floorp",), (_HOME / ".floorp", _MAC / "Floorp", _APPDATA / "Floorp")),
    "zen": (
        ("zen-browser", "zen"),
        (_HOME / ".zen", _MAC / "zen", _APPDATA / "zen"),
    ),
}

CHROMIUM_NAMES = (
    "chromium",
    "chromium-browser",
    "google-chrome",
    "google-chrome-stable",
    "brave",
    "brave-browser",
    "microsoft-edge",
    "microsoft-edge-stable",
    "vivaldi",
    "vivaldi-stable",
)

CHROMIUM_PATHS = (
    # Windows
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
    # macOS
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
)


# --------------------------------------------------------------------------
# Browser detection
# --------------------------------------------------------------------------


def _gecko_kind(name: str):
    name = os.path.basename(name).lower()
    for kind in GECKO_BROWSERS:
        if kind in name:
            return kind
    return None


def _is_chromium(name: str) -> bool:
    name = os.path.basename(name).lower()
    return any(k in name for k in ("chrom", "brave", "edge", "vivaldi"))


def _default_browser_name():
    """The system default browser's desktop-file name on Linux, if any."""
    if not sys.platform.startswith("linux"):
        return None
    try:
        out = subprocess.run(
            ["xdg-settings", "get", "default-web-browser"],
            capture_output=True,
            text=True,
            timeout=5,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None
    return out.removesuffix(".desktop") or None


def find_browsers(preferred: str = None) -> list:
    """Candidate browsers as (family, executable, gecko kind) tuples, family
    being 'gecko' or 'chromium'. With `preferred`, only that browser; otherwise
    the system default browser first, then every other supported one found."""
    if preferred:
        exe = shutil.which(preferred) or preferred
        if not os.path.exists(exe):
            raise FileNotFoundError(f"Browser not found: {preferred}")
        kind = _gecko_kind(preferred) or _gecko_kind(exe)
        return [("gecko", exe, kind) if kind else ("chromium", exe, None)]

    found = []

    def add(family, exe, kind=None):
        if exe and os.path.exists(exe):
            real = os.path.realpath(exe)
            if all(os.path.realpath(e) != real for _, e, _ in found):
                found.append((family, exe, kind))

    default = _default_browser_name()
    if default:
        kind = _gecko_kind(default)
        if kind:
            for name in GECKO_BROWSERS[kind][0]:
                add("gecko", shutil.which(name), kind)
        elif _is_chromium(default):
            add("chromium", shutil.which(default))

    for name in CHROMIUM_NAMES:
        add("chromium", shutil.which(name))
    for exe in CHROMIUM_PATHS:
        add("chromium", exe)
    for kind, (names, _) in GECKO_BROWSERS.items():
        for name in names:
            add("gecko", shutil.which(name), kind)

    if not found:
        raise FileNotFoundError(
            "No supported browser found (Firefox, Waterfox, LibreWolf, Floorp, "
            "Zen, Chromium, Chrome, Brave, Edge, Vivaldi). Pass its path with "
            "--browser."
        )
    return found


def _label(family: str, exe: str, kind: str) -> str:
    return kind if family == "gecko" else os.path.basename(exe)


class LoginTimeout(TimeoutError):
    """The user did not log in in time (not a browser failure)."""


def _keep(host: str, name: str) -> bool:
    return host.lstrip(".").endswith("webnovel.com") and name not in SKIP_COOKIES


def _logged_in(cookies: dict) -> bool:
    return all(cookies.get(name) for name in LOGIN_COOKIES)


# --------------------------------------------------------------------------
# Firefox-based browsers: read the user's own profile
# --------------------------------------------------------------------------


def find_gecko_profile(kind: str) -> Path:
    """The profile the browser actually uses (profiles.ini [Install*] Default,
    else the profile marked Default=1, else the first one)."""
    for root in GECKO_BROWSERS[kind][1]:
        ini_path = root / "profiles.ini"
        if not ini_path.is_file():
            continue
        ini = configparser.ConfigParser(interpolation=None)
        ini.read(ini_path, encoding="utf-8")

        def resolve(path: str, relative: bool = True) -> Path:
            return root / path if relative else Path(path)

        for section in ini.sections():
            if section.startswith("Install") and ini[section].get("Default"):
                profile = resolve(ini[section]["Default"])
                if (profile / "cookies.sqlite").exists():
                    return profile
        profiles = [ini[s] for s in ini.sections() if s.startswith("Profile")]
        profiles.sort(key=lambda p: p.get("Default") != "1")
        for p in profiles:
            profile = resolve(p.get("Path", ""), p.get("IsRelative", "1") == "1")
            if (profile / "cookies.sqlite").exists():
                return profile
    raise FileNotFoundError(f"No {kind} profile with a cookie database was found.")


def _lz4_block(src: bytes) -> bytes:
    """Decompress one LZ4 block (enough for Firefox's mozLz4 files)."""
    dst = bytearray()
    i, n = 0, len(src)
    while i < n:
        token = src[i]
        i += 1
        length = token >> 4
        if length == 15:
            while True:
                b = src[i]
                i += 1
                length += b
                if b != 255:
                    break
        dst += src[i : i + length]
        i += length
        if i >= n:
            break
        offset = src[i] | (src[i + 1] << 8)
        i += 2
        length = token & 15
        if length == 15:
            while True:
                b = src[i]
                i += 1
                length += b
                if b != 255:
                    break
        length += 4
        start = len(dst) - offset
        if offset >= length:
            dst += dst[start : start + length]
        else:  # overlapping copy
            for k in range(length):
                dst.append(dst[start + k])
    return bytes(dst)


def _gecko_session_cookies(profile: Path) -> dict:
    """Session cookies (no expiry) live only in the session store."""
    path = profile / "sessionstore-backups" / "recovery.jsonlz4"
    try:
        raw = path.read_bytes()
        if raw[:8] != b"mozLz40\0":
            return {}
        data = json.loads(_lz4_block(raw[12:]))
    except (OSError, ValueError, IndexError):
        return {}
    return {
        c["name"]: c.get("value", "")
        for c in data.get("cookies", [])
        if not c.get("originAttributes", {}).get("partitionKey")
        and _keep(c.get("host", ""), c.get("name", ""))
    }


def _gecko_db_cookies(profile: Path) -> dict:
    """Persistent cookies, read from a copy so the live database is never
    touched (and is readable while the browser holds it open)."""
    with tempfile.TemporaryDirectory() as tmp:
        for suffix in ("", "-wal"):
            src = profile / f"cookies.sqlite{suffix}"
            if src.exists():
                shutil.copyfile(src, Path(tmp) / f"cookies.sqlite{suffix}")
        con = sqlite3.connect(Path(tmp) / "cookies.sqlite")
        try:
            rows = con.execute(
                "SELECT host, name, value, originAttributes FROM moz_cookies "
                "WHERE host LIKE '%webnovel.com' ORDER BY lastAccessed"
            ).fetchall()
        finally:
            con.close()
    cookies = {}
    for host, name, value, origin in rows:
        # Skip cookies partitioned under other sites (third-party contexts)
        if "partitionKey" not in (origin or "") and _keep(host, name):
            cookies[name] = value
    return cookies


def _gecko_cookies(profile: Path) -> dict:
    cookies = _gecko_session_cookies(profile)
    cookies.update(_gecko_db_cookies(profile))
    return cookies


def _gecko_saved_cookies(kind: str) -> dict:
    """Cookies of an existing login in the browser's profile, without opening it."""
    try:
        return _gecko_cookies(find_gecko_profile(kind))
    except (OSError, sqlite3.Error):
        return {}


def _gecko_login(exe: str, kind: str, start_url: str, timeout: float) -> dict:
    profile = find_gecko_profile(kind)
    cookies = _gecko_cookies(profile)
    if _logged_in(cookies):
        print(f"Already logged in on {kind}: captured {len(cookies)} cookies.")
        return cookies

    # Opens a new tab if the browser is running, or starts it otherwise. It is
    # the user's own browser: it is left open.
    subprocess.Popen(
        [exe, start_url],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    print(f"WebNovel opened in {kind} ({profile.name}).")
    print("Log in there; the cookies are captured as soon as you are logged in.")

    deadline = time.time() + timeout
    while time.time() < deadline:
        time.sleep(POLL_SECONDS)
        cookies = _gecko_cookies(profile)
        if _logged_in(cookies):
            # The session store is written every ~15 s: wait for it so that
            # session-only cookies set at login are included.
            print("Logged in, collecting the session cookies...")
            time.sleep(16)
            cookies = _gecko_cookies(profile)
            print(f"Captured {len(cookies)} cookies.")
            return cookies
    raise LoginTimeout("Timed out waiting for the WebNovel login.")


# --------------------------------------------------------------------------
# Chromium-based browsers: separate profile + DevTools protocol
# --------------------------------------------------------------------------


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _browser_ws_url(port: int, proc: subprocess.Popen, timeout: float = 20) -> str:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(
                "The browser exited right away. If it was already open with this "
                "profile, close it and try again."
            )
        try:
            with urllib.request.urlopen(
                f"http://127.0.0.1:{port}/json/version", timeout=2
            ) as resp:
                return json.load(resp)["webSocketDebuggerUrl"]
        except OSError:
            time.sleep(0.3)
    raise TimeoutError("Could not connect to the browser's DevTools port.")


class _CDP:
    def __init__(self, ws_url: str):
        self.ws = WebSocket()
        self.ws.connect(ws_url)
        self._id = 0

    def call(self, method: str, **params):
        self._id += 1
        msg_id = self._id
        self.ws.send_str(json.dumps({"id": msg_id, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv_str(timeout=10))
            if msg.get("id") == msg_id:
                if "error" in msg:
                    raise RuntimeError(msg["error"].get("message", str(msg["error"])))
                return msg.get("result", {})

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass


def _cdp_cookies(cdp: _CDP) -> dict:
    return {
        c["name"]: c["value"]
        for c in cdp.call("Storage.getCookies").get("cookies", [])
        if _keep(c["domain"], c["name"])
    }


def _launch_chromium(exe: str, url: str, headless: bool = False):
    port = _free_port()
    CHROMIUM_PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    args = [
        exe,
        f"--remote-debugging-port={port}",
        "--remote-allow-origins=*",
        f"--user-data-dir={CHROMIUM_PROFILE_DIR}",
        "--no-first-run",
        "--no-default-browser-check",
    ]
    if headless:
        args.append("--headless=new")
    proc = subprocess.Popen(
        args + [url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    try:
        return proc, _CDP(_browser_ws_url(port, proc))
    except BaseException:
        _close_chromium(proc, None)
        raise


def _close_chromium(proc: subprocess.Popen, cdp):
    if cdp:
        try:
            cdp.call("Browser.close")
        except Exception:
            pass
        cdp.close()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.terminate()


def _chromium_saved_cookies(exe: str) -> dict:
    """Cookies of an earlier login in the scraper's own profile, read with a
    hidden (headless) browser. Skipped if that profile was never used."""
    if not (CHROMIUM_PROFILE_DIR / "Default" / "Cookies").exists():
        return {}
    proc = cdp = None
    try:
        proc, cdp = _launch_chromium(exe, "about:blank", headless=True)
        return _cdp_cookies(cdp)
    except Exception:
        return {}
    finally:
        if proc:
            _close_chromium(proc, cdp)


def _chromium_login(exe: str, start_url: str, timeout: float) -> dict:
    proc, cdp = _launch_chromium(exe, start_url)
    try:
        print(f"Browser opened ({os.path.basename(exe)}).")
        print("Log in to WebNovel in that window; it will close by itself once done.")

        deadline = time.time() + timeout
        while time.time() < deadline:
            if proc.poll() is not None:
                raise RuntimeError("The browser was closed before logging in.")
            try:
                cookies = _cdp_cookies(cdp)
            except Exception:
                if proc.poll() is not None:
                    raise RuntimeError("The browser was closed before logging in.")
                raise
            if _logged_in(cookies):
                # Give the site a moment to finish setting the remaining cookies
                time.sleep(2)
                cookies = _cdp_cookies(cdp)
                print(f"Logged in: captured {len(cookies)} cookies.")
                return cookies
            time.sleep(POLL_SECONDS)
        raise LoginTimeout("Timed out waiting for the WebNovel login.")
    finally:
        _close_chromium(proc, cdp)


# --------------------------------------------------------------------------
# Public API
# --------------------------------------------------------------------------


def login_and_get_cookies(
    browser: str = None, start_url: str = LOGIN_URL, timeout: float = 600
) -> dict:
    """Return the WebNovel session cookies from a browser.

    With `browser`, only that one is used. Otherwise every supported browser
    found is checked first for an existing login, without opening any window;
    if none is logged in, the login page is opened in each browser in turn
    (the default one first) until one works."""
    candidates = find_browsers(browser)

    if not browser:
        for family, exe, kind in candidates:
            if family == "gecko":
                cookies = _gecko_saved_cookies(kind)
            else:
                cookies = _chromium_saved_cookies(exe)
            if _logged_in(cookies):
                print(
                    f"Already logged in on {_label(family, exe, kind)}: "
                    f"captured {len(cookies)} cookies."
                )
                return cookies

    errors = []
    for family, exe, kind in candidates:
        label = _label(family, exe, kind)
        try:
            if family == "gecko":
                return _gecko_login(exe, kind, start_url, timeout)
            return _chromium_login(exe, start_url, timeout)
        except LoginTimeout:
            raise
        except (OSError, RuntimeError, TimeoutError, sqlite3.Error) as e:
            errors.append(f"{label}: {e}")
            if len(candidates) > 1:
                print(f"{label} did not work ({e}); trying the next browser...")
    raise RuntimeError("Could not log in with any browser:\n  " + "\n  ".join(errors))


def save_cookies(cookies: dict, path: str):
    """Write the cookies as JSON, readable only by the current user."""
    path = os.path.abspath(path)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".cookies-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(cookies, f, indent=2)
    if sys.platform != "win32":
        os.chmod(tmp, 0o600)
    os.replace(tmp, path)
