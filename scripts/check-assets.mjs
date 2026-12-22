#!/usr/bin/env node
// Post-deploy check: every CSS and JS bundle the home page references must load.
//
//   node scripts/check-assets.mjs https://www.purduesmif.org
//
// Fetches the page, collects every /assets/*.css and /assets/*.js it links, and
// requests each one several times (a bad copy can sit on one CDN node and not
// another, so one request is not enough). Exits 1 on any non-200 or a wrong
// content type. Written after a cached 404 replaced the site's only stylesheet at
// the Cloudflare edge for weeks while every test stayed green: the e2e suite runs
// against the dev server and never sees the CDN.

const ATTEMPTS = Number(process.env.CHECK_ASSETS_ATTEMPTS ?? 5);
// /performance and /research answer 503 when the database is unreachable, so
// listing them also catches a deployment that is missing its Supabase variables.
const PAGES = ["/", "/holdings", "/team", "/performance", "/research"];

const base = (process.argv[2] ?? process.env.CHECK_ASSETS_URL ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("usage: node scripts/check-assets.mjs <https://base-url>");
  process.exit(2);
}

const headers = { "user-agent": "purdue-smif-asset-check/1.0" };
const expectType = (path) => (path.endsWith(".css") ? "text/css" : "javascript");

async function assetsOn(pagePath) {
  const res = await fetch(base + pagePath, { headers, redirect: "follow" });
  if (!res.ok) throw new Error(`${pagePath}: HTTP ${res.status}`);
  const html = await res.text();
  const found = new Set();
  for (const m of html.matchAll(/["'(](\/assets\/[^"')?#\s]+\.(?:css|js))/g)) found.add(m[1]);
  return found;
}

const failures = [];
const assets = new Set();
for (const page of PAGES) {
  try {
    for (const a of await assetsOn(page)) assets.add(a);
  } catch (e) {
    failures.push(e.message);
  }
}
if (assets.size === 0) failures.push("no /assets/*.css or *.js references found");
if (![...assets].some((a) => a.endsWith(".css"))) failures.push("no stylesheet referenced");

for (const asset of assets) {
  for (let i = 1; i <= ATTEMPTS; i++) {
    try {
      const res = await fetch(base + asset, { headers });
      const type = res.headers.get("content-type") ?? "";
      await res.arrayBuffer();
      if (res.status !== 200) {
        failures.push(
          `${asset} attempt ${i}: HTTP ${res.status} (cf-cache-status=${res.headers.get("cf-cache-status") ?? "-"}, age=${res.headers.get("age") ?? "-"})`,
        );
        break;
      }
      if (!type.includes(expectType(asset))) {
        failures.push(`${asset} attempt ${i}: content-type ${type}`);
        break;
      }
    } catch (e) {
      failures.push(`${asset} attempt ${i}: ${e.message}`);
      break;
    }
  }
}

if (failures.length) {
  console.error(`Asset check FAILED for ${base}:`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`Asset check passed: ${assets.size} assets x ${ATTEMPTS} requests on ${base}`);
