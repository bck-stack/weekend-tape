import { describe, expect, it } from "vitest";
import { formatHumanDay, formatWindowId } from "../src/web/layout.js";

describe("human-readable weekend dates", () => {
  it("formats a calendar day with its weekday", () => {
    expect(formatHumanDay("2026-12-04")).toBe("Fri 4 Dec");
    expect(formatHumanDay("not-a-date")).toBe("not-a-date");
  });

  it("formats a weekend window id as a date range", () => {
    expect(formatWindowId("2026-11-27_to_2026-11-30")).toBe("Fri 27 Nov – Mon 30 Nov");
    expect(formatWindowId(null)).toBe("");
  });
});
