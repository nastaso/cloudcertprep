import type { Question } from '../types'

type DomainLoader = () => Promise<unknown>

/**
 * In-memory cache to avoid re-mapping domainId on repeat calls.
 * Key format: "cert-code:domain-id" (e.g., "clf-c02:1")
 */
const questionCache = new Map<string, Question[]>()

/**
 * Every bank file, found by its path: a new exam needs no line here. Each file
 * stays its own chunk, downloaded only when it is asked for.
 */
const CERT_LOADERS: Record<string, Record<number, DomainLoader>> = {}
for (const [path, loader] of Object.entries(import.meta.glob('./*/domain*.json'))) {
  const [, certCode, domainId] = path.match(/^\.\/([^/]+)\/domain(\d+)\.json$/)!
  ;(CERT_LOADERS[certCode] ??= {})[Number(domainId)] = loader
}

/**
 * Load questions for a single domain of a specific certification.
 * Each domain is a separate chunk, only the requested domain is downloaded.
 * Results are cached in memory to avoid re-mapping domainId on repeat calls.
 */
export async function loadDomainQuestions(certCode: string, domainId: number): Promise<Question[]> {
  const cacheKey = `${certCode}:${domainId}`
  
  // Return cached questions if available
  if (questionCache.has(cacheKey)) {
    return questionCache.get(cacheKey)!
  }
  
  const certLoaders = CERT_LOADERS[certCode]
  if (!certLoaders) {
    throw new Error(`Unknown certification: ${certCode}`)
  }
  const loader = certLoaders[domainId]
  if (!loader) {
    throw new Error(`Invalid domain ID ${domainId} for certification ${certCode}`)
  }
  
  const mod = await loader() as { default: Omit<Question, 'domainId'>[] }
  const questions = mod.default.map(q => ({ ...q, domainId: domainId as Question['domainId'] }))
  
  // Cache for future calls
  questionCache.set(cacheKey, questions)
  
  return questions
}

/**
 * Load ALL questions from every domain of a certification in parallel.
 * Used by MockExam which needs the full question bank.
 */
export async function loadAllQuestions(certCode: string): Promise<Question[]> {
  const certLoaders = CERT_LOADERS[certCode]
  if (!certLoaders) {
    throw new Error(`Unknown certification: ${certCode}`)
  }
  const domainIds = Object.keys(certLoaders).map(Number)
  const results = await Promise.all(domainIds.map(id => loadDomainQuestions(certCode, id)))
  return results.flat()
}
