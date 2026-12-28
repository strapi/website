import { hasConsent } from "@/lib/cookie-consent"
import type { HubSpotSubmitContext } from "@/lib/hubspot"

/**
 * Browser-only. The HubSpot `context` for a form submit: the page and the
 * `hubspotutk` visitor cookie. With `hutk`, HubSpot links the contact to the
 * visitor's page views, UTMs and original source.
 *
 * `hutk` is sent only when the visitor accepted "marketing" cookies in
 * Cookiebot. With no Cookiebot, it is not sent.
 */
export function getHubSpotContext(): HubSpotSubmitContext {
  const canSendHutk = hasConsent(window.Cookiebot, ["marketing"])
  const hutk = canSendHutk
    ? /(?:^|;\s*)hubspotutk=([^;]+)/.exec(document.cookie)?.[1]
    : undefined

  return {
    pageUri: window.location.href,
    pageName: document.title,
    ...(hutk && { hutk }),
  }
}
