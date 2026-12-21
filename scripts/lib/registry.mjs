/**
 * Small reader for the cert registry (`src/data/certifications.ts`) for build
 * scripts that cannot import TypeScript. It reads the fields the guards need
 * and identifies hidden exams and their routes.
 *
 * The switch is the `status` literal of a cert: 'local' is hidden, 'active' is
 * live. A hidden cert's pages are built (noindex) but linked from nowhere, so
 * the link-graph guard must not ask for inbound links to them.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOME_PROVIDER } from './provider-hubs.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const CERT_REGISTRY_PATH = resolve(__dirname, '../../src/data/certifications.ts')

const CERT_CODE_REGEX = /^[a-z]+-[a-z0-9]+$/

export function slugifyDomain(name) {
  return name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function readRegistryCerts(path = CERT_REGISTRY_PATH) {
  const source = readFileSync(path, 'utf8')
  const objectRegex = /'([a-z0-9-]+)':\s*\{([\s\S]*?)\n\s*\},?/g
  const certs = []
  let match
  while ((match = objectRegex.exec(source)) !== null) {
    const [, code, body] = match
    if (!CERT_CODE_REGEX.test(code)) continue
    const provider = body.match(/provider:\s*'([a-z0-9-]+)'/)?.[1]
    const status = body.match(/status:\s*'([a-z-]+)'/)?.[1]
    const level = body.match(/level:\s*'([a-z-]+)'/)?.[1]
    if (!provider || !status) continue
    const domainEntryRegex = /\{\s*id:\s*\d+,\s*name:\s*'([^']+)',\s*questionCount:\s*(\d+),\s*examProportion:\s*[\d.]+[^}]*\}/g
    const domains = [...body.matchAll(domainEntryRegex)].map(m => ({
      name: m[1],
      slug: slugifyDomain(m[1]),
      questionCount: Number(m[2]),
    }))
    const rows = body.match(/\byesnoRows:\s*(\d+)/)?.[1]
    const yesnoRows = rows === undefined ? undefined : Number(rows)
    const learnUrlRequired = /\blearnUrlRequired:\s*true\b/.test(body)
    const scoreIsBenchmark = /\bscoreIsBenchmark:\s*true\b/.test(body)
    certs.push({ code, provider, status, level, domains, yesnoRows, learnUrlRequired, scoreIsBenchmark })
  }
  return certs
}

/** Codes of the hidden certs (status 'local'). */
export function getHiddenCertCodes(certs) {
  return certs.filter(c => c.status === 'local').map(c => c.code)
}

/**
 * True for the hub `/<provider>/<code>` of a hidden cert and every page under
 * it. The provider folder alone (`/azure`) and every other route are false.
 */
export function isHiddenCertRoute(route, hiddenCodes) {
  const segs = route.split('/').filter(Boolean)
  return segs.length >= 2 && hiddenCodes.includes(segs[1])
}

// The diagnostic already samples the home provider separately.
export function getPublicCertPaths(certs) {
  return certs
    .filter(c => c.provider !== HOME_PROVIDER && c.status === 'active')
    .flatMap(c => {
      const path = `/${c.provider}/${c.code}`
      return [path, ...c.domains.map(d => `${path}/${d.slug}`)]
    })
}
