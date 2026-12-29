import { afterEach, describe, it, expect, vi } from "vitest";
import {
  MIN_ATTEMPT_GAP_MS,
  missingSymbols,
  needsRefresh,
  refreshQuoteCache,
  shouldAdvanceSession,
  type SupabaseAdmin,
} from "./quote-refresh.server";
import { cacheAgeMs, heldSymbols } from "./quotes.functions";
import { holdings } from "@/data/holdings";
import { isTradingDay } from "./market-calendar";

const HOUR = 3_600_000;
// Fri 2026-12-11 18:00 UTC: the latest completed session is Thu 2026-12-10.
const NOW = Date.parse("2026-12-11T18:00:00Z");

describe("needsRefresh", () => {
  it("never calls the provider twice within the minimum gap, even for an empty cache", () => {
    expect(
      needsRefresh({ ageMs: Infinity, sessionDate: null, lastAttemptMs: NOW - 60_000, now: NOW }),
    ).toBe(false);
    expect(
      needsRefresh({
        ageMs: Infinity,
        sessionDate: null,
        lastAttemptMs: NOW - MIN_ATTEMPT_GAP_MS - 1,
        now: NOW,
      }),
    ).toBe(true);
  });

  it("refreshes a stale cache once the gap has passed", () => {
    expect(
      needsRefresh({ ageMs: 7 * HOUR, sessionDate: "2026-12-10", lastAttemptMs: 0, now: NOW }),
    ).toBe(true);
  });

  it("leaves a fresh, current cache alone", () => {
    expect(
      needsRefresh({ ageMs: HOUR, sessionDate: "2026-12-10", lastAttemptMs: 0, now: NOW }),
    ).toBe(false);
  });
});

describe("session marker", () => {
  it("advances only when every requested symbol was repriced", () => {
    expect(shouldAdvanceSession(["AAA", "BBB"], [{ symbol: "AAA" }, { symbol: "BBB" }])).toBe(true);
    expect(shouldAdvanceSession(["AAA", "BBB"], [{ symbol: "AAA" }])).toBe(false);
    expect(shouldAdvanceSession([], [])).toBe(false);
    expect(missingSymbols(["AAA", "BBB"], [{ symbol: "AAA" }])).toEqual(["BBB"]);
  });
});

describe("live quotes symbol set", () => {
  it("comes from the server's holdings, deduplicated", () => {
    const symbols = heldSymbols(holdings);
    expect(symbols.length).toBeGreaterThan(0);
    expect(new Set(symbols).size).toBe(symbols.length);
    expect(symbols).toEqual([...new Set(holdings.map((h) => h.symbol))]);
  });

  it("measures age by the oldest held row, Infinity when one is missing", () => {
    const rows = [
      { symbol: "AAA", fetched_at: new Date(NOW - HOUR).toISOString() },
      { symbol: "BBB", fetched_at: new Date(NOW - 3 * HOUR).toISOString() },
      { symbol: "ZZZZ", fetched_at: new Date(NOW - 99 * HOUR).toISOString() },
    ];
    expect(cacheAgeMs(["AAA", "BBB"], rows, NOW)).toBe(3 * HOUR);
    expect(cacheAgeMs(["AAA", "CCC"], rows, NOW)).toBe(Infinity);
  });
});

describe("refreshQuoteCache provider calls", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Polygon's free tier: 5 requests a minute, 403 for the current day, and an
  // empty 200 for days the market was closed.
  async function runAt(iso: string) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    const today = iso.slice(0, 10);
    const requested: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const date = url.match(/stocks\/(\d{4}-\d{2}-\d{2})/)![1];
      requested.push(date);
      if (requested.length > 5) return new Response(null, { status: 429 });
      if (date >= today) return new Response(null, { status: 403 });
      return Response.json({ results: isTradingDay(date) ? [{ T: "SPY", c: 101, o: 100 }] : [] });
    });
    const db = { from: () => ({ upsert: async () => ({ error: null }) }) };
    const outcome = await refreshQuoteCache(db as unknown as SupabaseAdmin, ["SPY"], "key");
    return { outcome, requested };
  }

  it("prices the first session after a holiday weekend without hitting the rate limit", async () => {
    // Christmas 2026 fell on a Friday; walking calendar days took a sixth call.
    const { outcome, requested } = await runAt("2026-12-29T12:00:00Z");
    expect(outcome).toMatchObject({ status: "ok", sessionDate: "2026-12-28", updated: 1 });
    expect(requested).toEqual(["2026-12-28", "2026-12-24"]);
  });

  it("falls back a session when the newest close is not released yet", async () => {
    const { outcome, requested } = await runAt("2026-12-29T22:00:00Z");
    expect(outcome).toMatchObject({ status: "ok", sessionDate: "2026-12-28" });
    expect(requested).toEqual(["2026-12-29", "2026-12-28", "2026-12-24"]);
  });

  it("succeeds on every scheduled run through 2027", async () => {
    const failed: string[] = [];
    for (let t = Date.parse("2026-12-22T12:00:00Z"); t < Date.parse("2028-01-01"); t += 24 * HOUR) {
      const day = new Date(t).getUTCDay();
      if (day < 2) continue; // the cron runs Tuesday to Saturday
      for (const at of [t, t + 4 * HOUR]) {
        const { outcome } = await runAt(new Date(at).toISOString());
        if (outcome.status !== "ok") failed.push(new Date(at).toISOString());
      }
    }
    expect(failed).toEqual([]);
  });
});
