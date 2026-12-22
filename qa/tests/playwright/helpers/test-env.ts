/** Production hosts. Every other deployed host is staging or a preview. */
const PRODUCTION_HOSTNAMES = new Set(["strapi.io", "www.strapi.io"])

/** Hosts of a local run, where the app's APP_ENV can be anything. */
const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
  "host.docker.internal",
])

/** A deployed environment: production, or staging (incl. Vercel previews). */
export type TestEnv = "prod" | "stg"

/**
 * The environment `url` belongs to, by its hostname. `undefined` for a local
 * host, a missing URL and anything that isn't a URL.
 */
export function resolveTestEnv(
  url = process.env.BASE_URL
): TestEnv | undefined {
  const hostname = url ? URL.parse(url)?.hostname : undefined

  if (!hostname || LOCAL_HOSTNAMES.has(hostname)) {
    return undefined
  }
  if (hostname.endsWith(".localhost")) {
    return undefined
  }

  return PRODUCTION_HOSTNAMES.has(hostname) ? "prod" : "stg"
}

/** Whether `url` is on production (strapi.io). */
export function isProductionBaseUrl(url: string): boolean {
  return resolveTestEnv(url) === "prod"
}
