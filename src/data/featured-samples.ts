/**
 * Curated sample-question ids per (cert, domain) for the domain pages, read
 * from `samples.domains` in <cert-code>/exam.json.
 *
 * Picking samples purely by keyword score let same-topic questions cluster on
 * one page, so each list pins a hand-picked five that span five subtopics.
 * This is ordinary EDITORIAL selection over the public, open-source question
 * bank: every id lives in src/data/<certCode>/domain<n>.json.
 *
 * Resilience: if an id is later removed or mistyped, the domain page falls
 * back to keyword-ranked single-select questions (`loadDomainSamples` in
 * lib/exam-page.ts), so a stale id never breaks a page. A unit test
 * (featured-samples.test.ts) asserts every id resolves to a renderable sample.
 */
import { getExam } from './exams'

/** The curated ids of a `(certCode, domainId)` pair; empty when none are defined. */
export function getFeaturedSampleIds(certCode: string, domainId: number): string[] {
  return getExam(certCode).samples?.domains?.[domainId] ?? []
}
