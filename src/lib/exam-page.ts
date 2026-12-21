/**
 * What the exam pages print, the same for every exam of the registry: which
 * sections show and in which order, the sample questions, the count labels.
 * Server-side only.
 */
import {
  CERTIFICATION_LIST,
  getCertTotalQuestions,
  HOME_PROVIDER,
  providerOf,
  savesAttempts,
  type CertDomain,
  type Certification,
} from '../data/certifications'
import { getExam, type ExamData } from '../data/exams'
import { getFeaturedSampleIds } from '../data/featured-samples'
import { getSampleKeywordTerms } from '../data/keyword-clusters'
import { loadDomainQuestions } from '../data/questions'
import type { Question } from '../types'

/** An exam that can be taken: public or hidden, not coming soon. */
export function isPlayable(cert: Certification): boolean {
  return cert.status !== 'coming-soon'
}

/** Count for title and description: the pinned label, else the live number with "+". */
export function getCountLabel(cert: Certification, domain?: CertDomain): string {
  const { labels } = getExam(cert.code)
  const pinned = domain ? labels?.domains[domain.id] : labels?.total
  return pinned ?? `${(domain ? domain.questionCount : getCertTotalQuestions(cert.code)).toLocaleString('en-US')}+`
}

export interface PageSection {
  id: string
  show: boolean
  /** Why the section is left out; empty when it shows. */
  why: string
}

/**
 * The sections below the page head, in page order: one list for every exam.
 * The templates print a section when `show` is true, and a test holds the built
 * pages to this order. A section is only ever left out for missing data.
 */
export function examSections(
  cert: Certification,
  { hasPosts = false }: { hasPosts?: boolean } = {},
): { exam: PageSection[]; domain: PageSection[] } {
  const section = (id: string, show: boolean, why: string): PageSection => ({ id, show, why: show ? '' : why })
  const playable = isPlayable(cert)
  const noBank = 'coming soon, no question bank yet'
  const noPosts = 'no post about this exam yet'
  return {
    exam: [
      section('domains', playable, noBank),
      section('platform', playable, noBank),
      section('realism', Boolean(cert.examFormat), 'the exam format is not in the registry'),
      section('samples', playable, noBank),
      section('blog', playable && hasPosts, noPosts),
      section('faq', true, ''),
      section('others', playable && otherPublicExams(cert).length > 0, 'no other public exam to link to'),
    ],
    domain: [
      section('intro', true, ''),
      section('objectives', Boolean(cert.taskStatements?.length), 'the vendor list of objectives is not in the registry'),
      section('source', true, ''),
      section('samples', true, ''),
      section('ready', true, ''),
      section('faq', true, ''),
      section('blog', hasPosts, noPosts),
      section('others', cert.domains.length > 1, 'the exam has one part'),
    ],
  }
}

/**
 * The four points of the platform block. The block's own text speaks of the
 * home company's exams and of saved progress; every other exam gets the same
 * four themes, written from its numbers. `undefined` means the block's own text.
 */
export function platformPoints(cert: Certification): { title: string; text: string }[] | undefined {
  if (cert.provider === HOME_PROVIDER && savesAttempts(cert)) return undefined
  const { partName, guideName, vendorName, docsName } = providerOf(cert)
  const types = cert.examFormat?.practiceQuestionTypes ?? cert.examFormat?.questionTypes ?? ['multiple choice']
  const formats = new Intl.ListFormat('en-US').format(types)
  return [
    {
      title: 'Realistic exam simulation',
      text: cert.partialCredit && cert.examFormat
        ? `Timed mock exams with ${vendorName}'s ${cert.examFormat.timeMinutes}-minute limit. Each correct part earns one point, as ${vendorName} describes for most multi-part questions, and wrong answers cost no points.`
        : `Timed mock exams with ${cert.examQuestionCount} questions in ${Math.round(cert.examTimeSeconds / 60)} minutes. Every ${partName} gets its share of questions, by the weights in the ${guideName}. You see no answers until the end.`,
    },
    {
      title: 'Every answer explained',
      text: `Each question is written for the current ${guideName} and comes with an explanation of the answer${docsName ? ` and a link to ${docsName}, so you can check it at the source` : ''}.`,
    },
    {
      title: `${vendorName} question formats`,
      text: `The mock exam uses ${formats} questions.${cert.examFormat?.questionTypes ? '' : ` ${vendorName} does not say before the exam which question types you will get.`}`,
    },
    {
      title: `Score by ${partName}`,
      text: `At the end you get a score for each ${partName}. Find the one that needs work, then practice it on its own as often as you like. No account needed.`,
    },
  ]
}

/** The sample card draws no yes/no table and no dropdown sentence. */
function isDrawable(q: Question): boolean {
  return q.type !== 'yesno' && q.display !== 'dropdown'
}

/** Exam page samples: the picks of exam.json, else the first question of domain 1. */
export async function loadExamSamples(cert: Certification, exam: ExamData = getExam(cert.code)): Promise<Question[]> {
  const picks = exam.samples?.exam
  if (!picks) return (await loadDomainQuestions(cert.code, cert.domains[0].id)).filter(isDrawable).slice(0, 1)
  const groups = await Promise.all(cert.domains.map(async domain => {
    const bank = await loadDomainQuestions(cert.code, domain.id)
    return (picks[domain.id] ?? []).map(id => {
      const q = bank.find(item => item.id === id)
      if (!q || !isDrawable(q)) throw new Error(`${cert.code}/exam.json: sample ${id} is not a drawable question of domain ${domain.id}`)
      return q
    })
  }))
  return groups.flat()
}

const DOMAIN_SAMPLE_COUNT = 5

/**
 * Domain page samples: the curated five, never a "Select N" question. A missing
 * or retyped id is replaced by keyword-ranked single-select questions, then
 * bank order, so the section is always full and on topic.
 */
export async function loadDomainSamples(
  cert: Certification,
  domainId: number,
  picks: string[] = getFeaturedSampleIds(cert.code, domainId),
): Promise<Question[]> {
  const bank = await loadDomainQuestions(cert.code, domainId)
  const byId = new Map(bank.map(q => [q.id, q]))
  const samples: Question[] = []
  for (const id of picks) {
    const q = byId.get(id)
    if (samples.length < DOMAIN_SAMPLE_COUNT && q && isDrawable(q) && !samples.includes(q)) samples.push(q)
  }
  if (samples.length < DOMAIN_SAMPLE_COUNT) {
    const terms = getSampleKeywordTerms(cert.code, domainId)
    const score = (q: Question) => {
      const haystack = `${q.question} ${Object.values(q.options).join(' ')}`.toLowerCase()
      return terms.filter(term => haystack.includes(term)).length
    }
    const ranked = bank
      .filter(q => !q.isMultiAnswer && (q.type === undefined || q.type === 'single') && isDrawable(q))
      .map((q, i) => ({ q, i, score: score(q) }))
      .sort((a, b) => b.score - a.score || a.i - b.i)
    for (const { q } of ranked) {
      if (samples.length >= DOMAIN_SAMPLE_COUNT) break
      if (!samples.includes(q)) samples.push(q)
    }
  }
  return samples
}

/** The other public exams, in listing order: the last section of an exam page. */
export function otherPublicExams(cert: Certification): Certification[] {
  return CERTIFICATION_LIST.filter(c => c.status === 'active' && c.code !== cert.code)
}
