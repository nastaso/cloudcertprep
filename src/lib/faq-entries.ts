import { FAQ_ENTRIES, type FAQEntry } from './seo-data'
import { CERTIFICATIONS, type Certification } from '../data/certifications'
import { getExam } from '../data/exams'

export const SUPPORTED_CERTS_QUESTION = 'What certifications does CloudCertPrep support?'

/** Put `sentence` right after the first sentence of `answer`. Mirror: `insertSupportSentence` in scripts/lib/public-certs.mjs. */
export function insertSupportSentence(answer: string, sentence: string): string {
  const cut = answer.indexOf('. ')
  if (cut === -1) return `${answer} ${sentence}`
  return `${answer.slice(0, cut + 1)} ${sentence} ${answer.slice(cut + 2)}`
}

export function getFaqEntries(registry: Record<string, Certification> = CERTIFICATIONS): FAQEntry[] {
  const support = Object.values(registry)
    .filter(cert => cert.status === 'active')
    .map(cert => getExam(cert.code).supportSentence)
    .filter(Boolean)
    .join(' ')
  if (!support) return FAQ_ENTRIES
  return FAQ_ENTRIES.map(entry =>
    entry.question === SUPPORTED_CERTS_QUESTION
      ? { ...entry, answer: insertSupportSentence(entry.answer, support) }
      : entry,
  )
}
