// Server-only: the one implementation of "pull the latest end-of-day closes from
// Polygon into quote_cache". It is used by the nightly cron hook
// (routes/api/public/hooks/refresh-quotes.ts) and by the visitor self-heal in
// quotes.functions.ts, which used to carry two diverging copies.
//
// Polygon's grouped-daily endpoint returns every US stock's bar for one date in
// a single request, so two consecutive sessions cost two calls. The plan only
// releases a close some time after the session ends; days it has not released
// return 403 and are skipped, which is why the newest session it can give us is
// recorded alongside the prices (QUOTE_SESSION_KEY).
import { recentSessions, sessionsBehind } from "@/lib/market-calendar";

type PolygonBar = { T: string; c: number; o: number };
type PolygonGroupedResponse = { results?: PolygonBar[]; status?: string };

export type SupabaseAdmin = Awaited<
  typeof import("@/integrations/supabase/client.server")
>["supabaseAdmin"];

export const COOLDOWN_KEY = "polygon_cooldown_until";
/** Date (UTC midnight) of the trading session the cached prices belong to. */
export const QUOTE_SESSION_KEY = "quotes_session";
/** When a visitor last triggered a catch-up attempt; throttles retries. */
export const QUOTE_ATTEMPT_KEY = "quotes_last_attempt";

const COOLDOWN_MS = 5 * 60 * 1000;
/** Cache older than this is refreshed by the next visitor. */
const REFRESH_AFTER_MS = 6 * 60 * 60 * 1000;
/**
 * Never call the provider more often than this from the visitor path, whatever
 * the cache age. Without it, a stale or failing refresh retried on every page
 * view, which is how a handful of requests could exhaust Polygon's free tier.
 */
export const MIN_ATTEMPT_GAP_MS = 5 * 60 * 1000;
/** While the cache is behind the latest completed session, retry at most this often. */
const CATCH_UP_RETRY_MS = 30 * 60 * 1000;

/** Most grouped-daily calls one refresh may make: Polygon's free tier allows 5 a minute. */
const MAX_SESSION_LOOKUPS = 5;

type GroupedResult = {
  latest: Map<string, PolygonBar> | null;
  prior: Map<string, PolygonBar> | null;
  /** The trading date `latest` belongs to. */
  latestDate: string | null;
  rateLimited: boolean;
  unauthorized: boolean;
};

// Walk back through recent trading sessions to find the two newest the plan will
// release. Only sessions are requested: a call for a weekend or holiday returns
// nothing but still counts against the rate limit, and walking calendar days
// took six calls after a holiday weekend, so every refresh that day got a 429.
async function fetchTwoDaysGroupedBars(apiKey: string): Promise<GroupedResult> {
  const found: Array<{ date: string; bars: Map<string, PolygonBar> }> = [];
  const result = (flags: Partial<GroupedResult> = {}): GroupedResult => ({
    latest: found[0]?.bars ?? null,
    prior: found[1]?.bars ?? null,
    latestDate: found[0]?.date ?? null,
    rateLimited: false,
    unauthorized: false,
    ...flags,
  });
  for (const date of recentSessions(MAX_SESSION_LOOKUPS)) {
    if (found.length === 2) break;
    const url = `https://api.polygon.io/v2/aggs/grouped/locale/us/market/stocks/${date}?adjusted=true&apiKey=${apiKey}`;
    try {
      const res = await fetch(url);
      if (res.status === 429) return result({ rateLimited: true });
      if (res.status === 401) return result({ unauthorized: true });
      // 403 NOT_AUTHORIZED: this (too-recent) day is not released on the current
      // plan. Fall through to the most recent session that is.
      if (res.status === 403 || !res.ok) continue;
      const json = (await res.json()) as PolygonGroupedResponse;
      if (json.results && json.results.length > 0) {
        const bars = new Map<string, PolygonBar>();
        for (const b of json.results) bars.set(b.T, b);
        found.push({ date, bars });
      }
    } catch {
      // try the previous session
    }
  }
  return result();
}

type QuoteRow = { symbol: string; price: number; change_pct: number; fetched_at: string };

/** Day change is vs the prior session's close; falls back to open-to-close. */
function buildQuoteRows(
  symbols: string[],
  latest: Map<string, PolygonBar>,
  prior: Map<string, PolygonBar> | null,
  fetchedAt: string,
): QuoteRow[] {
  const rows: QuoteRow[] = [];
  for (const symbol of symbols) {
    const bar = latest.get(symbol);
    if (!bar || !isFinite(bar.c)) continue;
    const priorBar = prior?.get(symbol);
    let changePct = 0;
    if (priorBar && isFinite(priorBar.c) && priorBar.c > 0) {
      changePct = ((bar.c - priorBar.c) / priorBar.c) * 100;
    } else if (bar.o > 0) {
      changePct = ((bar.c - bar.o) / bar.o) * 100;
    }
    rows.push({
      symbol,
      price: bar.c,
      change_pct: isFinite(changePct) ? changePct : 0,
      fetched_at: fetchedAt,
    });
  }
  return rows;
}

/** Requested symbols with no row in this refresh. */
export function missingSymbols(symbols: string[], rows: { symbol: string }[]): string[] {
  const got = new Set(rows.map((r) => r.symbol));
  return symbols.filter((s) => !got.has(s));
}

/** The session marker may move only when every requested symbol was repriced. */
export function shouldAdvanceSession(symbols: string[], rows: { symbol: string }[]): boolean {
  return symbols.length > 0 && missingSymbols(symbols, rows).length === 0;
}

/** quote_meta values as epoch milliseconds (0 when absent). */
export async function readMeta(
  supabaseAdmin: SupabaseAdmin,
  keys: string[],
): Promise<Record<string, number>> {
  const out: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
  const { data } = await supabaseAdmin.from("quote_meta").select("key, value_ts").in("key", keys);
  for (const row of data ?? []) {
    const t = row.value_ts ? Date.parse(row.value_ts) : NaN;
    if (isFinite(t)) out[row.key] = t;
  }
  return out;
}

export async function writeMeta(
  supabaseAdmin: SupabaseAdmin,
  key: string,
  ms: number,
): Promise<void> {
  await supabaseAdmin
    .from("quote_meta")
    .upsert({ key, value_ts: new Date(ms).toISOString() }, { onConflict: "key" });
}

/** quote_meta stores the session as a timestamp; the UI wants YYYY-MM-DD. */
export const sessionDateFromMeta = (ms: number): string | null =>
  ms > 0 ? new Date(ms).toISOString().slice(0, 10) : null;

/** True when the cache should be refreshed: too old, or behind the latest completed close. */
export function needsRefresh(opts: {
  ageMs: number;
  sessionDate: string | null;
  lastAttemptMs: number;
  now: number;
}): boolean {
  if (opts.now - opts.lastAttemptMs < MIN_ATTEMPT_GAP_MS) return false;
  if (opts.ageMs > REFRESH_AFTER_MS) return true;
  if (!opts.sessionDate) return false;
  const behind = sessionsBehind(opts.sessionDate, new Date(opts.now)) > 0;
  return behind && opts.now - opts.lastAttemptMs > CATCH_UP_RETRY_MS;
}

export type RefreshOutcome =
  | {
      status: "ok";
      updated: number;
      sessionDate: string;
      fetchedAt: string;
      /** Requested symbols the provider had no bar for; the session marker is not advanced. */
      missing: string[];
    }
  | { status: "no-bars" | "rate-limited" | "unauthorized" }
  | { status: "db-error"; error: string };

export async function refreshQuoteCache(
  supabaseAdmin: SupabaseAdmin,
  symbols: string[],
  apiKey: string,
): Promise<RefreshOutcome> {
  const { latest, prior, latestDate, rateLimited, unauthorized } =
    await fetchTwoDaysGroupedBars(apiKey);
  if (rateLimited) {
    await writeMeta(supabaseAdmin, COOLDOWN_KEY, Date.now() + COOLDOWN_MS);
    return { status: "rate-limited" };
  }
  if (unauthorized) return { status: "unauthorized" };
  if (!latest || latest.size === 0 || !latestDate) return { status: "no-bars" };

  const fetchedAt = new Date().toISOString();
  const rows = buildQuoteRows(symbols, latest, prior, fetchedAt);
  const missing = missingSymbols(symbols, rows);
  if (rows.length > 0) {
    const { error } = await supabaseAdmin
      .from("quote_cache")
      .upsert(rows, { onConflict: "symbol" });
    if (error) return { status: "db-error", error: error.message };
  }
  // The session marker means "every held position is priced as of this close".
  // Advance it only when that is true; a partial refresh leaves the page saying
  // the data is behind (and keeps the catch-up retry running) rather than
  // claiming a close some positions were never repriced to.
  if (shouldAdvanceSession(symbols, rows)) {
    await writeMeta(supabaseAdmin, QUOTE_SESSION_KEY, Date.parse(`${latestDate}T00:00:00Z`));
  } else {
    console.error(`[quotes] no ${latestDate} bar for: ${missing.join(", ")}; session not advanced`);
  }
  return { status: "ok", updated: rows.length, sessionDate: latestDate, fetchedAt, missing };
}
