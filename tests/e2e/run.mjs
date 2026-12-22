/**
 * Browser + accessibility suite.
 *
 * Boots its own dev server on a free port, drives every page with Chromium at
 * desktop and mobile widths, then runs axe-core (WCAG 2.1 A/AA) over each page.
 *
 * Deliberately runs WITHOUT Supabase credentials. Every page must still render:
 * /holdings and /research both returned HTTP 500 on a data outage until the
 * route loaders were taught to degrade, and this is the check that keeps them
 * honest. The pages in OUTAGE_PAGES have nothing true to show without the database,
 * so they must answer 503 with a notice, never placeholder figures.
 *
 * A second server runs against a small fake database to cover the live charts.
 *
 * Usage: npm run test:e2e
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import http from "node:http";
import net from "node:net";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const PAGES = [
  "/",
  "/about",
  "/team",
  "/sectors",
  "/holdings",
  "/performance",
  "/research",
  "/recruiting",
  "/learn",
  "/apply",
  "/contact",
  "/finance-clubs-at-purdue",
  "/student-managed-investment-funds",
  "/stock-pitches",
  "/recruiting/technical-interview-prep",
  "/recruiting/behavioral-interview-prep",
  "/learn/glossary",
];

// Served as 503 when the database is unreachable (see src/lib/outage.ts).
const OUTAGE_PAGES = new Set(["/performance", "/research"]);

const results = [];
const record = (name, ok, note = "") => {
  results.push({ name, ok, note });
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${note ? "  ::  " + note : ""}`);
};

const freePort = () =>
  new Promise((res) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });

const waitForServer = async (base, timeoutMs = 90_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(base, { signal: AbortSignal.timeout(4000) });
      if (r.status) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`dev server never came up at ${base}`);
};

/** Boot a dev server and return its base URL plus a function that stops it. */
const startServer = async (env = {}) => {
  const port = await freePort();
  // detached puts the dev server in its own process group. `npx vite dev` is a
  // wrapper: it spawns sh -> node -> esbuild beneath it, and signalling only the
  // wrapper leaves that tree running. Killing the group reaps all of it.
  const server = spawn("npx", ["vite", "dev", "--host", "127.0.0.1", "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, BROWSER: "none", ...env },
    detached: true,
  });
  // Drain the pipes: a full pipe buffer would block the server.
  server.stdout.resume();
  server.stderr.resume();
  let stopped = false;
  return {
    base: `http://127.0.0.1:${port}`,
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        // Negative pid = the whole process group.
        process.kill(-server.pid, "SIGTERM");
      } catch {
        try {
          server.kill("SIGTERM");
        } catch {
          /* already gone */
        }
      }
    },
  };
};

// Just enough of Supabase's REST API for /performance: 72 months of statements,
// a matching benchmark, and one unaudited annual row the page must not publish.
const PLACEHOLDER_RETURN = 77.7;
const startFakeDatabase = async () => {
  const months = Array.from({ length: 72 }, (_, i) =>
    new Date(Date.UTC(2020, i, 1)).toISOString().slice(0, 10),
  );
  const tables = {
    fund_monthly_history: months.map((month, i) => ({
      month,
      beginning_balance: 1000,
      market_change: i % 3 === 0 ? -10 : 15,
      dividends: 0,
      interest: 0,
      deposits: 0,
      withdrawals: 0,
      net_advisory_fees: 0,
      ending_balance: 1000,
      is_transition: false,
    })),
    benchmark_monthly: months.map((month, i) => ({
      month,
      close: 100,
      return_pct: i % 3 === 0 ? -1.2 : 1.6,
    })),
    fund_performance: [
      { year: 2024, smif_return: PLACEHOLDER_RETURN, bench_return: 24.2, is_audited: false },
    ],
  };
  const db = http.createServer((req, res) => {
    const table = new URL(req.url, "http://db").pathname.replace("/rest/v1/", "");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(tables[table] ?? []));
  });
  await new Promise((r) => db.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${db.address().port}`, stop: () => db.close() };
};

const db = await startFakeDatabase();
const outage = await startServer();
const live = await startServer({
  SUPABASE_URL: db.url,
  SUPABASE_SERVICE_ROLE_KEY: "e2e-fake-key",
  SUPABASE_PUBLISHABLE_KEY: "e2e-fake-key",
});
const BASE = outage.base;
const stop = () => {
  outage.stop();
  live.stop();
  db.stop();
};
process.on("exit", stop);

try {
  await Promise.all([waitForServer(BASE), waitForServer(live.base)]);
  // CI installs its own browser via `npx playwright install chromium`. Sandboxes
  // and dev machines that already ship one can point at it instead.
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});

  // ── Every page renders without Supabase ──────────────────────────────────
  for (const path of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const resp = await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(600);
    const status = resp?.status() ?? 0;
    const info = await page.evaluate(() => ({
      h1: document.querySelectorAll("h1").length,
      text: document.body.innerText.length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    record(
      `${path} renders without Supabase`,
      status === (OUTAGE_PAGES.has(path) ? 503 : 200) && info.text > 400,
      `HTTP ${status}, ${info.text} chars`,
    );
    record(`${path} has exactly one h1`, info.h1 === 1, `${info.h1} found`);
    record(`${path} no horizontal overflow`, !info.overflow);
    await ctx.close();
  }

  // ── Accessibility ────────────────────────────────────────────────────────
  for (const path of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(500);
    // These pages are server-rendered and then hydrated, so the client router
    // performs a second main-frame navigation to the same URL shortly after
    // load. If it lands between addScriptTag and evaluate, the execution
    // context is destroyed mid-run and the whole suite dies with an uncaught
    // "Execution context was destroyed" — taking every later test with it.
    // Re-inject and retry once rather than losing the run.
    const runAxe = async () => {
      await page.addScriptTag({ content: axeSource });
      return page.evaluate(
        async () =>
          await window.axe.run(document, {
            runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
          }),
      );
    };
    let out;
    try {
      out = await runAxe();
    } catch (err) {
      if (!/Execution context was destroyed|Target closed/.test(String(err))) throw err;
      await page.waitForLoadState("networkidle").catch(() => {});
      out = await runAxe();
    }
    const ids = out.violations.map((v) => `${v.id}(${v.nodes.length})`);
    record(`${path} axe WCAG 2.1 A/AA`, out.violations.length === 0, ids.join(" ") || "clean");
    await ctx.close();
  }

  // ── Interactions ─────────────────────────────────────────────────────────
  const open = async (path, width = 1440, base = BASE) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 120)));
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(900);
    return { page, ctx, errors };
  };

  {
    const { page, ctx, errors } = await open("/team");
    const cards = await page.locator('a[href^="/team/"]').count();
    record("/team member cards render", cards > 10, `${cards} cards`);

    const search = page.locator('input[type="search"]');
    await search.fill("Voona");
    await page.waitForTimeout(900);
    const names = await page.$$eval("main", (els) => els[0].innerText);
    record(
      "/team search filters the roster",
      names.includes("Voona") && !names.includes("Gautham"),
    );
    await search.fill("");
    await page.waitForTimeout(600);

    // The scope chips are role="group" + aria-pressed, not a tablist: they
    // have no tabpanels, no aria-controls and no roving tabindex, so
    // announcing them as tabs promised arrow-key navigation that never
    // existed. Scoped by the group's own label so this can't match a
    // toggle elsewhere on the page.
    const chips = page.locator('[aria-label="Filter team by group"] button');
    const chip = chips.nth(2);
    const label = (await chip.textContent()).trim();
    await chip.click();
    await page.waitForTimeout(900);
    const pressed = page.locator('[aria-label="Filter team by group"] button[aria-pressed="true"]');
    record(
      "/team scope chip selects and deep-links",
      (await pressed.textContent()).trim() === label && page.url().includes("sector="),
      label,
    );

    // Clicking the card body (not the name link) opens the quick-preview sheet.
    await page.locator("main img").first().click();
    await page.waitForTimeout(1000);
    record(
      "/team card opens the detail sheet",
      (await page.locator('[role="dialog"]').count()) > 0,
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    record("/team no uncaught page errors", errors.length === 0, errors[0] ?? "");
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/team/sid-voona");
    const info = await page.evaluate(() => ({
      h1: document.querySelector("h1")?.textContent?.trim(),
      ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => {
        try {
          return JSON.parse(s.textContent)["@type"];
        } catch {
          return null;
        }
      }),
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    }));
    record("/team/<slug> renders the member", info.h1 === "Sid Voona", info.h1 ?? "");
    record(
      "/team/<slug> has a canonical URL",
      info.canonical === "https://www.purduesmif.org/team/sid-voona",
      info.canonical ?? "",
    );
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/performance");
    const text = await page.locator("main").innerText();
    record(
      "/performance shows no figures during an outage",
      /can't load right now/i.test(text) && !/[+-]\d+\.\d%/.test(text),
    );
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/research");
    const text = await page.locator("main").innerText();
    record(
      "/research reports an outage, not an empty library",
      /can't load right now/i.test(text) && !/coming soon/i.test(text),
    );
    await ctx.close();
  }

  {
    const res = await fetch(`${BASE}/research/some-report-07801d16`);
    const html = await res.text();
    record(
      "/research/<slug> outage is an uncached 503 without noindex",
      res.status === 503 &&
        res.headers.get("cache-control") === "no-store" &&
        !html.includes("noindex"),
      `HTTP ${res.status}, ${res.headers.get("cache-control")}`,
    );
  }

  {
    const res = await fetch(`${live.base}/performance`);
    record("/performance is a 200 with data", res.status === 200, `HTTP ${res.status}`);
    const { page, ctx, errors } = await open("/performance", 1440, live.base);
    const text = await page.locator("main").innerText();
    record(
      "/performance withholds unaudited annual returns",
      !text.includes(String(PLACEHOLDER_RETURN)) && !/audited years/i.test(text),
    );
    const toggles = page.locator('[role="group"] button');
    record("/performance chart toggles render", (await toggles.count()) >= 4);
    await toggles.nth(1).click();
    await page.waitForTimeout(1200);
    record("/performance charts draw", (await page.locator("svg.recharts-surface").count()) > 0);
    record("/performance no uncaught page errors", errors.length === 0, errors[0] ?? "");
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/apply");
    const trigger = page.locator("[data-radix-collection-item]").first();
    await trigger.click();
    await page.waitForTimeout(600);
    record(
      "/apply FAQ accordion expands",
      (await trigger.getAttribute("aria-expanded")) === "true",
    );
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/contact");
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(800);
    record(
      "/contact blocks an empty submit",
      (await page.locator('[role="alert"]').filter({ hasText: /.+/ }).count()) > 0,
    );
    await page.locator("#name").fill("Test");
    await page.locator("#email").fill("not-an-email");
    await page.locator("#message").fill("too short");
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(800);
    const body = await page.locator("body").innerText();
    record("/contact rejects a malformed email", /valid email/i.test(body));
    record("/contact rejects a short message", /at least 20/i.test(body));
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/recruiting");
    record(
      "/recruiting rows link to Google Calendar",
      (await page.locator('a[href*="calendar.google.com"]').count()) === 10,
    );
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10_000 }).catch(() => null),
      page.locator('button:has-text("(.ics)")').click(),
    ]);
    record(
      "/recruiting .ics downloads",
      !!download,
      download ? await download.suggestedFilename() : "no download",
    );
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/", 390);
    await page.locator('button[aria-label="Open menu"]').click();
    await page.waitForTimeout(700);
    record("mobile menu opens", (await page.locator('[role="dialog"]').count()) > 0);
    await page.locator('button[aria-label="Close menu"]').click();
    await page.waitForTimeout(600);
    record("mobile menu closes", (await page.locator('[role="dialog"]:visible').count()) === 0);
    await ctx.close();
  }

  {
    const { page, ctx } = await open("/");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(250);
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
    record("skip link is the first tab stop", focused === "Skip to main content", focused ?? "");

    // Activating it must actually land focus in <main>. The check above only
    // proves the link is reachable; for most of this site's life <main> had no
    // tabindex, so pressing Enter moved the sequential-focus start point in
    // some browsers and did nothing observable in others.
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const landed = await page.evaluate(() => document.activeElement?.id ?? "");
    record("skip link moves focus into main", landed === "main-content", landed || "(body)");
    await ctx.close();
  }

  // ── In-page "On this page" navigation ────────────────────────────────────
  for (const [path, anchor] of [
    ["/about", "governance"],
    ["/learn", "glossary"],
    ["/finance-clubs-at-purdue", "faq"],
    ["/recruiting", "technical"],
  ]) {
    const { page, ctx } = await open(path);
    const nav = page.locator('nav[aria-label="On this page"]');
    record(`${path} has an On this page nav`, (await nav.count()) === 1);

    // Clicking a jump link must move focus, not just the viewport — otherwise
    // a keyboard user's next Tab continues from the link they just left.
    await nav.locator(`a[href="#${anchor}"]`).click();
    await page.waitForTimeout(700);
    const active = await page.evaluate(() => document.activeElement?.id ?? "");
    record(`${path} jump moves focus to #${anchor}`, active === anchor, active || "(body)");
    await ctx.close();
  }

  await browser.close();
} finally {
  stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log("\nFailures:");
  for (const f of failed) console.log(`  - ${f.name}${f.note ? "  ::  " + f.note : ""}`);
  process.exit(1);
}
// Exit explicitly. Falling off the end leaves Node waiting on the dev server's
// piped stdio handles, so a fully passing run never terminated — it sat until
// GitHub cancelled the job at its six-hour ceiling. The failure path already
// exited; only the success path was missing one.
process.exit(0);
