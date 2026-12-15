"use client"

import type { ReactNode } from "react"

import type { ConsentCategory } from "@/lib/cookie-consent"

import { useCookieConsent } from "./useCookieConsent"

interface ConsentGateProps {
  /** Every listed category must be granted before `children` render. */
  readonly categories: readonly ConsentCategory[]
  readonly children: ReactNode
}

/**
 * Renders `children` (typically a third-party `<Script>`) only after the
 * visitor granted the given Cookiebot consent categories. Nothing renders
 * before Cookiebot has loaded, when the visitor declined, or when Cookiebot is
 * missing.
 */
export function ConsentGate({ categories, children }: ConsentGateProps) {
  const granted = useCookieConsent(categories)

  if (!granted) {
    return null
  }

  return children
}
