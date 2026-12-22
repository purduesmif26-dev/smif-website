// Pure performance math over the monthly return series, split out of
// fund-performance.functions.ts so the same code can measure more than one
// window. No Supabase, no server-fn wrapper — importable from components and
// directly unit-testable.
//
// The one thing to be careful about here: `smif_growth` and `bench_growth` on
// a MonthlyPoint are cumulative FROM INCEPTION. A trailing window cannot just
// slice them, or the chart starts at whatever $1 had already become and the
// drawdown line inherits a peak set years before the window opened. Every
// window therefore re-bases growth to 1.00 at its first month and recomputes
// its own running peak — see rebaseSeries below.

export type MonthlyPoint = {
  month: string; // YYYY-MM-DD (first of month)
  smif_return_pct: number; // monthly return, 0 for transition months
  /** SPY total-return monthly %. null when that month has no benchmark row. */
  bench_return_pct: number | null;
  smif_growth: number; // cumulative growth-of-$1
  bench_growth: number; // cumulative growth-of-$1
  smif_drawdown_pct: number; // peak-to-current drawdown
  bench_drawdown_pct: number;
  is_transition: boolean;
};

// Risk & return analytics derived from the monthly return series. All percent
// figures are annualized where noted; ratios are dimensionless. Sharpe/Sortino
// assume a 0% risk-free rate; beta/alpha/correlation are vs the SPY total return.
export type PerfAnalytics = {
  cumulative_return_pct: number;
  annualized_return_pct: number;
  annualized_vol_pct: number;
  sharpe: number;
  sortino: number;
  beta: number;
  annualized_alpha_pct: number;
  tracking_error_pct: number;
  information_ratio: number;
  correlation: number;
  best_month_pct: number;
  worst_month_pct: number;
  positive_months_pct: number;
  observations: number;
};

export type WindowStats = {
  /** The window's months, with growth re-based and drawdown recomputed. */
  series: MonthlyPoint[];
  analytics: PerfAnalytics;
  /** Deepest drawdown WITHIN the window, not the all-time figure. */
  max_drawdown_pct: number;
  /** Annualized SPY total return over the same months, for the spread. */
  bench_annualized_pct: number;
  /** Rows in the window (months with a statement, bridge months included). */
  months: number;
  /** Calendar months the window spans, first to last inclusive. */
  calendar_months: number;
  /** Months with a measured return: the annualization basis. */
  measured_months: number;
  /** Calendar months inside the window with no statement at all (YYYY-MM-01). */
  missing_months: string[];
  /** Custodian-transition months bridged at 0% (YYYY-MM-01). */
  bridge_months: string[];
};

export type PerfWindow = "5y" | "inception";

/** Trailing calendar months per window. null = the whole series. */
export const WINDOW_MONTHS: Record<PerfWindow, number | null> = {
  "5y": 60,
  inception: null,
};

export const WINDOW_LABEL: Record<PerfWindow, string> = {
  "5y": "Trailing 5 years",
  inception: "Since inception",
};

// ── helpers ──────────────────────────────────────────────────────────────────

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

const sampVar = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1);
};

const std = (a: number[]) => Math.sqrt(sampVar(a));

const cov = (a: number[], b: number[]) => {
  const nn = Math.min(a.length, b.length);
  if (nn < 2) return 0;
  const ma = mean(a);
  const mb = mean(b);
  let s = 0;
  for (let i = 0; i < nn; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (nn - 1);
};

const SQRT12 = Math.sqrt(12);

// ── calendar helpers ─────────────────────────────────────────────────────────
// Months are "YYYY-MM-DD" strings for the first of the month. Arithmetic is on
// a year*12+month index, so no Date objects and no time-zone drift.

const monthIndex = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return y * 12 + (m - 1);
};

const monthFromIndex = (i: number) =>
  `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`;

/** The month `n` months after `iso` (negative goes back). */
export function addMonths(iso: string, n: number): string {
  return monthFromIndex(monthIndex(iso) + n);
}

/** Calendar months from `a` to `b`, both inclusive. */
export function calendarMonthsBetween(a: string, b: string): number {
  return monthIndex(b) - monthIndex(a) + 1;
}

/** Calendar months between the first and last point that have no row. */
export function missingMonths(series: MonthlyPoint[]): string[] {
  if (series.length === 0) return [];
  const have = new Set(series.map((p) => monthIndex(p.month)));
  const out: string[] = [];
  const end = monthIndex(series[series.length - 1].month);
  for (let i = monthIndex(series[0].month); i <= end; i++) {
    if (!have.has(i)) out.push(monthFromIndex(i));
  }
  return out;
}

/**
 * Group months into consecutive runs, e.g. Dec, Jan, Feb, Apr ->
 * [[Dec, Feb], [Apr, Apr]]. Used to word the disclosure as ranges.
 */
export function monthRuns(months: string[]): Array<[string, string]> {
  const sorted = [...months].sort();
  const runs: Array<[string, string]> = [];
  for (const m of sorted) {
    const last = runs[runs.length - 1];
    if (last && monthIndex(m) === monthIndex(last[1]) + 1) last[1] = m;
    else runs.push([m, m]);
  }
  return runs;
}

/**
 * Re-base a slice so growth starts at 1.00 on its first month and the drawdown
 * peak is measured only within the slice.
 *
 * `startIdx` is the index in `full` where the window opens. The divisor is the
 * cumulative growth of the month BEFORE it (1 when the window opens at
 * inception), because growth at index i already includes month i's return.
 */
export function rebaseSeries(full: MonthlyPoint[], startIdx: number): MonthlyPoint[] {
  const smifBase = startIdx > 0 ? full[startIdx - 1].smif_growth : 1;
  const benchBase = startIdx > 0 ? full[startIdx - 1].bench_growth : 1;
  // A zero base would only arise from corrupt data, but dividing by it would
  // poison the whole window with Infinity rather than failing visibly.
  const sDiv = smifBase > 0 ? smifBase : 1;
  const bDiv = benchBase > 0 ? benchBase : 1;

  let smifPeak = 1;
  let benchPeak = 1;
  return full.slice(startIdx).map((p) => {
    const smifGrowth = p.smif_growth / sDiv;
    const benchGrowth = p.bench_growth / bDiv;
    if (smifGrowth > smifPeak) smifPeak = smifGrowth;
    if (benchGrowth > benchPeak) benchPeak = benchGrowth;
    return {
      ...p,
      smif_growth: Number(smifGrowth.toFixed(4)),
      bench_growth: Number(benchGrowth.toFixed(4)),
      smif_drawdown_pct: Number((((smifGrowth - smifPeak) / smifPeak) * 100).toFixed(3)),
      bench_drawdown_pct: Number((((benchGrowth - benchPeak) / benchPeak) * 100).toFixed(3)),
    };
  });
}

/**
 * Analytics over an already-re-based window.
 *
 * Two rules carried over from the original inline implementation, both of
 * which were bug fixes:
 *   • Custodian-transition bridge months carry an artificial 0% return, so
 *     they are excluded from volatility, the ratios and the month counts.
 *   • Beta, correlation, tracking error and alpha are two-series statistics
 *     and use only months where BOTH series reported. Treating a missing
 *     benchmark month as a 0% observation biases all four toward zero.
 */
export function computeAnalytics(series: MonthlyPoint[]): PerfAnalytics {
  const last = series[series.length - 1];
  const real = series.filter((p) => !p.is_transition);
  // Annualize over the months that have a measured return. A bridge month
  // carries an artificial 0%, and a month with no statement is not in the
  // series at all; neither contributes to growth, so neither should count as
  // elapsed time, or the annualized figure is diluted by months nobody measured.
  const totalYears = real.length / 12;

  const rs = real.map((p) => p.smif_return_pct);
  const nObs = rs.length;

  const paired = real.filter(
    (p): p is MonthlyPoint & { bench_return_pct: number } => p.bench_return_pct !== null,
  );
  const ps = paired.map((p) => p.smif_return_pct);
  const rb = paired.map((p) => p.bench_return_pct);

  const smifAnn = totalYears > 0 ? (Math.pow(last.smif_growth, 1 / totalYears) - 1) * 100 : 0;
  const benchAnn = totalYears > 0 ? (Math.pow(last.bench_growth, 1 / totalYears) - 1) * 100 : 0;

  const annVol = std(rs) * SQRT12;
  const downsideDev =
    Math.sqrt(rs.reduce((s, x) => s + Math.min(0, x) * Math.min(0, x), 0) / (nObs || 1)) * SQRT12;

  const varB = sampVar(rb);
  const beta = varB > 0 ? cov(ps, rb) / varB : 0;
  const diff = ps.map((x, i) => x - rb[i]);
  const trackingError = std(diff) * SQRT12;
  const sdS = std(ps);
  const sdB = std(rb);
  const correlation = sdS > 0 && sdB > 0 ? cov(ps, rb) / (sdS * sdB) : 0;

  return {
    cumulative_return_pct: (last.smif_growth - 1) * 100,
    annualized_return_pct: smifAnn,
    annualized_vol_pct: annVol,
    sharpe: annVol > 0 ? smifAnn / annVol : 0,
    sortino: downsideDev > 0 ? smifAnn / downsideDev : 0,
    beta,
    annualized_alpha_pct: smifAnn - beta * benchAnn,
    tracking_error_pct: trackingError,
    information_ratio: trackingError > 0 ? (smifAnn - benchAnn) / trackingError : 0,
    correlation,
    best_month_pct: nObs ? Math.max(...rs) : 0,
    worst_month_pct: nObs ? Math.min(...rs) : 0,
    positive_months_pct: nObs ? (rs.filter((x) => x > 0).length / nObs) * 100 : 0,
    observations: nObs,
  };
}

/**
 * Full stats for one window, or null when the history is too short to support
 * the label.
 *
 * Returning null rather than a number matters: slicing the last 60 months off
 * a 36-month history and annualizing it produces a real-looking figure that is
 * quietly measuring a three-year period under a "5Y" heading.
 */
export function computeWindowStats(
  full: MonthlyPoint[],
  months: number | null,
): WindowStats | null {
  if (full.length === 0) return null;

  // The window is the last `months` CALENDAR months ending at the latest month,
  // not the last `months` rows. Counting rows across a gap in the statements
  // reaches back further than the label says: with three months missing, "the
  // last 60 rows" covered 63 calendar months.
  let startIdx = 0;
  if (months !== null) {
    const lastMonth = full[full.length - 1].month;
    const windowStart = addMonths(lastMonth, -(months - 1));
    // History must reach back to the window's first month to support the label.
    if (monthIndex(full[0].month) > monthIndex(windowStart)) return null;
    startIdx = full.findIndex((p) => monthIndex(p.month) >= monthIndex(windowStart));
    if (startIdx < 0) return null;
  }

  const series = rebaseSeries(full, startIdx);
  const last = series[series.length - 1];
  const measured = series.filter((p) => !p.is_transition).length;
  const totalYears = measured / 12;
  const windowFirst = months === null ? series[0].month : addMonths(last.month, -(months - 1));
  const missing = missingMonths(series);
  // A window opening on a missing month: the gap before the first row is
  // inside the window too, so it belongs in the disclosure.
  for (let i = monthIndex(windowFirst); i < monthIndex(series[0].month); i++) {
    missing.unshift(monthFromIndex(i));
  }

  return {
    series,
    analytics: computeAnalytics(series),
    max_drawdown_pct: series.reduce((m, p) => Math.min(m, p.smif_drawdown_pct), 0),
    bench_annualized_pct:
      totalYears > 0 ? (Math.pow(last.bench_growth, 1 / totalYears) - 1) * 100 : 0,
    months: series.length,
    calendar_months: calendarMonthsBetween(windowFirst, last.month),
    measured_months: measured,
    missing_months: missing.sort(),
    bridge_months: series.filter((p) => p.is_transition).map((p) => p.month),
  };
}

/**
 * The annual rows fit to publish: all of them when every year is audited, none
 * otherwise. Partial sets are withheld too, because the chart compounds growth
 * across consecutive years and a dropped year would silently change it.
 */
export function auditedYears<T extends { is_audited: boolean }>(rows: T[] | null | undefined): T[] {
  return rows && rows.every((r) => r.is_audited) ? rows : [];
}
