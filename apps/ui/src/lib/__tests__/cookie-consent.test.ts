import { describe, expect, it } from "vitest"

import {
  getConsentSnapshot,
  hasConsent,
  isConsentWithdrawn,
} from "@/lib/cookie-consent"

const declined = {
  consent: {
    necessary: true,
    preferences: false,
    statistics: false,
    marketing: false,
  },
}

const statisticsOnly = {
  consent: {
    necessary: true,
    preferences: false,
    statistics: true,
    marketing: false,
  },
}

const acceptedAll = {
  consent: {
    necessary: true,
    preferences: true,
    statistics: true,
    marketing: true,
  },
}

describe("hasConsent", () => {
  it("treats a missing Cookiebot as no consent", () => {
    expect(hasConsent(undefined, ["statistics"])).toBe(false)
    expect(hasConsent({}, ["marketing"])).toBe(false)
  })

  it("is false when the visitor declined", () => {
    expect(hasConsent(declined, ["statistics"])).toBe(false)
    expect(hasConsent(declined, ["marketing"])).toBe(false)
  })

  it("requires every given category", () => {
    expect(hasConsent(statisticsOnly, ["statistics"])).toBe(true)
    expect(hasConsent(statisticsOnly, ["statistics", "marketing"])).toBe(false)
    expect(hasConsent(acceptedAll, ["statistics", "marketing"])).toBe(true)
  })
})

describe("isConsentWithdrawn", () => {
  it("detects a granted category being revoked", () => {
    expect(
      isConsentWithdrawn(
        getConsentSnapshot(acceptedAll),
        getConsentSnapshot(statisticsOnly)
      )
    ).toBe(true)
    expect(
      isConsentWithdrawn(
        getConsentSnapshot(statisticsOnly),
        getConsentSnapshot(declined)
      )
    ).toBe(true)
  })

  it("ignores newly granted or unchanged consent", () => {
    expect(
      isConsentWithdrawn(
        getConsentSnapshot(declined),
        getConsentSnapshot(acceptedAll)
      )
    ).toBe(false)
    expect(
      isConsentWithdrawn(
        getConsentSnapshot(statisticsOnly),
        getConsentSnapshot(statisticsOnly)
      )
    ).toBe(false)
    expect(
      isConsentWithdrawn(
        getConsentSnapshot(undefined),
        getConsentSnapshot(declined)
      )
    ).toBe(false)
  })
})
