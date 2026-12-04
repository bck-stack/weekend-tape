import { describe, expect, it } from "vitest";
import type { LiveTapeSnapshot, LiveTokenTapeRow } from "../src/sync/backfill.js";
import { renderLiveTapePage } from "../src/web/dashboard.js";

function row(overrides: Partial<LiveTokenTapeRow>): LiveTokenTapeRow {
  return {
    symbol: "TSLAx",
    underlying: "TSLA",
    issuer: "xStocks",
    tier: "primary",
    poolAddress: "pool",
    lastStockClose: 410.51,
    tokenPriceUsd: 409.36,
    fridayPremiumPct: -0.0028,
    liveImpliedOpen: 410.51,
    liveImpliedGapPct: 0,
    weekendVolumeUsd: 0,
    liquidityUsd: 2_035_914,
    lowLiquidityWarning: true,
    priceReliable: true,
    priceFlagReason: null,
    hourlySeries: [],
    ...overrides,
  };
}

function snapshot(rows: LiveTokenTapeRow[]): LiveTapeSnapshot {
  return {
    mode: "weekend_live",
    window: {
      id: "2026-12-04_to_2026-12-07",
      closeDateEt: "2026-12-04",
      openDateEt: "2026-12-07",
      closeUtcMs: Date.parse("2026-12-04T21:00:00Z"),
      openUtcMs: Date.parse("2026-12-07T14:30:00Z"),
      durationHours: 65.5,
      isEarlyClose: false,
      isExtendedHoliday: false,
      holidayNote: null,
    },
    nowUtcIso: "2026-12-04T21:05:00Z",
    rows,
    lastCompletedWindowId: null,
    lastCompletedObservations: [],
  };
}

const tbody = (html: string) => html.slice(html.indexOf("<tbody"), html.lastIndexOf("</tbody>"));

describe("live tape liquidity badges", () => {
  it("does not call a deep pool illiquid just because the weekend has barely traded", () => {
    const html = tbody(renderLiveTapePage(snapshot([row({})])));
    expect(html).toContain("Thin weekend trading");
    expect(html).not.toContain("Low Liquidity Warning");
  });

  it("keeps the liquidity warning for shallow pools and the Liquid badge for active deep ones", () => {
    const shallow = tbody(renderLiveTapePage(snapshot([row({ liquidityUsd: 150_000 })])));
    expect(shallow).toContain("Low Liquidity Warning");
    const active = tbody(
      renderLiveTapePage(snapshot([row({ weekendVolumeUsd: 50_000, lowLiquidityWarning: false })]))
    );
    expect(active).toContain("Liquid</span>");
    expect(active).not.toContain("Thin weekend trading");
  });
});
