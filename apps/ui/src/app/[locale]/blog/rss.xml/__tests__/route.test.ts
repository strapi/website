import { beforeEach, describe, expect, it, vi } from "vitest"

const SITE_URL = "https://www.example.test"

// Mutable so a test can simulate a deployment without the site URL.
let siteUrl: string | undefined = SITE_URL
vi.mock("@/lib/env-vars", () => ({
  getEnvVar: (name: string) =>
    name === "APP_PUBLIC_URL" ? siteUrl : undefined,
}))

const TRANSLATIONS: Record<string, string> = {
  title: "Blog",
  description: "Tutorials & product updates",
}
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => TRANSLATIONS[key] ?? key,
}))

const fetchBlogPostsList = vi.fn()
vi.mock("@/lib/strapi-api/content/server", () => ({
  fetchBlogPostsList: (...args: unknown[]) => fetchBlogPostsList(...args),
}))

// A second locale, so the tests can check locale-prefixed feed links.
vi.mock("@/lib/navigation", () => ({
  routing: { locales: ["en", "cs"], defaultLocale: "en" },
}))

const { GET } = await import("@/app/[locale]/blog/rss.xml/route")

const getFeed = (locale = "en") =>
  GET(new Request(`${SITE_URL}/blog/rss.xml`), {
    params: Promise.resolve({ locale }),
  })

const post = (overrides: Record<string, unknown> = {}) => ({
  slug: "hello-world",
  title: "Hello world",
  description: "First post",
  originalPublishedAt: "2026-12-01T10:00:00.000Z",
  publishedAt: "2026-12-05T10:00:00.000Z",
  ...overrides,
})

/** The text of the first `<tag>` in `xml`, or `undefined`. */
const tagText = (xml: string, tag: string) =>
  new RegExp(String.raw`<${tag}(?:\s[^>]*)?>([\s\S]*?)</${tag}>`).exec(xml)?.[1]

const items = (xml: string) =>
  [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
    title: tagText(item!, "title"),
    link: tagText(item!, "link"),
    guid: tagText(item!, "guid"),
    pubDate: tagText(item!, "pubDate"),
    category: tagText(item!, "category"),
    description: tagText(item!, "description"),
  }))

/**
 * Joins consecutive CDATA sections like an XML parser; `rest` is whatever
 * is left after them (empty for a well-formed description).
 */
function readCdata(value: string) {
  let text = ""
  let rest = value
  while (rest.startsWith("<![CDATA[")) {
    const end = rest.indexOf("]]>")
    if (end === -1) {
      break
    }
    text += rest.slice("<![CDATA[".length, end)
    rest = rest.slice(end + "]]>".length)
  }

  return { text, rest }
}

/** The channel's own elements, without its items. */
const channel = (xml: string) => xml.replaceAll(/<item>[\s\S]*?<\/item>/g, "")

describe("GET /blog/rss.xml", () => {
  beforeEach(() => {
    siteUrl = SITE_URL
    fetchBlogPostsList.mockReset().mockResolvedValue({ data: [post()] })
  })

  it("returns 500 when the site URL is not configured", async () => {
    siteUrl = undefined

    const response = await getFeed()

    expect(response.status).toBe(500)
    expect(fetchBlogPostsList).not.toHaveBeenCalled()
  })

  it("is served as cacheable RSS", async () => {
    const response = await getFeed()

    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe(
      "application/rss+xml; charset=utf-8"
    )
    expect(response.headers.get("cache-control")).toContain("s-maxage=3600")
  })

  it("describes the blog in the channel", async () => {
    const xml = await (await getFeed()).text()
    const head = channel(xml)

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" ?>')).toBe(true)
    expect(xml).toContain('<rss version="2.0"')
    expect(tagText(head, "title")).toBe("Blog")
    expect(tagText(head, "link")).toBe(`${SITE_URL}/blog`)
    expect(tagText(head, "description")).toBe("Tutorials &amp; product updates")
    expect(tagText(head, "language")).toBe("en")
    expect(head).toContain(
      `<atom:link href="${SITE_URL}/blog/rss.xml" rel="self" type="application/rss+xml" />`
    )
  })

  it("fetches the posts of the requested locale", async () => {
    await getFeed("cs")

    expect(fetchBlogPostsList).toHaveBeenCalledWith("cs")
  })

  it("lists every post with an absolute link, guid and publish date", async () => {
    fetchBlogPostsList.mockResolvedValue({
      data: [post(), post({ slug: "second", title: "Second" })],
    })

    const feedItems = items(await (await getFeed()).text())

    expect(feedItems).toHaveLength(2)
    expect(feedItems[0]).toMatchObject({
      title: "Hello world",
      link: `${SITE_URL}/blog/hello-world`,
      guid: `${SITE_URL}/blog/hello-world`,
      pubDate: "Tue, 01 Dec 2026 10:00:00 GMT",
    })
    expect(feedItems[1]!.link).toBe(`${SITE_URL}/blog/second`)
  })

  it("uses the original publish date over the Strapi publish date", async () => {
    fetchBlogPostsList.mockResolvedValue({
      data: [post({ originalPublishedAt: null })],
    })

    const [item] = items(await (await getFeed()).text())

    expect(item!.pubDate).toBe("Sat, 05 Dec 2026 10:00:00 GMT")
  })

  it("prefixes links with a non-default locale", async () => {
    const xml = await (await getFeed("cs")).text()

    expect(tagText(channel(xml), "link")).toBe(`${SITE_URL}/cs/blog`)
    expect(tagText(channel(xml), "language")).toBe("cs")
    expect(xml).toContain(`href="${SITE_URL}/cs/blog/rss.xml"`)
    expect(items(xml)[0]!.link).toBe(`${SITE_URL}/cs/blog/hello-world`)
  })

  it("escapes XML special characters in titles and categories", async () => {
    fetchBlogPostsList.mockResolvedValue({
      data: [
        post({
          title: `Tips & tricks: <script> "quotes" 'apostrophes'`,
          category: { name: "Tips & Tricks" },
        }),
      ],
    })

    const [item] = items(await (await getFeed()).text())

    expect(item!.title).toBe(
      "Tips &amp; tricks: &lt;script&gt; &quot;quotes&quot; &apos;apostrophes&apos;"
    )
    expect(item!.category).toBe("Tips &amp; Tricks")
  })

  it("leaves out the category when a post has none", async () => {
    const [item] = items(await (await getFeed()).text())

    expect(item!.category).toBeUndefined()
  })

  it("keeps the description intact inside CDATA, even with ']]>'", async () => {
    fetchBlogPostsList.mockResolvedValue({
      data: [post({ description: "Use a[b[0]]> carefully & <b>bold</b>" })],
    })

    const [item] = items(await (await getFeed()).text())

    // Read it the way an XML parser does: each CDATA section ends at the
    // first "]]>", so an unescaped "]]>" in the text cuts it short.
    expect(readCdata(item!.description!)).toEqual({
      text: "Use a[b[0]]> carefully & <b>bold</b>",
      rest: "",
    })
  })

  it("wraps a plain description in a single CDATA section", async () => {
    const [item] = items(await (await getFeed()).text())

    expect(readCdata(item!.description!)).toEqual({
      text: "First post",
      rest: "",
    })
  })

  it("adds the post image to the description as an absolute URL", async () => {
    fetchBlogPostsList.mockResolvedValue({
      data: [
        post({
          image: {
            image: { media: { url: "https://cdn.example.test/a.png" } },
          },
        }),
      ],
    })

    const [item] = items(await (await getFeed()).text())

    expect(item!.description).toContain(
      '<p><img src="https://cdn.example.test/a.png" /></p>First post'
    )
  })

  it("returns a valid feed without items when there are no posts", async () => {
    fetchBlogPostsList.mockResolvedValue(null)

    const response = await getFeed()
    const xml = await response.text()

    expect(response.status).toBe(200)
    expect(items(xml)).toEqual([])
    expect(xml).toContain("</channel>")
  })
})
