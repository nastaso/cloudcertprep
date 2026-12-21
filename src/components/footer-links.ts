import { DEFAULT_CERT_ID, getActiveProviders, getProviderInfo, getPublicCerts, HOME_PROVIDER, PROVIDERS } from '../data/certifications'

export interface FooterLink {
  href: string
  label: string
}

/** The home tiles, footer and blog lead with the default exam, then follow listing order. */
export function getHomeCerts() {
  return getPublicCerts()
    .sort((a, b) => (a.code === DEFAULT_CERT_ID ? -1 : b.code === DEFAULT_CERT_ID ? 1 : 0))
}

export function footerPracticeLinks(): FooterLink[] {
  return getHomeCerts().map(cert => ({
    href: `/${cert.provider}/${cert.code}`,
    label: cert.footerLabel ?? cert.name,
  }))
}

/** A local exam also needs its own company's notice on its pages. */
export function extraProviders(provider?: string) {
  const codes = new Set(getActiveProviders())
  const current = getProviderInfo(provider)
  if (current) codes.add(current.code)
  codes.delete(HOME_PROVIDER)
  return [...codes].map(code => PROVIDERS[code])
}
