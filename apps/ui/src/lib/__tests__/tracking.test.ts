import { afterEach, describe, expect, it, vi } from "vitest"

import { announceHubSpotFormSubmitted } from "@/lib/tracking"

const CONTACT_SALES_ID = "b425d167-28ef-46e1-96bc-9920a0ec9ce3"

describe("announceHubSpotFormSubmitted", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** Same condition as the "HubSpot Contact Sales Form Submitted" GTM tag. */
  function listenLikeGtm() {
    const dataLayer: unknown[] = []
    const fakeWindow = Object.assign(new EventTarget(), {
      location: { origin: "https://strapi.io" },
    })

    fakeWindow.addEventListener("message", (event) => {
      const { data } = event as MessageEvent

      if (
        data.type === "hsFormCallback" &&
        data.eventName === "onFormSubmitted" &&
        data.id === CONTACT_SALES_ID
      ) {
        dataLayer.push({ event: "hubspot-contact-sales-form-success" })
      }
    })
    vi.stubGlobal("window", fakeWindow)

    return dataLayer
  }

  it("reaches the GTM listener before returning", () => {
    const dataLayer = listenLikeGtm()

    announceHubSpotFormSubmitted(CONTACT_SALES_ID)

    expect(dataLayer).toEqual([{ event: "hubspot-contact-sales-form-success" }])
  })

  it("does not count another form as contact sales", () => {
    const dataLayer = listenLikeGtm()

    announceHubSpotFormSubmitted("another-form")

    expect(dataLayer).toEqual([])
  })
})
