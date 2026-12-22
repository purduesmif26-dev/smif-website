import { createServerFn } from "@tanstack/react-start";
import { slugIdPrefix } from "@/lib/publication-series";

// Database access lives in publications.server.ts and is imported inside the
// handlers. A module-level helper here that touches the Supabase client is not
// stripped from the browser build (only createServerFn handlers are), and it
// pulled the whole supabase-js client into the main bundle on every page.

export type PublicationCategory = "macro" | "pitch" | "equity_research" | "semester" | "annual";

export interface PublicationRow {
  id: string;
  category: PublicationCategory;
  title: string;
  description: string | null;
  file_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  created_at: string;
  /** Credited analysts, in byline order. Null when the fund is the author. */
  authors: string[] | null;
  /** Issue number within a numbered series (e.g. The Macro Brief #002). */
  issue_number: number | null;
  /** Pitch decks: the pitched security, its sector, and the side ("Long" / "Short"). */
  ticker: string | null;
  sector: string | null;
  position: string | null;
  /** Public URL of the file in the publications storage bucket. */
  url: string;
  /** Path segment of the publication's page on this site, /research/<slug>. */
  slug: string;
}

export const getPublications = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicationRow[]> => {
    // Degrade, never throw. This runs in the /research route loader, so a
    // rejection here 500s the whole page, including the header, nav, and
    // Substack link that don't depend on this data at all. An empty list
    // renders the page's own empty states, which is a far better outcome for a
    // reader (and for a crawler) than an error page when the database is
    // briefly unreachable or a key has rotated.
    const { readPublications } = await import("@/lib/publications.server");
    return (await readPublications()) ?? [];
  },
);

export type PublicationLookup =
  { status: "found"; pub: PublicationRow } | { status: "missing" } | { status: "unavailable" };

/**
 * One publication by its /research/<slug> path. Matched on the id prefix the
 * slug ends with, so a retitled publication keeps its old links working. Never
 * throws: the detail route turns "missing" into a 404 and "unavailable" into a
 * short message that links to the PDF library.
 */
export const getPublicationBySlug = createServerFn({ method: "GET" })
  .inputValidator((data: { slug: string }) => {
    const slug = typeof data?.slug === "string" ? data.slug.slice(0, 200) : "";
    return { slug };
  })
  .handler(async ({ data }): Promise<PublicationLookup> => {
    const prefix = slugIdPrefix(data.slug);
    if (!prefix) return { status: "missing" };
    const { readPublications } = await import("@/lib/publications.server");
    const rows = await readPublications();
    if (rows === null) return { status: "unavailable" };
    const pub = rows.find((p) => p.id.replace(/-/g, "").toLowerCase().startsWith(prefix));
    return pub ? { status: "found", pub } : { status: "missing" };
  });
