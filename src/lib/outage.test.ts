import { describe, it, expect } from "vitest";
import { OUTAGE_HEADER, applyOutageStatus, outageHeaders } from "@/lib/outage";

describe("applyOutageStatus", () => {
  it("serves a marked page as an uncached 503 and keeps its body", async () => {
    const out = applyOutageStatus(
      new Response("<html>notice</html>", {
        headers: {
          "content-type": "text/html",
          "cache-control": "public, s-maxage=300",
          ...outageHeaders(true),
        },
      }),
    );
    expect(out.status).toBe(503);
    expect(out.headers.get("cache-control")).toBe("no-store");
    expect(out.headers.get("retry-after")).toBe("600");
    expect(out.headers.get("content-type")).toBe("text/html");
    expect(out.headers.has(OUTAGE_HEADER)).toBe(false);
    expect(await out.text()).toBe("<html>notice</html>");
  });

  it("leaves healthy pages alone", () => {
    const ok = new Response("ok", { headers: outageHeaders(false) });
    expect(applyOutageStatus(ok)).toBe(ok);
  });
});
