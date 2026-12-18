import { beforeEach, describe, expect, it, vi } from "vitest"

const SECRET = "test-preview-secret"

// Mutable so individual tests can simulate a deployment without the secret.
let previewSecret: string | undefined = SECRET
vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (name: string) =>
    name === "STRAPI_PREVIEW_SECRET" ? previewSecret : undefined,
}))

const enableDraftMode = vi.fn()
const disableDraftMode = vi.fn()
const cookieStore = { get: vi.fn(), set: vi.fn() }
vi.mock("next/headers", () => ({
  draftMode: async () => ({
    enable: enableDraftMode,
    disable: disableDraftMode,
  }),
  cookies: async () => cookieStore,
}))

vi.mock("next-intl", () => ({
  hasLocale: (locales: readonly string[], locale: string) =>
    locales.includes(locale),
}))

// Next's redirect() throws to end the request; a spy is enough to assert on.
const redirect = vi.fn()
// A second locale, so a test can tell "keeps the locale" from "always uses
// the default". The app itself only ships "en" today.
vi.mock("@/lib/navigation", () => ({
  routing: { locales: ["en", "cs"], defaultLocale: "en" },
  redirect: (...args: unknown[]) => redirect(...args),
}))

const { GET } = await import("@/app/api/preview/route")

const get = (params: Record<string, string>) =>
  GET(
    new Request(
      `https://www.example.test/api/preview?${new URLSearchParams(params)}`
    )
  )

const validParams = (overrides: Record<string, string> = {}) => ({
  secret: SECRET,
  url: "/blog/my-post",
  status: "draft",
  locale: "en",
  ...overrides,
})

describe("GET /api/preview", () => {
  beforeEach(() => {
    previewSecret = SECRET
    enableDraftMode.mockReset()
    disableDraftMode.mockReset()
    cookieStore.get.mockReset()
    cookieStore.set.mockReset()
    redirect.mockReset()
    vi.spyOn(console, "warn").mockImplementation(() => {})
  })

  describe("rejects", () => {
    it("with 404 when the preview secret is not configured", async () => {
      previewSecret = undefined

      const response = await get(validParams())

      expect(response?.status).toBe(404)
      expect(enableDraftMode).not.toHaveBeenCalled()
      expect(redirect).not.toHaveBeenCalled()
    })

    it("with 401 when the secret is wrong", async () => {
      const response = await get(validParams({ secret: "wrong" }))

      expect(response?.status).toBe(401)
      expect(enableDraftMode).not.toHaveBeenCalled()
      expect(redirect).not.toHaveBeenCalled()
    })

    it("with 401 when the secret is missing", async () => {
      const { secret: _secret, ...params } = validParams()

      const response = await get(params)

      expect(response?.status).toBe(401)
      expect(enableDraftMode).not.toHaveBeenCalled()
    })

    it.each([
      ["missing", undefined],
      ["relative", "blog/my-post"],
      ["absolute to another site", "https://evil.example/phish"],
      // Rejected because of the dot, not the double slash: `//evil` without a
      // dot passes the route's URL check (needs the secret, so low risk).
      ["a protocol-relative URL with a domain", "//evil.example"],
      ["with a query string", "/blog?x=1"],
      ["with a path traversal", "/blog/../admin"],
    ])("with 404 when the url is %s", async (_case, url) => {
      const params = validParams()
      if (url === undefined) {
        delete (params as Partial<typeof params>).url
      } else {
        params.url = url
      }

      const response = await get(params)

      expect(response?.status).toBe(404)
      expect(enableDraftMode).not.toHaveBeenCalled()
      expect(redirect).not.toHaveBeenCalled()
    })
  })

  describe("with a valid request", () => {
    it("enables draft mode for drafts and redirects to the page", async () => {
      cookieStore.get.mockReturnValue({ value: "bypass-token" })

      await get(validParams())

      expect(enableDraftMode).toHaveBeenCalledOnce()
      expect(disableDraftMode).not.toHaveBeenCalled()
      expect(redirect).toHaveBeenCalledWith({
        href: "/blog/my-post",
        locale: "en",
      })
    })

    it("disables draft mode for published content", async () => {
      await get(validParams({ status: "published" }))

      expect(disableDraftMode).toHaveBeenCalledOnce()
      expect(enableDraftMode).not.toHaveBeenCalled()
    })

    it("treats an unknown status as published", async () => {
      await get(validParams({ status: "anything" }))

      expect(disableDraftMode).toHaveBeenCalledOnce()
      expect(enableDraftMode).not.toHaveBeenCalled()
    })

    it("keeps a supported locale", async () => {
      await get(validParams({ locale: "cs" }))

      expect(redirect).toHaveBeenCalledWith({
        href: "/blog/my-post",
        locale: "cs",
      })
    })

    it("falls back to the default locale for an unknown locale", async () => {
      await get(validParams({ locale: "xx" }))

      expect(redirect).toHaveBeenCalledWith({
        href: "/blog/my-post",
        locale: "en",
      })
    })

    it("re-sets the draft cookie so it works inside the Strapi iframe", async () => {
      cookieStore.get.mockReturnValue({ value: "bypass-token" })
      const before = Date.now()

      await get(validParams())

      const cookie = cookieStore.set.mock.lastCall?.[0]
      expect(cookie).toMatchObject({
        name: "__prerender_bypass",
        value: "bypass-token",
        httpOnly: true,
        secure: true,
        sameSite: "none",
        partitioned: true,
        path: "/",
      })
      // Bounded lifetime (2h), not a session cookie that browsers restore.
      expect(cookie.expires).toBeGreaterThan(before)
      expect(cookie.expires).toBeLessThanOrEqual(
        Date.now() + 2 * 60 * 60 * 1000
      )
    })

    it("expires the draft cookie when leaving draft mode", async () => {
      cookieStore.get.mockReturnValue(undefined)

      await get(validParams({ status: "published" }))

      expect(cookieStore.set.mock.lastCall?.[0]).toMatchObject({
        name: "__prerender_bypass",
        value: "",
        expires: 0,
      })
    })
  })
})
