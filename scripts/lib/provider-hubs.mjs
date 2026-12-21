/**
 * Provider hub decisions for the build scripts, which cannot import TypeScript.
 * Mirror of `PROVIDER_HUB_PAGES` in `src/data/certifications.ts` (a test keeps
 * the two equal).
 *
 * A provider "hub" is a real page at `/<provider>` with content of its own. No
 * provider has one today: `/aws` answers with a 301 to the home page, and the
 * home page lists every public exam. So a second provider going public (AZ-900)
 * must not add hub routes to the sitemap or llms.txt, and `/aws` must keep its
 * 301. The day a hub page exists, add the provider to the set in both files.
 */
import { readProviders } from './exam-data.mjs'

export const PROVIDER_HUB_PAGES = new Set()

const providers = readProviders()
export const HOME_PROVIDER = Object.keys(providers).find(code => providers[code].home === true)

/** Active providers that have a hub page: the only ones that get a hub route in the sitemap and llms.txt. */
export function hubProviders(activeProviders, hubs = PROVIDER_HUB_PAGES) {
  return activeProviders.filter(p => hubs.has(p))
}

/** `_redirects` lines for the provider hub that collapses into the home page (301 to `/`). */
export function providerHubRedirectLines(activeProviders, hubs = PROVIDER_HUB_PAGES) {
  return activeProviders
    .filter(p => p === HOME_PROVIDER && !hubs.has(p))
    .map(p => `/${p}    /    301`)
}
