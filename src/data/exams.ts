/**
 * Page text of an exam, from <cert-code>/exam.json. Server-side only (Astro
 * pages; the build scripts read the same file through scripts/lib/exam-data.mjs),
 * so it never reaches a client bundle. The file is optional, and so is every
 * field but `code`: a missing field prints the common formula or leaves its
 * section out.
 */
import type { FAQCategory } from '../lib/seo-data'

export interface ExamFaqEntry {
  /** Group in the FAQ, in the order of FAQ_CATEGORY_ORDER. */
  category?: FAQCategory
  question: string
  answer: string
  /** `text` is a piece of the answer, `source` a key of `sources`. */
  links?: { text: string; source: string }[]
  excludeFromLlms?: boolean
}

/**
 * Text fields may hold {count} {label} {total} {area} {range}; `fill` puts the
 * values in. Sections and headings are not in here on purpose: every exam gets
 * the same ones. `head.h1End` closes the page title ("Practice Exams" when absent).
 */
export interface ExamData {
  code: string
  head?: { title?: string; description?: string; h1End?: string; lede?: string; course?: string }
  /** Rounded-down counts for title and description ("450+"). The question check keeps them true. */
  labels?: { total: string; domains: Record<string, string> }
  secondaryKeyword?: string
  samples?: {
    note?: string
    /** Exam page: question ids per domain. */
    exam?: Record<string, string[]>
    /** Domain pages: five ids per domain. */
    domains?: Record<string, string[]>
  }
  domains?: Record<string, { officialName?: string; keyword?: string }>
  domainFaq?: { question: string; answer: string }[]
  /** Links from a domain page to the exam page; `anchor` is '' or '#samples'. */
  hubLinks?: { text: string; anchor: string }[]
  /** Addresses of the vendor's pages, by key. */
  sources?: Record<string, string>
  faq?: ExamFaqEntry[]
  /** Joins the general "which certifications" answer once the exam is public. */
  supportSentence?: string
  /** Text after the exam name in the no-script list. */
  directory?: string
  /** First button under a blog post about this exam. */
  blogCta?: string
}

const EXAM_FILES = import.meta.glob<ExamData>('./*/exam.json', { eager: true, import: 'default' })

export function getExam(certCode: string): ExamData {
  return EXAM_FILES[`./${certCode}/exam.json`] ?? { code: certCode }
}

/** Replace every `{name}` of `values` in a data text. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole))
}
