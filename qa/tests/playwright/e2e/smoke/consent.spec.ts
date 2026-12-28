import { expect, test, type Page } from "@playwright/test"

/**
 * GDPR: no non-essential tracker may load or set cookies before the visitor
 * consents, or after they decline (Cookiebot "Use necessary cookies only").
 *
 * Google tags (GA4, Ads) are not listed: they load before consent on purpose
 * and rely on Google Consent Mode (denied by default, no cookies).
 *
 * Only meaningful where Cookiebot applies GDPR (EU visitors). Elsewhere, e.g.
 * on US-based CI runners, Cookiebot may grant consent implicitly, so the tests
 * skip themselves.
 */

const TRACKER_HOSTS = [
  /(^|\.)hubspot\.com$/,
  /(^|\.)hs-scripts\.com$/,
  /(^|\.)hs-analytics\.net$/,
  /(^|\.)hsadspixel\.net$/,
  /(^|\.)hscollectedforms\.net$/,
  /(^|\.)hs-banner\.com$/,
  /(^|\.)facebook\.(com|net)$/,
  /(^|\.)hotjar\.(com|io)$/,
  /(^|\.)amplitude\.com$/,
  /(^|\.)firsttouch\.ai$/,
]

const TRACKING_COOKIES = [/^_fbp$/, /^__hs/, /^hubspotutk$/, /^_hj/, /^AMP_/]

// Trackers load after window load + idle (see LoadAfterIdle), give them time
const SETTLE_MS = 12_000

// Start without the preset "declined" consent cookie from playwright.config.ts
test.use({ storageState: { cookies: [], origins: [] } })

/** Collects the hostnames of tracker requests, so failures stay readable. */
function recordTrackerHosts(page: Page) {
  const hosts = new Set<string>()

  page.on("request", (request) => {
    const { hostname } = new URL(request.url())

    if (TRACKER_HOSTS.some((host) => host.test(hostname))) {
      hosts.add(hostname)
    }
  })

  return hosts
}

async function trackingCookieNames(page: Page) {
  const cookies = await page.context().cookies()

  return cookies
    .map((cookie) => cookie.name)
    .filter((name) => TRACKING_COOKIES.some((cookie) => cookie.test(name)))
}

/**
 * Skips unless Cookiebot asks this visitor for consent: GDPR must apply and
 * the banner must actually show up. CI runners get geolocated inconsistently,
 * and Cookiebot can report `gdprApplies` without ever showing the banner, so
 * the flag alone isn't enough.
 */
async function skipUnlessConsentBannerShows(page: Page) {
  const gdprApplies = await page
    .waitForFunction(
      () =>
        (window as { Cookiebot?: { regulations?: { gdprApplies?: boolean } } })
          .Cookiebot?.regulations?.gdprApplies,
      undefined,
      { timeout: 15_000 }
    )
    .then(() => true)
    .catch(() => false)

  test.skip(!gdprApplies, "Cookiebot does not apply GDPR for this region")

  const bannerShown = await page
    .locator("#CybotCookiebotDialog")
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false)

  test.skip(
    !bannerShown,
    "Cookiebot applies GDPR but did not show the consent banner for this region"
  )
}

test.describe("Cookie consent", () => {
  for (const path of ["/", "/contact-sales"]) {
    test(`loads no trackers before consent on ${path}`, async ({ page }) => {
      const trackerHosts = recordTrackerHosts(page)

      await page.goto(path)
      await skipUnlessConsentBannerShows(page)
      await page.waitForTimeout(SETTLE_MS)

      expect([...trackerHosts]).toEqual([])
      expect(await trackingCookieNames(page)).toEqual([])
    })
  }

  test("loads no trackers after declining", async ({ page }) => {
    const trackerHosts = recordTrackerHosts(page)

    await page.goto("/")
    await skipUnlessConsentBannerShows(page)
    await page
      .getByRole("button", { name: "Use necessary cookies only" })
      .click()

    await page.reload()
    await page.waitForTimeout(SETTLE_MS)
    await page.goto("/pricing-cms")
    await page.waitForTimeout(SETTLE_MS)

    expect([...trackerHosts]).toEqual([])
    expect(await trackingCookieNames(page)).toEqual([])
  })

  test("loads trackers after accepting all", async ({ page }) => {
    const trackerHosts = recordTrackerHosts(page)

    await page.goto("/")
    await skipUnlessConsentBannerShows(page)
    await page.getByRole("button", { name: "Allow all cookies" }).click()

    await expect
      .poll(() => trackerHosts.size, { timeout: SETTLE_MS })
      .toBeGreaterThan(0)
  })
})
