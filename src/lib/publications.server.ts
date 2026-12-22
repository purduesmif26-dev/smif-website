// Server-only database access for publications. Imported dynamically from the
// server functions in publications.functions.ts and from the sitemap route, so
// supabase-js never reaches a browser bundle.
import { supabase } from "@/integrations/supabase/client";
import { publicationSlug } from "@/lib/publication-series";
import type { PublicationRow } from "@/lib/publications.functions";

/**
 * Every publication, newest first, or null when the table could not be read.
 * Null and an empty list mean different things to a caller: "the database is
 * unreachable" versus "nothing is published yet".
 */
export async function readPublications(): Promise<PublicationRow[] | null> {
  try {
    const { data, error } = await supabase
      .from("publications")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = (data ?? []) as Omit<PublicationRow, "url" | "slug">[];
    return rows.map((p) => ({
      ...p,
      url: supabase.storage.from("publications").getPublicUrl(p.file_path).data.publicUrl,
      slug: publicationSlug(p),
    }));
  } catch (err) {
    console.error("[publications] fetch failed:", err);
    return null;
  }
}

/**
 * Slugs for the sitemap, or null when the table is unreachable: the sitemap
 * still renders with every other URL, but must not be cached in that state.
 */
export async function publicationSitemapEntries(): Promise<
  { slug: string; lastmod: string }[] | null
> {
  const rows = await readPublications();
  if (!rows) return null;
  return rows.map((p) => ({ slug: p.slug, lastmod: p.created_at.slice(0, 10) }));
}
