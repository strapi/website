import { beforeEach, describe, expect, it, vi } from "vitest"

const SITE_URL = "https://www.example.test"

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (name: string) =>
    name === "APP_PUBLIC_URL" ? SITE_URL : undefined,
}))

vi.mock("@/lib/general-helpers", () => ({
  isDevelopment: () => false,
  isProduction: () => true,
}))

vi.mock("@/lib/navigation", () => ({
  routing: { locales: ["en"], defaultLocale: "en" },
  createPublicFullPath: (path: string) => `${SITE_URL}${path}`,
}))

const content = vi.hoisted(() => ({
  fetchAllBlogAuthorSlugs: vi.fn(),
  fetchAllBlogPosts: vi.fn(),
  fetchAllCaseStudies: vi.fn(),
  fetchAllCmsComparisons: vi.fn(),
  fetchAllLegalPages: vi.fn(),
  fetchAllPages: vi.fn(),
  fetchAllPostCategories: vi.fn(),
  fetchAllPostTags: vi.fn(),
  fetchRedirects: vi.fn(),
}))
vi.mock("@/lib/strapi-api/content/server", () => content)

const { default: sitemap } = await import("@/app/sitemap")
const { clearRedirectCache } = await import("@/lib/redirects")

const getPaths = async () =>
  (await sitemap()).map(({ url }) => new URL(url).pathname)

describe("sitemap", () => {
  beforeEach(() => {
    clearRedirectCache()

    content.fetchAllPages.mockResolvedValue({
      data: [{ fullPath: "/features", locale: "en" }],
    })
    content.fetchAllBlogPosts.mockResolvedValue({
      data: [{ slug: "old-post" }, { slug: "new-post" }],
    })
    content.fetchAllCaseStudies.mockResolvedValue({ data: [{ slug: "acme" }] })
    content.fetchAllCmsComparisons.mockResolvedValue({ data: [] })
    content.fetchAllLegalPages.mockResolvedValue({ data: [] })
    content.fetchAllPostCategories.mockResolvedValue({ data: [] })
    content.fetchAllPostTags.mockResolvedValue({ data: [] })
    content.fetchAllBlogAuthorSlugs.mockResolvedValue([])
    content.fetchRedirects.mockResolvedValue([])
  })

  it("lists every entry when nothing is redirected", async () => {
    expect(await getPaths()).toEqual([
      "/features",
      "/user-stories/acme",
      "/blog/old-post",
      "/blog/new-post",
    ])
  })

  it("skips redirected blog posts and keeps their target", async () => {
    content.fetchRedirects.mockResolvedValue([
      { source: "/en/blog/old-post", destination: "/en/blog/new-post" },
    ])

    const paths = await getPaths()

    expect(paths).not.toContain("/blog/old-post")
    expect(paths).toContain("/blog/new-post")
  })

  it("skips redirected pages and customer stories", async () => {
    content.fetchRedirects.mockResolvedValue([
      { source: "/features", destination: "/" },
      { source: "/user-stories/acme", destination: "/user-stories" },
    ])

    expect(await getPaths()).toEqual(["/blog/old-post", "/blog/new-post"])
  })
})
