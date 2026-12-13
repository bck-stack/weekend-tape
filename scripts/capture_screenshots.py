"""Capture Weekend Tape documentation screenshots from the live site (en-US, UTC).

Run after deploying UI changes:
    python scripts/capture_screenshots.py https://weekend-tape.vercel.app
"""

import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE_URL = (sys.argv[1] if len(sys.argv) > 1 else "https://weekend-tape.vercel.app").rstrip("/")
OUT_DIR = Path(__file__).resolve().parent.parent / "docs" / "screenshots"

TARGETS = [
    ("dashboard-desktop.png", "/", (1280, 900), True),
    ("live-mobile.png", "/live", (375, 812), True),
    # "/notes/latest" is resolved to the newest single note linked from /notes.
    ("monday-note-desktop.png", "/notes/latest", (1280, 900), True),
    ("stock-tslax-desktop.png", "/stocks/TSLAx", (1280, 900), True),
]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for filename, path, (width, height), full_page in TARGETS:
            ctx = browser.new_context(
                viewport={"width": width, "height": height},
                locale="en-US",
                timezone_id="UTC",
            )
            page = ctx.new_page()
            if path == "/notes/latest":
                page.goto(f"{BASE_URL}/notes", wait_until="networkidle", timeout=45000)
                hrefs = page.eval_on_selector_all(
                    'a[href^="/notes/"]', "els => els.map(e => e.getAttribute('href'))"
                )
                notes = [h for h in hrefs if not h.endswith(".png")]
                if not notes:
                    raise SystemExit("no single note linked from /notes")
                path = notes[0]
            page.goto(f"{BASE_URL}{path}", wait_until="networkidle", timeout=45000)
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT_DIR / filename), full_page=full_page)
            ctx.close()
            print(f"saved {OUT_DIR / filename} from {path}")
        browser.close()


if __name__ == "__main__":
    main()
