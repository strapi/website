import { expect, test } from "@playwright/test"

import { NotFoundPage } from "../../helpers/pages/NotFoundPage"

test.describe("Not-found page", () => {
  test.describe("unknown URL", () => {
    let notFoundPage: NotFoundPage
    let response: Awaited<ReturnType<NotFoundPage["goTo"]>>

    test.beforeEach(async ({ page }) => {
      notFoundPage = new NotFoundPage(page)
      response = await notFoundPage.goTo()
    })

    test("returns 404 and shows the not-found page", async () => {
      expect(response?.status()).toBe(404)
      await expect(notFoundPage.heading).toBeVisible()
      await expect(notFoundPage.heading).toHaveText(/\S/)
      await expect(notFoundPage.homeLink).toBeVisible()
    })

    test("renders inside the site layout", async () => {
      await expect(notFoundPage.navbar).toBeVisible()
      await expect(notFoundPage.footer).toBeVisible()
    })

    test("has a non-empty title", async ({ page }) => {
      await expect(page).toHaveTitle(/\S/)
    })
  })

  test("nested unknown URL returns 404", async ({ page }) => {
    const notFoundPage = new NotFoundPage(page)
    const response = await notFoundPage.goTo("/a/b/c")

    expect(response?.status()).toBe(404)
    await expect(notFoundPage.heading).toBeVisible()
  })

  test("unknown blog post returns 404", async ({ page }) => {
    const notFoundPage = new NotFoundPage(page)
    const response = await notFoundPage.goTo("/blog")

    expect(response?.status()).toBe(404)
    await expect(notFoundPage.heading).toBeVisible()
  })
})
