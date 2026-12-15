"use client"

import { useSyncExternalStore } from "react"

import {
  COOKIEBOT_CONSENT_EVENTS,
  hasConsent,
  type ConsentCategory,
} from "@/lib/cookie-consent"

function subscribe(onChange: () => void) {
  for (const eventName of COOKIEBOT_CONSENT_EVENTS) {
    window.addEventListener(eventName, onChange)
  }

  return () => {
    for (const eventName of COOKIEBOT_CONSENT_EVENTS) {
      window.removeEventListener(eventName, onChange)
    }
  }
}

function getServerSnapshot() {
  return false
}

/**
 * Whether the visitor granted every given Cookiebot consent category.
 * Re-renders when Cookiebot reports a new or changed consent.
 * Always false on the server and until Cookiebot has loaded.
 */
export function useCookieConsent(
  categories: readonly ConsentCategory[]
): boolean {
  return useSyncExternalStore(
    subscribe,
    () => hasConsent(window.Cookiebot, categories),
    getServerSnapshot
  )
}
