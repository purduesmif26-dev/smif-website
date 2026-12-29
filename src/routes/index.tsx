import { createFileRoute, Link } from "@tanstack/react-router";
import skyline640 from "@/assets/nyc-skyline-640.webp";
import skyline1024 from "@/assets/nyc-skyline-1024.webp";
import skylineImg from "@/assets/nyc-skyline.webp";
import teamPhoto480 from "@/assets/team-photo-480.webp";
import teamPhoto800 from "@/assets/team-photo-800.webp";
import teamPhoto1040 from "@/assets/team-photo-1040.webp";
import teamPhoto from "@/assets/team-photo.webp";
import campusImg from "@/assets/hero-campus.webp";
import { PLACEMENT_FIRMS } from "@/data/fund-facts";
import { applyCta, type ApplyPlacement } from "@/lib/apply-url";
import {
  ArrowRight,
  TrendingUp,
  Users,
  Award,
  BarChart3,
  ChevronRight,
  ExternalLink,
} from "lucide-react";
import { CountUp } from "@/components/CountUp";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getFundStats, type FundStats } from "@/lib/fund-stats.functions";
import { getPublications } from "@/lib/publications.functions";
import { SERIES_LABEL } from "@/lib/publication-series";
import { sectorTeams, studentCount } from "@/data/team";
import { liveQueryOptions } from "@/lib/live-query";

import { Reveal, RevealGroup, RevealItem } from "@/components/Reveal";
import { socialMeta, canonical, OG_HOME } from "@/lib/seo";
import { PerformanceSparkline } from "@/components/PerformanceSparkline";

const HOME_TITLE = "Purdue SMIF: Student Managed Investment Fund";
const HOME_DESCRIPTION =
  "Purdue SMIF is the student investment club at the Daniels School of Business: the university's student-managed fund, where analysts invest real capital.";

export const Route = createFileRoute("/")({
  // The three newest publications, rendered server-side so the home page links
  // straight into fresh research (getPublications returns null on failure).
  // Fund stats are fetched here too, so the server-rendered HTML carries the live
  // AUM instead of the fallback (crawlers and no-JS readers used to see "$600K"
  // while the page animated to the real figure). getFundStats returns null on
  // failure; the catch covers a transport error, so the loader never throws.
  loader: async () => {
    const [publications, stats] = await Promise.all([
      getPublications(),
      getFundStats().catch(() => null),
    ]);
    return { latest: (publications ?? []).slice(0, 3), stats };
  },
  component: Index,
  head: () => ({
    meta: [
      { title: HOME_TITLE },
      { name: "description", content: HOME_DESCRIPTION },
      ...socialMeta({
        title: HOME_TITLE,
        description: HOME_DESCRIPTION,
        url: canonical("/"),
        image: OG_HOME,
      }),
    ],
    links: [
      { rel: "canonical", href: canonical("/") },
      // No manual image preload: React preloads the eager team photo itself, once,
      // from its srcSet and sizes. A second, hand-written preload for the same
      // image was a duplicate request and, with fetchpriority high, made phones
      // fetch a below-the-fold photo ahead of the text that is the first paint.
    ],
  }),
});

// Last-resort fallback used ONLY when the fund_stats fetch fails. The live AUM
// is computed server-side from holdings at the latest closes plus cash. Refresh
// aum_display whenever the fund's assets move materially so a failed fetch still
// shows a reasonable approximation.
const FALLBACK_STATS: FundStats = {
  aum_display: "$600K",
  aum_value: null,
  founded_year: 1995,
  cash_holdings: 0,
};

// Headcount and team count are always derived from the roster, never read from
// the database: the fund_stats row was typed by hand and had drifted to "50+"
// members and 10 teams against 49 students and 8 equity sector teams. Faculty
// advisors are not counted as members.
const MEMBER_COUNT = studentCount;
const EQUITY_SECTOR_TEAMS = sectorTeams.length;

/** AUM for running prose, in house style ("$604,000", never "$604K"). */
function aumForProse(stats: FundStats): string {
  const parsed = parseStatDisplay(stats.aum_display);
  const fromDisplay = /^k$/i.test(parsed.suffix.trim()) ? parsed.value * 1000 : parsed.value;
  const value = stats.aum_value ?? fromDisplay;
  return `$${(Math.round(value / 1000) * 1000).toLocaleString("en-US")}`;
}

/**
 * Apply button that follows the application window. While applications are
 * closed it links to the on-site "how to join" page instead of the expired form.
 */
function ApplyButton({
  placement,
  className,
  open = "Apply to Join",
  closed,
}: {
  placement: ApplyPlacement;
  className: string;
  open?: string;
  closed?: string;
}) {
  const cta = applyCta(placement, { open, closed });
  if (cta.external) {
    return (
      <a href={cta.href} target="_blank" rel="noopener noreferrer" className={className}>
        {cta.label}
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only">(opens application form in new tab)</span>
      </a>
    );
  }
  return (
    <Link to={cta.href} className={className}>
      {cta.label}
      <ArrowRight className="h-4 w-4 arrow-slide" aria-hidden="true" />
    </Link>
  );
}

// Parse a display string like "$600K" or "50+" into { prefix, value, suffix }
// so CountUp can animate the numeric portion while preserving formatting.
function parseStatDisplay(display: string): { prefix: string; value: number; suffix: string } {
  const match = display.match(/^([^\d.-]*)([\d.]+)(.*)$/);
  if (!match) return { prefix: "", value: 0, suffix: display };
  return { prefix: match[1] ?? "", value: parseFloat(match[2]) || 0, suffix: match[3] ?? "" };
}

const PILLARS = [
  {
    Icon: BarChart3,
    title: "Investment Research",
    body: "Bottom-up fundamental analysis across equity sector teams. Every pitch is defended live before the full investment committee, with the same rigor as a professional fund.",
  },
  {
    Icon: Users,
    title: "Mentorship & Recruiting",
    body: "Direct access to Purdue alumni at investment banks, hedge funds, and asset managers, plus structured preparation to compete for those seats.",
  },
  {
    Icon: Award,
    title: "Real Portfolio",
    body: "Students vote on every position. Performance is benchmarked against the S&P 500 and reported quarterly. No simulations: real capital, real accountability.",
  },
];

function Index() {
  const { latest, stats: loaderStats } = Route.useLoaderData();
  const fetchStats = useServerFn(getFundStats);
  const { data: fundStats } = useQuery({
    queryKey: ["fund-stats"],
    queryFn: () => fetchStats(),
    initialData: loaderStats ?? undefined,
    ...liveQueryOptions,
  });
  const s = fundStats ?? FALLBACK_STATS;
  const currentYear = new Date().getFullYear();
  const trackRecordYears = Math.max(0, currentYear - s.founded_year);
  const aum = parseStatDisplay(s.aum_display);
  const aumProse = aumForProse(s);
  const STATS = [
    { kind: "aum" as const, label: "Assets Under Management", sub: "holdings plus cash" },
    { kind: "members" as const, label: "Student Members", sub: "across all years" },
    { kind: "track" as const, label: "Years Investing", sub: `since est. ${s.founded_year}` },
    { kind: "sectors" as const, label: "Equity Sector Teams", sub: "bottom-up research" },
  ];
  return (
    <>
      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-ink min-h-[100dvh] flex flex-col">
        {/* Texture only. The team photo alongside is the hero's actual
            subject, so this drops to opacity-15 and no longer drifts — a moving
            backdrop behind a portrait of real people reads as jitter. It stays
            because the Mission section directly below is also bg-ink, and a
            flat hero fuses the two into one undifferentiated dark slab. */}
        <div aria-hidden="true" className="absolute inset-0">
          {/* Texture at 15% opacity, but still the largest paint on a phone, so
              its arrival time is the page's LCP. Two things keep that early:
              the <source> pins phones to the 640 px file (srcSet alone multiplies
              100vw by a 2.6x to 3x screen and picks the 1600 px one, LCP 4s), and
              high priority puts its 20 KB ahead of the mostly off-screen photo. */}
          <picture>
            <source media="(max-width: 767px)" srcSet={skyline640} width={640} height={486} />
            <img
              src={skyline1024}
              srcSet={`${skyline1024} 1024w, ${skylineImg} 1600w`}
              sizes="100vw"
              alt=""
              width={1600}
              height={1216}
              fetchPriority="high"
              decoding="async"
              className="h-full w-full object-cover opacity-15"
            />
          </picture>
          <div className="absolute inset-0 bg-gradient-to-b from-ink/70 via-ink/55 to-ink" />
        </div>
        <div className="relative flex-1 container-prose flex flex-col justify-center py-24 lg:py-28 text-background">
          <div className="grid lg:grid-cols-12 gap-12 lg:gap-16 items-center">
            <div className="lg:col-span-7">
              <div className="animate-fade-in flex items-center gap-3 mb-8">
                <span className="rule-gold animate-expand-x delay-100" />
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-gold/80">
                  Daniels School of Business · Est. {s.founded_year}
                </span>
              </div>
              <h1
                className="animate-fade-up delay-200 font-display font-bold text-background"
                style={{ fontSize: "clamp(2.25rem, 4.2vw, 3.5rem)", lineHeight: "1.06" }}
              >
                Purdue <span className="text-gold">Student</span> Managed <br />
                Investment Fund
              </h1>
              {/* Direct-answer paragraph. This is the featured-snippet / AI Overview
                extraction zone, so it names the entity, its category, the
                university, and the hard facts in plain prose — a crawler that
                reads nothing else should still be able to answer "what is
                Purdue SMIF" and "how much does it manage" from these two
                sentences. Keep it declarative; do not turn it back into a
                tagline. */}
              <p className="animate-fade-up delay-400 mt-8 max-w-2xl text-on-dark-primary text-base leading-relaxed">
                The Purdue Student Managed Investment Fund (SMIF) is a student-run investment fund
                at Purdue University's Daniels School of Business. Founded in {s.founded_year}, SMIF
                manages about {aumProse} of real university capital across U.S. equities and fixed
                income, benchmarked against the S&amp;P 500 and reported quarterly.
              </p>
              <div className="animate-fade-up delay-500 mt-10 flex flex-wrap gap-4">
                <ApplyButton
                  placement="home-hero"
                  className="press group inline-flex items-center gap-2.5 bg-gold px-8 py-3.5 text-sm font-semibold text-ink hover:bg-gold-mid"
                />
                <Link
                  to="/holdings"
                  className="press inline-flex items-center gap-2.5 border border-background/25 px-8 py-3.5 text-sm font-semibold text-background hover:border-gold hover:text-gold"
                >
                  View Portfolio
                </Link>
              </div>
            </div>

            {/* The photo is the point of this section, so it renders at full
                opacity rather than as a darkened backdrop, and it is content —
                not decoration — so it carries real alt text and sits outside
                the aria-hidden backdrop above. The asset is pre-cropped to its
                1200x1233 box, which makes object-cover a no-op here. The slanted
                edges are a CSS clip-path (left edge 32% over the full height,
                right edge only 16%, so the right side is gentler than the left), so the shape can be tuned without
                re-exporting the photo. On lg the wrapper bleeds 5rem left (8rem from xl) over
                the empty slanted corner (pointer-events-none so it never
                shadows the text column). clip-path also clips box-shadow, so the
                shadow lives on the wrapper as a drop-shadow filter. */}
            <div className="lg:col-span-5">
              <div className="animate-fade-up delay-300 mx-auto max-w-[560px] lg:mx-0 lg:-ml-20 lg:w-[calc(100%+5rem)] xl:-ml-32 xl:w-[calc(100%+8rem)] lg:max-w-none pointer-events-none drop-shadow-[0_24px_40px_rgba(0,0,0,0.45)]">
                <img
                  src={teamPhoto800}
                  srcSet={`${teamPhoto480} 480w, ${teamPhoto800} 800w, ${teamPhoto1040} 1040w, ${teamPhoto} 1200w`}
                  sizes="(min-width: 1024px) 584px, (min-width: 640px) 560px, calc(100vw - 3rem)"
                  alt="Members of the Purdue Student Managed Investment Fund on the staircase at the Daniels School of Business."
                  width={1200}
                  height={1233}
                  decoding="async"
                  className="w-full aspect-[1200/1233] object-cover"
                  style={{ clipPath: "polygon(32% 0, 100% 0, 84% 100%, 0 100%)" }}
                />
              </div>
            </div>
          </div>

          {/* Stats — CountUp carries the entrance; no double-animation */}
          <div className="mt-16 grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10 max-w-5xl">
            {STATS.map((stat) => (
              <div key={stat.label} className="border-t border-gold/50 pt-4">
                <div
                  suppressHydrationWarning
                  className="font-display text-5xl lg:text-6xl font-bold text-gold leading-none"
                >
                  {stat.kind === "aum" ? (
                    <>
                      {aum.prefix && <span>{aum.prefix}</span>}
                      <CountUp to={aum.value} duration={1.8} />
                      <span>{aum.suffix}</span>
                    </>
                  ) : stat.kind === "members" ? (
                    <CountUp to={MEMBER_COUNT} duration={1.4} />
                  ) : stat.kind === "track" ? (
                    <>
                      <CountUp to={trackRecordYears} duration={1.2} />
                      <span>Y+</span>
                    </>
                  ) : (
                    <CountUp to={EQUITY_SECTOR_TEAMS} duration={1.0} />
                  )}
                </div>
                <div className="mt-4 text-[11px] uppercase tracking-[0.24em] text-on-dark-secondary font-medium">
                  {stat.label}
                </div>
                <div className="mt-1 text-[11px] text-on-dark-dim font-mono uppercase tracking-[0.18em]">
                  {stat.sub}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* The plain answer to "what is the Purdue Student Managed Investment
          Fund?", for a reader and for a search engine. Every fact here is stated
          elsewhere on the site: the founding year and AUM in the hero, the
          structure and process on /about and /sectors, the employers on /about. */}
      <section
        className="bg-background border-t border-border py-24"
        aria-labelledby="what-is-smif-h"
      >
        <div className="container-prose grid gap-8 md:grid-cols-12 md:gap-16">
          <h2
            id="what-is-smif-h"
            className="md:col-span-4 font-display text-3xl md:text-4xl font-bold text-ink"
          >
            What is the Purdue Student Managed Investment Fund?
          </h2>
          <div className="space-y-5 md:col-span-8">
            <p>
              The Purdue Student Managed Investment Fund (SMIF) is a student-run investment fund at
              Purdue University's Daniels School of Business, founded in {s.founded_year}. Students
              manage real university capital, currently about {aumProse}, across U.S. equities and
              fixed income, under a written investment policy statement and faculty oversight.
            </p>
            <p>
              Eight equity sector teams research the market from the bottom up. Analysts pitch
              positions to the full fund, and nothing enters the portfolio without a written thesis,
              a valuation, and a majority vote. Performance is benchmarked against the S&amp;P 500
              and reported quarterly, and every holding is published on the{" "}
              <Link to="/holdings" className="link-underline font-bold text-gold-deep">
                Holdings page
              </Link>
              .
            </p>
            <p>Members go on to work at firms including {PLACEMENT_FIRMS.join(", ")}.</p>
            <p>
              Choosing between student investment clubs? Compare{" "}
              <Link
                to="/finance-clubs-at-purdue"
                className="link-underline font-bold text-gold-deep"
              >
                finance clubs at Purdue
              </Link>
              , read how{" "}
              <Link
                to="/student-managed-investment-funds"
                className="link-underline font-bold text-gold-deep"
              >
                student managed investment funds work
              </Link>
              , or see{" "}
              <Link to="/apply" className="link-underline font-bold text-gold-deep">
                how to join Purdue SMIF
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Mission */}
      <section className="bg-ink text-background py-32 overflow-hidden">
        <div className="container-prose">
          <Reveal className="max-w-2xl mb-20">
            <span className="rule-gold mb-5 block" />
            <h2
              className="font-display font-bold text-background"
              style={{ fontSize: "clamp(2.4rem, 5vw, 4.5rem)" }}
            >
              Real capital. <br />
              Real research. <br />
              <span className="text-gold/70">Real outcomes.</span>
            </h2>
          </Reveal>
          <div className="grid md:grid-cols-5 gap-16 items-start">
            <Reveal className="md:col-span-3 space-y-5" delay={0.1}>
              <p className="text-background/85 text-lg leading-relaxed">
                SMIF is Purdue's student investment club with a real portfolio: it gives students
                the rare opportunity to manage actual investment capital under faculty mentorship.
                Our analysts apply institutional-grade frameworks to fundamental equity research,
                building skills that translate directly to careers in asset management, investment
                banking, and equity research.
              </p>
              <p className="text-background/75 leading-relaxed">
                Every semester, analysts pitch positions to the full fund. Accepted ideas enter the
                real portfolio. Rejected ideas come with feedback that sharpens the next pitch. This
                is the closest an undergraduate education gets to the actual job.
              </p>
              <Link
                to="/about"
                className="group inline-flex min-h-6 items-center gap-2 text-sm font-semibold text-gold hover:text-gold-mid transition-colors duration-200 mt-2 cursor-pointer"
              >
                Learn about our process
                <ChevronRight className="h-4 w-4 arrow-slide" />
              </Link>
            </Reveal>
            <Reveal className="md:col-span-2 relative" delay={0.2}>
              <img
                src={campusImg}
                alt="Purdue's Daniels School of Business campus"
                loading="lazy"
                width={1024}
                height={683}
                className="w-full aspect-[3/4] object-cover shadow-elegant"
              />
              <div className="absolute -bottom-5 -left-5 bg-gold p-5 shadow-gold hidden lg:block">
                {/* Derived from the current year at render time — see the
                    footer note; same hydration caveat. */}
                <div
                  suppressHydrationWarning
                  className="font-display text-3xl font-bold text-ink leading-none"
                >
                  {trackRecordYears}Y+
                </div>
                <div className="text-xs uppercase tracking-wider text-ink/75 mt-1">
                  Years investing
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Pillars */}
      <section className="bg-background border-t border-border py-32">
        <div className="container-prose">
          <Reveal className="flex items-end justify-between mb-16 gap-8 flex-wrap">
            <div>
              <h2
                className="font-display font-bold text-ink"
                style={{ fontSize: "clamp(2.2rem, 4.5vw, 3.75rem)" }}
              >
                Three pillars <br />
                of the fund
              </h2>
            </div>
            <ApplyButton
              placement="home-pillars"
              open="Apply to join"
              closed="How to join"
              className="group hidden md:inline-flex items-center gap-2 text-sm font-semibold text-ink border-b-2 border-gold pb-1 hover:text-gold-deep transition-colors duration-200 cursor-pointer"
            />
          </Reveal>
          <RevealGroup className="grid md:grid-cols-3 border-t border-border" stagger={0.12}>
            {PILLARS.map(({ Icon, title, body }) => (
              <RevealItem
                key={title}
                className="group relative border-b md:border-b-0 md:border-r border-border last:border-r-0 p-8 lg:p-10 transition-colors duration-300 hover:bg-secondary/50"
              >
                <div className="mb-8 flex items-center justify-start">
                  <Icon className="h-6 w-6 text-gold-deep transition-all duration-200 group-hover:text-ink group-hover:scale-110" />
                </div>
                <h3 className="font-display text-2xl font-semibold text-ink mb-4">{title}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed">{body}</p>
              </RevealItem>
            ))}
          </RevealGroup>
        </div>
      </section>

      {/* Latest research: peer fund sites (Bridgewater, AQR, Oaktree) lead with
          their newest thinking; this surfaces ours. Hidden when there's none. */}
      {latest.length > 0 && (
        <section
          className="bg-background border-t border-border py-24"
          aria-labelledby="latest-research-h"
        >
          <div className="container-prose">
            <Reveal className="flex items-end justify-between mb-10 gap-8 flex-wrap">
              <div>
                <span className="text-xs font-semibold uppercase tracking-[0.32em] text-gold-deep block mb-4">
                  Research
                </span>
                <h2
                  id="latest-research-h"
                  className="font-display font-bold text-ink"
                  style={{ fontSize: "clamp(2rem, 4vw, 3rem)" }}
                >
                  Latest from the fund
                </h2>
              </div>
              <Link
                to="/research"
                className="group inline-flex min-h-6 items-center gap-2 text-sm font-semibold text-ink border-b-2 border-gold pb-1 hover:text-gold-deep transition-colors duration-200"
              >
                All research
                <ArrowRight className="h-4 w-4 arrow-slide" />
              </Link>
            </Reveal>
            <RevealGroup className="grid border-t border-border md:grid-cols-3" stagger={0.1}>
              {latest.map((p) => (
                <RevealItem
                  key={p.id}
                  className="border-b md:border-b-0 md:border-r border-border last:border-r-0 p-8 transition-colors duration-300 hover:bg-secondary/50"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-deep">
                    {[SERIES_LABEL[p.category] ?? "Report", p.ticker].filter(Boolean).join(" · ")}
                  </div>
                  <h3 className="mt-3 font-display text-xl font-bold leading-snug text-ink">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="link-underline hover:text-gold-deep"
                    >
                      {p.title}
                    </a>
                  </h3>
                  <time
                    dateTime={p.created_at}
                    className="mt-4 block font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground"
                  >
                    {/* UTC so the server render and the browser agree on the day. */}
                    {new Date(p.created_at).toLocaleDateString("en-US", {
                      timeZone: "UTC",
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </time>
                </RevealItem>
              ))}
            </RevealGroup>
          </div>
        </section>
      )}

      {/* Performance teaser */}
      <section className="bg-secondary/60 border-t border-border py-20">
        <Reveal className="container-prose flex flex-col md:flex-row items-start md:items-center justify-between gap-10">
          <div>
            <h2 className="font-display text-3xl md:text-4xl font-bold text-ink">
              Benchmarked against the S&amp;P 500. <br className="hidden md:block" />
              Reported every quarter.
            </h2>
          </div>
          <div className="flex flex-col md:flex-row items-start md:items-center gap-8 md:gap-10 flex-shrink-0 w-full md:w-auto">
            <PerformanceSparkline />
            <div className="flex gap-4 flex-shrink-0">
              <Link
                to="/performance"
                className="press group inline-flex items-center gap-2 bg-ink px-7 py-3.5 text-sm font-semibold text-background hover:bg-ink/85 cursor-pointer"
              >
                Performance
                <ArrowRight className="h-4 w-4 arrow-slide" />
              </Link>
              <Link
                to="/holdings"
                className="press inline-flex items-center gap-2 border border-ink px-7 py-3.5 text-sm font-semibold text-ink hover:bg-ink hover:text-background cursor-pointer"
              >
                Holdings
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      {/* CTA */}
      <section className="bg-ink text-background py-32 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden"
        >
          <span
            className="font-display font-bold text-white/[0.03] leading-none whitespace-nowrap"
            style={{ fontSize: "clamp(5rem, 20vw, 16rem)" }}
          >
            SMIF
          </span>
        </div>
        <Reveal className="relative container-prose text-center max-w-3xl mx-auto">
          <TrendingUp className="mx-auto h-7 w-7 text-gold mb-8 opacity-75" />
          <h2
            className="font-display font-bold text-background"
            style={{ fontSize: "clamp(2.4rem, 5.5vw, 4.5rem)" }}
          >
            Ready to invest <br />
            in your future?
          </h2>
          <p className="mt-6 max-w-lg mx-auto text-background/75 leading-relaxed">
            Applications open each fall and spring semester. We're looking for curious, rigorous
            students from every college at Purdue.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row gap-4 justify-center">
            <ApplyButton
              placement="home-cta"
              className="press group inline-flex items-center justify-center gap-2.5 bg-gold px-9 py-4 text-sm font-semibold text-ink hover:bg-gold-mid cursor-pointer"
            />
            <Link
              to="/team"
              className="press inline-flex items-center justify-center gap-2 border border-background/20 px-9 py-4 text-sm font-semibold text-background hover:border-gold hover:text-gold cursor-pointer"
            >
              Meet the Team
            </Link>
          </div>
        </Reveal>
      </section>
    </>
  );
}
