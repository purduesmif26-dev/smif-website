import { describe, it, expect } from "vitest";
import { permanentSlashRedirect } from "@/lib/slash-redirect";

const redirect = (location: string) => new Response(null, { status: 307, headers: { location } });
const run = (path: string, location: string) =>
  permanentSlashRedirect(new Request(`https://www.purduesmif.org${path}`), redirect(location));

describe("permanentSlashRedirect", () => {
  it("makes a trailing-slash redirect permanent, keeping the target", () => {
    const out = run("/about/", "/about");
    expect(out.status).toBe(308);
    expect(out.headers.get("location")).toBe("/about");
    expect(run("/holdings/?q=MSFT", "/holdings?q=MSFT").status).toBe(308);
  });

  it("leaves every other redirect and response alone", () => {
    expect(run("/about/", "/team").status).toBe(307);
    expect(run("/about", "/about/x").status).toBe(307);
    expect(run("/about/", "https://example.com/about").status).toBe(307);
    const ok = new Response("ok");
    expect(permanentSlashRedirect(new Request("https://x.org/"), ok)).toBe(ok);
  });
});
