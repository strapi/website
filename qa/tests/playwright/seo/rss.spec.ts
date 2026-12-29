import { test as base, expect, type Page } from "@playwright/test"

import { requestTarget } from "../helpers/sitemap"

// RFC 822 date, as RSS 2.0 requires, e.g. "Tue, 01 Dec 2026 10:00:00 GMT".
const RFC_822_DATE =
  /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} (GMT|[+-]\d{4})$/

// Items opened from the feed to check their links work.
const ITEM_SAMPLE_SIZE = 3

type RssItem = {
  title: string
  link: string
  pubDate: string
}

type RssDoc = {
  /** Why the feed can't be read, as a phrase; `null` when it parsed. */
  parseError: string | null
  root: string | null
  version: string | null
  channel: { title: string; link: string; description: string } | null
  items: RssItem[]
}

type Feed = {
  url: string
  status: number
  contentType: string
  doc: RssDoc | null
}

/** Parses with the browser's DOMParser, which reports malformed XML. */
function parseRss(page: Page, xml: string): Promise<RssDoc> {
  return page.evaluate((source): RssDoc => {
    const parsed = new DOMParser().parseFromString(source, "application/xml")
    const error = parsed.querySelector("parsererror")
    const root = parsed.documentElement
    // Runs in the browser, so it can't use helpers from the outer (Node) scope.
    // Only plain RSS elements count: a CSS selector would also match namespaced
    // ones like <atom:link>, which has no text, if the feed lists it first.
    const text = (parent: Element | null, tag: string) =>
      Array.from(parent?.children ?? [])
        .find((child) => child.localName === tag && !child.namespaceURI)
        ?.textContent?.trim() ?? ""

    if (error) {
      return {
        parseError: `is not valid XML: ${error.textContent?.trim()}`,
        root: null,
        version: null,
        channel: null,
        items: [],
      }
    }

    const channel = root.querySelector(":scope > channel")

    return {
      parseError: null,
      root: root.nodeName,
      version: root.getAttribute("version"),
      channel: channel
        ? {
            title: text(channel, "title"),
            link: text(channel, "link"),
            description: text(channel, "description"),
          }
        : null,
      items: Array.from(channel?.querySelectorAll(":scope > item") ?? []).map(
        (item) => ({
          title: text(item, "title"),
          link: text(item, "link"),
          pubDate: text(item, "pubDate"),
        })
      ),
    }
  }, xml)
}

const test = base.extend<{
  site: { baseURL: string; origin: string }
  /** The feed URL the blog page advertises in `<link rel="alternate">`. */
  feedUrl: string
  feed: Feed
}>({
  site: async ({ baseURL }, provide) => {
    expect(
      baseURL,
      "BASE_URL is not set. Set it to the site you want to test."
    ).toBeTruthy()
    await provide({ baseURL: baseURL!, origin: new URL(baseURL!).origin })
  },

  feedUrl: async ({ request, page, site }, provide) => {
    const blogUrl = new URL("/blog", site.origin).href
    const response = await request.get(requestTarget(blogUrl, site.baseURL))
    expect(
      response.ok(),
      `/blog could not be loaded (HTTP ${response.status()}).`
    ).toBe(true)

    const html = await response.text()
    const href = await page.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, "text/html")

      return (
        doc
          .querySelector("link[rel='alternate'][type='application/rss+xml']")
          ?.getAttribute("href") ?? null
      )
    }, html)

    expect(
      href,
      `/blog has no <link rel="alternate" type="application/rss+xml">, so feed readers can't find the blog feed.`
    ).toBeTruthy()
    await provide(new URL(href!, blogUrl).href)
  },

  feed: async ({ request, page, site, feedUrl }, provide) => {
    const response = await request.get(requestTarget(feedUrl, site.baseURL))
    const contentType = response.headers()["content-type"] ?? "(none)"
    const doc = response.ok()
      ? await parseRss(page, await response.text())
      : null

    await provide({ url: feedUrl, status: response.status(), contentType, doc })
  },
})

test.describe("Blog RSS feed", () => {
  test("is advertised on the tested site", async ({ feedUrl, site }) => {
    expect(
      new URL(feedUrl).origin,
      `The /blog page points feed readers to ${feedUrl}, which is not on ${site.origin}.`
    ).toBe(site.origin)
  })

  test("loads as XML", async ({ feed }) => {
    expect(
      feed.status,
      `The advertised feed ${feed.url} did not load (HTTP ${feed.status}). Feed readers subscribed to the blog get nothing.`
    ).toBe(200)
    expect(feed.contentType, `${feed.url} should be served as XML.`).toMatch(
      /(application|text)\/(rss\+)?xml/
    )
  })

  test("is a valid RSS 2.0 feed with channel details", async ({ feed }) => {
    test.skip(!feed.doc, `${feed.url} did not load; see "loads as XML".`)
    const doc = feed.doc!

    expect(doc.parseError, `${feed.url} ${doc.parseError}`).toBeNull()
    expect(doc.root, "The root element should be <rss>.").toBe("rss")
    expect(doc.version, 'The <rss> element should have version="2.0".').toBe(
      "2.0"
    )
    expect(doc.channel, "The feed should have a <channel>.").not.toBeNull()
    expect(doc.channel!.title, "<channel> needs a <title>.").not.toBe("")
    expect(doc.channel!.link, "<channel> needs a <link>.").not.toBe("")
    expect(
      doc.channel!.description,
      "<channel> needs a <description>."
    ).not.toBe("")
  })

  test("lists posts with a title, link on the site and RFC 822 date", async ({
    feed,
    site,
  }) => {
    test.skip(!feed.doc, `${feed.url} did not load; see "loads as XML".`)
    const { items } = feed.doc!

    expect(
      items.length,
      "The feed should list at least one post."
    ).toBeGreaterThan(0)

    const problems = items.flatMap((item, i) => {
      const label = `Item ${i + 1} ("${item.title || "untitled"}")`
      const found: string[] = []

      if (!item.title) {
        found.push(`${label} has no <title>`)
      }
      if (
        !URL.canParse(item.link) ||
        new URL(item.link).origin !== site.origin
      ) {
        found.push(
          `${label} links to "${item.link}", not a page on ${site.origin}`
        )
      }
      if (
        !RFC_822_DATE.test(item.pubDate) ||
        Number.isNaN(Date.parse(item.pubDate))
      ) {
        found.push(
          `${label} has <pubDate> "${item.pubDate}", not an RFC 822 date`
        )
      }

      return found
    })

    expect(problems, problems.join("\n")).toEqual([])
  })

  test("links to posts that load", async ({ feed, request, site }) => {
    test.skip(!feed.doc?.items.length, `${feed.url} has no posts to open.`)

    for (const { link } of feed.doc!.items.slice(0, ITEM_SAMPLE_SIZE)) {
      const response = await request.get(requestTarget(link, site.baseURL))
      expect(
        response.status(),
        `The feed links to ${link}, which does not load.`
      ).toBeLessThan(400)
      expect(
        new URL(response.url()).pathname,
        `The feed links to ${link}, which redirects elsewhere.`
      ).toBe(new URL(link).pathname)
    }
  })
})
