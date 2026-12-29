# QA Handover (December 2026)

State of the automated tests at handover, what's broken right now, and what to pick up next. How to run and extend the suites is in [README.md](README.md). This file covers only what the README can't.

## Coverage today

| Area                  | What's covered                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| E2E smoke             | Main pages and one page per template render, homepage layout, blog, Cloud and CMS pricing, legal pages, consent, 404  |
| E2E mock              | Image failures, Chargebee checkout, Strapi live preview refresh, license flow (order confirmation and license reveal) |
| SEO                   | Meta tags, canonical, headings, JSON-LD, Open Graph, hreflang, `robots.txt`, sitemaps, blog RSS feed                  |
| Accessibility, visual | Key pages from `helpers/urls.json`                                                                                    |
| Performance           | Lighthouse on `/`, manual runs only, trend in `perfo/lighthouse-history.md`                                           |
| Unit (Vitest)         | Routes `strapi-revalidate`, `hubspot/submit`, `preview` and the blog RSS feed; redirects, dates, CDN, consent helpers |

## Known failures (app bugs, not test bugs)

These tests fail because the site is broken. Don't change or skip the tests. Fix the app, and the tests go green on their own.

1. **Blog RSS feed returns 404** (`seo/rss.spec.ts`, prod and staging). `/blog` advertises `https://strapi.io/blog/rss.xml`, but the URL returns 404. Cause: the `matcher` in `apps/ui/src/proxy.ts` skips every path containing a dot (`.*\..*`), so `/blog/rss.xml` is never rewritten to the default locale and lands in the `[locale]/[[...rest]]` catch-all (`x-matched-path` header). `/en/blog/rss.xml` redirects back to `/blog/rss.xml`, so there's no working URL.
2. **Blog tag pages have no `<main>`** (`e2e/smoke/pages.spec.ts` → `blog-tag`, prod and staging). `apps/ui/src/app/[locale]/blog/tags/[slug]/page.tsx` doesn't wrap its content in `<main>`, unlike the blog and category pages. Screen readers lose the "skip to content" landmark.

## Pitfalls

- **CDN bot protection.** Both staging and prod return HTTP 403 after roughly 70-80 page loads from one IP. That's why CI runs E2E as one job per browser. Running everything locally in one go against a deployed site can hit the limit, so run one suite at a time. There's no CDN bypass for QA runs yet.
- **Axe and SEO soft-fail in CI.** A failing check doesn't make the run red. Read the job summary and annotations, not just the status badge. The RSS failure above is easy to miss this way. The blog tag one is in E2E, which does fail the run.
- **Template example pages disappear.** `templates` in `helpers/urls.json` points at real CMS pages. When an editor unpublishes one, the smoke test fails with a 404. Replace it with another page of the same template.
- **Unit tests and old builds.** Run `pnpm test:ci` from the root (Node 24). A plain `vitest` inside `apps/ui` uses the last built `@repo/shared-data` and can fail on stale code.
- **Visual baselines only from Docker.** Generate them with `pnpm tests:playwright:visual:docker:update`, never on macOS.
- **Nightly schedule runs from `main` only.** Test changes on other branches don't reach the nightly run until merged.

## App bugs without a test

Found while writing the tests. A test for each would have to fail until the app is fixed, so they're reported here instead.

1. **Preview accepts `//evil` as a URL.** The preview route only blocks `//evil.example` because it rejects dots. `//evil` (no dot) passes and gets redirected to. It needs the preview secret, so the risk is low. Fix: require a single leading slash in `validPageUrlRegex` (`apps/ui/src/app/api/preview/route.ts`).
2. **RSS posts without a publish date get today's date.** The feed route falls back to the current time, so such posts look brand new to feed readers. Product decision: skip the post or leave out `<pubDate>`.
3. **Order confirmation shows "�" for a malformed email.** Next.js already decodes query params, so `isDecodableEmail` never sees the raw `%` and the page shows "on the way to �" instead of its error state.
4. **"Retry" on `/get-license` without a token gets stuck.** It switches to "Your Strapi license is ready." with a "Show license key" button that stays disabled, because `checkToken` returns before it sets the next step. It should stay on "License is not available". Retry with a token works and is tested.

## Limits

- **The unit tests mock the framework** (`next/cache`, `next/headers`, `next-intl`). They prove the route logic, not that Next.js behaves the way the mocks assume. The Playwright suites cover the deployed behavior.

## Next steps

1. Fix the two known failures. Both are small, and the tests already cover them. Then the four bugs without a test.
2. Live redirect checks: request a few entries from `STATIC_REDIRECTS` (`packages/shared-data/src/static-redirects.ts`) on the deployed site without following redirects, and assert the status (308) and `Location`. The redirect logic itself is unit tested; this would prove `next.config` and CloudFront serve it.
3. Once the CDN bypass exists, merge the E2E jobs back into one and consider widening the `axe` and `seo` page lists.
4. More API route unit tests, same pattern as the existing ones: `exit-preview`, `public-proxy`, `asset`.
