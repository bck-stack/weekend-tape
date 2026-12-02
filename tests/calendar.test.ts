import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildWeekendWindows,
  etDateTimeToUtcMs,
  formatUtcMsToEtDate,
  isEarlyCloseDay,
  isTradingDay,
  marketCloseUtcMs,
  marketOpenUtcMs,
} from "../src/market/calendar.js";
import { parseYahooChartResponse } from "../src/market/yahoo.js";
import { checkpointUtcMs } from "../src/metrics/engine.js";

describe("NYSE market calendar", () => {
  it("detects EDT and EST market open/close UTC instants accurately", () => {
    // July (EDT = UTC-4): 09:30 ET = 13:30 UTC, 16:00 ET = 20:00 UTC
    expect(new Date(marketOpenUtcMs("2026-07-10")).toISOString()).toBe("2026-07-10T13:30:00.000Z");
    expect(new Date(marketCloseUtcMs("2026-07-10")).toISOString()).toBe("2026-07-10T20:00:00.000Z");

    // December (EST = UTC-5): 09:30 ET = 14:30 UTC, 16:00 ET = 21:00 UTC
    expect(new Date(marketOpenUtcMs("2026-12-01")).toISOString()).toBe("2026-12-01T14:30:00.000Z");
    expect(new Date(marketCloseUtcMs("2026-12-01")).toISOString()).toBe("2026-12-01T21:00:00.000Z");
  });

  it("handles 2025-2026 NYSE holidays and 13:00 ET early closes", () => {
    expect(isTradingDay("2026-04-03")).toBe(false); // Good Friday
    expect(isTradingDay("2026-07-03")).toBe(false); // Independence Day observed
    expect(isTradingDay("2026-09-07")).toBe(false); // Labor Day
    expect(isTradingDay("2026-11-26")).toBe(false); // Thanksgiving
    expect(isTradingDay("2026-11-27")).toBe(true);
    expect(isEarlyCloseDay("2026-11-27")).toBe(true);
    expect(new Date(marketCloseUtcMs("2026-11-27")).toISOString()).toBe("2026-11-27T18:00:00.000Z");
  });

  it("computes standard, DST-shift, early-close, and 3-day holiday weekend windows", () => {
    const windows = buildWeekendWindows("2026-08-28", "2026-11-30");
    // Labor Day 3-day weekend: Fri Sep 4 -> Tue Sep 8 (89.5h)
    const labor = windows.find((w) => w.id === "2026-09-04_to_2026-09-08");
    expect(labor).toBeDefined();
    expect(labor?.durationHours).toBe(89.5);
    expect(labor?.isExtendedHoliday).toBe(true);

    // DST Fall Back weekend Oct 30 -> Nov 2 (clocks fall back Sunday 2am => 66.5h elapsed)
    const dstFall = windows.find((w) => w.id === "2026-10-30_to_2026-11-02");
    expect(dstFall).toBeDefined();
    expect(dstFall?.durationHours).toBe(66.5);

    // Day after Thanksgiving early close (13:00 ET Fri Nov 27 -> 09:30 ET Mon Nov 30 => 68.5h)
    const blackFri = windows.find((w) => w.id === "2026-11-27_to_2026-11-30");
    expect(blackFri).toBeDefined();
    expect(blackFri?.isEarlyClose).toBe(true);
    expect(blackFri?.durationHours).toBe(68.5);

    // Sanity round-trip on ET date conversion
    expect(formatUtcMsToEtDate(etDateTimeToUtcMs("2026-11-27", 13, 0))).toBe("2026-11-27");
  });
});

describe("Yahoo Finance TSLA daily fixture alignment", () => {
  it("parses real TSLA daily bars and matches Fri/Mon dates for calendar windows", () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), "fixtures", "stock_tsla_yahoo.json"), "utf8")
    ) as { body: Parameters<typeof parseYahooChartResponse>[1] };

    const bars = parseYahooChartResponse("TSLA", raw.body);
    expect(bars.length).toBeGreaterThan(50);

    const byDate = new Map(bars.map((b) => [b.dateEt, b]));
    // Verify Thanksgiving week gap in real fixture: Nov 25 & Nov 27 exist, Nov 26 does not
    expect(byDate.has("2026-11-25")).toBe(true);
    expect(byDate.has("2026-11-26")).toBe(false);
    expect(byDate.has("2026-11-27")).toBe(true);
    expect(byDate.has("2026-11-30")).toBe(true);

    const friClose = byDate.get("2026-11-27")!.close;
    const monOpen = byDate.get("2026-11-30")!.open;
    expect(friClose).toBeGreaterThan(300);
    expect(monOpen).toBeGreaterThan(300);
  });
});

describe("weekend checkpoint UTC timestamps", () => {
  it("computes accurate cutoffs across normal, DST-shift, Thanksgiving half-day, and Labor Day Tuesday opens", () => {
    const windows = buildWeekendWindows("2026-09-01", "2026-12-01");

    // Normal EST weekend: Fri 2026-11-06 -> Mon 2026-11-09
    const normal = windows.find((w) => w.id === "2026-11-06_to_2026-11-09")!;
    expect(new Date(checkpointUtcMs(normal, "fri_after_hours")).toISOString()).toBe("2026-11-07T01:00:00.000Z"); // Fri 20:00 EST
    expect(new Date(checkpointUtcMs(normal, "sun_pre_futures")).toISOString()).toBe("2026-11-08T23:00:00.000Z"); // Sun 18:00 EST
    expect(new Date(checkpointUtcMs(normal, "mon_pre_market")).toISOString()).toBe("2026-11-09T09:00:00.000Z"); // Mon 04:00 EST
    expect(new Date(checkpointUtcMs(normal, "mon_pre_open")).toISOString()).toBe("2026-11-09T14:30:00.000Z"); // Mon 09:30 EST

    // DST Fall Back weekend: Fri 2026-10-30 (EDT) -> Mon 2026-11-02 (EST)
    const dst = windows.find((w) => w.id === "2026-10-30_to_2026-11-02")!;
    expect(new Date(checkpointUtcMs(dst, "fri_after_hours")).toISOString()).toBe("2026-10-31T00:00:00.000Z"); // Fri 20:00 EDT (-4)
    expect(new Date(checkpointUtcMs(dst, "sun_pre_futures")).toISOString()).toBe("2026-11-01T23:00:00.000Z"); // Sun 18:00 EST (-5)
    expect(new Date(checkpointUtcMs(dst, "mon_pre_market")).toISOString()).toBe("2026-11-02T09:00:00.000Z"); // Mon 04:00 EST (-5)

    // Thanksgiving Black Friday 13:00 ET early close (+4h = 17:00 ET = 22:00 UTC)
    const thx = windows.find((w) => w.id === "2026-11-27_to_2026-11-30")!;
    expect(new Date(checkpointUtcMs(thx, "fri_after_hours")).toISOString()).toBe("2026-11-27T22:00:00.000Z");
    expect(new Date(checkpointUtcMs(thx, "sun_pre_futures")).toISOString()).toBe("2026-11-29T23:00:00.000Z");

    // Labor Day 3-day weekend: Fri Sep 4 -> Tue Sep 8 (EDT = -4h)
    const labor = windows.find((w) => w.id === "2026-09-04_to_2026-09-08")!;
    expect(new Date(checkpointUtcMs(labor, "sun_pre_futures")).toISOString()).toBe("2026-09-07T22:00:00.000Z"); // Mon evening before Tue open
    expect(new Date(checkpointUtcMs(labor, "mon_pre_market")).toISOString()).toBe("2026-09-08T08:00:00.000Z"); // Tue 04:00 EDT
    expect(new Date(checkpointUtcMs(labor, "mon_pre_open")).toISOString()).toBe("2026-09-08T13:30:00.000Z"); // Tue 09:30 EDT
  });
});
