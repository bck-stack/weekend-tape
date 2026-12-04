import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/index.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";

describe("404 pages, favicon and robots.txt", () => {
  it("unknown paths get an HTML 404 marked for grouped error reporting", async () => {
    const res = await handleRequest(new Request("http://localhost/wp-login.php"), {}, new MemoryTapeStore());
    expect(res.status).toBe(404);
    expect(res.headers.get("X-Route")).toBe("unmatched");
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Page not found");
    expect(html).toContain('href="/"');
  });

  it("unknown stocks and notes explain what exists instead, and are not marked unmatched", async () => {
    const store = new MemoryTapeStore();
    const stock = await handleRequest(new Request("http://localhost/stocks/%3Cscript%3E"), {}, store);
    expect(stock.status).toBe(404);
    expect(stock.headers.get("X-Route")).toBeNull();
    const stockHtml = await stock.text();
    expect(stockHtml).toContain("Unknown stock token");
    expect(stockHtml).not.toContain("<script>");
    const note = await handleRequest(new Request("http://localhost/notes/1999-01-01_to_1999-01-04"), {}, store);
    expect(await note.text()).toContain("Monday note not found");
  });

  it("serves a favicon and robots.txt", async () => {
    const store = new MemoryTapeStore();
    const icon = await handleRequest(new Request("http://localhost/favicon.ico"), {}, store);
    expect(icon.status).toBe(200);
    expect(icon.headers.get("content-type")).toBe("image/svg+xml");
    const robots = await handleRequest(new Request("http://localhost/robots.txt"), {}, store);
    expect(await robots.text()).toBe("User-agent: *\nAllow: /\n");
  });

  it("answers HEAD for favicon and robots.txt like GET", async () => {
    const store = new MemoryTapeStore();
    for (const path of ["/favicon.ico", "/robots.txt"]) {
      const res = await handleRequest(new Request(`http://localhost${path}`, { method: "HEAD" }), {}, store);
      expect(res.status).toBe(200);
    }
  });
});
