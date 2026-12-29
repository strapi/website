// License key flow after a Growth purchase or from a license email:
// /order-confirmation (server-rendered from the checkout/email query params)
// links to /get-license, which reveals the key from the license registry.
//
// The registry is stubbed, so no real token is ever checked or used up. The
// tests check which registry calls the page makes and when, and what the
// person sees for each registry answer.
import type { Page, Request } from "@playwright/test"

import { expect, mockTest as test } from "../../helpers/fixtures"

const REGISTRY_PATTERN = /\/api\/(validate-token|get-license)\?/
const TOKEN = "test-token-123"
const LICENSE_KEY = "TEST-LICENSE-KEY-0123456789"

type RegistryAnswer = { status: number; json: unknown }

const ok = (json: unknown = {}): RegistryAnswer => ({ status: 200, json })
const registryError = (code: string, status = 400): RegistryAnswer => ({
  status,
  json: { error: { message: code } },
})

/**
 * Stubs the license registry and records every call to it, so tests can
 * check that the token is only used up (`get-license`) when it should be.
 */
async function stubRegistry(
  page: Page,
  answers: {
    /** One answer, or one per call (the last one repeats). */
    validate?: RegistryAnswer | RegistryAnswer[]
    license?: RegistryAnswer
  } = {}
) {
  const validateAnswers = [answers.validate ?? ok()].flat()
  const calls: { endpoint: string; token: string | null }[] = []

  await page.route(REGISTRY_PATTERN, (route, request: Request) => {
    const url = new URL(request.url())
    const endpoint = url.pathname.split("/").pop()!
    calls.push({ endpoint, token: url.searchParams.get("token") })

    const answer =
      endpoint === "get-license"
        ? (answers.license ??
          ok({ license: LICENSE_KEY, planDisplayName: "Growth" }))
        : validateAnswers.length > 1
          ? validateAnswers.shift()!
          : validateAnswers[0]!

    return route.fulfill({ status: answer.status, json: answer.json })
  })

  return {
    calls,
    count: (endpoint: string) =>
      calls.filter((call) => call.endpoint === endpoint).length,
  }
}

const showLicenseKeyButton = (page: Page) =>
  page.getByRole("button", { name: "Show license key" })

const showLicenseKeyLink = (page: Page) =>
  page.getByRole("link", { name: "Show license key" })

test.describe("Get license — mocked registry", () => {
  test("from an email link, checks the token but only uses it up on click", async ({
    page,
  }) => {
    const registry = await stubRegistry(page)

    await page.goto(`/get-license?token=${TOKEN}`)

    await expect(showLicenseKeyButton(page)).toBeEnabled()
    expect(registry.calls).toEqual([
      { endpoint: "validate-token", token: TOKEN },
    ])
    await expect(page.getByText(LICENSE_KEY)).toBeHidden()

    await showLicenseKeyButton(page).click()

    await expect(page.getByText(LICENSE_KEY)).toBeVisible()
    await expect(page.getByText("Your Growth license is ready.")).toBeVisible()
    expect(registry.count("get-license")).toBe(1)
    expect(registry.calls.at(-1)).toEqual({
      endpoint: "get-license",
      token: TOKEN,
    })
  })

  test("from the order confirmation (reveal=1), shows the key without a click", async ({
    page,
  }) => {
    const registry = await stubRegistry(page)

    await page.goto(`/get-license?token=${TOKEN}&reveal=1`)

    await expect(page.getByText(LICENSE_KEY)).toBeVisible()
    expect(registry.count("get-license")).toBe(1)
    expect(registry.count("validate-token")).toBe(0)
  })

  // Not tested: "Retry" on this page. Without a token it can't work, and today
  // it leaves a disabled "Show license key" button (see qa/tests/HANDOVER.md).
  test("without a token, says the license is not available and calls no registry", async ({
    page,
  }) => {
    const registry = await stubRegistry(page)

    await page.goto("/get-license")

    await expect(
      page.getByRole("heading", { name: "License is not available" })
    ).toBeVisible()
    await expect(showLicenseKeyButton(page)).toBeHidden()
    expect(registry.calls).toEqual([])
  })

  test("while the license is still being generated, Retry checks the token again", async ({
    page,
  }) => {
    const registry = await stubRegistry(page, {
      validate: [registryError("ERR_TOKEN_NOT_FOUND", 404), ok()],
    })

    await page.goto(`/get-license?token=${TOKEN}`)
    await expect(
      page.getByRole("heading", { name: "License is not available" })
    ).toBeVisible()

    await page.getByRole("button", { name: "Retry" }).click()

    await expect(showLicenseKeyButton(page)).toBeEnabled()
    expect(registry.calls).toEqual([
      { endpoint: "validate-token", token: TOKEN },
      { endpoint: "validate-token", token: TOKEN },
    ])
  })

  for (const { code, heading, supportLink } of [
    {
      code: "ERR_TOKEN_EXPIRED",
      heading: "Access expired",
      supportLink: true,
    },
    {
      code: "ERR_NO_USAGE_LEFT",
      heading: "License view limit has been reached",
      supportLink: true,
    },
    {
      code: "SOMETHING_UNEXPECTED",
      heading: "An error occurred",
      supportLink: false,
    },
  ]) {
    test(`shows "${heading}" when the registry rejects the token with ${code}`, async ({
      page,
    }) => {
      const registry = await stubRegistry(page, {
        validate: registryError(code),
      })

      await page.goto(`/get-license?token=${TOKEN}`)

      await expect(page.getByRole("heading", { name: heading })).toBeVisible()
      await expect(showLicenseKeyButton(page)).toBeHidden()
      const support = page.getByRole("link", { name: "Contact support team" })
      await (supportLink
        ? expect(support).toHaveAttribute("href", "mailto:support@strapi.io")
        : expect(support).toBeHidden())
      expect(registry.count("get-license")).toBe(0)
    })
  }

  test("shows an error instead of a key when the reveal fails", async ({
    page,
  }) => {
    await stubRegistry(page, {
      license: registryError("ERR_NO_USAGE_LEFT", 403),
    })

    await page.goto(`/get-license?token=${TOKEN}`)
    await showLicenseKeyButton(page).click()

    await expect(
      page.getByRole("heading", { name: "License view limit has been reached" })
    ).toBeVisible()
    await expect(page.getByText(LICENSE_KEY)).toBeHidden()
  })
})

test.describe("Order confirmation", () => {
  const CHECKOUT_PARAMS = {
    customerEmail: "jane@example.test",
    customerId: "cust_123",
    subscriptionId: "sub_456",
    planId: "test-growth-plan",
    subscriptionCreatedAt: "2026-12-01T10:00:00.000Z",
    // Different amounts, so the test can tell which one each row shows.
    invoiceAmount: "9000",
    invoiceAmountPaid: "4500",
  }

  test("after checkout, shows the order and links to the one-time reveal", async ({
    page,
  }) => {
    await page.goto(
      `/order-confirmation?${new URLSearchParams(CHECKOUT_PARAMS)}`
    )

    await expect(
      page.getByRole("heading", { name: "Thank you for your order!" })
    ).toBeVisible()
    await expect(
      page.getByText(
        "Your receipt and license key are on the way to jane@example.test"
      )
    ).toBeVisible()
    await expect(page.getByText("available for 1 hour.")).toBeVisible()

    // Seat count isn't checked: it depends on each environment's seat price.
    const main = page.getByRole("main")
    await expect(main).toContainText(/Growth plan\s*\d+ seats?/)
    await expect(main).not.toContainText("+ SSO")
    await expect(main).toContainText(/Starts Dec 1, 2026\s*\$90\.00/)
    await expect(main).toContainText(/Today's total\s*\$45\.00/)
    await expect(main).toContainText(
      /Total billed monthly\s*Next charge date Jan 1, 2027\s*\$90\.00/
    )

    const href = await showLicenseKeyLink(page).getAttribute("href")
    const target = new URL(href!, page.url())
    expect(target.pathname).toBe("/get-license")
    expect(target.searchParams.get("token")).toBe("cust_123-sub_456")
    expect(target.searchParams.get("reveal")).toBe("1")
  })

  test("from the email link, forwards the email token to the reveal", async ({
    page,
  }) => {
    await page.goto(
      `/order-confirmation?${new URLSearchParams({
        token: TOKEN,
        tokenLifetimeInHours: "12",
        email: "jane@example.test",
      })}`
    )

    await expect(
      page.getByText("Your receipt has been sent to jane@example.test")
    ).toBeVisible()
    await expect(page.getByText("available for 12 hours.")).toBeVisible()
    await expect(page.getByText("Order summary")).toBeHidden()

    const href = await showLicenseKeyLink(page).getAttribute("href")
    const target = new URL(href!, page.url())
    expect(target.searchParams.get("token")).toBe(TOKEN)
    expect(target.searchParams.get("reveal")).toBe("1")
  })

  for (const missing of Object.keys(CHECKOUT_PARAMS)) {
    test(`without ${missing}, shows an error and no license link`, async ({
      page,
    }) => {
      const params = new URLSearchParams(CHECKOUT_PARAMS)
      params.delete(missing)

      await page.goto(`/order-confirmation?${params}`)

      await expect(
        page.getByRole("heading", { name: "An error occurred" })
      ).toBeVisible()
      await expect(showLicenseKeyLink(page)).toBeHidden()
    })
  }
})
