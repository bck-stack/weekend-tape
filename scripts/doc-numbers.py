"""Writes the live study numbers into the docs (README, METHODOLOGY, DEMO, JUDGES).

The numbers come from the live site's /api/leaderboard, so the docs say what the site says.
Each place is a marked span: <!--n:key-->value<!--/n-->. Run after a weekend is scored:

    python scripts/doc-numbers.py [--site https://weekend-tape.vercel.app]
"""
from __future__ import annotations

import datetime as dt
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = sys.argv[sys.argv.index("--site") + 1] if "--site" in sys.argv else "https://weekend-tape.vercel.app"
FILES = ["README.md", "docs/METHODOLOGY.md", "docs/DEMO.md", "docs/JUDGES.md"]


def pct(x: float, digits: int = 1) -> str:
    return f"{x * 100:.{digits}f}%"


def main() -> None:
    data = json.load(urllib.request.urlopen(f"{SITE}/api/leaderboard", timeout=60))
    cps = {c["checkpoint"]: c for c in data["checkpointSummaries"]}
    values: dict[str, str] = {"asof": dt.datetime.now(dt.timezone.utc).strftime("%-d %b %Y").lstrip("0") if sys.platform != "win32" else dt.datetime.now(dt.timezone.utc).strftime("%d %b %Y").lstrip("0")}
    for key, cp in (("fri", "fri_after_hours"), ("sun", "sun_pre_futures"), ("mon4", "mon_pre_market"), ("open", "mon_pre_open")):
        c = cps[cp]
        values[f"{key}_rate"] = pct(c["hitRate"])
        values[f"{key}_hits"] = f"{c['hits']}/{c['pairCount']}"
        values[f"{key}_miss"] = pct(c["avgMissPct"], 2)
        values[f"{key}_zero"] = pct(c["noChangeGuessMissPct"], 2)
        values[f"{key}_weekends"] = str(c["distinctWeekends"])
        values[f"{key}_pairs"] = str(c["pairCount"])
    mon = cps["mon_pre_market"]
    values["weekends"] = str(mon["distinctWeekends"])
    values["pairs"] = str(mon["pairCount"])
    values["less_miss"] = f"{round((1 - mon['avgMissPct'] / mon['noChangeGuessMissPct']) * 100)}%"
    for rel in FILES:
        path = ROOT / rel
        text = path.read_text(encoding="utf-8")
        missing = set(re.findall(r"<!--n:([a-z0-9_]+)-->", text)) - set(values)
        if missing:
            raise SystemExit(f"{rel}: unknown keys {sorted(missing)}")
        new = re.sub(r"<!--n:([a-z0-9_]+)-->.*?<!--/n-->", lambda m: f"<!--n:{m.group(1)}-->{values[m.group(1)]}<!--/n-->", text)
        if new != text:
            path.write_text(new, encoding="utf-8", newline="\n")
            print(f"updated {rel}")
    print(json.dumps(values, indent=1))


if __name__ == "__main__":
    main()
