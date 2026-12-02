import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/index.js";

describe("Weekend Tape health", () => {
  it("returns ok on /api/health", async () => {
    const res = await handleRequest(new Request("http://localhost/api/health"), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      service: "weekend-tape",
      mode: "public",
      tokensTracked: 11,
    });
  });
});
