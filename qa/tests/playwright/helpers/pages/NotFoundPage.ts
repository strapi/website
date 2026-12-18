import type { Locator, Page, Response } from "@playwright/test"

import { waitForHydration } from "../hydration"

// Locators are structural, not copy-based: the heading and button text come
// from the "Not found" single type in Strapi and can change.
export class NotFoundPage {
  private readonly page: Page

  readonly heading: Locator
  readonly homeLink: Locator
  readonly navbar: Locator
  readonly footer: Locator

  constructor(page: Page) {
    this.page = page
    this.heading = page.getByRole("heading", { level: 1 })
    // The page's own "Back to home" button. The navbar and footer link to "/"
    // too, so the link is looked up outside them.
    this.homeLink = page
      .locator('a[href="/"]')
      .filter({ visible: true })
      .and(page.locator(":not(nav a, footer a)"))
    this.navbar = page.locator("nav[data-navbar]")
    this.footer = page.getByRole("contentinfo")
  }

  /** Visits a URL that does not exist; a timestamp keeps it out of any cache. */
  async goTo(prefix = ""): Promise<Response | null> {
    const response = await this.page.goto(`${prefix}/not-found-${Date.now()}`, {
      waitUntil: "domcontentloaded",
    })

    // A CDN block (403) has no React app, so waiting would only time out;
    // the spec then fails on the status instead.
    if (response?.status() === 404) {
      await waitForHydration(this.page)
    }

    return response
  }
}
