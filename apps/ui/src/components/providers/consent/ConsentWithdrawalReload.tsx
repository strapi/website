"use client"

import { useEffect } from "react"

import {
  COOKIEBOT_CONSENT_EVENTS,
  getConsentSnapshot,
  isConsentWithdrawn,
  type ConsentSnapshot,
} from "@/lib/cookie-consent"

/**
 * Third-party scripts can't be unloaded once they ran. When the visitor
 * withdraws a previously granted consent category, reload the page so the
 * gated scripts are gone. Cookiebot deletes their cookies on decline itself.
 */
export function ConsentWithdrawalReload() {
  useEffect(() => {
    let previous: ConsentSnapshot | null = window.Cookiebot
      ? getConsentSnapshot(window.Cookiebot)
      : null

    const handleConsentChange = () => {
      const next = getConsentSnapshot(window.Cookiebot)

      if (previous && isConsentWithdrawn(previous, next)) {
        window.location.reload()

        return
      }

      previous = next
    }

    for (const eventName of COOKIEBOT_CONSENT_EVENTS) {
      window.addEventListener(eventName, handleConsentChange)
    }

    return () => {
      for (const eventName of COOKIEBOT_CONSENT_EVENTS) {
        window.removeEventListener(eventName, handleConsentChange)
      }
    }
  }, [])

  return null
}
