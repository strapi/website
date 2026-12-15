/**
 * Helpers around the Cookiebot consent state (`window.Cookiebot`).
 *
 * Cookiebot runs in manual blocking mode, so it does not block any scripts on
 * its own. Every non-essential script must be gated on the visitor's consent
 * explicitly (see `ConsentGate`).
 */

export type ConsentCategory = "preferences" | "statistics" | "marketing"

export type ConsentSnapshot = Record<ConsentCategory, boolean>

export interface CookiebotConsent extends Partial<ConsentSnapshot> {
  readonly necessary?: boolean
  readonly method?: string | null
  readonly stamp?: string
}

export interface Cookiebot {
  readonly consent?: CookiebotConsent
  readonly consented?: boolean
  readonly declined?: boolean
  readonly hasResponse?: boolean
}

/**
 * Window events Cookiebot dispatches whenever the consent state is known or
 * changes. `CookiebotOnConsentReady` also fires on page load for returning
 * visitors with a stored choice.
 */
export const COOKIEBOT_CONSENT_EVENTS = [
  "CookiebotOnConsentReady",
  "CookiebotOnAccept",
  "CookiebotOnDecline",
] as const

const CONSENT_CATEGORIES: readonly ConsentCategory[] = [
  "preferences",
  "statistics",
  "marketing",
]

/**
 * True only when every given category is explicitly granted. A missing
 * Cookiebot (not loaded yet, blocked, or not configured) counts as no consent.
 */
export function hasConsent(
  cookiebot: Cookiebot | undefined,
  categories: readonly ConsentCategory[]
): boolean {
  const consent = cookiebot?.consent

  if (!consent) {
    return false
  }

  return categories.every((category) => consent[category] === true)
}

export function getConsentSnapshot(
  cookiebot: Cookiebot | undefined
): ConsentSnapshot {
  return {
    preferences: hasConsent(cookiebot, ["preferences"]),
    statistics: hasConsent(cookiebot, ["statistics"]),
    marketing: hasConsent(cookiebot, ["marketing"]),
  }
}

/**
 * True when any category that was granted before is no longer granted.
 */
export function isConsentWithdrawn(
  previous: ConsentSnapshot,
  next: ConsentSnapshot
): boolean {
  return CONSENT_CATEGORIES.some(
    (category) => previous[category] && !next[category]
  )
}
