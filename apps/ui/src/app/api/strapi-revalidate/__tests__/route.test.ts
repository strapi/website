import { beforeEach, describe, expect, it, vi } from "vitest"

const SECRET = "test-revalidate-secret"

// Mutable so individual tests can simulate a deployment without the secret.
const mockEnv: { STRAPI_REVALIDATE_SECRET?: string } = {
  STRAPI_REVALIDATE_SECRET: SECRET,
}
vi.mock("@/env.mjs", () => ({ env: mockEnv }))

const revalidatePath = vi.fn()
const revalidateTag = vi.fn()
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
  revalidateTag: (...args: unknown[]) => revalidateTag(...args),
}))

const purgeCDNCache = vi.fn()
vi.mock("@/lib/cdn", () => ({
  purgeCDNCache: (...args: unknown[]) => purgeCDNCache(...args),
}))

vi.mock("@/lib/navigation", () => ({
  routing: { locales: ["en"], defaultLocale: "en" },
}))

const { POST } = await import("@/app/api/strapi-revalidate/route")

const post = (body: unknown) =>
  POST(
    new Request("https://www.example.test/api/strapi-revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  )

const validBody = (overrides: Record<string, unknown> = {}) => ({
  uid: "api::page.page",
  fullPaths: ["/about-us"],
  tags: [],
  secret: SECRET,
  ...overrides,
})

describe("POST /api/strapi-revalidate", () => {
  beforeEach(() => {
    mockEnv.STRAPI_REVALIDATE_SECRET = SECRET
    revalidatePath.mockReset()
    revalidateTag.mockReset()
    purgeCDNCache.mockReset().mockResolvedValue(true)
    vi.spyOn(console, "debug").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  describe("rejects", () => {
    it("with 503 when the secret is not configured", async () => {
      mockEnv.STRAPI_REVALIDATE_SECRET = undefined

      const response = await post(validBody())

      expect(response.status).toBe(503)
      expect(revalidatePath).not.toHaveBeenCalled()
      expect(purgeCDNCache).not.toHaveBeenCalled()
    })

    it("with 400 when the body is not JSON", async () => {
      const response = await post("not-json{")

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ message: "Invalid JSON body." })
    })

    it("with 400 when uid is missing", async () => {
      const response = await post(validBody({ uid: "  " }))

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ message: "Missing uid." })
    })

    it("with 400 when neither paths nor tags are given", async () => {
      const response = await post(validBody({ fullPaths: [], tags: [] }))

      expect(response.status).toBe(400)
    })

    it("with 400 when paths and tags are only whitespace", async () => {
      const response = await post(validBody({ fullPaths: ["  "], tags: [" "] }))

      expect(response.status).toBe(400)
      expect(revalidatePath).not.toHaveBeenCalled()
    })

    it("with 400 when more than 200 paths are sent", async () => {
      const fullPaths = Array.from({ length: 201 }, (_, i) => `/page-${i}`)

      const response = await post(validBody({ fullPaths }))

      expect(response.status).toBe(400)
      expect(revalidatePath).not.toHaveBeenCalled()
    })

    it("with 401 when the secret is wrong", async () => {
      const response = await post(validBody({ secret: "wrong" }))

      expect(response.status).toBe(401)
      expect(revalidatePath).not.toHaveBeenCalled()
      expect(revalidateTag).not.toHaveBeenCalled()
      expect(purgeCDNCache).not.toHaveBeenCalled()
    })

    it("with 400 when the secret is missing", async () => {
      const { secret: _secret, ...body } = validBody()

      const response = await post(body)

      expect(response.status).toBe(400)
      expect(revalidatePath).not.toHaveBeenCalled()
    })
  })

  describe("revalidates", () => {
    it("the given path and purges the CDN", async () => {
      const response = await post(validBody())

      expect(response.status).toBe(200)
      expect(revalidatePath).toHaveBeenCalledWith("/about-us")
      expect(purgeCDNCache).toHaveBeenCalledWith({
        uid: "api::page.page",
        paths: ["/about-us"],
        tags: [],
      })

      const json = await response.json()
      expect(json).toMatchObject({
        uid: "api::page.page",
        revalidated: true,
        fullPaths: ["/about-us"],
        tags: [],
        cdnPurged: true,
      })
    })

    it("both the default-locale-prefixed and unprefixed path", async () => {
      await post(validBody({ fullPaths: ["/en/about-us"] }))

      const paths = revalidatePath.mock.calls.map(([path]) => path)
      expect(paths).toEqual(
        expect.arrayContaining(["/en/about-us", "/about-us"])
      )
    })

    it("the site root for the default-locale root path", async () => {
      await post(validBody({ fullPaths: ["/en"] }))

      const paths = revalidatePath.mock.calls.map(([path]) => path)
      expect(paths).toContain("/")
    })

    it("each path only once when duplicates are sent", async () => {
      await post(
        validBody({ fullPaths: ["/about-us", "/about-us", "/en/about-us"] })
      )

      const paths = revalidatePath.mock.calls.map(([path]) => path)
      expect(new Set(paths).size).toBe(paths.length)
    })

    it("tags with immediate expiry", async () => {
      const response = await post(
        validBody({ fullPaths: [], tags: ["page", " blog "] })
      )

      expect(response.status).toBe(200)
      expect(revalidateTag).toHaveBeenCalledWith("page", { expire: 0 })
      expect(revalidateTag).toHaveBeenCalledWith("blog", { expire: 0 })
      expect(revalidatePath).not.toHaveBeenCalled()
    })

    it("and reports when the CDN purge did not happen", async () => {
      purgeCDNCache.mockResolvedValue(false)

      const response = await post(validBody())

      expect(response.status).toBe(200)
      expect((await response.json()).cdnPurged).toBe(false)
    })
  })
})
