import { describe, expect, it } from "vitest";
import { fmtPct, fmtPp } from "../src/web/layout.js";

describe("Percent formatting never prints a signed zero", () => {
  it("rounds before choosing the sign", () => {
    expect(fmtPct(-0.0000001, 2, true)).toBe("0.00%");
    expect(fmtPct(0.0000001, 2, true)).toBe("0.00%");
    expect(fmtPct(-0, 2, true)).toBe("0.00%");
    expect(fmtPct(0.0123, 2, true)).toBe("+1.23%");
    expect(fmtPct(-0.0123, 2, true)).toBe("-1.23%");
  });

  it("differences between percentages are shown in percentage points", () => {
    expect(fmtPp(0.0059, 2, true)).toBe("+0.59 pp");
    expect(fmtPp(-0.0011, 2, true)).toBe("-0.11 pp");
    expect(fmtPp(-0.00001, 2, true)).toBe("0.00 pp");
    expect(fmtPp(null)).toBe("N/A");
  });
});
