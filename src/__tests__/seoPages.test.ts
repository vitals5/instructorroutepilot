import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GOOGLE_SITE_VERIFICATION,
  LANDING_FAQ_ITEMS,
  SEO_TOPIC_PAGES,
  SEO_TRUST_PAGES,
  SITE_ORIGIN,
  renderAppPrerenderHtml,
  renderLandingFaqAndWebsiteJsonLd,
  renderLandingPrerenderHtml,
  renderSeoTopicPageHtml,
  renderSeoTrustPageHtml,
  renderSitemapXml,
} from '../seo/seoPages';

function extractJsonLdScripts(html: string): unknown[] {
  const matches = Array.from(
    html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
  );
  return matches.map((m) => JSON.parse(m[1]));
}

describe('Fahrschulen RoutePilot deep SEO topic pages, trust pages, JSON-LD & WebP assets', () => {
  it('defines 6 topic hub pages & 2 trust pages with unique slugs, SEO bounds, and zero private leaks', () => {
    expect(SEO_TOPIC_PAGES).toHaveLength(6);
    expect(SEO_TRUST_PAGES).toHaveLength(2);
    expect(LANDING_FAQ_ITEMS).toHaveLength(16);
    expect(
      SEO_TOPIC_PAGES.some((page) => page.slug === 'fahrlg-ausbildungsnachweis-pruefungstag'),
    ).toBe(true);

    const allSlugs = [
      ...SEO_TOPIC_PAGES.map((p) => p.slug),
      ...SEO_TRUST_PAGES.map((p) => p.slug),
    ];
    expect(new Set(allSlugs).size).toBe(8);

    for (const page of SEO_TOPIC_PAGES) {
      expect(page.title.length).toBeGreaterThan(20);
      expect(page.title.length).toBeLessThanOrEqual(65);
      expect(page.description.length).toBeGreaterThanOrEqual(115);
      expect(page.description.length).toBeLessThanOrEqual(160);
      expect(page.sections.length).toBeGreaterThanOrEqual(3);
      expect(page.faqs.length).toBeGreaterThanOrEqual(3);
      expect(page.relatedSlugs.length).toBeGreaterThanOrEqual(2);
      for (const rel of page.relatedSlugs) {
        expect(SEO_TOPIC_PAGES.some((candidate) => candidate.slug === rel)).toBe(true);
      }
    }

    for (const trust of SEO_TRUST_PAGES) {
      expect(trust.title.length).toBeLessThanOrEqual(65);
      expect(trust.description.length).toBeLessThanOrEqual(160);
    }
  });

  it('renders valid topic HTML pages with meta verification, canonical, JSON-LD graph, and internal links', () => {
    for (const page of SEO_TOPIC_PAGES) {
      const html = renderSeoTopicPageHtml(page);
      expect(html).toContain(
        `<meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}" />`,
      );
      expect(html).toContain('<meta name="robots" content="index, follow" />');
      expect(html).toContain(`<link rel="canonical" href="${SITE_ORIGIN}/${page.slug}/" />`);
      expect(html).toContain('rel="preload" as="image" type="image/webp"');
      expect(html).toContain(`<h1>`);
      expect(html).toContain('href="../landing.html"');
      expect(html).toContain('href="../index.html#register"');
      expect(html).toContain('href="../impressum/"');
      expect(html).toContain('href="../datenschutz/"');

      for (const rel of page.relatedSlugs) {
        expect(html).toContain(`href="../${rel}/"`);
      }

      const lower = html.toLowerCase();
      expect(lower).not.toContain('googletagmanager');
      expect(lower).not.toContain('google-analytics');
      expect(lower).not.toContain('fonts.googleapis');
      expect(lower).not.toContain('rotkehlchenweg');
      expect(lower).not.toContain('94219295770');
      expect(lower).not.toContain('viktor steckler');

      const schemas = extractJsonLdScripts(html);
      expect(schemas).toHaveLength(1);
      const graph = (schemas[0] as { '@graph': Array<{ '@type': string }> })['@graph'];
      const types = graph.map((entry) => entry['@type']);
      expect(types).toContain('Article');
      expect(types).toContain('BreadcrumbList');
      expect(types).toContain('FAQPage');
    }
  });

  it('renders trust pages safely without exposing personal street/phone or unsafe HTML injection', () => {
    for (const trust of SEO_TRUST_PAGES) {
      const html = renderSeoTrustPageHtml(trust);
      expect(html).toContain(
        `<meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}" />`,
      );
      expect(html).toContain(`<link rel="canonical" href="${SITE_ORIGIN}/${trust.slug}/" />`);
      expect(html).toContain('instructorroutepilot@vs-net.de');
      expect(html).not.toContain('innerHTML');

      const lower = html.toLowerCase();
      expect(lower).not.toContain('googletagmanager');
      expect(lower).not.toContain('google-analytics');
      expect(lower).not.toContain('fonts.googleapis');
      expect(lower).not.toContain('rotkehlchenweg');
      expect(lower).not.toContain('94219295770');
      expect(lower).not.toContain('viktor steckler');

      const schemas = extractJsonLdScripts(html);
      expect(schemas).toHaveLength(1);
      const graph = (schemas[0] as { '@graph': Array<{ '@type': string }> })['@graph'];
      expect(graph.map((g) => g['@type'])).toEqual(['WebPage', 'BreadcrumbList']);
    }
  });

  it('ships valid WebP brand variants and screenshot files referenced on topic pages', () => {
    const publicDir = resolve(process.cwd(), 'public');
    const brandWebps = [
      'landing-banner.webp',
      'badge-ki-planung.webp',
      'badge-fahrzeugsharing.webp',
      'badge-fahrlehrer-entlastung.webp',
      'logo-horizontal.webp',
      'logo-mark.webp',
    ];

    for (const fname of brandWebps) {
      const p = resolve(publicDir, 'brands', fname);
      expect(existsSync(p)).toBe(true);
      const bytes = readFileSync(p);
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP');
    }

    for (const page of SEO_TOPIC_PAGES) {
      expect(existsSync(resolve(publicDir, 'screenshots', page.screenshot.webp))).toBe(true);
      expect(existsSync(resolve(publicDir, 'screenshots', page.screenshot.png))).toBe(true);
      expect(page.screenshot.width).toBeGreaterThan(0);
      expect(page.screenshot.height).toBeGreaterThan(0);
    }
  });

  it('keeps sitemap.xml, landing FAQ JSON-LD, prerender HTML, and SW subpage isolation consistent', () => {
    const sitemapDisk = readFileSync(resolve(process.cwd(), 'public', 'sitemap.xml'), 'utf8');
    expect(sitemapDisk).toBe(renderSitemapXml());
    const locCount = (sitemapDisk.match(/<loc>/g) ?? []).length;
    expect(locCount).toBe(10);
    for (const page of SEO_TOPIC_PAGES) {
      expect(sitemapDisk).toContain(`<loc>${SITE_ORIGIN}/${page.slug}/</loc>`);
    }
    for (const trust of SEO_TRUST_PAGES) {
      expect(sitemapDisk).toContain(`<loc>${SITE_ORIGIN}/${trust.slug}/</loc>`);
    }

    const landingGraph = JSON.parse(renderLandingFaqAndWebsiteJsonLd()) as {
      '@graph': Array<{ '@type': string; mainEntity?: unknown[] }>;
    };
    expect(landingGraph['@graph'].map((g) => g['@type'])).toEqual(['WebSite', 'FAQPage']);
    expect(landingGraph['@graph'][1].mainEntity).toHaveLength(16);

    const landingPrerender = renderLandingPrerenderHtml();
    expect(landingPrerender).toContain('<h1');
    for (const faq of LANDING_FAQ_ITEMS) {
      expect(landingPrerender).toContain(faq.question);
    }
    for (const page of SEO_TOPIC_PAGES) {
      expect(landingPrerender).toContain(`href="./${page.slug}/"`);
    }

    const appPrerender = renderAppPrerenderHtml();
    expect(appPrerender).toContain('<h1');
    expect(appPrerender).toContain('href="./landing.html"');
    for (const page of SEO_TOPIC_PAGES) {
      expect(appPrerender).toContain(`href="./${page.slug}/"`);
    }

    const viteConfig = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('isRootAppNav');
    expect(viteConfig).toContain('instructorRoutePilotSeoPlugin');
    expect(viteConfig).toContain('./brands/logo-horizontal-1x.webp');
    expect(viteConfig).toContain('./brands/logo-horizontal-2x.webp');
  });

  it('enforces PageSpeed LCP preload, responsive logo WebP variants, main landmark, and route code splitting', () => {
    const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(indexHtml).toContain('href="./brands/landing-banner.webp"');
    expect(indexHtml).toContain('fetchpriority="high"');
    expect(indexHtml).toContain(
      '<link rel="preconnect" href="https://instructorroutepilot-api.vs-net.uk" crossorigin />',
    );

    const publicDir = resolve(process.cwd(), 'public');
    for (const variant of ['logo-horizontal-1x.webp', 'logo-horizontal-2x.webp']) {
      const p = resolve(publicDir, 'brands', variant);
      expect(existsSync(p)).toBe(true);
      const bytes = readFileSync(p);
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP');
    }

    const mainTsx = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
    expect(mainTsx).not.toContain('leaflet/dist/leaflet.css');

    const routeMapTsx = readFileSync(
      resolve(process.cwd(), 'src/components/map/RouteMap.tsx'),
      'utf8',
    );
    expect(routeMapTsx).toContain("import 'leaflet/dist/leaflet.css'");

    const authViewTsx = readFileSync(
      resolve(process.cwd(), 'src/components/auth/AuthView.tsx'),
      'utf8',
    );
    expect(authViewTsx).toContain('<main');

    const brandLogoTsx = readFileSync(
      resolve(process.cwd(), 'src/components/common/BrandLogo.tsx'),
      'utf8',
    );
    expect(brandLogoTsx).toContain('loading="eager"');
    expect(brandLogoTsx).toContain('fetchPriority="high"');
    expect(brandLogoTsx).toContain('logo-horizontal-1x.webp');

    const appTsx = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appTsx).toContain('React.lazy');
    expect(appTsx).toContain('InstructorWorkspace');
    expect(appTsx).toContain('AdminPortal');
    expect(appTsx).toContain('StudentPortalView');
  });
});
