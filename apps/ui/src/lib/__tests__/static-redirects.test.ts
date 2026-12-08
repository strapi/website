import { resolveStaticRedirectDestination } from "@repo/shared-data"
import { describe, expect, it } from "vitest"

describe("resolveStaticRedirectDestination", () => {
  it("ignores paths without a redirect rule", () => {
    expect(resolveStaticRedirectDestination("/pricing")).toBeNull()
    expect(resolveStaticRedirectDestination("/")).toBeNull()
  })

  it("does not treat a wildcard prefix as a substring match", () => {
    expect(resolveStaticRedirectDestination("/partnerships")).toBeNull()
  })

  it("tolerates trailing slashes", () => {
    expect(resolveStaticRedirectDestination("/partners/")).toBe(
      "https://community.strapi.io/partners"
    )
  })

  it("substitutes wildcard segments into the destination", () => {
    expect(resolveStaticRedirectDestination("/partners/gold/acme")).toBe(
      "https://community.strapi.io/gold/acme"
    )
    expect(resolveStaticRedirectDestination("/integrations/nuxtjs")).toBe(
      "https://community.strapi.io/integrations/nuxtjs"
    )
  })

  it("redirects blog taxonomy index paths to the blog home", () => {
    expect(resolveStaticRedirectDestination("/blog/categories")).toBe("/blog")
    expect(resolveStaticRedirectDestination("/blog/categories/")).toBe("/blog")
    expect(resolveStaticRedirectDestination("/blog/tags")).toBe("/blog")
  })

  it("does not redirect individual blog category or tag pages", () => {
    expect(
      resolveStaticRedirectDestination("/blog/categories/tutorials")
    ).toBeNull()
    expect(resolveStaticRedirectDestination("/blog/tags/nextjs")).toBeNull()
  })

  it("supports wildcard destinations without a parameter", () => {
    expect(resolveStaticRedirectDestination("/showcases/foo")).toBe(
      "https://community.strapi.io/showcases"
    )
  })
})
