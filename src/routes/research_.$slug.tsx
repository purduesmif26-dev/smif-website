import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import {
  socialMeta,
  canonical,
  OG_RESEARCH,
  ORG_ID,
  SITE_URL,
  jsonLd,
  publicationTitle,
  snippet,
} from "@/lib/seo";
import { getPublicationBySlug, type PublicationRow } from "@/lib/publications.functions";
import { SERIES_LABEL, formatLabel } from "@/lib/publication-series";
import { outageHeaders } from "@/lib/outage";
import { findMemberBySlug, memberSlug } from "@/data/team";

/**
 * One publication's page on this site.
 *
 * Research used to exist only as PDFs on the storage host, so search engines
 * credited that domain and found nothing on purduesmif.org but a list of
 * links. Each publication now has an indexable page with its abstract, byline
 * and Report markup; the PDF stays where it is and is one click away.
 *
 * The loader never throws an error: an unknown slug is a 404 (notFound), and
 * an unreachable database renders a short message, served as a 503.
 */
export const Route = createFileRoute("/research_/$slug")({
  loader: async ({ params }) => {
    const result = await getPublicationBySlug({ data: { slug: params.slug } });
    if (result.status === "missing") throw notFound();
    return result.status === "found"
      ? { pub: result.pub as PublicationRow | null }
      : { pub: null as PublicationRow | null };
  },
  headers: ({ loaderData }) => outageHeaders(!loaderData?.pub),
  component: PublicationPage,
  head: ({ loaderData, params }) => {
    const pub = loaderData?.pub;
    const url = canonical(`/research/${params.slug}`);
    if (!pub) {
      // Database unreachable. No noindex here: the 503 already keeps this
      // version out of the index, and a noindex would drop the page's existing
      // listing over a temporary failure.
      return { meta: [{ title: "Research | Purdue SMIF" }] };
    }
    const series = SERIES_LABEL[pub.category];
    const title = publicationTitle(pub.title);
    const description =
      pub.description?.trim() ||
      `${series} from the Purdue Student Managed Investment Fund, published ${longDate(pub.created_at)}.`;
    return {
      meta: [
        { title },
        { name: "description", content: snippet(description) },
        ...socialMeta({ title, description, url, type: "article", image: OG_RESEARCH }),
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "Report",
            "@id": `${url}#report`,
            name: pub.title,
            headline: pub.title,
            ...(pub.description && { description: pub.description }),
            url,
            mainEntityOfPage: { "@type": "WebPage", "@id": url },
            datePublished: pub.created_at,
            genre: series,
            inLanguage: "en",
            isAccessibleForFree: true,
            ...(pub.ticker && { about: { "@type": "Corporation", tickerSymbol: pub.ticker } }),
            // Named analysts only when the row stores them; otherwise the fund.
            author:
              pub.authors && pub.authors.length > 0
                ? pub.authors.map((name) => ({ "@type": "Person", name }))
                : { "@id": ORG_ID },
            publisher: { "@id": ORG_ID },
            associatedMedia: {
              "@type": "MediaObject",
              contentUrl: pub.url,
              ...(pub.mime_type && { encodingFormat: pub.mime_type }),
              ...(pub.file_size && { contentSize: `${pub.file_size} B` }),
            },
          }),
        },
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
              { "@type": "ListItem", position: 2, name: "Research", item: `${SITE_URL}/research` },
              { "@type": "ListItem", position: 3, name: pub.title, item: url },
            ],
          }),
        },
      ],
    };
  },
});

// UTC so the server render and the browser agree on the day (see /research).
const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

function Byline({ names }: { names: string[] }) {
  return (
    <>
      {names.map((name, i) => {
        const slug = memberSlug(name);
        const linked = Boolean(findMemberBySlug(slug));
        return (
          <span key={name}>
            {i > 0 && (i === names.length - 1 ? " & " : ", ")}
            {linked ? (
              <Link
                to="/team/$slug"
                params={{ slug }}
                className="link-underline text-foreground hover:text-gold-deep"
              >
                {name}
              </Link>
            ) : (
              name
            )}
          </span>
        );
      })}
    </>
  );
}

function BackLink() {
  return (
    <Link
      to="/research"
      className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground hover:text-ink"
    >
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> All research
    </Link>
  );
}

function PublicationPage() {
  const { pub } = Route.useLoaderData();

  if (!pub) {
    return (
      <section className="container-prose max-w-3xl py-24">
        <BackLink />
        <h1 className="mt-8 font-display text-4xl font-bold">
          This publication can't load right now.
        </h1>
        <p className="mt-4 text-muted-foreground">
          The research library is temporarily unavailable. Try again in a few minutes, or browse
          everything on the{" "}
          <Link to="/research" className="link-underline font-medium text-gold-deep hover:text-ink">
            research page
          </Link>
          .
        </p>
      </section>
    );
  }

  const series = SERIES_LABEL[pub.category];
  const label = formatLabel(pub);
  const facts = [
    pub.issue_number != null ? `No. ${pub.issue_number}` : null,
    pub.ticker,
    pub.sector,
    pub.position,
  ].filter(Boolean);

  return (
    <>
      <section className="border-b border-border bg-secondary/40">
        <div className="container-prose max-w-3xl py-16 md:py-20">
          <BackLink />
          <h1 className="mt-8">
            <span className="block font-body text-xs font-semibold uppercase tracking-[0.3em] text-gold-deep">
              {series}
            </span>
            <span className="mt-4 block font-display text-4xl font-bold leading-tight md:text-5xl">
              {pub.title}
            </span>
          </h1>
          <p className="mt-6 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
            <time dateTime={pub.created_at}>{longDate(pub.created_at)}</time>
            {facts.length > 0 && <> · {facts.join(" · ")}</>}
          </p>
          {pub.authors && pub.authors.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              By <Byline names={pub.authors} />
            </p>
          )}
        </div>
      </section>

      <section className="container-prose max-w-3xl py-14">
        {pub.description && (
          <p className="text-lg leading-relaxed text-foreground">{pub.description}</p>
        )}
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <a
            href={pub.url}
            target="_blank"
            rel="noreferrer"
            className="press inline-flex items-center gap-2 bg-gold px-6 py-3 text-sm font-semibold text-ink hover:bg-gold-mid"
          >
            Open the {label.split(" · ")[0] || "file"}
            {label.includes(" · ") && ` (${label.split(" · ")[1]})`}
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">(opens in new tab)</span>
          </a>
        </div>
        <p className="mt-16 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground">
          Student research produced as part of the Purdue Student Managed Investment Fund for
          educational purposes. It is not investment advice or a recommendation to buy or sell any
          security. Views are the authors' as of the publication date and may change without notice.
        </p>
      </section>
    </>
  );
}
