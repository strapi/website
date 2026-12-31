import {
  normalizePageFullPath,
  resolveStaticRedirectDestination,
} from "@repo/shared-data"
import type { MetadataRoute } from "next"
import type { Locale } from "next-intl"

import { getEnvVar } from "@/lib/env-vars"
import { isDevelopment, isProduction } from "@/lib/general-helpers"
import { legalPagePath } from "@/lib/legal-page-path"
import { createPublicFullPath, routing } from "@/lib/navigation"
import { findRedirectForPath } from "@/lib/redirects"
import {
  fetchAllBlogAuthorSlugs,
  fetchAllBlogPosts,
  fetchAllCaseStudies,
  fetchAllCmsComparisons,
  fetchAllLegalPages,
  fetchAllPages,
  fetchAllPostCategories,
  fetchAllPostTags,
} from "@/lib/strapi-api/content/server"

// This should be static or dynamic based on build/runtime needs
export const dynamic = "force-dynamic"

/**
 * Note: We could use generateSitemaps to separate the sitemaps, however that does not create the root sitemap.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isProduction() && !isDevelopment()) {
    // Deployment environments other than production should not generate sitemap
    return []
  }

  if (!getEnvVar("APP_PUBLIC_URL")) {
    return []
  }

  const promises = routing.locales.map((locale) =>
    generateLocalizedSitemap(locale)
  )
  const results = await Promise.allSettled(promises)

  return results
    .filter((result) => result.status === "fulfilled")
    .reduce((acc, curr) => {
      acc.push(...curr.value)

      return acc
    }, [] as MetadataRoute.Sitemap)
}

/**
 * Fetches all entries in a given collection - by default this is api::page.page
 * and generates sitemap entries for a single locale
 * @param locale locale to retrieve (must be defined in routing `@/lib/navigation`)
 * @returns Sitemap entries for a single locale
 */
async function generateLocalizedSitemap(
  locale: Locale
): Promise<MetadataRoute.Sitemap> {
  const pageEntities: Partial<
    Record<PageEntityUID, Awaited<ReturnType<typeof fetchAllPages>>["data"]>
  > = {}

  // Fetch all records for each entity individually
  for (const entityUid of pageEntityUids) {
    const entityResponse = await fetchAllPages(entityUid, locale)

    if (entityResponse.data.length > 0) {
      pageEntities[entityUid] = entityResponse.data
    }
  }

  /**
   * iterate over all pageable collections, and push each entry into the sitemap array,
   * alongside mapping of changeFrequency
   */
  const pageEntries = Object.entries(pageEntities).reduce(
    (acc, [uid, pages]) => {
      pages.forEach((page) => {
        // Skip CMS pages whose path is statically redirected (e.g. `/blog/categories`)
        // — a sitemap must only list URLs that resolve with a 200.
        if (page.fullPath && !isStaticallyRedirected(page.fullPath)) {
          acc.push({
            url: createPublicFullPath(page.fullPath, String(page.locale)),
            lastModified: page.updatedAt ?? page.createdAt ?? undefined,
            changeFrequency:
              entityChangeFrequency[uid as PageEntityUID] ?? "monthly",
          })
        }
      })

      return acc
    },
    [] as MetadataRoute.Sitemap
  )

  const [
    caseStudiesRes,
    blogPostsRes,
    categoriesRes,
    tagsRes,
    authorSlugs,
    legalPagesRes,
    comparisonsRes,
  ] = await Promise.all([
    fetchAllCaseStudies(locale),
    fetchAllBlogPosts(locale),
    fetchAllPostCategories(locale),
    fetchAllPostTags(locale),
    fetchAllBlogAuthorSlugs(locale),
    fetchAllLegalPages(locale),
    fetchAllCmsComparisons(locale),
  ])

  const caseStudyEntries: MetadataRoute.Sitemap = caseStudiesRes.data.map(
    (cs) => ({
      // case-study is not localized in Strapi, so cs.locale is undefined — fall back to the requested locale
      url: createPublicFullPath(
        `/user-stories/${cs.slug}`,
        cs.locale ?? locale
      ),
      lastModified: cs.updatedAt ?? cs.createdAt ?? undefined,
      changeFrequency: "weekly",
    })
  )

  const blogPostEntries: MetadataRoute.Sitemap = blogPostsRes.data
    .filter((post) => post.slug)
    .map((post) => ({
      url: createPublicFullPath(`/blog/${post.slug}`, post.locale ?? locale),
      lastModified: post.updatedAt ?? post.createdAt ?? undefined,
      changeFrequency: "weekly",
    }))

  const categoryEntries: MetadataRoute.Sitemap = categoriesRes.data
    .filter((category) => category.slug)
    .map((category) => ({
      url: createPublicFullPath(`/blog/categories/${category.slug}`, locale),
      lastModified: category.updatedAt ?? category.createdAt ?? undefined,
      changeFrequency: "weekly",
    }))

  const tagEntries: MetadataRoute.Sitemap = tagsRes.data
    .filter((tag) => tag.slug)
    .map((tag) => ({
      url: createPublicFullPath(`/blog/tags/${tag.slug}`, locale),
      lastModified: tag.updatedAt ?? tag.createdAt ?? undefined,
      changeFrequency: "weekly",
    }))

  // Author slugs are derived from posts, so there is no per-author
  // `updatedAt` available without an extra /users round-trip.
  const legalPageEntries: MetadataRoute.Sitemap = legalPagesRes.data.flatMap(
    (legalPage) => {
      const parentPath = legalPage.parent?.fullPath
      if (!legalPage.slug || !parentPath) return []

      return [
        {
          url: createPublicFullPath(
            legalPagePath(parentPath, legalPage.slug),
            legalPage.locale ?? locale
          ),
          lastModified: legalPage.updatedAt ?? legalPage.createdAt ?? undefined,
          changeFrequency: "monthly" as const,
        },
      ]
    }
  )

  const authorEntries: MetadataRoute.Sitemap = authorSlugs.map((slug) => ({
    url: createPublicFullPath(`/user/${slug}`, locale),
    changeFrequency: "weekly",
  }))

  const comparisonEntries: MetadataRoute.Sitemap = comparisonsRes.data
    .filter((comparison) => comparison.slug)
    .map((comparison) => ({
      url: createPublicFullPath(
        `/headless-cms/comparison/${comparison.slug}`,
        locale
      ),
      lastModified: comparison.updatedAt ?? comparison.createdAt ?? undefined,
      changeFrequency: "monthly",
    }))

  const entries = [
    ...pageEntries,
    ...caseStudyEntries,
    ...comparisonEntries,
    ...blogPostEntries,
    ...categoryEntries,
    ...tagEntries,
    ...authorEntries,
    ...legalPageEntries,
  ]

  // Skip URLs redirected by the admin-managed Strapi `redirect` collection,
  // using the same lookup as the proxy. Any content type can be redirected,
  // e.g. a blog post merged into another one.
  const redirects = await Promise.all(
    entries.map(({ url }) =>
      findRedirectForPath(new URL(url).pathname, routing.defaultLocale)
    )
  )
  const liveEntries = entries.filter((_, index) => !redirects[index])

  // Some comparisons also exist as CMS pages, so keep one entry per URL.
  return [...new Map(liveEntries.map((entry) => [entry.url, entry])).values()]
}

// Should you have multiple "pageable" collections, add them to this array
const pageEntityUids = ["api::page.page"] as const

type PageEntityUID = (typeof pageEntityUids)[number]

/**
 * Object that determines default changeFrequency attribute for crawlers.
 * For example, pages may change once a month or year, whereas blog articles could update weekly
 */
const entityChangeFrequency: Record<
  PageEntityUID,
  MetadataRoute.Sitemap[number]["changeFrequency"]
> = {
  "api::page.page": "monthly",
}

const isStaticallyRedirected = (fullPath: string) =>
  resolveStaticRedirectDestination(normalizePageFullPath([fullPath])) !== null
