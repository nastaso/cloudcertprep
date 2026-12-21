import { readProviders } from './exam-data.mjs'
import { PROVIDER_HUB_PAGES, HOME_PROVIDER } from './provider-hubs.mjs'
import { slugifyDomain } from './registry.mjs'

/** True when the cert is public (`status: 'active'`). */
export function isCertPublic(certs, code) {
  return certs.some(c => c.code === code && c.status === 'active')
}

/** The platform FAQ question whose answer names every supported exam. */
export const SUPPORTED_CERTS_QUESTION = 'What certifications does CloudCertPrep support?'

/** Put `sentence` right after the first sentence of `answer`. Mirror of `insertSupportSentence` in src/lib/faq-entries.ts. */
export function insertSupportSentence(answer, sentence) {
  const cut = answer.indexOf('. ')
  if (cut === -1) return `${answer} ${sentence}`
  return `${answer.slice(0, cut + 1)} ${sentence} ${answer.slice(cut + 2)}`
}

/**
 * `_redirects` lines for a public provider other than the home provider that
 * has no hub page: `/<provider>` answers with a 302 to its first public exam.
 */
export function publicCertRedirectLines(certs, hubs = PROVIDER_HUB_PAGES) {
  const lines = []
  const seen = new Set()
  for (const cert of certs) {
    if (cert.status !== 'active' || cert.provider === HOME_PROVIDER) continue
    if (hubs.has(cert.provider) || seen.has(cert.provider)) continue
    seen.add(cert.provider)
    lines.push(`/${cert.provider}    /${cert.provider}/${cert.code}    302`)
  }
  return lines
}

export function llmsFaqEntries(exam) {
  return (exam.faq ?? [])
    .filter(e => !e.excludeFromLlms)
    .map(e => ({ question: e.question, answer: e.answer }))
}

const providers = readProviders()

export function formatCertBlock(cert, siteUrl, provider = providers[cert.provider]) {
  const { guideNoun, docsName, partName, disclaimer } = provider
  const home = cert.provider === HOME_PROVIDER
  const path = `${siteUrl}/${cert.provider}/${cert.code}`
  const minutes = Math.round(cert.examTimeSeconds / 60)
  const questions = home ? ' questions' : '-question practice mock'
  const scoring = cert.scoreIsBenchmark
    ? `scored 100 to 1000 with ${cert.passingScore} shown as a practice benchmark`
    : `scaled scoring (${cert.passingScore}/1000 to pass)`
  const why = home
    ? 'realistic exam simulation, detailed explanations for every question'
    : 'original questions, each with an explanation' + (docsName ? ` and a link to ${docsName}` : '')
  const names = cert.domains.map(d => d.name).join(', ')
  return [
    `**${cert.name} (${cert.shortName})**`,
    `- [Certification Home](${path}): ${cert.examQuestionCount}${questions}, ${minutes} minutes, ${scoring}`,
    `- Why practice here: ${why}, aligned to the current ${cert.shortName} ${guideNoun}.`,
    ...cert.domains.map(d =>
      `- [${d.name}](${path}/${slugifyDomain(d.name)}): ${d.name} free practice questions with explanations`,
    ),
    `- Question Bank: ${cert.totalQuestions} questions across ${cert.domains.length} ${partName}s (${names})`,
    ...(home ? [] : [`- ${disclaimer}`]),
  ].join('\n')
}
