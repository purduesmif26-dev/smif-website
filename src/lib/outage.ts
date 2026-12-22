/**
 * How a page tells the server "my data could not be loaded".
 *
 * A route whose content comes from the database returns `outageHeaders(...)`
 * from its `headers` option, and src/server.ts turns the marked response into an
 * uncached 503. Visitors still get the full page with a short notice, while
 * search engines read a 503 as "come back later" and keep the version they
 * already have. A 200 would replace the indexed page with the empty one, and a
 * noindex would remove it.
 */
export const OUTAGE_HEADER = "x-data-unavailable";

export function outageHeaders(unavailable: boolean): Record<string, string> | undefined {
  return unavailable ? { [OUTAGE_HEADER]: "1" } : undefined;
}

/** Turn a marked page into a 503 that no cache may keep. Others pass through. */
export function applyOutageStatus(response: Response): Response {
  if (!response.headers.has(OUTAGE_HEADER)) return response;
  const headers = new Headers(response.headers);
  headers.delete(OUTAGE_HEADER);
  headers.set("cache-control", "no-store");
  headers.set("retry-after", "600");
  return new Response(response.body, { status: 503, headers });
}
