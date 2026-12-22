import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { jsonLd } from "@/lib/seo";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useLocation,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AnimatePresence, LazyMotion, m, useReducedMotion } from "framer-motion";
import { Analytics } from "@vercel/analytics/react";

const loadMotionFeatures = () => import("@/lib/motion-features").then((mod) => mod.default);
import appCss from "../styles.css?url";
// The two faces every page paints above the fold: body copy and the hero
// heading. Preloaded so they arrive with the stylesheet instead of after it.
// Same files the @font-face rules in styles.css point at, so the browser reuses
// the preloaded response.
import plexSans400 from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?url";
import cormorant700 from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-normal.woff2?url";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import smifLogo from "@/assets/smif-logo-mark-128.webp";

function NotFoundComponent() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink px-4 py-16">
      {/* React 19 hoists these into <head>. Without them a soft-404 inherits the
          root title/description and stays indexable — unknown /team/<slug>
          values land here, so that would publish an endless supply of them. */}
      <title>Page not found: Purdue SMIF</title>
      <meta name="robots" content="noindex, follow" />
      <div className="max-w-md text-center text-background">
        <span className="mx-auto mb-8 grid h-16 w-16 place-items-center bg-background p-2">
          <img
            src={smifLogo}
            alt="Purdue SMIF"
            width={64}
            height={64}
            decoding="async"
            className="h-full w-full object-contain"
          />
        </span>
        {/* Decorative: the heading below says "Page not found", so it is hidden
            from assistive tech. Gold at 50% on ink is 3.25:1, which clears the
            3:1 large-text minimum (it was 20%, 1.44:1). */}
        <div
          aria-hidden="true"
          className="font-display text-[8rem] font-bold text-gold/50 leading-none select-none"
        >
          404
        </div>
        <h1 className="font-display text-3xl font-bold text-background mt-4">Page not found</h1>
        <p className="mt-3 text-sm text-on-dark-secondary">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-8">
          <Link
            to="/"
            className="inline-flex items-center justify-center bg-gold px-6 py-3 text-sm font-semibold text-ink hover:bg-gold-mid transition-colors duration-200"
          >
            Go home
          </Link>
        </div>
        <div className="mt-10 border-t border-white/10 pt-6">
          <div className="text-xs font-mono uppercase tracking-[0.22em] text-on-dark-dim mb-3">
            Or visit
          </div>
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
            <li>
              <Link to="/about" className="text-on-dark-secondary hover:text-gold">
                About
              </Link>
            </li>
            <li>
              <Link to="/team" className="text-on-dark-secondary hover:text-gold">
                Team
              </Link>
            </li>
            <li>
              <Link to="/holdings" className="text-on-dark-secondary hover:text-gold">
                Holdings
              </Link>
            </li>
            <li>
              <Link to="/recruiting" className="text-on-dark-secondary hover:text-gold">
                Recruiting
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink px-4">
      <title>Something went wrong: Purdue SMIF</title>
      <meta name="robots" content="noindex, follow" />
      <div className="max-w-md text-center text-background">
        <span className="rule-gold block mb-5 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-background">This page didn't load</h1>
        <p className="mt-3 text-sm text-on-dark-secondary">
          Something went wrong on our end. Try refreshing or head back home.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center bg-gold px-6 py-3 text-sm font-semibold text-ink hover:bg-gold-mid transition-colors duration-200"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center border border-background/25 px-6 py-3 text-sm font-semibold text-background hover:border-gold hover:text-gold transition-colors duration-200"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: ({ matches }) => {
    // On a 404 or an error page the NotFound/Error component renders its own
    // <title> and a noindex robots tag (React hoists them into <head>). The
    // defaults below must stand down in that case, or the HTML carries two
    // titles and two contradictory robots tags (index and noindex).
    // `_notFound` is the router's own marker for an unmatched URL, set before
    // head() runs; a child route that throws notFound() leaves an `error` on the
    // root match instead.
    const broken = matches.some(
      (m) =>
        m.status === "notFound" ||
        m.status === "error" ||
        Boolean(m.error) ||
        (m as { _notFound?: boolean })._notFound === true,
    );
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        ...(broken
          ? []
          : [
              { title: "Purdue Student Managed Investment Fund" },
              {
                name: "description",
                content:
                  "Purdue SMIF, the student-managed investment fund at Purdue's Daniels School of Business, managing real capital since 1995.",
              },
              // Opt into the largest available rich-result treatment. Without this,
              // Google caps image previews and truncates snippets by default.
              {
                name: "robots",
                content:
                  "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
              },
            ]),
        { name: "author", content: "Purdue SMIF" },
        { name: "theme-color", content: "#0A0A0A" },
        { property: "og:site_name", content: "Purdue SMIF" },
        { property: "og:locale", content: "en_US" },
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        { rel: "icon", href: "/favicon.ico" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
        { rel: "manifest", href: "/site.webmanifest" },
        {
          rel: "preload",
          href: plexSans400,
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous",
        },
        {
          rel: "preload",
          href: cormorant700,
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous",
        },
        { rel: "dns-prefetch", href: "https://mxjrtmratusuxhpxtwmg.supabase.co" },
      ],
      scripts: [
        // Vercel Web Analytics + Speed Insights.
        //
        // Framework-agnostic script tags rather than the @vercel/analytics and
        // @vercel/speed-insights React packages: identical endpoints, but no new
        // dependency and therefore nothing to keep in step in bun.lock, which
        // this environment cannot regenerate (its registry mirror is blocked).
        //
        // Both paths are served by Vercel's edge only once the matching toggle
        // is switched on for the project — Analytics and Speed Insights in the
        // project dashboard. Until then they 404 harmlessly and collect nothing,
        // so turning them on is a dashboard action, not another deploy.
        //
        // Production only: these paths don't exist on a local dev server.
        ...(import.meta.env.PROD
          ? [
              { src: "/_vercel/insights/script.js", defer: true },
              { src: "/_vercel/speed-insights/script.js", defer: true },
            ]
          : []),
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                "@id": "https://www.purduesmif.org/#organization",
                name: "Purdue Student Managed Investment Fund",
                legalName: "Purdue Student Managed Investment Fund",
                // Only the names the fund actually goes by. "Purdue Investment Club" and
                // "Purdue Finance Club" are other organizations people search for, so
                // listing them as aliases muddies which entity this is.
                alternateName: ["Purdue SMIF", "Purdue Investment Fund"],
                url: "https://www.purduesmif.org",
                logo: {
                  "@type": "ImageObject",
                  url: "https://www.purduesmif.org/smif-logo.png",
                  width: 512,
                  height: 512,
                },
                email: "smif26@purdue.edu",
                contactPoint: {
                  "@type": "ContactPoint",
                  contactType: "membership and general inquiries",
                  email: "smif26@purdue.edu",
                  url: "https://www.purduesmif.org/contact",
                  availableLanguage: "English",
                },
                foundingDate: "1995",
                description:
                  "Purdue's student investment club and finance club: a student-run investment fund at the Mitch Daniels School of Business, Purdue University, managing real capital since 1995.",
                parentOrganization: {
                  "@type": "CollegeOrUniversity",
                  name: "Daniels School of Business, Purdue University",
                  url: "https://business.purdue.edu",
                },
                // Topical grounding: tells a knowledge graph what this entity is
                // *about*, not just what it's called. Without it the org resolves
                // as a generic student club rather than an investing entity.
                knowsAbout: [
                  "Equity research",
                  "Fundamental analysis",
                  "Discounted cash flow valuation",
                  "Portfolio management",
                  "Risk management",
                  "Fixed income and macroeconomics",
                  "Student managed investment funds",
                ],
                foundingLocation: {
                  "@type": "Place",
                  name: "West Lafayette, Indiana, United States",
                },
                areaServed: { "@type": "Place", name: "Purdue University" },
                address: {
                  "@type": "PostalAddress",
                  streetAddress: "403 Mitch Daniels Blvd",
                  addressLocality: "West Lafayette",
                  addressRegion: "IN",
                  postalCode: "47907",
                  addressCountry: "US",
                },
                sameAs: [
                  // BoilerLink is Purdue's official student-organization directory.
                  // Listing it first ties this site to the university's own record of
                  // the org — the strongest available signal that the "Purdue
                  // investment club" entity and purduesmif.org are the same thing.
                  "https://boilerlink.purdue.edu/organization/smif",
                  "https://www.linkedin.com/company/purdue-smif/",
                  "https://www.instagram.com/smif_purdue/",
                  "https://purduesmif.substack.com/",
                ],
              },
              {
                "@type": "WebSite",
                "@id": "https://www.purduesmif.org/#website",
                url: "https://www.purduesmif.org",
                name: "Purdue SMIF",
                publisher: { "@id": "https://www.purduesmif.org/#organization" },
              },
            ],
          }),
        },
      ],
    };
  },

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
        <Analytics />
      </body>
    </html>
  );
}

/** Short crossfade between routes — keeps transitions feeling deliberate, not jumpy. */
function RouteTransition({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const location = useLocation();
  if (reduce) return <>{children}</>;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.div
        key={location.pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </m.div>
    </AnimatePresence>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      {/* LazyMotion: components use the slim `m` element instead of `motion`,
          and the DOM feature set loads as its own chunk after first paint, so
          the animation engine is no longer in the main bundle. Not strict, so a
          stray `motion.*` elsewhere still works (it just carries its own
          features). */}
      <LazyMotion features={loadMotionFeatures}>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:bg-gold focus:text-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
        >
          Skip to main content
        </a>
        <div className="flex min-h-screen flex-col">
          <SiteHeader />
          {/* tabIndex={-1} is what makes the skip link above actually work.
            Browsers only move focus to a fragment target when that target is
            focusable, and <main> is not by default — so activating "Skip to
            main content" shifted the sequential-focus start point in some
            browsers and did nothing observable in others. This adds no tab
            stop; it only makes the element programmatically focusable. */}
          {/* page-end: 6rem of breathing room above the footer, dropped when the
            page already ends on a dark section, so dark meets dark with no cream
            band between them (styles.css). */}
          <main
            id="main-content"
            tabIndex={-1}
            className="page-end flex-1 section-anchor focus:outline-none"
          >
            <RouteTransition>
              <Outlet />
            </RouteTransition>
          </main>
          <SiteFooter />
        </div>
      </LazyMotion>
    </QueryClientProvider>
  );
}
