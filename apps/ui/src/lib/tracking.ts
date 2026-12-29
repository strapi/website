interface DataLayerEvent {
  event: string
  [key: string]: unknown
}

export function pushDataLayerEvent(data: DataLayerEvent) {
  if (typeof window === "undefined") return

  window.dataLayer = window.dataLayer || []
  window.dataLayer.push(data)
}

/**
 * Announces a HubSpot form submission the way HubSpot's own embed does. The
 * GTM container listens for this message and maps the form id to its events
 * (contact sales, demo...), so forms rendered by this app must send it too.
 *
 * Dispatched synchronously, unlike `postMessage`, so GTM hears it before a
 * redirect that follows the submission.
 */
export function announceHubSpotFormSubmitted(formId: string) {
  if (typeof window === "undefined") {
    return
  }

  window.dispatchEvent(
    new MessageEvent("message", {
      data: {
        type: "hsFormCallback",
        eventName: "onFormSubmitted",
        id: formId,
      },
      origin: window.location.origin,
    })
  )
}
